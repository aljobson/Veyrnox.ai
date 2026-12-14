import { speechAnalysisWebhook } from './speechAnalysisWebhook.js';
/**
 * POST /api/webhook/fal — fal.ai completion callback.
 *
 * Sequence:
 *   1. Read raw body bytes (for signature verification — do NOT let
 *      Next parse first, HMAC/Ed25519 both need exact bytes).
 *   2. Verify Ed25519 signature via `packages/adapters/fal.js` against
 *      fal's JWKS. §5.4 invariant: fal uses Ed25519 (NOT HMAC).
 *   3. Look up job by (provider='fal', provider_job_id=request_id).
 *   4. Dedup via `webhook_events(source='fal', external_id=request_id)`.
 *   5. Success → job_succeeded RPC. Fail → job_failed RPC + ledger_refund.
 *   6. Mark webhook_events row processed.
 *
 * Never trust the body until step 2 succeeds. All log output is
 * server-only; the response body is always generic.
 */

import { isDemucsModel, demucsOutputs } from './audioStems.mjs';
import { verifyWebhookSignature } from '../packages/adapters/fal.js';
import { rpc, envConfig } from '../packages/db/supabase-client.js';
import { isConfigured as r2IsConfigured, envConfig as r2EnvConfig } from '../packages/adapters/r2.js';
import { copyUrlToR2 } from '../packages/adapters/r2Copy.js';
import { fetchWithTimeout } from './fetchWithTimeout.js';
import { findStep, runtimeDeps, runtimeKeys } from './autoShortRuntime.js';
import { falOutcome, handleStepCallback } from './autoShortWebhook.js';
import { markAttemptOutcome } from './supplierRoutesDispatch.js';
import { falFailureCode } from './falFailureCode.js';
import { limitRequestBody } from './requestBodyLimit.js';
import { errorReason, resultReason } from './logReasons.js';

const SOURCE = 'fal';

function publishDispatchWakeup(jobId) {
    void import('./falDispatchWakeup.js')
        .then(({ publishFalDispatchWakeup }) => publishFalDispatchWakeup(jobId))
        .catch(() => console.error('[fal-webhook] track-add dispatch wakeup unavailable:', jobId));
}

