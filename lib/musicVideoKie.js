import { buildRequest, fetchTask, parseEndpoint, submitTask } from '../packages/adapters/kie.js';
import { isConfigured } from '../packages/adapters/r2.js';
import { completeJob } from './providerCompletion.js';
import { sweepRows } from './sweepRows.js';

/**
 * The kie side of a music video shot (MUSIC-VIDEO-SHOT-LENGTHS): what may be sent, what kie's answer means, and the minute check
 * that settles a shot whose signed callback (/api/webhook/kie) was lost. Nothing here sends a shot twice.
 *
 * The kie shot models an order may have been sold with, with the shapes each was sold in. Hailuo has no shape field and always
 * makes 16:9, so the quote and the migration must refuse it for any other shape: the payload cannot show it. Keep a model
 * here while orders that use it can still be queued or running, also when it is no longer offered. Since 0727 both are sold
 * on Crun (lib/musicVideoDispatch.js); these two stay for the orders queued on kie before it.
 */
const KIE_SHOTS = new Map([
    ['hailuo-02-kie', { endpoint: 'market:hailuo/02-text-to-video-standard', aspects: [undefined] }],
    ['wan-2.5-kie', { endpoint: 'market:wan/2-5-text-to-video', aspects: ['9:16', '16:9'] }],
]);

/** Where kie reports a finished shot, or null when kie shots cannot be sent: no key, or no https address to call back. */
export function kieCallbackUrl(env) {
    if (!env.KIE_API_KEY || !env.PUBLIC_HOST) return null;
    try {
        const url = new URL('/api/webhook/kie', env.PUBLIC_HOST);
        return url.protocol === 'https:' ? url.toString() : null;
    } catch { return null; }
}

/** The inputs of an admitted kie payload, or null when it is not, field for field, the request the adapter builds. */
export function kieInputs({ endpoint, payload }) {
    const sold = [...KIE_SHOTS.values()].find((shot) => shot.endpoint === endpoint);
    const input = payload?.input;
    if (!sold || payload?.model !== endpoint.slice('market:'.length) || Object.keys(payload).length !== 2
        || !input || typeof input !== 'object' || Array.isArray(input) || !sold.aspects.includes(input.aspect_ratio)) return null;
    const inputs = { prompt: input.prompt, ...(Object.hasOwn(input, 'aspect_ratio') ? { aspect_ratio: input.aspect_ratio } : {}) };
    const built = buildRequest(parseEndpoint(endpoint), inputs);
    if (!built.ok || Object.keys(input).length !== Object.keys(built.body.input).length
        || Object.entries(built.body.input).some(([key, value]) => input[key] !== value)) return null;
    return inputs;
}

// "kie <HTTP status>/<body code>: ...", from the adapter. Either number can carry the refusal.
const REFUSAL = /^kie (\d{3})\/(\d{1,3})(?=:|$)/;

/** One paid call. A refusal of our account or of the moment keeps the shot queued; an unclear answer stays unclear. */
export async function submitKieShot(job, options) {
    const answer = await submitTask(job, options);
    if (answer?.ok || answer?.outcome !== 'rejected') return answer;
    const codes = (REFUSAL.exec(answer.error) || []).slice(1).map(Number);
    if (codes.some((code) => [401, 402, 403].includes(code))) {
        return { ...answer, scope: 'account', errorCode: answer.errorCode ?? 'provider_auth_failed' };
    }
    if (codes.some((code) => [429, 455].includes(code))) return { ...answer, scope: 'deferred', errorCode: 'provider_rate_limited' };
    return answer;
}

export const BATCH = 20;
// Both models were measured under 2.5 minutes. The callback normally settles a shot; this waits so that they do not copy it together.
export const CALLBACK_MINUTES = 4;
export const TIMEOUT_MINUTES = 45;
const NOT_MIGRATED = new Set(['PGRST200', 'PGRST205', '42P01']);

/** Reads only: kie shots of music videos that are still open after the callback should have come. Ordinary kie jobs are not read. */
export async function sweepMusicVideoKie({ cfg, r2cfg, apiKey, now = new Date(), read = fetchTask, complete = completeJob, rows = sweepRows }) {
    if (!apiKey || !cfg?.supabaseUrl || !cfg.serviceRoleKey || !isConfigured(r2cfg)) return { skipped: 'not_configured' };
    const before = new Date(now.getTime() - CALLBACK_MINUTES * 60_000).toISOString();
    let jobs;
    try {
        jobs = await rows({ columns: 'id,user_id,credits,state,provider_job_id,created_at,model_id,music_video_shots!inner(job_id)',
            filter: `provider=eq.kie&provider_job_id=not.is.null&state=in.(SUBMITTED,SUCCEEDED,FAILED)&model_id=in.(${[...KIE_SHOTS.keys()].join(',')})&created_at=lt.${encodeURIComponent(before)}`,
            now, cfg, batch: BATCH });
    } catch (error) {
        if (NOT_MIGRATED.has(error?.body?.code)) return { skipped: 'migration_missing' };
        throw error;
    }
    const out = { checked: 0, applied: 0, pending: 0, errors: 0 };
    const deadline = performance.now() + 180_000;
    for (let start = 0; start < jobs.length && performance.now() < deadline; start += 5) {
        const batch = jobs.slice(start, start + 5);
        const reads = await Promise.allSettled(batch.map((job) => (job.state === 'FAILED'
            ? { ok: true, state: 'fail', errorCode: 'provider_error' }
            : read(KIE_SHOTS.get(job.model_id).endpoint, job.provider_job_id, { apiKey }))));
        // One copy at a time: copies held in memory together can exceed the Worker's limit.
        for (const [index, { music_video_shots: _, ...job }] of batch.entries()) {
            if (performance.now() >= deadline) break;
            out.checked += 1;
            const answer = reads[index].value;
            if (!answer?.ok) { out.errors += 1; continue; }
            const late = job.state === 'SUBMITTED' && now.getTime() - new Date(job.created_at).getTime() > TIMEOUT_MINUTES * 60_000;
            if (answer.state === 'pending' && !late) { out.pending += 1; continue; }
            const outcome = answer.state === 'pending' ? { state: 'fail', errorCode: 'provider_timeout' } : answer;
            try {
                const settled = await complete({ source: 'kie', job, providerJobId: job.provider_job_id, outcome, ext: '.mp4', cfg, r2cfg,
                    copyOptions: { maxBytes: 60 * 1024 * 1024, expectMp4: true } });
                if (settled.status === 200 && !settled.body?.warn) out.applied += 1; else out.errors += 1;
            } catch {
                out.errors += 1;
                console.error('[music-video-kie] shot completion failed');
            }
        }
    }
    return out;
}
