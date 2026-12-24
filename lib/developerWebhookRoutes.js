/** The developer API's /webhooks routes (ADR-0405). */
import { accountReadLimit } from './accountReadLimit.js';
import { developerWebhooksEnabled, developerWebhookSecret, validateDeveloperWebhookUrl } from './developerWebhooks.js';
import { tokenCryptoConfig } from './social/tokenCrypto.js';
import { IDEMPOTENCY_RE, isUuidLoose } from './validate.js';
import { envConfig, rpc } from '../packages/db/supabase-client.js';

const REFUSALS = {
    WEBHOOK_LIMIT: [409, 'webhook_limit'], IDEMPOTENCY_CONFLICT: [409, 'idempotency_conflict'],
    CLIENT_NOT_APPROVED: [403, 'client_not_approved'], RATE_LIMITED: [429, 'rate_limited'],
    NOT_FOUND: [409, 'user_not_provisioned'], INVALID_INPUT: [400, 'webhook_url_invalid'],
};

const answer = (status, body) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

function refused(result) {
    const [status, error] = REFUSALS[result?.code] || [502, 'webhooks_unavailable'];
    return answer(status, { error });
}

async function register(request, who, cfg, cryptoCfg, readJson) {
    const parsed = await readJson(request);
    if (parsed.error) return answer(parsed.status, { error: parsed.error });
    const body = parsed.value;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return answer(400, { error: 'body_must_be_object' });
    const url = validateDeveloperWebhookUrl(body.url);
    if (!url) return answer(400, { error: 'webhook_url_invalid' });
    if (typeof body.idempotency_key !== 'string' || !IDEMPOTENCY_RE.test(body.idempotency_key)) {
        return answer(400, { error: 'idempotency_key_invalid' });
    }
    const result = await rpc('create_developer_webhook', { ...who, p_url: url, p_idempotency_key: body.idempotency_key }, cfg);
    if (!result?.ok) return refused(result);
    return answer(result.replayed ? 200 : 201, {
        id: result.id, url, created_at: result.created_at, signing_secret: await developerWebhookSecret(result.id, cryptoCfg),
    });
}

/** GET and POST /webhooks, DELETE /webhooks/{id}. Null when the method or path is not one of these. */
export async function developerWebhookRoutes(request, segments, readJson) {
    if (!developerWebhooksEnabled()) return answer(404, { error: 'developer_webhooks_not_open' });
    const [id] = segments;
    const { method } = request;
    if (!(segments.length === 0 && (method === 'GET' || method === 'POST')) && !(segments.length === 1 && method === 'DELETE')) return null;
    if (method === 'DELETE' && !isUuidLoose(id)) return answer(400, { error: 'webhook_id_invalid' });

    const who = { p_auth_id: request.headers.get('x-veyrnox-auth-id'), p_client_id: request.headers.get('x-veyrnox-auth-client-id') };
    const cfg = envConfig();
    const cryptoCfg = tokenCryptoConfig();
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey || !cryptoCfg || !isUuidLoose(who.p_client_id)) {
        return answer(503, { error: 'webhooks_unavailable' });
    }
    const limited = await accountReadLimit(who.p_auth_id, cfg, { error: 'user_not_provisioned' }, 409);
    if (limited) return limited;
    try {
        if (method === 'POST') return await register(request, who, cfg, cryptoCfg, readJson);
        if (method === 'DELETE') {
            const removed = await rpc('revoke_developer_webhook', { ...who, p_id: id }, cfg);
            if (removed?.code === 'NOT_FOUND') return answer(404, { error: 'webhook_not_found' });
            return removed?.ok ? answer(200, { ok: true }) : refused(removed);
        }
        const listed = await rpc('list_developer_webhooks', who, cfg);
        return listed?.ok ? answer(200, { webhooks: listed.webhooks, deliveries: listed.deliveries }) : refused(listed);
    } catch (err) {
        console.error('[developer-webhooks] request failed:', err?.status ?? 0);
        return answer(502, { error: 'webhooks_unavailable' });
    }
}
