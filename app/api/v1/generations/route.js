import { FRAME_OFFER, acceptsFramePair, publicFramePairs, withEndFrame } from '../../../../lib/klingFrames.js';
import { MUSIC_ONLY_MODEL_IDS } from '../../../../lib/musicOnlyModels.js';
import { childPhotoRefused, childSafetyRefused } from '../../../../lib/childSafety.js';
import { promptOverLimit, withRoutePromptLimit } from '../../../../lib/promptRouteLimits.js';
import { trialRequest, trialMatchesRow } from '../../../../lib/nativeTrials.js';
import { matchesLiteProof, liteProof } from '../../../../lib/veoLiteProof.mjs';
import { acceptsLiteSize, withLite4k } from '../../../../lib/veoLite4k.js';
import { ownerProofCandidate, ownerProofEligible, ownerProofCapability } from '../../../../lib/ownerProof.js';
import { DEFAULT_MOTION_PROMPT } from '../../../../lib/additionalModelCapabilities.js';
import { veoI2vFingerprint, replayVeoI2v } from '../../../../lib/veoI2vReplay.js';
import { veoI2vAvailable } from '../../../../lib/veoI2vAdmission.js';
import { veoI2vOffer, veoI2vEnabled } from '../../../../lib/veoI2v.js';
import { seedance25Offer, seedance25RawRefusal, seedance25Open, seedance25Bill } from '../../../../lib/seedance25Billing.js';
import { seedance25Fingerprint, replaySeedance25 } from '../../../../lib/seedance25Replay.js';
import { appRuntimeFlag, templateSwapSwitchOn } from '../../../../lib/appRuntime.js';
import { seedanceLongModelOpen } from '../../../../lib/seedanceLongTemplates.js';
import { loadTemplateSwapClip, loadTemplateSwapDispatch, v4AcceptsClip } from '../../../../lib/templateSwapClipGate.js';
import { isPrivateModelId } from '../../../../lib/privateModelIds.js';
import { ownVoiceModelOpen } from '../../../../lib/ownVoiceSource.js';
import { checkTemplateSwapRequest, resolveTemplateSwapVideo, templateSwapCapability, checkTemplateSwapImages } from '../../../../lib/templateSwapClipGeneration.js';
import { replayTemplateSwapClip } from '../../../../lib/templateSwapClipReplay.js';
import { parseSwapOption, templateSwapOptionsOn } from '../../../../lib/templateSwapOptions.js';
import { templateSwapImageCounts } from '../../../../lib/templateSwapFullBody.mjs';
import { templateSwapPrompt, templateSwapPeoplePrompt } from '../../../../lib/templateSwapClipPrompt.mjs';
import { templateRequestFingerprint } from '../../../../lib/templateRequestFingerprint.js';
import { checkTemplateRequest } from '../../../../lib/templateFidelity.js';
import { resolveTemplatePrompt } from '../../../../lib/templatePromptResolve.js';
import { finishGenerationSubmit } from '../../../../lib/generationProviderSubmit.js';
import { replaySwapScene } from '../../../../lib/swapSceneReplay.js';
import { loadSwapScene } from '../../../../lib/swapSceneGate.js';
import { checkSwapRequest, resolveSwapVideo } from '../../../../lib/swapSceneGeneration.js';
import { hasRuntimeReplay } from '../../../../lib/runtimeReplay.js';
import { klingStandardLengths, offersWholeSecond } from '../../../../lib/videoBillingLengths.js';
import { LONG_VIDEO_SECONDS, validateInputs } from '../../../../lib/generationInputValidation.js';
import { SPEECH_CONTROL_KEYS } from '../../../../lib/speechInputs.js';
import { isFeatureKilled } from '../../../../lib/runtimeSwitchCache.js';
import { featurePaused } from '../../../../lib/runtimeAdmission.js';
import { readBoundedBody } from '../../../../lib/boundedBody.js';
import { editorFeatureEnabled } from '../../../../lib/editorRuntimeFlags.mjs';
import { falDispatchEnabled, admitFalDispatch } from '../../../../lib/falDispatch.js';
import { publishFalDispatchWakeup } from '../../../../lib/falDispatchWakeup.js';
import { providerFor } from '../../../../packages/provider-sdk/registry.js';
import { logShadowRoute, shadowEnabled } from '../../../../lib/supplierRoutesShadow.js';
import { requestWaitUntil } from '../../../../lib/requestWaitUntil.js';
import { resolveRouteSet } from '../../../../lib/supplierRoutesDispatch.js';
import { NextResponse } from 'next/server';
import { rpc, select, envConfig } from '../../../../packages/db/supabase-client.js';
import { declaredInputs, trimPromptInput, checkSource, lengthsFor } from '../../../../lib/modelCapabilities.js';
import { withDerivedAspect } from '../../../../lib/crunKlingO1Reference.js';
import { freeAllowanceOn as isFreeAllowanceOn, takeFreeJobDetailed } from '../../../../lib/freeJob.js';
import { templateStartId } from '../../../../lib/templateStart.js';
import { crunInputRefusal } from '../../../../lib/crunInputRefusal.js';
import { readGenerationSources, resolveGenerationSources, sourceErrorStatus } from '../../../../lib/generationSources.js';
import { mediaInputKey } from '../../../../lib/generationSourceSlots.mjs';
import { envConfig as r2EnvConfig, isConfigured as r2IsConfigured } from '../../../../packages/adapters/r2.js';
import { editUnits, clipCaptionsEnabled, clipSlowEnabled } from '../../../../lib/clipEdit.js';
import { compositeRefundGate } from '../../../../lib/compositeRefunds.js';
import { resolveEdit, defaultDeps as editDeps } from '../../../../lib/clipEditSources.js';
import { checkPlan, checkCapacity } from '../../../../lib/montageGate.js';
import { normaliseNarration } from '../../../../lib/montageNarration.js';
import { providerSpendBody, providerSpendError, providerSpendLimit } from '../../../../lib/providerSpend.js';
import { clientTemplateVideo, checkTemplateClipRequest, resolveTemplateClipVideo } from '../../../../lib/templateClipGeneration.js';
import { loadTemplateClip } from '../../../../lib/templateClipGate.js';
import { replayTemplateClip } from '../../../../lib/templateClipReplay.js';
import { templateClipProviderPrompt } from '../../../../lib/templateClipPrompt.mjs';
import { tieredCredits } from '../../../../lib/resolutionTiers.js';
import { isCreditAmount, PRICE_UNAVAILABLE } from '../../../../lib/creditAmount.js';
// Constrain idempotency keys to a safe printable range, shared with job lookup.
import { IDEMPOTENCY_RE } from '../../../../lib/validate.js';
import { billableSeconds, pricedDuration } from '../../../../lib/veoLiteDuration.js';
import { internalModelId } from '../../../../lib/publicModelIds.js';
import { loadCrunTemplateGeneration, crunTemplateProviderInputs } from '../../../../lib/crunTemplateGeneration.js';

// The wording version an upload consent attests to (ADR-0330: the Terms and AUP, no tick). Bump when the wording
// at /legal/aup or on the create page changes; users re-attest under the new
// name on their next upload (attest_upload_rights, migration 0146).
export const RIGHTS_ATTESTATION_VERSION = 'aup-2026-12-23-own-voice';

// Catalog ids are lowercase slugs ('wan-2.5', 'veo-3.1-fast-kie'). Bounded
// here so an unbounded string never reaches the PostgREST query string.
const MODEL_ID_RE = /^[a-z0-9][a-z0-9.-]{0,63}$/;
// Music generations have their own quote, candidate and durable dispatch
// lifecycle. Letting these ids enter the generic gateway can debit a user and
// submit to Suno without creating the delivery records the Music worker owns.

