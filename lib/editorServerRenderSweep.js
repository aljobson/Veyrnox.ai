import { finalizeUploadedRender, TIMEOUT_MS } from './editorServerRender.js';
import { errorReason } from './logReasons.js';

const LOG = '[editor-render-sweep]';
const RUNNER_CODE = /^runner_[a-z0-9_]{1,40}$/;

/**
 * Settle or refund renders whose callback was lost. A job this run could not move on is counted in `errors`, which
 * observeRecovery reports as unhealthy, and stays durable for the next run.
 * An unreachable runner is logged but not counted: TIMEOUT_MS still refunds those jobs, so an outage is not an alarm.
 */
export async function sweepEditorServerRender({ deps, enabled = false, now = Date.now() }) {
    if (!enabled) return { checked: 0, refunded: 0 };
    const jobs = (await deps.jobs()).filter(j => j.provider === 'concat-render');
    let refunded = 0;
    const failed = new Set();
    const jobFailed = (job, reason) => {
        if (failed.has(job.id)) return;
        failed.add(job.id);
        console.error(LOG, 'job failed:', job.id, reason);
    };
    const submitted = jobs.filter(j => j.state === 'SUBMITTED').map(j => j.id);
    let states, unreachable;
    // Only a SUBMITTED job needs the runner's answer. Asking starts a stopped Machine and resets its idle clock (ADR-0261).
    if (submitted.length) {
        try {
            states = await deps.runner.states(submitted);
            if (!states?.ok) unreachable = RUNNER_CODE.test(String(states?.error)) ? states.error : 'unspecified';
        } catch (error) { unreachable = errorReason(error); }
    }
    if (unreachable) console.error(LOG, 'runner states unavailable:', unreachable);
    for (const job of jobs) {
        try {
            if (job.state === 'REFUNDED') { await deps.rpc('cleanup_server_render', { p_job_id: job.id }); continue; }
            // Re-inspect first: the callback may have died after upload/inspection.
            if (job.state === 'SUBMITTED' && job.inputs.upload_size) {
                const result = await finalizeUploadedRender(job, deps);
                if (result.ok) { await deps.rpc('cleanup_server_render', { p_job_id: job.id }); continue; }
                // Storage outage is not proof of a lost object. No timeout covers this job, so count it.
                if (!result.missing) { jobFailed(job, 'output_unsettled'); continue; }
            }
            const age = now - Date.parse(job.editor_render_started_at || job.created_at);
            // Persist observations across Workers. Callbacks reset the unknown
            // sequence; the RPC arbitrates loss/refund with those callbacks.
            const observation = job.state === 'SUBMITTED' ? await deps.rpc('observe_server_render', {
                p_job_id: job.id, p_state: states?.ok ? states.data?.runs?.[job.id] || null : null,
                p_observed_at: new Date(now).toISOString(),
            }) : null;
            const lost = observation?.lost === true;
            if (job.state !== 'FAILED' && !lost && age <= TIMEOUT_MS) continue;
            const result = await deps.rpc('fail_server_render', { p_job_id: job.id, p_error: lost ? 'run_lost' : 'render_timeout' });
            if (result?.ok && result.state === 'REFUNDED') refunded++;
            else if (!result?.ok) jobFailed(job, 'refund_refused');
            await deps.runner.cancel(job.id).catch(() => {});
            await deps.rpc('cleanup_server_render', { p_job_id: job.id });
        } catch (error) { jobFailed(job, errorReason(error)); }
    }
    return { checked: jobs.length, refunded, errors: failed.size };
}
