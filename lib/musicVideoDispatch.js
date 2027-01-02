import { rpc as realRpc } from '../packages/db/supabase-client.js';
import { buildRequest, submitTask } from '../packages/adapters/crun.js';
import { kieCallbackUrl, kieInputs, submitKieShot } from './musicVideoKie.js';
import { submitCrunAtBoundary } from './crunSubmitBoundary.js';
import { crunCallbackUrl } from './crunCallback.js';
import { dispatchEvidence } from './unknownSubmitEvidence.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const missing = (error) => error?.body?.code === 'PGRST202' || error?.code === 'PGRST202';
const validClaim = (claim) => UUID_RE.test(claim?.job_id) && UUID_RE.test(claim?.attempt_token);
const report = (event) => console.error(JSON.stringify({ event: `music_video.${event}` }));

// The Crun shot models an order may have been sold with (app/veyrnox/_lib/music/video/model.mjs). Keep an endpoint here while
// orders that use it can still be queued, also when the model is no longer offered.
const SHOT_MODELS = new Map([
    ['crun:google/veo3-1-lite-t2v', 'google/veo3-1-lite-t2v'],
    ['crun:google/veo3-1-fast-t2v', 'google/veo3-1-fast-t2v'],
    ['crun:kling/v2-6', 'kling/v2-6'],
    ['crun:bytedance/seedance2-0-fast-t2v', 'bytedance/seedance2-0-fast-t2v'],
    ['crun:sandai/magi-2-t2v', 'sandai/magi-2-t2v'],
    ['crun:google/veo3-1-t2v', 'google/veo3-1-t2v'],
    ['crun:minimax/hailuo-02', 'minimax/hailuo-02'], // 0727; landscape only, so its body names no shape
    ['crun:wan/2-5-preview-t2v', 'wan/2-5-preview-t2v'], // 0727
]);
// Shot models whose body carries no aspect_ratio: the order was sold 16:9 and the supplier makes one shape.
const NO_SHAPE = new Set(['minimax/hailuo-02']);

// The two shapes a music video is sold in. Some suppliers make more; none of them can have been bought here.
const SHAPES = ['9:16', '16:9'];

function frozenInputs(claim) {
    const payload = claim?.payload;
    if (!validClaim(claim)
        || !SHOT_MODELS.has(claim.endpoint) || payload?.model !== SHOT_MODELS.get(claim.endpoint)
        || !payload.input || typeof payload.input !== 'object' || Array.isArray(payload.input)) return null;
    // The adapter takes the prompt and the shape and pins the rest (length, size, sound, tier) for each model. Building the
    // request again must give exactly the admitted payload: refuse any drift, or a missing field, before any paid call.
    const { prompt, aspect_ratio } = payload.input;
    const shapeless = NO_SHAPE.has(payload.model);
    if (shapeless ? aspect_ratio !== undefined : !SHAPES.includes(aspect_ratio)) return null;
    const inputs = shapeless ? { prompt } : { prompt, aspect_ratio };
    const built = buildRequest({ model: payload.model }, inputs);
    if (!built.ok || Object.keys(payload).length !== 2
        || Object.keys(payload.input).length !== Object.keys(built.body.input).length
        || Object.entries(built.body.input).some(([key, value]) => payload.input[key] !== value)) return null;
    return inputs;
}

/**
 * Recovery never depends on the supplier switch. A claim permits exactly one supplier call. Each supplier has its own claim, so
 * one that is off, held or slow never stops the other, and a claim for the wrong supplier is refused before it is sent.
 */