const MAX_REQUEST_BYTES = 512 * 1024;
const UNIT_SECONDS = 5;
const RATE_LIMIT_PER_WINDOW = 10;
const SEEDANCE25_TEMPLATE_KEYS = ['template_swap', 'template_clip', 'swap', 'template_id', 'preset'];
const RATE_WINDOW_SECONDS = 60;

// Per-provider submit. Each entry: the secret it needs, a pre-debit check that
// the inputs map onto a request the catalog price covers, and the submit call.
// Every model's own contract (inputs, lengths, pinned values) comes from its
// capability record (lib/modelCapabilities.js, ADR-0027); the kie and
// OpenRouter adapters still build their own bodies and must agree with it.

/** Credits owed: catalog price is per UNIT_SECONDS of video, per single image/audio output. */
function priceFor(modelRow, inputs, record = null) {
    const isVideo = typeof modelRow.modality === 'string' && modelRow.modality.endsWith('video');
    const seconds = isVideo ? (inputs.duration_seconds || UNIT_SECONDS) : UNIT_SECONDS;
    // A higher resolution tier multiplies the unit price (lib/resolutionTiers.js); the base tier is the catalog price.
    const unit = record ? tieredCredits(modelRow.credits_5s, record, inputs.resolution) : modelRow.credits_5s;
    return unit * Math.ceil(billableSeconds(modelRow.id, seconds) / UNIT_SECONDS);
}

/** Refuses before any debit; a free allowance or an owner proof still needs a valid listed price. */
function priceUnavailable(modelId) {
    console.error('[generations] catalog price invalid:', modelId);
    return NextResponse.json({ error: PRICE_UNAVAILABLE }, { status: 503 });
}

// Like the other admission switches, absent or anything except exact 'true' is off.
const maxChargeEnabled = env => !!env && env.MAX_CHARGE_ENABLED === 'true';

function generationRateRefusal(rl) {
    if (!rl || typeof rl.ok !== 'boolean') {
        // A null/odd body is not a pass; fail closed like a thrown RPC.
        console.error('[generations] rate check returned no verdict');
        return NextResponse.json({ error: 'rate_check_unavailable' }, { status: 503 });
    }
    if (rl.ok === false) {
        if (rl.code === 'RATE_LIMITED') {
            const retryAfter = Math.max(1, Math.min(600, Number(rl.retry_after_seconds) || 60));
            return new NextResponse(
                JSON.stringify({ error: 'rate_limited', limit: rl.limit, count: rl.count, retry_after_seconds: retryAfter }),
                {
                    status: 429,
                    headers: {
                        'content-type': 'application/json',
                        'retry-after': String(retryAfter),
                    },
                }
            );
        }
        if (rl.code === 'USER_NOT_FOUND') {
            return NextResponse.json({ error: 'user_not_provisioned' }, { status: 409 });
        }
        // ADR-0327: an operator turned AI off for this account.
        if (rl.code === 'AI_DISABLED') {
            return NextResponse.json({ error: 'ai_disabled' }, { status: 403 });
        }
        const rlCode = rl.code ? String(rl.code).toLowerCase() : 'rate_check_failed';
        return NextResponse.json({ error: rlCode }, { status: 400 });
    }
    return null;
}

