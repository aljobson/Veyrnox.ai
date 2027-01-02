import { seedance25Offer } from './seedance25Billing.js';
/** Authenticated Crun polling from the every-minute Worker cron and check-on-read (ADR-0256 phase 5, ADR-0382). Crun signs no
 * callback; ours (ADR-0382 amendment 1) only runs this same code sooner, so this sweep stays the backstop. Outputs are kept
 * 14 days at a third-party temp host; completeJob copies them into R2 and uses the existing idempotent
 * success and refund RPCs. A transient read or copy failure is retried next tick, never by submitting
 * another paid generation. Off unless CRUN_ENABLED is "true" (worker.js).
 */
import { sweepRows } from './sweepRows.js';
import { catalogSelect } from './catalogReadCache.js';
import { fetchTask, parseEndpoint, endpointKind } from '../packages/adapters/crun.js';
import { completeJob, extFromUrl } from './providerCompletion.js';
import { isConfigured } from '../packages/adapters/r2.js';
import { isPrivateModelId } from './privateModelIds.js';
import { paceCrunTaskInfo } from './crunPollPacer.js';

export const BATCH = 50;
// The first probe took 56 s. Allow far longer before refunding; the database sweep remains the backstop.
export const TIMEOUT_MINUTES = 45;

export async function sweepCrun({ cfg, r2cfg, apiKey, now = new Date(), read = fetchTask, complete = completeJob, onlyJobId = null, pace = paceCrunTaskInfo }) {
    // Check-on-read (lib/refreshPolledJob.js): settle one job now instead of waiting for the minute tick.
    const only = typeof onlyJobId === 'string' && /^[0-9a-f-]{36}$/i.test(onlyJobId) ? `&id=eq.${onlyJobId}` : '';
    if (!apiKey || !cfg?.supabaseUrl || !cfg.serviceRoleKey || !isConfigured(r2cfg)) return { skipped: 'not_configured' };
    // A job's provider is the supplier that holds it, which after a failover differs from the catalog row's
    // provider. The models Crun may hold are therefore read from the routes, and only routes whose endpoint
    // this adapter owns count.
    const routes = await catalogSelect(only, 'model_routes', { columns: 'model_id,endpoint', filter: 'supplier=eq.crun&order=id.asc&limit=1000' }, cfg);
    const ids = [...new Set((Array.isArray(routes) ? routes : [])
        // Full-song Suno routes are settled by the music path (phase B). Generic sound-effects audio remains here.
        .filter((r) => typeof r.model_id === 'string' && /^[a-z0-9.-]{1,64}$/.test(r.model_id) && parseEndpoint(r.endpoint)
            && r.endpoint !== 'crun:suno/music-generate')
        .map((r) => r.model_id))];
    if (!ids.length) return { skipped: 'no_routes' };
    // File type and copy rules follow the route: images and speech must not be forced through MP4 validation.
    const kinds = new Map();
    for (const r of Array.isArray(routes) ? routes : []) if (parseEndpoint(r.endpoint)) kinds.set(r.model_id, endpointKind(r.endpoint));
    const rows = await sweepRows({ columns: 'id,user_id,credits,state,provider_job_id,created_at,model_id',
        filter: `provider=eq.crun&provider_job_id=not.is.null&state=in.(SUBMITTED,SUCCEEDED,FAILED)&model_id=in.(${ids.join(',')})${only}`, only, now, cfg, batch: BATCH });
    const out = { checked: 0, applied: 0, pending: 0, errors: 0 };
    const jobs = Array.isArray(rows) ? rows.slice(0, BATCH) : [];
    const deadline = performance.now() + 180_000;
    for (let start = 0; start < jobs.length && performance.now() < deadline; start += 5) {
        const batch = jobs.slice(start, start + 5);
        const reads = await Promise.allSettled(batch.map(async (job) => {
            if (job.state === 'FAILED') return { ok: true, state: 'fail', errorCode: 'provider_error' };
            const paced = await pace({ cfg, purpose: 'generic.taskinfo' });
            if (paced === false) return { ok: false, pacedOut: true };
            return read(job.provider_job_id, { apiKey, kind: kinds.get(job.model_id) });
        }));
        // One copy at a time: concurrent buffered R2 copies can exceed the Worker's memory limit.
        for (let i = 0; i < batch.length && performance.now() < deadline; i += 1) {
            const job = batch[i];
            out.checked += 1;
            try {
                const result = reads[i];
                if (result.status === 'rejected' || !result.value.ok) { out.errors += 1; continue; }
                let outcome = result.value;
                const age = (now.getTime() - new Date(job.created_at).getTime()) / 60_000;
                if (outcome.state === 'pending' && job.state === 'SUBMITTED' && age > TIMEOUT_MINUTES) {
                    outcome = { state: 'fail', errorCode: 'provider_timeout' };
                }
                if (outcome.state === 'pending') { out.pending += 1; continue; }
                // A swap job's request carried signed media: only a plain code from Crun is kept (ADR-0351 amendment 21).
                if (outcome.state === 'fail' && (isPrivateModelId(job.model_id) || seedance25Offer(job.model_id)) && !/^[A-Za-z0-9_.-]{1,40}$/.test(String(outcome.errorCode))) {
                    outcome = { ...outcome, errorCode: 'provider_failed' };
                }
                const isImage = kinds.get(job.model_id) === 'image';
                const audioKind = kinds.get(job.model_id);
                const isAudio = audioKind === 'speech' || audioKind === 'audio';
                const r = await complete({ source: 'crun', job, providerJobId: job.provider_job_id,
                    outcome, ext: isAudio ? extFromUrl(outcome.outputUrl, audioKind === 'speech' ? '.wav' : '.mp3') : isImage ? extFromUrl(outcome.outputUrl, '.png') : '.mp4', cfg, r2cfg,
                    copyOptions: audioKind === 'audio' ? { provider: 'crunAudio', maxBytes: 60 * 1024 * 1024, expectAudio: true }
                        : audioKind === 'speech' ? { maxBytes: 60 * 1024 * 1024, expectAudio: true }
                        : isImage ? { maxBytes: 20 * 1024 * 1024 }
                        : { maxBytes: 60 * 1024 * 1024, expectMp4: true,
                            provider: job.model_id === 'muse-video-2' ? 'crunMuse' : 'crun' } });
                if (r.status === 200 && !r.body?.warn) out.applied += 1; else out.errors += 1;
            } catch {
                out.errors += 1;
                console.error('[crun-sweep] job completion failed');
            }
        }
    }
    return out;
}
