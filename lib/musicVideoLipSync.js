import { submitJob } from '../packages/adapters/fal.js';
import { rpc as realRpc } from '../packages/db/supabase-client.js';
import { presignGetUrl } from '../packages/adapters/r2.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const missing = (error) => ['PGRST202', '42883'].includes(error?.body?.code || error?.code);

/**
 * Music Video owns this pass. It is intentionally not a client-selectable tool:
 * the prepaid final job is claimed only after the private assembly is stored.
 */
export async function runMusicVideoLipSync(env, deps = {}) {
    const cfg = { supabaseUrl: env.SUPABASE_URL, serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY };
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey) return { skipped: 'not_configured' };
    const rpc = (name, args) => deps.rpc ? deps.rpc(name, args) : realRpc(name, args, cfg);
    try {
        const settled = await rpc('music_video_settle_lip_sync', { p_limit: 25 });
        if (missing(settled)) return { skipped: 'migration_missing' };
        if (!env.FAL_KEY || !env.PUBLIC_HOST || !env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID
            || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET) return { settled, started: 0 };
        const claim = await rpc('claim_music_video_lip_sync', {});
        if (missing(claim)) return { skipped: 'migration_missing' };
        if (!claim) return { settled, started: 0 };
        if (!UUID_RE.test(claim.job_id) || !UUID_RE.test(claim.attempt_token)
            || claim.endpoint !== 'fal-ai/latentsync' || typeof claim.r2_key !== 'string') {
            await rpc('record_music_video_lip_sync', {
                p_job_id: claim.job_id, p_attempt_token: claim.attempt_token,
                p_outcome: 'REJECTED', p_provider_job_id: null, p_failure_code: 'dispatch_payload_invalid',
            });
            return { settled, started: 0, failed: 1 };
        }
        const r2cfg = {
            accountId: env.R2_ACCOUNT_ID, accessKeyId: env.R2_ACCESS_KEY_ID,
            secretAccessKey: env.R2_SECRET_ACCESS_KEY, bucket: env.R2_BUCKET,
            jurisdiction: env.R2_JURISDICTION || undefined,
        };
        let url;
        try { url = (await (deps.signGet || ((key, config) => presignGetUrl(key, 900, config)))(claim.r2_key, r2cfg)).url; }
        catch {
            await rpc('record_music_video_lip_sync', {
                p_job_id: claim.job_id, p_attempt_token: claim.attempt_token,
                p_outcome: 'DEFERRED', p_provider_job_id: null, p_failure_code: 'source_signing_unavailable',
            });
            return { settled, started: 0 };
        }
        let answer;
        try {
            answer = await (deps.submit || submitJob)({
                job_id: claim.job_id, provider_endpoint: claim.endpoint,
                // The assembly already contains the exact selected song segment. Supplying the
                // same owned MP4 for both slots keeps the audio clock identical to the video clock.
                inputs: { video_url: url, audio_url: url },
            }, {
                falKey: env.FAL_KEY,
                webhookBaseUrl: new URL('/api/webhook/fal', env.PUBLIC_HOST).toString(),
                sanitisedSubmission: true,
            });
        } catch { answer = { ok: false, outcome: 'unknown' }; }
        const outcome = answer?.ok ? 'ACCEPTED' : answer?.outcome === 'rejected' ? 'REJECTED' : 'UNKNOWN';
        const recorded = await rpc('record_music_video_lip_sync', {
            p_job_id: claim.job_id, p_attempt_token: claim.attempt_token, p_outcome: outcome,
            p_provider_job_id: outcome === 'ACCEPTED' ? answer.providerJobId : null,
            p_failure_code: outcome === 'REJECTED' ? 'provider_submit_failed'
                : outcome === 'UNKNOWN' ? 'provider_outcome_unknown' : null,
        });
        if (!recorded?.ok) return { settled, started: 1, failed: 1 };
        return { settled, started: 1, failed: outcome === 'ACCEPTED' ? 0 : 1 };
    } catch (error) {
        if (missing(error)) return { skipped: 'migration_missing' };
        throw error;
    }
}