export async function runMusicVideoDispatch(env, {
    rpc = realRpc, submit = submitTask, boundary = submitCrunAtBoundary, kie = submitKieShot, now = Date.now,
} = {}) {
    const cfg = { supabaseUrl: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY };
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return { skipped: 'not_configured' };
    const deadline = now() + 45_000;
    let failed = 0, absent = false, held = false;
    const recover = async () => {
        try {
            const result = await rpc('recover_music_video_dispatch', { p_limit: 25 }, cfg);
            if (missing(result)) { absent = true; return false; }
            if (result?.ok === true) return true;
            report('dispatch_recovery_partial');
        } catch (error) {
            if (missing(error)) { absent = true; return false; }
            report('dispatch_recovery_failed');
        }
        failed += 1;
        return false;
    };
    await recover();
    try {
        const result = await rpc('purge_music_video_quotes', { p_limit: 100 }, cfg);
        if (missing(result)) absent = true;
        else if (result?.ok !== true) { failed += 1; report('quote_purge_failed'); }
    } catch (error) {
        if (missing(error)) absent = true;
        else { failed += 1; report('quote_purge_failed'); }
    }
    if (absent) return { skipped: 'migration_missing' };
    const drain = async ({ claimName, inputsOf, send, optional = false }) => {
        let submitted = 0;
        while (submitted < 20 && now() < deadline - 5_000) {
            let claim;
            try { claim = await rpc(claimName, {}, cfg); }
            catch (error) { if (!missing(error)) throw error; claim = error; }
            // The kie claim comes with a later migration than the rest: without it there is no kie shot to send.
            if (missing(claim)) { if (!optional) absent = true; break; }
            if (claim?.held === true) held = true;
            if (!claim || claim.held === true) break;
            const inputs = inputsOf(claim);
            if (!validClaim(claim)) {
                failed += 1; report('dispatch_claim_invalid'); break;
            }
            let answer, elapsedMs;
            if (!inputs) answer = { outcome: 'rejected', errorCode: 'dispatch_payload_invalid' };
            else {
                submitted += 1;
                const submitStartedAt = Date.now();
                try {
                    answer = await send({ job_id: claim.job_id, provider_endpoint: claim.endpoint, inputs }, claim);
                } catch { answer = { outcome: 'unknown', errorCode: 'provider_outcome_unknown' }; }
                elapsedMs = Date.now() - submitStartedAt;
            }
            // A route refusal ends this order with its refund: READY would send the same shot again.
            const outcome = answer?.ok ? 'ACCEPTED'
                : answer?.outcome === 'not_sent' || answer?.scope === 'deferred' ? 'DEFERRED'
                    : ['account', 'model', 'circuit'].includes(answer?.scope) ? 'READY'
                        : answer?.outcome === 'rejected' ? 'REJECTED' : 'UNKNOWN';
            if (outcome === 'READY' || outcome === 'DEFERRED') held = true;
            const failureCode = /^[a-z0-9_]{1,64}$/.test(answer?.errorCode || '') ? answer.errorCode
                : outcome === 'UNKNOWN' ? 'provider_outcome_unknown' : 'provider_submit_failed';
            const args = {
                p_job_id: claim.job_id, p_attempt_token: claim.attempt_token, p_outcome: outcome,
                p_provider_job_id: outcome === 'ACCEPTED' ? answer.providerJobId : null,
                p_failure_code: outcome === 'ACCEPTED' ? null : failureCode,
                p_retry_after_seconds: outcome === 'DEFERRED'
                    ? Math.max(1, Math.min(600, Math.ceil(Number(answer?.retryAfterSeconds) || 30))) : null,
            };
            let recorded = false;
            for (let attempt = 0; attempt < 2 && !recorded; attempt += 1) {
                try {
                    const result = await rpc('record_music_video_dispatch', args, cfg);
                    if (missing(result)) { absent = true; break; }
                    recorded = result?.ok === true;
                } catch (error) { if (missing(error)) { absent = true; break; } }
            }
            if (absent) break;
            if (!recorded || outcome === 'UNKNOWN') {
                failed += 1;
                console.error(JSON.stringify({ event: 'music_video.dispatch_evidence_alert', job_id: claim.job_id,
                    attempt_token: claim.attempt_token, outcome, ...dispatchEvidence(answer, outcome, elapsedMs),
                    ...(outcome === 'ACCEPTED' ? { provider_job_id: answer.providerJobId } : {}) }));
            }
            await recover();
            if (absent) break;
            if (!recorded || outcome === 'READY' || answer?.scope === 'route' || !inputs) break;
        }
        return submitted;
    };
    const callbackUrl = kieCallbackUrl(env);
    const lanes = [
        ...(env.CRUN_ENABLED === 'true' && env.CRUN_API_KEY ? [{
            claimName: 'claim_music_video_dispatch', inputsOf: frozenInputs,
            send: async (job, claim) => boundary(job, {
                apiKey: env.CRUN_API_KEY, cfg, reservationKey: `mv:${claim.attempt_token}`,
                purpose: 'generic.create', callbackUrl: await crunCallbackUrl(job.job_id, env), rpc, submit,
            }),
        }] : []),
        ...(callbackUrl ? [{
            claimName: 'claim_music_video_kie_dispatch', inputsOf: (claim) => validClaim(claim) && kieInputs(claim), optional: true,
            send: (job) => kie(job, { apiKey: env.KIE_API_KEY, callbackUrl }),
        }] : []),
    ];
    const drained = await Promise.allSettled(lanes.map(drain));
    const broken = drained.find(({ status }) => status === 'rejected');
    if (broken) throw broken.reason;
    if (absent) return { skipped: 'migration_missing' };
    const submitted = drained.reduce((total, { value }) => total + value, 0);
    // `held`: a shot was turned away and waits. Only the next minute may try again (lib/musicVideoSteps.js).
    return { ok: failed === 0, submitted, failed, ...(held ? { held: true } : {}) };
}