// Dependencies are fixed by the public route; only isolated operator exercises inject them.
export function createFalWebhookHandler({
    rpcCall = rpc, fetchCall = fetchWithTimeout, copyAsset = copyUrlToR2,
    verify = verifyWebhookSignature, config = envConfig, storageConfig = r2EnvConfig,
    expectedTenant = () => process.env.FAL_WEBHOOK_USER_ID,
    dispatchWakeup = publishDispatchWakeup,
    // The correlation HMAC reuses FAL_KEY (domain-separated by its label): the Worker is at the text-binding cap, so no new secret.
    speechSecret = () => process.env.FAL_KEY,
} = {}) {
    function serviceHeaders(cfg) {
        return { apikey: cfg.serviceRoleKey, Authorization: `Bearer ${cfg.serviceRoleKey}` };
    }

    // Our job for this fal request id, if it is in one of `states` (any state
    // when omitted). Used on redelivery: the state RPCs are one-shot
    // (SUBMITTED→SUCCEEDED/FAILED), so a retried webhook needs the job facts from
    // the row itself. `strict` throws on a read failure instead of returning null.
    async function findOurJob(cfg, requestId, states, { strict = false } = {}) {
        const url = new URL('/rest/v1/jobs', cfg.supabaseUrl);
        url.searchParams.set('select', 'id,user_id,credits,state,model_id,inputs');
        url.searchParams.set('provider', `eq.${SOURCE}`);
        url.searchParams.set('provider_job_id', `eq.${requestId}`);
        if (states) url.searchParams.set('state', `in.(${states.join(',')})`);
        url.searchParams.set('limit', '1');
        const res = await fetchCall(url, { headers: serviceHeaders(cfg) });
        if (!res.ok) {
            if (strict) throw new Error(`jobs read ${res.status}`);
            return null;
        }
        const rows = await res.json().catch(() => []);
        return Array.isArray(rows) && rows[0] ? rows[0] : null;
    }

    // Was an earlier delivery of this request id fully processed? A row with
    // processed_at IS NULL is a delivery we 500'd on part-way (refund or R2
    // copy failed); fal retries non-2xx, and that retry must run again.
    async function alreadyProcessed(cfg, requestId) {
        const url = new URL('/rest/v1/webhook_events', cfg.supabaseUrl);
        url.searchParams.set('select', 'processed_at');
        url.searchParams.set('source', `eq.${SOURCE}`);
        url.searchParams.set('external_id', `eq.${requestId}`);
        url.searchParams.set('limit', '1');
        const res = await fetchCall(url, { headers: serviceHeaders(cfg) });
        // Can't tell: throw so the route answers 500 and fal retries. Every
        // step after dedup is idempotent, so a replay is safe; a swallowed
        // retry is a lost delivery.
        if (!res.ok) throw new Error(`webhook_events read ${res.status}`);
        const rows = await res.json().catch(() => []);
        return !(Array.isArray(rows) && rows[0] && rows[0].processed_at === null);
    }

    async function markProcessed(cfg, requestId) {
        await fetchCall(new URL(
            `/rest/v1/webhook_events?source=eq.${encodeURIComponent(SOURCE)}&external_id=eq.${encodeURIComponent(requestId)}`,
            cfg.supabaseUrl,
        ), {
            method: 'PATCH',
            headers: { ...serviceHeaders(cfg), 'Content-Type': 'application/json' },
            body: JSON.stringify({ processed_at: new Date().toISOString() }),
        }).catch((err) => console.error('[fal-webhook] processed patch failed:', requestId, errorReason(err)));
    }

    // copyUrlToR2 failures fal cannot fix by redelivering: refused host, over
    // the size cap, or a source the CDN no longer serves. Answer 200 for these
    // and let sweep_stuck_jobs (0023) refund; only transient faults get a 500.
    // A 3xx is refused rather than followed (see copyUrlToR2), and redelivery
    // would get the same redirect, so it is final like a 4xx.
    const NON_RETRYABLE_COPY = /^(source url invalid|source host not allowed|source too large|source not zip|source [34]\d\d)$/;

    /** Deterministic per-delivery key so a retry overwrites instead of orphaning. */
    async function assetKey(requestId, outputUrl, ext) {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(outputUrl));
        const hex = Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
        return `fal/${requestId}/${hex}${ext}`;
    }

    async function POST(req) {
        const cfg = config();
        // FAL_WEBHOOK_USER_ID is our own fal user id. Without it we cannot tell
        // our callbacks from any other fal tenant's, so fail closed.
        const expectedUserId = expectedTenant();
        // R2 is checked here, before anything is consumed. A success delivery
        // cannot be completed without it, and every step below mutates state:
        // the dedup row marks the delivery used and job_succeeded moves the job
        // out of SUBMITTED. Discovering the missing secret after that leaves a
        // SUCCEEDED job with no asset, which the sweep refunds — throwing away
        // a generation fal actually performed and we actually paid for.
        // Refusing up front keeps the delivery replayable, so the retry after
        // an operator fixes the config still lands the asset.
        if (!cfg.supabaseUrl || !cfg.serviceRoleKey || !expectedUserId || !r2IsConfigured(storageConfig())) {
            return Response.json({ error: 'not_configured' }, { status: 503 });
        }

        const limited = await limitRequestBody(req);
        if (limited.response) return limited.response;
        req = limited.request;

        // Fal splits its signature across four headers, per
        // fal.ai/docs/model-endpoints/webhooks — signature is hex, message is
        // request_id + \n + user_id + \n + timestamp + \n + sha256(body).hex.
        const sigHeaders = {
            signature: req.headers.get('x-fal-webhook-signature'),
            timestamp: req.headers.get('x-fal-webhook-timestamp'),
            requestId: req.headers.get('x-fal-webhook-request-id'),
            userId: req.headers.get('x-fal-webhook-user-id'),
        };
        const rawBuf = await req.arrayBuffer();
        const raw = new Uint8Array(rawBuf);

        let verified;
        try {
            verified = await verify(raw, sigHeaders, { expectedUserId });
        } catch (err) {
            console.error('[fal-webhook] verify threw:', errorReason(err));
            return Response.json({ error: 'internal' }, { status: 500 });
        }
        if (!verified) return Response.json({ error: 'invalid_signature' }, { status: 401 });

        /** @type {any} */
        let event;
        try {
            event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
        } catch {
            return Response.json({ error: 'invalid_json' }, { status: 400 });
        }
        // The signed header is the authoritative request id; the body must agree.
        const requestId = sigHeaders.requestId;
        const bodyRequestId = event && (event.request_id || event.id);
        if (typeof bodyRequestId !== 'string' || bodyRequestId !== requestId) {
            return Response.json({ error: 'request_id_mismatch' }, { status: 400 });
        }
        const status = event && event.status;

        // Signed for our tenant, so this is our request. No job carries its id
        // yet when the callback beat job_submitted: answer non-2xx before the
        // dedup row so fal delivers again, as the kie and OpenRouter hooks do.
        let known;
        try {
            known = await findOurJob(cfg, requestId, null, { strict: true });
        } catch (err) {
            console.error('[fal-webhook] job lookup failed:', requestId, errorReason(err));
            return Response.json({ error: 'internal' }, { status: 500 });
        }
        const speech = await speechAnalysisWebhook({ req, known, event, requestId, byteSize: raw.byteLength, cfg, rpcCall, fetchCall, secret: speechSecret() });
        if (speech) return speech;
        if (!known) {
            // Not a job: it may be one step of an Auto Short (ADR-0029).
            try {
                const step = await findStep(cfg, SOURCE, requestId);
                if (step) {
                    const keys = runtimeKeys();
                    if (!keys || !process.env.PUBLIC_HOST) return Response.json({ error: 'not_configured' }, { status: 503 });
                    const deps = runtimeDeps({ cfg, r2cfg: storageConfig(), publicHost: process.env.PUBLIC_HOST, ...keys });
                    const r = await handleStepCallback({ source: SOURCE, providerJobId: requestId, step, outcome: falOutcome(step, event), deps, cfg });
                    return Response.json(r.body, { status: r.status });
                }
            } catch (err) {
                console.error('[fal-webhook] auto-short step failed:', requestId, errorReason(err));
                return Response.json({ error: 'internal' }, { status: 500 });
            }
            return Response.json({ error: 'job_not_found' }, { status: 409 });
        }

        // Dedup — insert-only on webhook_events; duplicate = silent success.
        // `on_conflict` must name the (source, external_id) unique constraint:
        // PostgREST's ignore-duplicates resolves on the primary key otherwise,
        // and the PK is an auto UUID, so a redelivery would 409 → 500 forever.
        const dedupRes = await fetchCall(new URL('/rest/v1/webhook_events?on_conflict=source,external_id', cfg.supabaseUrl), {
            method: 'POST',
            headers: {
                apikey: cfg.serviceRoleKey,
                Authorization: `Bearer ${cfg.serviceRoleKey}`,
                'Content-Type': 'application/json',
                Prefer: 'return=representation,resolution=ignore-duplicates',
            },
            body: JSON.stringify({ source: SOURCE, external_id: requestId, payload: event }),
        });
        if (dedupRes.status !== 201 && dedupRes.status !== 200) {
            console.error('[fal-webhook] dedup insert failed:', dedupRes.status);
            return Response.json({ error: 'internal' }, { status: 500 });
        }
        let dedupBody;
        try { dedupBody = await dedupRes.json(); } catch { dedupBody = []; }
        if (Array.isArray(dedupBody) && dedupBody.length === 0) {
            if (await alreadyProcessed(cfg, requestId)) {
                return Response.json({ ok: true, duplicate: true });
            }
            // Unprocessed row: a previous attempt failed after dedup. Fall
            // through and finish the job; every step below is idempotent.
            console.warn('[fal-webhook] reprocessing unfinished delivery', requestId);
        }

        // Route by status. fal's success shape has status='completed' or
        // 'OK'; failure shape has status='failed' or a non-null error.
        // Failure wins: a payload carrying `error` is never a success even if
        // its status field says otherwise — money path, fail toward refund.
        const isFail = status === 'failed' || status === 'ERROR' || Boolean(event && event.error);
        const isSuccess = !isFail && (status === 'completed' || status === 'OK' || status === 'SUCCESS');

        try {
            if (isSuccess) {
                // 1. Mark job SUCCEEDED. Even if R2 copy fails, the state
                //    reflects that the provider succeeded — we can retry
                //    the R2 copy later via a reconcile job (Phase 4).
                const succeededRes = await rpcCall('job_succeeded',
                    { p_provider_job_id: requestId, p_provider: SOURCE }, cfg);
                if (succeededRes && succeededRes.ok === true) await markAttemptOutcome({ provider: SOURCE, providerJobId: requestId, outcome: 'completed' }, cfg);
                if (!succeededRes || succeededRes.ok !== true) {
                    // Either not our job, or a retry of a delivery whose R2 copy
                    // failed (job already SUCCEEDED, no asset yet). Only the
                    // latter may continue: never fetch a provider URL for a job
                    // we did not submit.
                    const ours = await findOurJob(cfg, requestId, ['SUCCEEDED']);
                    if (!ours) {
                        console.warn('[fal-webhook] job_succeeded returned', succeededRes);
                        await markProcessed(cfg, requestId);
                        return Response.json({ ok: true, warn: 'unknown job' });
                    }
                }

                // Mureka's first paid stage returns an opaque upload id rather
                // than a downloadable asset. Freeze it into the already-debited
                // track job and wake only that second dispatch.
                if (known.model_id === 'mureka-audio-upload') {
                    const uploadAudioId = extractUploadAudioId(event);
                    if (!uploadAudioId) {
                        const failed = await rpcCall('music_fail_track_add_upload', {
                            p_provider_job_id: requestId, p_error_code: 'invalid_provider_payload',
                        }, cfg);
                        if (!failed?.ok) return Response.json({ error: 'refund_failed' }, { status: 500 });
                        await markProcessed(cfg, requestId);
                        return Response.json({ ok: true, warn: 'invalid upload payload' });
                    }
                    const advanced = await rpcCall('music_advance_track_add_upload', {
                        p_provider_job_id: requestId, p_upload_audio_id: uploadAudioId,
                    }, cfg);
                    if (!advanced?.ok || !advanced.track_job_id) {
                        console.warn('[fal-webhook] track-add upload advance returned', advanced);
                        return Response.json({ error: 'track_advance_failed' }, { status: 500 });
                    }
                    try { dispatchWakeup(advanced.track_job_id); }
                    catch { console.error('[fal-webhook] track-add dispatch wakeup unavailable:', advanced.track_job_id); }
                    await markProcessed(cfg, requestId);
                    return Response.json({ ok: true });
                }

                if (isDemucsModel(known.model_id)) {
                    const outputs = demucsOutputs(event);
                    if (!outputs) return Response.json({ error: 'audio_stems_missing' }, { status: 500 });
                    const stems = [];
                    for (const output of outputs) {
                        const key = await assetKey(requestId, output.url, '.mp3');
                        const copy = await copyAsset(output.url, key, storageConfig());
                        if (!copy.ok || copy.mimeType !== 'audio/mpeg') return Response.json({ error: 'asset_store_failed' }, { status: 500 });
                        stems.push({ label: output.label, r2_key: copy.r2Key, mime_type: copy.mimeType, size_bytes: copy.size, sha256: copy.sha256 });
                    }
                    const stored = await rpcCall('job_stored_audio_stems', { p_provider_job_id: requestId, p_stems: stems }, cfg);
                    if (!stored?.ok) return Response.json({ error: 'job_stored_failed' }, { status: 500 });
                    await markProcessed(cfg, requestId);
                    return Response.json({ ok: true });
                }

                // SAM Audio returns two WAVs. Copy both before one transaction
                // binds target and residual and moves the job to STORED.
                const pair = extractTargetResidual(event);
                if (pair && known.model_id === 'sam-audio-target-stem') {
                    const copies = [];
                    for (const output of [pair.target, pair.residual]) {
                        const key = await assetKey(requestId, output.url,
                            suggestExt({ output: { content_type: output.content_type } }, output.url));
                        const copy = await copyAsset(output.url, key, storageConfig());
                        if (!copy.ok) {
                            console.error('[fal-webhook] paired R2 copy failed for', known.id, requestId, resultReason(copy.error));
                            if (NON_RETRYABLE_COPY.test(String(copy.error || ''))) {
                                await markProcessed(cfg, requestId);
                                return Response.json({ ok: true, warn: 'asset_store_failed' });
                            }
                            return Response.json({ error: 'asset_store_failed' }, { status: 500 });
                        }
                        copies.push(copy);
                    }
                    const pairStored = await rpcCall('music_store_target_stem_pair', {
                        p_provider_job_id: requestId, p_provider: SOURCE,
                        p_target_r2_key: copies[0].r2Key, p_target_mime_type: copies[0].mimeType,
                        p_target_size_bytes: copies[0].size, p_target_sha256: copies[0].sha256,
                        p_residual_r2_key: copies[1].r2Key, p_residual_mime_type: copies[1].mimeType,
                        p_residual_size_bytes: copies[1].size, p_residual_sha256: copies[1].sha256,
                    }, cfg);
                    if (!pairStored?.ok) return Response.json({ error: 'job_stored_failed' }, { status: 500 });
                    await markProcessed(cfg, requestId);
                    return Response.json({ ok: true });
                }

                // 2. Extract the provider-hosted URL from the fal payload.
                //    Shape varies per model — best-effort probe of common
                //    fields. If we can't find one, log and stop (job stays
                //    SUCCEEDED without an asset; reconcile job can retry).
                const outputUrl = extractOutputUrl(event);
                if (!outputUrl) {
                    console.error('[fal-webhook] no output url in payload for', requestId);
                    await markProcessed(cfg, requestId);
                    return Response.json({ ok: true, warn: 'no output url' });
                }

                // 3. Copy the object into R2. Key is fal request id + a hash of
                //    the source URL (never a provider-controlled path); a retry
                //    of the same delivery overwrites instead of orphaning. Only
                //    the extension is derived from the payload.
                const r2cfg = storageConfig();
                const key = await assetKey(requestId, outputUrl, suggestExt(event, outputUrl));
                // Music Stems returns one ZIP of every stem; it must be stored as an archive.
                const copy = known.model_id === 'mureka-stems-v3'
                    ? await copyAsset(outputUrl, key, r2cfg, { expectZip: true })
                    // ACE-Step 1.5 returns FLAC, which no Music editing path reads; store WAV.
                    : ['ace-step-1.5', 'ace-step-loop'].includes(known.model_id)
                        ? await copyAsset(outputUrl, key, r2cfg, { flacToWav: true })
                        : await copyAsset(outputUrl, key, r2cfg);
                if (!copy.ok) {
                    console.error('[fal-webhook] R2 copy failed for', known.id, requestId, resultReason(copy.error));
                    if (NON_RETRYABLE_COPY.test(String(copy.error || ''))) {
                        // Redelivery cannot help; the sweep refunds the job.
                        await markProcessed(cfg, requestId);
                        return Response.json({ ok: true, warn: 'asset_store_failed' });
                    }
                    // Transient: 500 without marking processed so fal retries and
                    // the unprocessed row stays the replay queue if it gives up.
                    return Response.json({ error: 'asset_store_failed' }, { status: 500 });
                }

                // 4. Transition job to STORED and record the asset row.
                const storedRes = await rpcCall('job_stored', {
                    p_provider_job_id: requestId,
                    p_provider: SOURCE,
                    p_r2_key: copy.r2Key,
                    p_mime_type: copy.mimeType,
                    p_size_bytes: copy.size,
                    p_sha256: copy.sha256,
                }, cfg);
                if (!storedRes || storedRes.ok !== true) {
                    // The object is in R2 under a deterministic key; a retry
                    // re-copies onto the same key and re-runs job_stored, so
                    // 500 here loses nothing and keeps the row unprocessed.
                    console.warn('[fal-webhook] job_stored returned', storedRes);
                    return Response.json({ error: 'job_stored_failed' }, { status: 500 });
                }
            } else if (isFail) {
                const errCode = falFailureCode(event);
                if (known.model_id === 'mureka-audio-upload') {
                    const failed = await rpcCall('music_fail_track_add_upload', {
                        p_provider_job_id: requestId,
                        p_error_code: String(errCode).slice(0, 128),
                    }, cfg);
                    if (!failed?.ok) return Response.json({ error: 'refund_failed' }, { status: 500 });
                    await markProcessed(cfg, requestId);
                    return Response.json({ ok: true });
                }
                const failRes = await rpcCall('job_failed', {
                    p_provider_job_id: requestId,
                    p_provider: SOURCE,
                    p_error_code: String(errCode).slice(0, 128),
                }, cfg);
                if (failRes && failRes.ok === true) await markAttemptOutcome({ provider: SOURCE, providerJobId: requestId, outcome: 'failed', errorCode: errCode }, cfg);
                // job_failed is one-shot; on a retry the job is already FAILED.
                // ledger_refund is idempotent per job, so always reach it with
                // the job facts — from the RPC on first delivery, from the row
                // on a retry. A refund that throws surfaces as 500 (below) and
                // is retried; the job is never left FAILED-but-debited silently.
                let owed = failRes && failRes.ok && failRes.user_id && failRes.credits
                    ? { id: failRes.job_id, user_id: failRes.user_id, credits: failRes.credits }
                    : await findOurJob(cfg, requestId, ['FAILED']);
                if (owed) {
                    const refund = await rpcCall('ledger_refund', {
                        p_job_id: owed.id,
                        p_user_id: owed.user_id,
                        p_credits: owed.credits,
                        p_reason: 'refund:provider_failed',
                    }, cfg);
                    if (!refund || refund.ok !== true) {
                        console.error('[fal-webhook] ledger_refund rejected', requestId, refund && refund.code);
                        return Response.json({ error: 'refund_failed' }, { status: 500 });
                    }
                }
            }
            // else: intermediate/unknown status — leave the job row alone.
        } catch (err) {
            console.error('[fal-webhook] state RPC failed:', known?.id, requestId, errorReason(err));
            return Response.json({ error: 'internal' }, { status: 500 });
        }

        // Mark processed.
        await markProcessed(cfg, requestId);

        return Response.json({ ok: true });
    }

    return POST;
}


