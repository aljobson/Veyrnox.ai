/**
 * Developer API job notifications (ADR-0405). A client registers an HTTPS address; a per-minute sweep sends one
 * signed message there when a generation that client started ends. Nothing here writes a job or the ledger.
 * Off until APP_RUNTIME_FLAGS.developerWebhooks is true. worker.js loads this file, so it must not import next/server;
 * the routes are in developerWebhookRoutes.js.
 */
import { appRuntimeFlag } from './appRuntime.js';
import { fetchWithTimeout } from './fetchWithTimeout.js';
import { signSocialWebhook, validateSocialWebhookUrl } from './social/customerWebhook.js';
import { isUuidLoose } from './validate.js';
import { envConfig, rpc } from '../packages/db/supabase-client.js';

const SEND_TIMEOUT_MS = 5_000;
const RESPONSE_LIMIT_BYTES = 64 * 1024;
const CLAIM_SIZE = 4;
// Below the one-minute tick, so two sweeps rarely overlap; the lease covers it when they do.
const SWEEP_BUDGET_MS = 30_000;
const OWN_HOST_RE = /(?:^|\.)(?:veyrnox\.ai|workers\.dev)$/;

export const developerWebhooksEnabled = (env = process.env) => appRuntimeFlag('developerWebhooks', env);

/** The normalised address, or null. Our own hosts are refused so a message can never call this platform. */
export function validateDeveloperWebhookUrl(value) {
    const url = validateSocialWebhookUrl(value);
    if (!url) return null;
    return OWN_HOST_RE.test(new URL(url).hostname.toLowerCase().replace(/\.$/, '')) ? null : url;
}

/** Derived, never stored (ADR-0405 item 8). The same address id always gives the same secret. */
export async function developerWebhookSecret(webhookId, cryptoCfg) {
    const key = await crypto.subtle.importKey('raw', cryptoCfg.raw, 'HKDF', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({
        name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0),
        info: new TextEncoder().encode(`veyrnox-developer-webhook:v1:${webhookId}`),
    }, key, 256);
    const text = btoa(String.fromCharCode(...new Uint8Array(bits)));
    return `vxdwhsec_${text.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`;
}

/**
 * Notes a job this client started. Any answer that names a job counts: a 503 outcome_unknown is still running.
 * The generation is already paid for, so a failure here is only logged.
 */
export async function watchDeveloperGeneration(request, response, { env = process.env, cfg = envConfig(), rpcCall = rpc } = {}) {
    if (!developerWebhooksEnabled(env)) return;
    const clientId = request.headers.get('x-veyrnox-auth-client-id');
    try {
        const jobId = (await response.clone().json())?.job_id;
        if (!isUuidLoose(jobId) || !isUuidLoose(clientId)) return;
        await rpcCall('watch_developer_job', {
            p_auth_id: request.headers.get('x-veyrnox-auth-id'), p_client_id: clientId, p_job_id: jobId,
        }, cfg);
    } catch (err) {
        console.error('[developer-webhooks] job not watched:', err?.status ?? 0);
    }
}

async function send(event, { cryptoCfg, fetcher, now }) {
    const url = validateDeveloperWebhookUrl(event.url);
    if (!url) return { delivered: false, status: null, error: 'unsafe_destination' };
    const body = JSON.stringify({ id: event.id, type: event.type, created_at: event.occurred_at, data: { job_id: event.job_id } });
    const timestamp = String(Math.floor(now() / 1000));
    try {
        const signature = await signSocialWebhook(await developerWebhookSecret(event.webhook_id, cryptoCfg), timestamp, body);
        const { status } = await fetcher(url, { method: 'POST', redirect: 'manual', headers: {
            'Content-Type': 'application/json', 'User-Agent': 'Veyrnox-Developer-Webhooks/1.0',
            'X-Veyrnox-Event': event.type, 'X-Veyrnox-Delivery': event.id,
            'X-Veyrnox-Timestamp': timestamp, 'X-Veyrnox-Signature': `v1=${signature}`,
        }, body }, SEND_TIMEOUT_MS, RESPONSE_LIMIT_BYTES);
        const delivered = status >= 200 && status < 300;
        return { delivered, status, error: delivered ? null : `http_${status}` };
    } catch (err) {
        return { delivered: false, status: null, error: err?.name === 'AbortError' ? 'timeout' : 'transport_error' };
    }
}

/** One minute tick. Never throws. */
export async function runDeveloperWebhookSweep({ env = process.env, cfg, cryptoCfg, fetcher = fetchWithTimeout, rpcCall = rpc, now = () => Date.now() }) {
    if (!developerWebhooksEnabled(env)) return { ok: true, skipped: 'disabled' };
    if (!cfg?.supabaseUrl || !cfg?.serviceRoleKey || !cryptoCfg) return { ok: false, skipped: 'not_configured' };
    const deadline = now() + SWEEP_BUDGET_MS;
    let delivered = 0;
    let failed = 0;
    try {
        await rpcCall('developer_webhook_prepare', {}, cfg);
        while (now() < deadline) {
            const events = await rpcCall('developer_webhook_claim', { p_limit: CLAIM_SIZE }, cfg);
            if (!Array.isArray(events) || events.length === 0) break;
            const outcomes = await Promise.allSettled(events.map(async (event) => {
                const result = await send(event, { cryptoCfg, fetcher, now });
                const settled = await rpcCall('developer_webhook_settle', {
                    p_id: event.id, p_claim_key: event.claim_key, p_delivered: result.delivered, p_status: result.status, p_error: result.error,
                }, cfg);
                return result.delivered && settled?.ok === true;
            }));
            const sent = outcomes.filter((outcome) => outcome.value === true).length;
            delivered += sent;
            failed += outcomes.length - sent;
        }
        return { ok: true, delivered, failed };
    } catch (err) {
        console.error('[developer-webhooks] sweep failed:', err?.status ?? 0);
        return { ok: false, delivered, failed };
    }
}
