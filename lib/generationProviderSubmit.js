import { NextResponse } from 'next/server';
import { providerFor } from '../packages/provider-sdk/registry.js';
import { capabilityFor } from './modelCapabilities.js';
import { publicErrorCode } from './jobState.js';
import { recordFirstAttempt } from './supplierRoutesDispatch.js';
import { submitWithFailover } from './supplierRoutesFailover.js';
import { refundRejectedSubmit, unknownSubmitResponse, recordSubmittedJob } from './submitRejection.js';
import { classifySubmitFailure } from './submitFailureClass.js';
import { refusedSubmitEvidence } from './unknownSubmitEvidence.js';
import { pinsCrunNegative } from './crunVideoTwins.js';

export async function finishGenerationSubmit({ templateSwap = false, submitOptions, jobId, userId, credits, modelRow, ownRoute, offerRoutes, rawKeys, rawAssets, record, modelInputs, storedInputs, publicHost, sources, provider, providerKey, balanceAfter, debit }, cfg) {
    // These paid providers are always guarded: an ambiguous response may
    // already have spent supplier credits, so it must never trigger an
    // automatic refund. fal's durable outbox normally owns this boundary;
    // this also protects the legacy path while rollout flags change.
    // 4. Submit to the provider. With SUPPLIER_ROUTES_ENABLED and a second proven route, a supplier's
    //    provable refusal (auth, payment, capacity) may be routed to the next route (ADR-0256 phase 2);
    //    an ambiguous answer never is. Otherwise this is one submit, exactly as before.
    const submitStartedAt = Date.now();
    const submitted = await submitWithFailover({
        jobId, modelRow, ownRoute, routes: offerRoutes,
        // A backup may use another size or cost more. Never downgrade a selected CRUN tier on failover,
        // and never move a Crun Wan negative prompt to a route that could drop it.
        canHop: !rawKeys.length && !rawAssets.length && !record.edit
            && !(modelRow.provider === 'crun' && modelInputs.audio_enabled === false)
            && !(modelRow.provider === 'crun' && record.tiers && modelInputs.resolution && modelInputs.resolution !== record.tiers.base)
            // A fixed-length backup would silently replace this duration with its default.
            && !(modelRow.provider === 'crun' && modelInputs.duration_seconds !== undefined
                && modelInputs.duration_seconds !== 5 && ['veo-3.1-lite-kie', 'hailuo-02-kie'].includes(modelRow.id))
            && !['prompt_optimizer', 'translate_prompt', 'shot_type', 'prompt_extend'].some(key => modelInputs[key] !== undefined)
            && !pinsCrunNegative(record, modelInputs),
        inputs: modelInputs, jobInputs: record.edit ? storedInputs : modelInputs, publicHost, sources,
        first: { provider, record, key: providerKey }, submitOptions,
        deps: { providerFor, capabilityFor },
    }, cfg);
    const submitResult = submitted.result;
    const elapsedMs = Date.now() - submitStartedAt;
    // The supplier that actually holds the job: route 1 unless a failover moved it.
    const servedBy = submitted.supplier;
    const guardedSubmit = ['fal', 'kie', 'grsai', 'openrouter', 'crun', 'higgsfield'].includes(servedBy);

    if (!submitResult.ok) {
        if (guardedSubmit && submitResult.outcome === 'unknown') return unknownSubmitResponse(jobId, cfg, { result: submitResult, elapsedMs });
        if (guardedSubmit && submitResult.outcome === 'not_sent') {
            // Nothing reached the supplier (local limiter or circuit hold), so the credits go straight back and the
            // client may retry as a new request: no DEBITED job is left waiting for the sweep.
            await refundRejectedSubmit({ jobId, userId, credits, errorCode: 'provider_busy' }, cfg);
            return Response.json({ error: 'provider_busy', job_id: jobId, retryable: true }, {
                status: 503,
                headers: { 'Cache-Control': 'no-store', 'Retry-After': String(submitResult.retryAfterSeconds || 1) },
            });
        }
        // Record why on the job, then refund — the provider wouldn't take the
        // job so we owe the credits back. An untyped refusal (fal and kie
        // return log strings) may be classified by Jev (ADR-0066); null keeps
        // the generic code, and the refund is the same either way.
        const errorCode = submitResult.errorCode || await classifySubmitFailure(submitResult.error, process.env);
        await refundRejectedSubmit({ jobId, userId, credits, errorCode }, cfg);
        console.error('[generations] provider submit failed:', servedBy, jobId, JSON.stringify(refusedSubmitEvidence(submitResult, errorCode)));
        const handle = templateSwap ? { job_id: jobId } : {};
        // A topic the script writer refused is the user's to change, not an outage.
        if (String(submitResult.errorCode).startsWith('script_refused')) return NextResponse.json({ error: publicErrorCode(submitResult.errorCode), ...handle }, { status: 422 });
        // So is a prompt the provider refused, or an input it would not take.
        if (errorCode === 'provider_moderation' || errorCode === 'provider_input_rejected') {
            return NextResponse.json({ error: errorCode, ...handle }, { status: 422 });
        }
        // Upstream vendor payloads stay out of the reply and out of the log.
        return NextResponse.json({ error: 'provider_submit_failed', ...handle }, { status: 502 });
    }

    // 5. Move state to SUBMITTED and record provider job id.
    const recorded = await recordSubmittedJob({ jobId, provider: servedBy, providerJobId: submitResult.providerJobId }, cfg);
    if (guardedSubmit && !recorded) return unknownSubmitResponse(jobId, cfg, { result: { errorCode: 'submission_not_recorded' }, elapsedMs });
    if (recorded) await recordFirstAttempt({ jobId, route: submitted.route, attemptNo: submitted.attemptNo, providerJobId: submitResult.providerJobId }, cfg);

    return NextResponse.json({
        job_id: jobId,
        state: 'SUBMITTED',
        balance_after: balanceAfter,
        ...(debit.free ? { free_allowance: true } : {}),
    });
}