// ─── payload helpers ────────────────────────────────────────────────────────

/**
 * Best-effort extraction of the provider-hosted asset URL from a fal
 * completion payload. Shapes we've seen:
 *   { output: { url } }              simple video/audio
 *   { output: { video: { url } } }
 *   { output: { images: [{ url }] } } image generators
 *   { payload: { image: { url } } }  single-image tools (Bria)
 *   { images: [{ url }] }             sometimes at top level
 *   { video: { url } }                sometimes at top level
 * Returns null if none found — caller logs + no-ops.
 */
function extractOutputUrl(event) {
    // Fal's real shape wraps the payload under `.payload` and puts arrays
    // under `.images`; try that first before falling back to older shapes.
    const p = event && event.payload;
    if (p) {
        if (Array.isArray(p.images) && p.images[0] && typeof p.images[0].url === 'string') {
            return p.images[0].url;
        }
        if (p.video && typeof p.video.url === 'string') return p.video.url;
        if (p.audio && typeof p.audio.url === 'string') return p.audio.url;
        if (p.image && typeof p.image.url === 'string') return p.image.url;
        if (typeof p.zip_url === 'string') return p.zip_url;
        if (typeof p.url === 'string') return p.url;
    }
    const out = (event && event.output) || event || {};
    if (out && typeof out.url === 'string') return out.url;
    if (out.video && typeof out.video.url === 'string') return out.video.url;
    if (out.audio && typeof out.audio.url === 'string') return out.audio.url;
    if (out.image && typeof out.image.url === 'string') return out.image.url;
    if (typeof out.zip_url === 'string') return out.zip_url;
    if (Array.isArray(out.images) && out.images[0] && typeof out.images[0].url === 'string') {
        return out.images[0].url;
    }
    if (event.video && typeof event.video.url === 'string') return event.video.url;
    if (Array.isArray(event.images) && event.images[0] && typeof event.images[0].url === 'string') {
        return event.images[0].url;
    }
    return null;
}