export async function POST(req) {
    const authId = req.headers.get('x-veyrnox-auth-id');
    if (!authId) return NextResponse.json({ error: 'not_authenticated' }, { status: 401 });

    const cfg = envConfig();
    const publicHost = process.env.PUBLIC_HOST;
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey || !publicHost) {
        return NextResponse.json({ error: 'gateway_not_configured' }, { status: 503 });
    }

    let body;
    try { body = JSON.parse(new TextDecoder().decode(await readBoundedBody(req.body, MAX_REQUEST_BYTES, req.signal))); }
    catch (error) { return NextResponse.json({ error: error.status === 413 ? 'body_too_large' : 'invalid_json' }, { status: error.status === 413 ? 413 : 400 }); }
    // A supplier-neutral public id (lib/publicModelIds.js) resolves to the catalog key; any other id passes through.
    let modelId = internalModelId(body && body.model_id);
    const idempotencyKey = body && body.idempotency_key;
    const confirmedCredits = body && body.confirmed_credits;
    const requestedMaxCharge = body?.max_charge_credits;
    const maxCharge = maxChargeEnabled(process.env) ? requestedMaxCharge : undefined;
    const seconds = pricedDuration(modelId, body?.inputs?.duration_seconds);
    if (seconds !== body?.inputs?.duration_seconds) body.inputs.duration_seconds = seconds;
    let inputs = body && body.inputs;
    if (typeof modelId !== 'string' || !MODEL_ID_RE.test(modelId)) return NextResponse.json({ error: 'model_id_required' }, { status: 400 });
    if (MUSIC_ONLY_MODEL_IDS.has(modelId)) {
        return NextResponse.json({ error: 'music_generation_required' }, { status: 409 });
    }
    let proofRate, proofEligible = false, ownerProof = false;
    const nativeTrial = trialRequest(body);
    if (!nativeTrial && typeof idempotencyKey === 'string' && idempotencyKey.startsWith('native-check-')) {
        return NextResponse.json({ error: 'inputs_key_not_allowed' }, { status: 400 });
    }
    const privateLite = idempotencyKey === liteProof.idempotency_key && matchesLiteProof(body);
    if (!privateLite && idempotencyKey === liteProof.idempotency_key) {
        return NextResponse.json({ error: 'resolution_not_supported' }, { status: 400 });
    }
    // A fixed calibration shot is injected here, never by a client or a template.
    if (privateLite) inputs.prompt = 'A close shot of a polished green glass marble rolling across orange sandstone, fine grains in side light. Slow camera tracking, natural shadows. No text or music.';
    const proofCandidate = (nativeTrial || privateLite || seedance25Offer(modelId) || (veoI2vOffer(modelId) && readGenerationSources(body).references?.length > 0))
        && ownerProofCandidate(req, nativeTrial ? {} : { modelId });
    // Dark Seedance already has a rate boundary for valid replay-shaped requests.
    // Other offers keep their existing validation and rate-check ordering below.
    if (proofCandidate && seedance25Offer(modelId) && !seedance25Open(modelId)
        && typeof idempotencyKey === 'string' && IDEMPOTENCY_RE.test(idempotencyKey)
        && !SEEDANCE25_TEMPLATE_KEYS.some(key => Object.hasOwn(body, key))) {
        try { proofRate = await rpc('check_generation_rate_limit', {
            p_auth_id: authId, p_limit_per_window: RATE_LIMIT_PER_WINDOW, p_window_seconds: RATE_WINDOW_SECONDS,
        }, cfg) ?? {}; } catch { proofRate = {}; }
        proofEligible = await ownerProofEligible(req, cfg, { modelId });
        ownerProof = proofEligible && proofRate?.ok === true;
        if (proofEligible) {
            const refusal = generationRateRefusal(proofRate);
            if (refusal) return refusal;
        }
    }
    // A private row is reached only through swap admission below, never by naming it. The one exception is own-voice speech, while its switch is on.
    if (isPrivateModelId(modelId) && !ownVoiceModelOpen(modelId)) return NextResponse.json({ error: 'model_not_found' }, { status: 404 });
    // A dark offer reveals no input contract. Only an owned, fingerprint-matched
    // existing job may bypass this gate; rate-limit that lookup before DB reads.
    if (!ownerProof && !seedance25Open(modelId)) {
        if (typeof idempotencyKey === 'string' && IDEMPOTENCY_RE.test(idempotencyKey)
            && !SEEDANCE25_TEMPLATE_KEYS.some(key => Object.hasOwn(body, key))) {
            try {
                const rate = proofRate ?? await rpc('check_generation_rate_limit', {
                    p_auth_id: authId, p_limit_per_window: RATE_LIMIT_PER_WINDOW, p_window_seconds: RATE_WINDOW_SECONDS,
                }, cfg);
                if (rate?.ok === true) {
                    const replay = await replaySeedance25(authId, modelId, idempotencyKey, await seedance25Fingerprint(body), cfg);
                    if (replay?.status === 200) return NextResponse.json(replay.body);
                }
            } catch { /* Without verified replay evidence the dark offer stays hidden. */ }
        }
        return NextResponse.json({ error: 'model_not_found' }, { status: 404 });
    }
    if (typeof idempotencyKey !== 'string' || !IDEMPOTENCY_RE.test(idempotencyKey)) {
        return NextResponse.json({ error: 'idempotency_key_required' }, { status: 400 });
    }
    if (requestedMaxCharge !== undefined && (!Number.isInteger(requestedMaxCharge) || requestedMaxCharge < 0)) {
        return NextResponse.json({ error: 'max_charge_credits_invalid' }, { status: 400 });
    }
    if (confirmedCredits !== undefined && (!Number.isInteger(confirmedCredits) || confirmedCredits < 0)) {
        return NextResponse.json({ error: 'confirmed_credits_invalid' }, { status: 400 });
    }
    if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) {
        return NextResponse.json({ error: 'inputs_must_be_object' }, { status: 400 });
    }
    const seedance25Error = seedance25RawRefusal(modelId, inputs);
    if (seedance25Error) return NextResponse.json({ error: seedance25Error }, { status: 400 });
    if (seedance25Offer(modelId) && SEEDANCE25_TEMPLATE_KEYS.some(key => Object.hasOwn(body, key))) {
        return NextResponse.json({ error: 'inputs_key_not_allowed' }, { status: 400 });
    }
    const veoI2vHash = await veoI2vFingerprint(modelId, body);
    const seedance25Hash = seedance25Offer(modelId) ? await seedance25Fingerprint(body) : null;
    if (['template_swap', 'template_clip', 'swap'].filter(key => Object.hasOwn(body, key)).length > 1) return NextResponse.json({ error: 'template_source_conflict' }, { status: 400 });
    // ADR-0351 amendment 23: a template run that names its prompt instead of carrying it gets the server's own text here, before every
    // check below, so limits, refusals, the fingerprint and the stored inputs treat it exactly like a client-sent prompt.
    const templatePrompt = resolveTemplatePrompt(body, modelId);
    if (templatePrompt.error) return NextResponse.json({ error: templatePrompt.error }, { status: 400 });
    if (templatePrompt.body !== body) { body = templatePrompt.body; inputs = body.inputs; }
    const hasTemplateSwap = Object.hasOwn(body, 'template_swap');
    const suppliedInputKeys = Object.keys(inputs);
    // A server-held template clip has its own gate (checkTemplateClipRequest); the template_id contract does not apply to it.
    const templateCheck = (hasTemplateSwap || Object.hasOwn(body, 'template_clip')) ? { ok: true } : checkTemplateRequest(body);
    // Hash the request as sent: source resolution later writes 15-minute signed URLs into inputs.
    const requestHash = templateCheck.metadata ? await templateRequestFingerprint(body) : null;
    if (!templateCheck.ok) {
        // A revised contract cannot invalidate an accepted job after a lost response.
        // Ownership, key and the original request fingerprint prove a replay. All
        // key format was validated above. Rate-limit even rejected attempts before
        // either replay read; malformed templates must not bypass the shared gate.
        try {
            const rate = proofRate ?? await rpc('check_generation_rate_limit', {
                p_auth_id: authId,
                p_limit_per_window: RATE_LIMIT_PER_WINDOW,
                p_window_seconds: RATE_WINDOW_SECONDS,
            }, cfg);
            if (rate?.ok !== true) {
                if (rate?.code === 'RATE_LIMITED') {
                    const retryAfter = Math.max(1, Math.min(600, Number(rate.retry_after_seconds) || 60));
                    return NextResponse.json({ error: 'rate_limited', limit: rate.limit, count: rate.count, retry_after_seconds: retryAfter }, { status: 429, headers: { 'retry-after': String(retryAfter) } });
                }
                return NextResponse.json({ error: 'rate_check_unavailable' }, { status: 503 });
            }
        } catch {
            return NextResponse.json({ error: 'rate_check_unavailable' }, { status: 503 });
        }
        try {
            const owners = await select('users', { columns: 'id', filter: `auth_id=eq.${encodeURIComponent(authId)}`, limit: 1 }, cfg);
            if (owners?.[0]?.id) {
                const jobs = await select('jobs', { columns: 'id,model_id,inputs', filter: `user_id=eq.${encodeURIComponent(owners[0].id)}&idempotency_key=eq.${encodeURIComponent(idempotencyKey)}`, limit: 1 }, cfg);
                if (jobs?.[0]?.id) {
                    const same = jobs[0].model_id === modelId && jobs[0].inputs?.template_fidelity?.request_hash === await templateRequestFingerprint(body);
                    if (!same) return NextResponse.json({ error: 'idempotency_conflict' }, { status: 409 });
                    return NextResponse.json({ job_id: jobs[0].id, idempotent: true });
                }
            }
        } catch { /* A failed read never admits a new request. */ }
        return NextResponse.json({ error: templateCheck.error }, { status: 400 });
    }
    const inputsCheck = (hasTemplateSwap || body.template_clip !== undefined) ? { ok: true } : validateInputs(inputs, modelId);
    if (!inputsCheck.ok) return NextResponse.json({ error: inputsCheck.error }, { status: 400 });
    if (Object.hasOwn(inputs, 'narration_text')) {
        const narration = normaliseNarration(inputs.narration_text);
        if (!narration.ok) return NextResponse.json({ error: narration.error }, { status: 400 });
        inputs = { ...inputs, narration_text: narration.text };
    }

    if (isFeatureKilled('generation') && !await hasRuntimeReplay(authId, idempotencyKey, cfg)) return featurePaused();

    // 0. Shared per-user entry check. After migration 0113 this atomically
    // counts attempts (20 per fixed 60-second window), including requests
    // rejected later without a job. The existing 10-job sliding-window check
    // remains, with the authoritative job limit enforced inside ledger_debit.
    // This RPC must precede source signing, R2 reads and media inspection.
    // ADR-0327: an operator override may lower the limit; the constant stays the ceiling.
    // The same number goes to admission below, where the count is taken under the row lock.
    let effectiveLimit = RATE_LIMIT_PER_WINDOW;
    try {
        const rl = proofRate ?? await rpc('check_generation_rate_limit', {
            p_auth_id: authId,
            p_limit_per_window: RATE_LIMIT_PER_WINDOW,
            p_window_seconds: RATE_WINDOW_SECONDS,
        }, cfg);
        proofRate = rl;
        const refusal = generationRateRefusal(rl);
        if (refusal) return refusal;
        const granted = Number(rl.limit);
        if (Number.isInteger(granted) && granted >= 1 && granted < RATE_LIMIT_PER_WINDOW) effectiveLimit = granted;
    } catch (err) {
        // Fail closed: the rate limit is the entry-point control. A degraded
        // rate check must not turn into an unlimited submission path.
        console.error('[generations] rate check errored:', err);
        return NextResponse.json({ error: 'rate_check_unavailable' }, { status: 503 });
    }

    if (proofCandidate && !proofEligible) {
        proofEligible = await ownerProofEligible(req, cfg, nativeTrial ? {} : { modelId });
        ownerProof = proofEligible && proofRate?.ok === true;
    }
    if (nativeTrial && !ownerProof) return NextResponse.json({ error: 'model_not_found' }, { status: 404 });

    if (veoI2vHash) {
        const replay = await replayVeoI2v(authId, modelId, idempotencyKey, veoI2vHash, cfg);
        if (replay) return NextResponse.json(replay.body, { status: replay.status });
    }

    if (seedance25Hash) {
        const replay = await replaySeedance25(authId, modelId, idempotencyKey, seedance25Hash, cfg);
        if (replay) return NextResponse.json(replay.body, { status: replay.status });
        if (!ownerProof && !seedance25Open(modelId)) return NextResponse.json({ error: 'model_not_found' }, { status: 404 });
    }

    const catalogTemplate = Object.hasOwn(body, 'catalog_template') ? await loadCrunTemplateGeneration(body, { cfg }) : null;
    if (Object.hasOwn(body, 'catalog_template') && (!catalogTemplate || catalogTemplate.error)) {
        return NextResponse.json({ error: catalogTemplate?.error || 'catalog_template_not_found' }, { status: catalogTemplate?.status || 404 });
    }
    if (catalogTemplate) modelId = catalogTemplate.modelId;

    if (hasTemplateSwap && (!templateSwapSwitchOn(process.env) || typeof body.template_swap !== 'string'
        || !/^[a-z0-9][a-z0-9-]{0,127}$/.test(body.template_swap))) return NextResponse.json({ error: 'template_swap_not_found' }, { status: 404 });
    // S1: the model key is checked before any read or debit; absent means o1.
    const keyedSwitch = hasTemplateSwap && templateSwapOptionsOn(process.env);
    const swapOption = hasTemplateSwap ? parseSwapOption(body.swap_option) : { ok: true, key: 'o1' };
    if (keyedSwitch && !swapOption.ok) return NextResponse.json({ error: 'model_key_invalid' }, { status: 400 });
    const swapClipReplay = hasTemplateSwap ? await replayTemplateSwapClip(authId, body, cfg, { r2cfg: r2EnvConfig() }) : null;
    if (swapClipReplay) return NextResponse.json(swapClipReplay.body, { status: swapClipReplay.status });
    // D3, SEC-KV4-1: with the switch off, accept only an absent key or o1; v4 is unavailable and anything else is invalid, all 400 before
    // any debit. D8: the replay above runs first, so a v4 job already charged still answers its retry after the switch goes off.
    if (hasTemplateSwap && !keyedSwitch) {
        if (!swapOption.ok) return NextResponse.json({ error: 'model_key_invalid' }, { status: 400 });
        if (swapOption.key === 'v4') return NextResponse.json({ error: 'model_key_unavailable' }, { status: 400 });
    }
    const templateSwap = hasTemplateSwap ? await loadTemplateSwapClip(body.template_swap, cfg, { r2cfg: r2EnvConfig() }) : null;
    if (hasTemplateSwap && !templateSwap) return NextResponse.json({ error: 'template_swap_not_found' }, { status: 404 });
    const swapPeople = templateSwap?.template.people === 2 ? 2 : 1;
    if (templateSwap && clientTemplateVideo(body)) return NextResponse.json({ error: 'template_swap_video_not_allowed' }, { status: 400 });
    const hasTemplateClip = Object.hasOwn(body, 'template_clip');
    if (hasTemplateClip && (process.env.TEMPLATE_CLIP_ENABLED !== 'true' || typeof body.template_clip !== 'string'
        || !/^[a-z0-9][a-z0-9-]{0,127}$/.test(body.template_clip))) return NextResponse.json({ error: 'template_clip_not_found' }, { status: 404 });
    const clipReplay = hasTemplateClip ? await replayTemplateClip(authId, body, cfg) : null;
    if (clipReplay) return NextResponse.json(clipReplay.body, { status: clipReplay.status });
    const templateClip = hasTemplateClip ? await loadTemplateClip(body.template_clip, cfg) : null;
    if (hasTemplateClip && !templateClip) return NextResponse.json({ error: 'template_clip_not_found' }, { status: 404 });
    if (templateClip && clientTemplateVideo(body)) return NextResponse.json({ error: 'template_clip_video_not_allowed' }, { status: 400 });

    const replay = body.swap !== undefined ? await replaySwapScene(authId, body, cfg) : null;
    if (replay) return NextResponse.json(replay.body, { status: replay.status });
    const swap = body.swap !== undefined ? await loadSwapScene(body.swap, cfg) : null;
    if (body.swap !== undefined && !swap) return NextResponse.json({ error: 'swap_scene_not_found' }, { status: 404 });
    if (swap && (Object.hasOwn(body, 'video_url') || Object.hasOwn(inputs, 'video_url'))) return NextResponse.json({ error: 'swap_video_not_allowed' }, { status: 400 });

    // Bounded references, never client URLs. Legacy arrays keep their meaning; explicit
    // Library descriptors bind one asset to a model-declared slot (ADR-0094).
    const consent = body && body.consent === true;
    const references = readGenerationSources(body);
    if (!references.ok) return NextResponse.json({ error: references.error }, { status: 400 });
    if (catalogTemplate && (references.references.length < catalogTemplate.minInputs || references.references.length > catalogTemplate.maxInputs
        || references.references.some(reference => reference.slot !== 'image'))) {
        return NextResponse.json({ error: 'catalog_template_image_count' }, { status: 400 });
    }
    // Images in this admission: 2 per person, or 3 for a one-person full-body photo (amendment 18). Checked below before any debit.
    const swapImages = templateSwap ? references.references.length : 0;
    const swapError = swap && checkSwapRequest(swap, body, references.references);
    if (swapError) return NextResponse.json({ error: swapError }, { status: 400 });
    if (templateClip) {
        const error = checkTemplateClipRequest(body, references.references, templateClip.modelRow.id);
        if (error) return NextResponse.json({ error }, { status: 400 });
        const prompt = templateClipProviderPrompt(body.inputs?.prompt, modelId);
        if (!prompt) return NextResponse.json({ error: 'template_clip_prompt_tags' }, { status: 400 });
        inputs = { ...inputs, prompt, duration_seconds: 5 };
        const checked = validateInputs(inputs);
        if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
    }
    if (templateSwap) {
        const error = checkTemplateSwapRequest(body, references.references, templateSwap.modelRow.id, swapPeople, templateSwapImageCounts(swapPeople, templateSwap.template.fullBody));
        if (error) return NextResponse.json({ error }, { status: 400 });
        inputs = { ...inputs, prompt: swapPeople === 2 ? templateSwapPeoplePrompt(templateSwap.template.roles) : templateSwapPrompt(templateSwap.source.role), duration_seconds: 5 };
        const checked = validateInputs(inputs);
        if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
    }
    // A saved voice counts as an owned source: consent is required and recorded, and the job is never moved to another supplier.
    const rawKeys = references.keys, rawAssets = [...references.assets, ...references.voices];
    if (rawKeys.length || rawAssets.length) {
        if (!consent) return NextResponse.json({ error: 'consent_required' }, { status: 400 });
    }
    // The client still names the public offer; the server picks the row that is charged and dispatched (ADR-0351 amendment 21).
    const swapDispatch = templateSwap ? await loadTemplateSwapDispatch(templateSwap.modelRow, cfg, { option: swapOption.key }) : null;
    if (swapDispatch && !swapDispatch.ok) return swapDispatch.error
        ? NextResponse.json({ error: swapDispatch.error }, { status: 400 })
        : NextResponse.json({ error: 'catalog_lookup_failed' }, { status: 502 });
    // S3, D9: a v4 choice on a clip v4 refuses (over 5.00 s, two people) is refused before any debit; the list shows O1 only.
    if (swapDispatch && swapOption.key === 'v4' && !v4AcceptsClip(templateSwap.template, templateSwap.source)) {
        return NextResponse.json({ error: 'model_key_unavailable' }, { status: 400 });
    }
    // S4: a keyed request always carries the price the caller saw; a ceiling alone does not stand in for it.
    const keyedSwap = !!swapDispatch && keyedSwitch && body.swap_option !== undefined;
    if (keyedSwap && confirmedCredits === undefined) return NextResponse.json({ error: 'confirmed_credits_required' }, { status: 400 });
    if (swapDispatch && isPrivateModelId(swapDispatch.row.id) && swapPeople === 2) return NextResponse.json({ error: 'template_swap_people_unsupported' }, { status: 400 });
    // A swap charged at another price than the public offer (amendment 24) needs the price its caller saw; a lower one is refused at the debit.
    if (swapDispatch && swapDispatch.row.credits_5s !== templateSwap.modelRow.credits_5s && requestedMaxCharge === undefined && confirmedCredits === undefined) return NextResponse.json({ error: 'confirmed_credits_required' }, { status: 400 });
    // Veo sources must be owned uploads/Library assets; never silently discard a supplied URL.
    if ((veoI2vOffer(modelId) || modelId === FRAME_OFFER) && suppliedInputKeys.some(key => ['image_url', 'endImage_url', 'video_url'].includes(key))) {
        return NextResponse.json({ error: 'source_slot_invalid' }, { status: 400 });
    }
    for (const slot of ['image','endImage','video','audio']) delete inputs[mediaInputKey(slot)];

    // 1. Look up the model in the catalog. The allowance column is asked for only when the flag is on, so a
    //    Worker running before migration 0205 is applied never queries a column that does not exist yet.
    const freeAllowanceOn = isFreeAllowanceOn(process.env);
    let modelRow;
    try {
        const rows = templateSwap ? [swapDispatch.row] : templateClip ? [templateClip.modelRow] : swap ? [swap.modelRow] : await select(
            'model_catalog',
            { columns: `id,provider,provider_endpoint,modality,credits_5s,gated_flag,active${freeAllowanceOn ? ',free_allowance_per_day' : ''}`, filter: `id=eq.${encodeURIComponent(modelId)}` },
            cfg,
        );
        modelRow = Array.isArray(rows) && rows[0];
    } catch (err) {
        console.error('[generations] catalog lookup failed:', err);
        return NextResponse.json({ error: 'catalog_lookup_failed' }, { status: 502 });
    }
    // The long-template Seedance offer is refused, before any charge, while its runtime key is off (lib/seedanceLongTemplates.js).
    if (!modelRow || (!ownerProof && !modelRow.active) || !seedanceLongModelOpen(modelRow.id)) return NextResponse.json({ error: 'model_not_found' }, { status: 404 });
    if (nativeTrial && !trialMatchesRow(nativeTrial, modelRow)) return NextResponse.json({ error: 'model_not_found' }, { status: 404 });
    // ADR-0058 decision 9: Cloudflare supplies the visitor country. Keep US
    // requests off BytePlus until its written end-user ruling is recorded.
    if (modelRow.provider === 'byteplus' && req.headers.get('cf-ipcountry')?.trim().toUpperCase() === 'US') {
        return NextResponse.json({ error: 'model_region_unavailable' }, { status: 451 });
    }
    if (seedance25Offer(modelId) && (modelRow.provider !== 'crun' || modelRow.provider_endpoint !== `crun:bytedance/seedance2-5-r2v:${modelId.endsWith('-edit') ? 'edit' : 'extend'}`)) return NextResponse.json({ error: 'provider_unsupported' }, { status: 501 });
    const provider = providerFor(modelRow.provider);
    if (!provider) return NextResponse.json({ error: 'provider_unsupported' }, { status: 501 });
    // ADR-0256 shadow mode: log the route chooseRoute would pick. Never awaited and never throws; waitUntil lets the read and the log finish after an early response. Off unless SUPPLIER_ROUTES_SHADOW is "true".
    const shadowDone = shadowEnabled() ? logShadowRoute(modelRow, cfg) : null;
    const keepAlive = shadowDone && requestWaitUntil();
    if (keepAlive) keepAlive(shadowDone);
    // ADR-0256 phase 1: the offer's own route when SUPPLIER_ROUTES_ENABLED is "true", else null. Never changes where the job goes.
    const { own: ownRoute, routes: offerRoutes } = await resolveRouteSet(modelRow, cfg);
    // No capability record = no known contract for this endpoint: refuse rather
    // than forward inputs the provider may bill differently for.
    const hasVeoSource = !!veoI2vOffer(modelId) && references.references.length > 0;
    if (hasVeoSource && !ownerProof && !veoI2vEnabled(modelId)) return NextResponse.json({ error: 'source_slot_invalid' }, { status: 400 });
    if (hasVeoSource && !await veoI2vAvailable(modelRow, cfg, { ownerProof, routeSet: { own: ownRoute, routes: offerRoutes } })) {
        return NextResponse.json({ error: 'image_generation_unavailable', retry_after_seconds: 60 }, { status: 503, headers: { 'retry-after': '60' } });
    }
    // Check before declaredInputs drops undeclared controls on these deliberately non-strict records.
    if (modelId === 'hailuo-02-kie' && inputs.resolution !== undefined) {
        return NextResponse.json({ error: 'resolution_not_supported' }, { status: 400 });
    }
    if (hasVeoSource && inputs.duration_seconds !== undefined && inputs.duration_seconds !== 5) {
        return NextResponse.json({ error: 'duration_not_supported' }, { status: 400 });
    }
    if (hasVeoSource && inputs.resolution !== undefined && inputs.resolution !== '720p') {
        return NextResponse.json({ error: 'resolution_not_supported' }, { status: 400 });
    }
    // The same limit the catalog offers: the lowest among the routes that can serve this model.
    // An extra slot must never grant the dark-model, allowance or gating exceptions.
    const framePair = modelId === FRAME_OFFER && references.references.some(ref => ref.slot === 'endImage');
    const privateFramePair = framePair && !publicFramePairs();
    if (framePair && (!acceptsFramePair(modelRow) || !idempotencyKey || !klingStandardLengths.includes(inputs.duration_seconds ?? 5)
        || catalogTemplate || templateSwap || templateClip || (privateFramePair && !await ownerProofEligible(req, cfg)))) {
        return NextResponse.json({ error: 'source_slot_invalid' }, { status: 400 });
    }
    let baseRecord = ownerProofCapability(modelRow, ownerProof);
    if (modelId === 'veo-3.1-lite-kie' && inputs.resolution === '4k') {
        const fromTemplate = !!(catalogTemplate || templateClip || templateSwap || swap || body.template_id || body.preset);
        if (!idempotencyKey || (privateLite && !ownerProof) || !acceptsLiteSize(modelRow, inputs, references.references.length, fromTemplate, requestedMaxCharge)
            || (confirmedCredits !== undefined && confirmedCredits !== liteProof.confirmed_credits)) {
            return NextResponse.json({ error: 'resolution_not_supported' }, { status: 400 });
        }
        baseRecord = withLite4k(modelRow, baseRecord);
        if (!baseRecord) return NextResponse.json({ error: 'resolution_not_supported' }, { status: 400 });
    }
    const publicRecord = withRoutePromptLimit(modelRow.id, framePair ? withEndFrame(baseRecord) : baseRecord);
    const record = templateSwap && publicRecord ? templateSwapCapability(publicRecord, templateSwap, swapPeople, swapImages) : publicRecord;
    if (!record || record.provider !== modelRow.provider) {
        console.error('[generations] no capability record for', modelRow.id, modelRow.provider_endpoint);
        return NextResponse.json({ error: 'provider_unsupported' }, { status: 501 });
    }
    // New staged contracts refuse globally valid but model-undeclared controls
    // before legacy records filter the create page's shared control set.
    if (record.strictInputs && suppliedInputKeys.some(key => key !== 'duration_seconds'
        && !(key === 'resolution' && record.tiers) && !Object.hasOwn(record.inputs, key))) {
        return NextResponse.json({ error: 'inputs_key_not_allowed' }, { status: 400 });
    }
    if (record.outputStems && !editorFeatureEnabled('EDITOR_AUDIO_STEMS_ENABLED')) return NextResponse.json({ error: 'audio_stems_unavailable' }, { status: 503 });
    if (!ownerProof && modelRow.gated_flag) return NextResponse.json({ error: 'model_gated' }, { status: 402 });
    for (const key of ['output_resolution', 'audio_enabled', 'prompt_optimizer', 'translate_prompt', 'shot_type', 'prompt_extend', ...SPEECH_CONTROL_KEYS]) {
        if (inputs[key] !== undefined && !Object.hasOwn(record.inputs, key)) {
            return NextResponse.json({ error: `inputs_key_not_allowed:${key}` }, { status: 400 });
        }
    }
    const crunRefusal = crunInputRefusal(modelRow, inputs);
    if (crunRefusal) return NextResponse.json({ error: crunRefusal }, { status: 400 });
    const providerKey = provider.key();
    if (!providerKey) return NextResponse.json({ error: 'gateway_not_configured' }, { status: 503 });
    // Active capabilities precede source signing/inspection. Both frames pass caller
    // ownership, expiry, MIME sniffing and bounded size/length checks before debit.
    const r2cfg = templateSwap || templateClip || swap || rawKeys.length || rawAssets.length ? r2EnvConfig() : null;
    if (r2cfg && !r2IsConfigured(r2cfg)) return NextResponse.json({ error: 'gateway_not_configured' }, { status: 503 });
    const resolved = await resolveGenerationSources({ authId, references: references.references, record, r2cfg, dbcfg: cfg });
    if (!resolved.ok) {
        const error = templateSwap && ['upload_unreadable', 'upload_dimensions_too_large'].includes(resolved.error) ? 'template_swap_image_size'
            : templateSwap && ['upload_type_mismatch', 'source_type_unsupported'].includes(resolved.error) ? 'template_swap_image_type' : resolved.error;
        return NextResponse.json({ error }, { status: sourceErrorStatus(resolved.error) });
    }
    const { sources } = resolved;
    Object.assign(inputs,resolved.inputs);
    if (catalogTemplate) inputs = { ...inputs, ...crunTemplateProviderInputs(catalogTemplate, resolved.inputs.image_url) };
    if (templateSwap) {
        const imageCheck = checkTemplateSwapImages(sources, swapPeople, swapImages);
        if (!imageCheck.ok) return NextResponse.json({ error: imageCheck.error }, { status: 400 });
        const urls = resolved.inputs.image_url, each = swapImages / swapPeople;
        inputs.elements = Array.from({ length: swapPeople }, (_, person) => ({ frontal_image_url: urls[person * each], reference_image_urls: urls.slice(person * each + 1, person * each + each) }));
        delete inputs.image_url;
    }
    const swapVideo = templateSwap ? await resolveTemplateSwapVideo(templateSwap, record, r2cfg, undefined, swapImages) : templateClip ? await resolveTemplateClipVideo(templateClip, record, r2cfg) : swap ? await resolveSwapVideo(swap, record, r2cfg) : null;
    if (swapVideo && !swapVideo.ok) return NextResponse.json({ error: swapVideo.error }, { status: sourceErrorStatus(swapVideo.error) });
    if (swapVideo) { inputs.video_url = swapVideo.url; sources.video_url = swapVideo.metadata; }

    // Strict records retain resolved source slots so provider preflight can
    // refuse extras. Legacy records keep the shared-control filtering path.
    // Photo-to-video records that require a prompt while the create page calls it optional: fill an empty one.
    const defaultPrompt = hasVeoSource ? DEFAULT_MOTION_PROMPT : record.defaultPrompt;
    if (defaultPrompt && !(typeof inputs.prompt === 'string' && inputs.prompt.trim())) inputs = { ...inputs, prompt: defaultPrompt };
    // A record that needs a frame shape (Crun Kling O1 reference) gets it from the uploaded video's own size, never from the client.
    const modelInputs = withDerivedAspect(record, record.strictInputs ? trimPromptInput(inputs) : declaredInputs(record, inputs, { serverMedia: !!(templateClip || templateSwap || catalogTemplate) }), sources);
    // Some builders pin their one length and ignore this field, but the price follows it: a longer clip needs a model that sells it.
    if (modelId === 'veo-3.1-lite-kie' && modelInputs.duration_seconds !== undefined
        && !lengthsFor(record).includes(modelInputs.duration_seconds)) {
        return NextResponse.json({ error: 'duration_not_supported' }, { status: 400 });
    }
    if ((LONG_VIDEO_SECONDS.includes(modelInputs.duration_seconds) || offersWholeSecond(modelId, modelInputs.duration_seconds))
        && !lengthsFor(record).includes(modelInputs.duration_seconds)) {
        return NextResponse.json({ error: 'duration_not_supported' }, { status: 400 });
    }
    // Refuse before the debit anything the provider request cannot express at
    // the priced unit (a longer clip, an aspect ratio the model lacks, ...).
    const providerCheck = provider.check(record, modelRow, modelInputs);
    if (!providerCheck.ok) return NextResponse.json({ error: providerCheck.error }, { status: 400 });
    if (promptOverLimit(record, modelInputs)) return NextResponse.json({ error: 'inputs_invalid:prompt' }, { status: 400 });
    // ADR-0415: before the debit, and before any supplier sees the words.
    if (childSafetyRefused(modelInputs)) {
        console.error('[generations] refused: child safety', modelId);
        return NextResponse.json({ error: 'child_safety_refused' }, { status: 400 });
    }
    if (childPhotoRefused(modelInputs, references.references.length)) return NextResponse.json({ error: 'child_photo_refused' }, { status: 400 });
    // A missing or malformed catalog price must stop here: arithmetic would read null as 0 and let the job through for free.
    // Templates from the provider's catalog carry their own price, checked with every other one at quotedCredits below.
    if (!catalogTemplate && !isCreditAmount(modelRow.credits_5s)) return priceUnavailable(modelId);
    // Video agent (ADR-0074): a job is accepted only with the Approve ticket the
    // plan route issued for this caller, this exact brief and this price, and
    // with the idempotency key that ticket names, so one plan buys one run.
    if (record.agent) {
        const bad = await checkPlan({ modelInputs, authId, idempotencyKey, credits: priceFor(modelRow, {}, record) });
        if (bad) return NextResponse.json(bad.body, { status: bad.status });
    }
    // A model priced by output size or length caps its sources' pixels/seconds.
    const sourceCheck = checkSource(record, sources);
    if (!sourceCheck.ok) return NextResponse.json({ error: sourceCheck.error }, { status: 400 });
    // The job row records which uploads were used, not the 15-minute URLs.
    // Library sources are recorded by job id under their own name, so the
    // upload sweep (lib/uploadSweep.js), which deletes source_keys, never sees them.
    let storedInputs = resolved.references.length ? {
        ...Object.fromEntries(Object.entries(modelInputs).filter(([key]) => !Object.hasOwn(sources, key) && !(templateSwap && key === 'elements'))),
        references: resolved.references,
    } : modelInputs;
    if (veoI2vHash) storedInputs = { ...storedInputs, veo_i2v: { request_hash: veoI2vHash } };
    if (swapVideo) storedInputs = { ...storedInputs, template_source: swapVideo.identity };
    // A Clip Editor job stores the resolved edit (owned R2 keys, real lengths)
    // and is priced on its output length, never on what the client sent.
    let pricedInputs = modelInputs;
    if (record.edit) {
        // Captions are a new paid path: off until CLIP_EDIT_CAPTIONS_ENABLED is "true"
        // (0225 applied, billed cost checked, docs/editor/CAPTIONS.md).
        if (modelInputs.captions !== undefined && !clipCaptionsEnabled(process.env)) {
            return NextResponse.json({ error: 'captions_unavailable' }, { status: 400 });
        }
        // Slow motion is a new paid path with a placeholder price: off until CLIP_EDIT_SLOW_ENABLED is "true"
        // (0237 applied, fal's billed cost read, docs/editor/SPEED.md). Checked before any lookup or debit.
        if (Array.isArray(modelInputs.clips) && modelInputs.clips.some((c) => c && typeof c === 'object' && c.slow !== undefined)
            && !clipSlowEnabled(process.env)) {
            return NextResponse.json({ error: 'slow_unavailable' }, { status: 400 });
        }
        let resolved;
        try {
            resolved = await resolveEdit(authId, modelInputs, editDeps(cfg, r2EnvConfig()));
        } catch (err) {
            console.error('[generations] edit lookup failed:', err && err.message);
            return NextResponse.json({ error: 'edit_lookup_failed' }, { status: 502 });
        }
        if (!resolved.ok) return NextResponse.json({ error: resolved.error }, { status: resolved.status });
        storedInputs = { edit: resolved.edit };
        // Billed units, not raw seconds: a many-clip edit costs us per step
        // (lib/clipEdit.js editUnits), and priceFor multiplies the catalog's
        // credits_5s by the unit count either way.
        pricedInputs = { duration_seconds: editUnits(resolved.edit) * UNIT_SECONDS };
    }

    // An enabled net ceiling takes precedence over the legacy gross-price equality check.
    // Both fields are still type-validated; without an enabled ceiling, preserve the exact check.
    const seedance25Billing = seedance25Offer(modelId) ? seedance25Bill(modelId, modelRow.credits_5s, sources) : null;
    if (seedance25Billing && !seedance25Billing.ok) return NextResponse.json({ error: seedance25Billing.error }, { status: 400 });
    if (seedance25Billing) {
        if (confirmedCredits === undefined) return NextResponse.json({ error: 'confirmed_credits_required' }, { status: 400 });
        const { ok: _ok, ...billing } = seedance25Billing;
        storedInputs = { ...storedInputs, seedance25_billing: { ...billing, request_hash: seedance25Hash } };
    }
    if (catalogTemplate) storedInputs = { ...storedInputs, catalog_template_billing: catalogTemplate.billing };
    // S5: the admitted key and confirmed price are stored so a replay can be compared with them.
    if (templateSwap && swapDispatch && keyedSwitch) storedInputs = { ...storedInputs, template_swap_choice: { key: swapOption.key, confirmed_credits: confirmedCredits ?? null } };
    const quotedCredits = catalogTemplate?.credits ?? (seedance25Billing ? seedance25Billing.credits : priceFor(modelRow, pricedInputs, record));
    if (nativeTrial && quotedCredits !== nativeTrial.credits) return priceUnavailable(modelId);
    if ((privateLite || record.lite4k) && (quotedCredits !== liteProof.confirmed_credits || modelInputs.resolution !== '4k'
        || modelInputs.duration_seconds !== 4)) return priceUnavailable(modelId);
    if (!isCreditAmount(quotedCredits)) return priceUnavailable(modelId);
    if (catalogTemplate && confirmedCredits === undefined) return NextResponse.json({ error: 'confirmed_credits_required' }, { status: 400 });
    // A swap on a row with its own price always has its confirmed price compared: a ceiling may not stand in for the price shown.
    const ownPriceSwap = !!swapDispatch && swapDispatch.row.credits_5s !== templateSwap.modelRow.credits_5s;
    if ((maxCharge === undefined || seedance25Billing || catalogTemplate || ownPriceSwap || keyedSwap) && confirmedCredits !== undefined && confirmedCredits !== quotedCredits) {
        return NextResponse.json({
            error: 'credit_confirmation_mismatch',
            confirmed_credits: confirmedCredits,
            expected_credits: quotedCredits,
        }, { status: 409 });
    }

    // 2. Resolve users.id from auth_id.
    let userId;
    try {
        const userRows = await select(
            'users',
            { columns: 'id', filter: `auth_id=eq.${encodeURIComponent(authId)}` },
            cfg,
        );
        userId = Array.isArray(userRows) && userRows[0] && userRows[0].id;
    } catch (err) {
        console.error('[generations] user lookup failed:', err);
        return NextResponse.json({ error: 'user_lookup_failed' }, { status: 502 });
    }
    if (!userId) return NextResponse.json({ error: 'user_not_provisioned' }, { status: 409 });

    // Video agent: is the runner free? Asked before the debit, so "busy" or "offline" charges nothing.
    if (record.agent) {
        const full = await checkCapacity({ userId, idempotencyKey, modelId, narrationText: modelInputs.narration_text, cfg });
        if (full) {
            return NextResponse.json(full.body, { status: full.status, headers: full.retryAfter ? { 'retry-after': String(full.retryAfter) } : undefined });
        }
    }

    // A composite job whose account has had too many refunded in a day waits for the day to turn (M-07).
    const refundsGate = await compositeRefundGate({ rpc, cfg, userId, modelId });
    if (refundsGate) {
        return NextResponse.json(refundsGate.body, { status: refundsGate.status, headers: { 'retry-after': String(refundsGate.retryAfter) } });
    }

    // 3. Debit atomically. Creates jobs row too. Price = catalog unit price
    //    times the validated unit count; never a client-supplied number.
    let credits = quotedCredits;
    // ADR-0072: the template this started from, recorded on the job for the Popular ranking only. It is believed only if it names a
    // real template that belongs to this model, it never reaches a provider (the provider gets storedInputs / modelInputs below),
    // and a bad or missing one is simply ignored.
    const presetId = swap || templateClip || templateSwap ? null : templateStartId(body && body.preset, modelId);
    const jobInputs = { ...storedInputs, ...(ownerProof || privateFramePair ? { owner_proof: true } : {}), ...(presetId ? { preset_id: presetId } : {}),
        ...(templateCheck.metadata ? { template_fidelity: { ...templateCheck.metadata, request_hash: requestHash } } : {}) };
    // Only authenticated ownership + key proves a replay. Malformed reads are unknown.
    async function existingJob() {
        const rows = await select('jobs', {
            columns: 'id', filter: `user_id=eq.${encodeURIComponent(userId)}&idempotency_key=eq.${encodeURIComponent(idempotencyKey)}`, limit: 1,
        }, cfg);
        if (!Array.isArray(rows) || (rows.length && !rows[0]?.id)) throw new Error('invalid job lookup');
        return rows.length > 0;
    }
    // Durable dispatch is source-free: readGenerationSources converts unified
    // references into rawKeys/rawAssets, and source validation has already run.
    // Never pass reference jobs to the separate 0243 strict-payload replay contract.
    const effectiveMaxCharge = maxCharge ?? requestedMaxCharge;
    if (falDispatchEnabled(process.env) && modelRow.provider === 'fal' && modelRow.modality === 'text-to-image'
        && !rawKeys.length && !rawAssets.length) {
        return admitFalDispatch({ userId, key: idempotencyKey, model: modelRow, record,
            inputs: modelInputs, jobInputs, free: freeAllowanceOn, maxCharge, existingJob,
            cfg, onCommitted: publishFalDispatchWakeup });
    }
    let debit = null;
    let allowanceKind = 'none';
    // ADR-0069: allowance and zero-credit job are atomic. No allowance falls through to paid debit;
    // after a lost acknowledgement ledger_debit finds the existing job by key.
    if (!ownerProof && freeAllowanceOn && Number(modelRow.free_allowance_per_day) > 0) {
        const allowance = await takeFreeJobDetailed({
            cfg, authId, userId, key: idempotencyKey, modelId: templateSwap ? modelRow.id : modelId, inputs: jobInputs,
            limit: effectiveLimit, windowSeconds: RATE_WINDOW_SECONDS,
        });
        allowanceKind = allowance.kind;
        debit = allowance.kind === 'ambiguous' && effectiveMaxCharge !== undefined ? null : allowance.result;
        if (debit && debit.free) credits = 0;
    }
    // Enforce the client ceiling on the paid path even while the rollout switch is off.
    // A successfully taken free allowance incurs no paid debit and must still fit a zero ceiling.
    if (!debit && effectiveMaxCharge !== undefined && credits > effectiveMaxCharge) {
        try {
            if (!await existingJob()) {
                if (allowanceKind === 'ambiguous') return NextResponse.json({ error: 'admission_unknown' }, { status: 503 });
                return NextResponse.json({ error: 'price_changed', expected_credits: credits, max_charge_credits: effectiveMaxCharge }, { status: 409 });
            }
            // The debit's replay branch returns the original job without charging again.
        } catch {
            return NextResponse.json({ error: 'admission_unknown' }, { status: 503 });
        }
    }
    try {
        // The video agent debits through a guarded RPC that holds the
        // "one run in the making per account" rule atomically with the insert
        // (F-04): checkCapacity above is only responsive feedback now. Every
        // other model keeps the plain debit.
        if (!debit) debit = await rpc(record.agent ? 'ledger_debit_video_agent' : 'ledger_debit', {
            p_user_id: userId,
            p_idempotency_key: idempotencyKey,
            p_credits: credits,
            p_reason: 'debit:generation',
            p_model_id: templateSwap ? modelRow.id : modelId,
            p_inputs: jobInputs,
            // Authoritative rate limit, counted under the same row lock as
            // the insert (0030). The RPC above is only the cheap early 429.
            p_limit_per_window: effectiveLimit,
            p_window_seconds: RATE_WINDOW_SECONDS,
        }, cfg);
    } catch (err) {
        const spend = providerSpendError(err);
        if (spend) return NextResponse.json(providerSpendBody(spend), {
            status: spend.status, headers: { 'retry-after': String(spend.retryAfter) },
        });
        console.error('[generations] ledger_debit failed:', err);
        return NextResponse.json({ error: 'debit_failed' }, { status: 502 });
    }
    if (debit && debit.ok === false && debit.code === 'RATE_LIMITED') {
        const retryAfter = Math.max(1, Math.min(600, Number(debit.retry_after_seconds) || RATE_WINDOW_SECONDS));
        return new NextResponse(
            JSON.stringify({ error: 'rate_limited', limit: debit.limit, count: debit.count, retry_after_seconds: retryAfter }),
            { status: 429, headers: { 'content-type': 'application/json', 'retry-after': String(retryAfter) } },
        );
    }
    if (debit?.ok === false && debit.code === 'PROVIDER_ADMISSION_PAUSED') {
        const retryAfter = Math.max(1, Math.min(600, Number(debit.retry_after_seconds) || 60));
        return NextResponse.json({ error: 'provider_admission_paused' }, {
            status: 503, headers: { 'retry-after': String(retryAfter) },
        });
    }
    const spendLimit = providerSpendLimit(debit);
    if (spendLimit) return NextResponse.json(providerSpendBody(spendLimit), {
        status: spendLimit.status, headers: { 'retry-after': String(spendLimit.retryAfter) },
    });
    // Two identical swaps can straddle activation or rollback and pick different private models: answer with the stored job.
    if (templateSwap && debit?.ok === false && debit.code === 'IDEMPOTENCY_CONFLICT') {
        const replay = await replayTemplateSwapClip(authId, body, cfg, { r2cfg: r2EnvConfig() });
        if (replay) return NextResponse.json(replay.body, { status: replay.status });
    }
    if (!debit || debit.ok === false) {
        const status = debit?.code === 'IDEMPOTENCY_CONFLICT' || debit?.code === 'VIDEO_AGENT_IN_PROGRESS' ? 409
            : debit && debit.code === 'INSUFFICIENT_BALANCE' ? 402
            : debit && (debit.code === 'ACCOUNT_FROZEN' || debit.code === 'ACCOUNT_ON_HOLD') ? 403 : 400;
        // Don't leak DB/RPC messages to the client — log server-side only.
        if (debit && debit.message) console.error('[generations] debit rejected:', debit.code, debit.message);
        // Convert DB SCREAMING_SNAKE across the trust boundary to snake_case.
        const debitCode = debit && debit.code ? String(debit.code).toLowerCase() : 'debit_rejected';
        return NextResponse.json({ error: debitCode }, { status });
    }

    const jobId = debit.job_id;
    const idempotent = debit.idempotent;
    if ((rawKeys.length || rawAssets.length) && jobId) {
        // Recorded before the provider call: a job that spends money on
        // someone's likeness must carry the statement that allowed it.
        try {
            const noted = await rpc('job_consent_attested', { p_job_id: jobId }, cfg);
            if (!noted || noted.ok !== true) console.error('[generations] consent not recorded:', noted && noted.code);
        } catch (err) {
            console.error('[generations] consent record failed:', err);
        }
        // The same statement, kept once at account level with the AUP version
        // it was made under (ADR-0058 decision 7): the record a provider's
        // "verify and retain rights in user-uploaded content" clause asks for.
        try {
            const attested = await rpc('attest_upload_rights', { p_user_id: userId, p_version: RIGHTS_ATTESTATION_VERSION }, cfg);
            if (!attested || attested.ok !== true) console.error('[generations] rights attestation not recorded:', attested && attested.code);
        } catch (err) {
            console.error('[generations] rights attestation failed:', err);
        }
    }
    const balanceAfter = debit.balance_after;

    // Idempotent replay — job already exists. Don't resubmit to fal; return
    // the existing shape. The state may be anywhere from DEBITED through
    // STORED; the client polls to learn.
    if (idempotent) {
        return NextResponse.json({ job_id: jobId, idempotent: true, balance_after: balanceAfter });
    }

    const submitOptions = { faceIdentity: !templateSwap && (appRuntimeFlag('templateFaceWording')
        && !!templateCheck.metadata && modelId === 'kling-3.0-i2v' && resolved.references.some(r => r.slot === 'image')) };
    return finishGenerationSubmit({ templateSwap: !!templateSwap, submitOptions, jobId, userId, credits, modelRow, ownRoute, offerRoutes, rawKeys, rawAssets, record, modelInputs, storedInputs, publicHost, sources, provider, providerKey, balanceAfter, debit }, cfg);
}