function extractTargetResidual(event) {
    const out = (event && (event.payload || event.output)) || event || {};
    const target = out && out.target;
    const residual = out && out.residual;
    if (!target || !residual || typeof target.url !== 'string' || typeof residual.url !== 'string') return null;
    if (target.url === residual.url) return null;
    return {
        target: { url: target.url, content_type: String(target.content_type || 'audio/wav') },
        residual: { url: residual.url, content_type: String(residual.content_type || 'audio/wav') },
    };
}

function extractUploadAudioId(event) {
    const out = (event && (event.payload || event.output)) || event || {};
    const id = out && out.id;
    return typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : null;
}

function suggestExt(event, url) {
    // Extension of the fal URL's trailing segment if it looks like a file;
    // else a mime-based guess. Only the extension is used in the R2 key.
    try {
        const path = new URL(url).pathname;
        const seg = path.split('/').pop();
        const m = seg && /\.([A-Za-z0-9]{2,5})$/.exec(seg);
        if (m) return `.${m[1].toLowerCase()}`;
    } catch { /* ignore */ }
    const guess = (event && event.output && event.output.content_type)
        || (event && event.content_type)
        || 'application/octet-stream';
    return mimeExt(guess);
}

function mimeExt(mime) {
    if (mime.startsWith('image/')) {
        if (mime.includes('png')) return '.png';
        if (mime.includes('webp')) return '.webp';
        if (mime.includes('jpeg') || mime.includes('jpg')) return '.jpg';
        return '.img';
    }
    if (mime.startsWith('video/')) {
        if (mime.includes('mp4')) return '.mp4';
        if (mime.includes('webm')) return '.webm';
        return '.vid';
    }
    if (mime.startsWith('audio/')) {
        if (mime.includes('mpeg')) return '.mp3';
        if (mime.includes('wav')) return '.wav';
        return '.aud';
    }
    return '.bin';
}
