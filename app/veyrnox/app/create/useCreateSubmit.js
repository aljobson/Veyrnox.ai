'use client';
/* eslint-disable react-hooks/immutability -- These arguments alias caller-owned useRef objects, not immutable props. Keep the extracted effects and submit body verbatim. */
import { tOr } from '../../../../lib/i18n/translate.mjs';
import { finishingCopy } from '../../../../lib/i18n/messages/motion/finishing.mjs';
import { useCallback, useEffect } from 'react';
import { gatewayFetch, GatewayError, makeIdempotencyKey, notifyBalanceChanged } from '../../_lib/gateway';
import { sourceList } from '../../../../lib/generationSourceSlots.mjs';
import { templatePhotoError, templateBoundPrompt, fidelityTemplateId } from '../../../../lib/templateClientContract';
import { LOCAL_ERRORS, errorFor } from './createErrors';
import { getJourney, trackJourneyJob } from '../../_lib/veyJourneyStore';
import { createBatch, sendInOrder, inputsForIndex, submitErrorCode, allocationSnapshot, batchNote } from '../../_lib/imageBatch';
import { settingsInputs } from '../../_lib/generationSettings';
import { mediaGenerationSources } from '../../_lib/chatMedia';
import { templateStartIdFor } from '../../../../lib/templateStartCheck';
import { pushJobHistory, resizeJobHistoryBatch } from '../../_lib/jobHistory';
import { writeGenerationReplay } from '../../_lib/generationReplay.mjs';
import { jobHistoryLabels } from '../../_lib/templatePromptVisibility';
import { freeLeftFor } from '../../_lib/freeAllowance';
import { writeVideoSoundContinuation } from '../../_lib/resultContinuation';

export function useCreateSubmit({
    setBalance, prompt, fidelity, photoContract, templateImageCount, sources, setAttachNotice, t, cinemaOn, characterOn,
    modelId, draftRecovery, attachConverting, sourcesConverting, inFlight: inFlightRef, sending, generating, model, balance, payable,
    unsupportedSource, setError, catalogStatus, sourceBlocked, templateData, templateBlocked, animationMismatch, needsReattach,
    overLimit, missingSource, missingConsent, missingPrompt, promptTooLong, promptLimit, number, missingVoice, invalidAudioDuration, setSending,
    duration, isShort, aspectOptions, aspect, continuation: continuationRef, formIdentity, n, unitCost, quote, finalPrompt, activeTier, audioEnabled, promptInputs, seed,
    negative, voice, audioDuration, loop, uploadSource, strictOwnerProofSources, presetParam, startJobs, addJob,
    activeTemplate, keptTemplate, reloadCatalog, setBatchView, clearJobs, setContinuationError, job, router
}) {
  const inFlight = inFlightRef;
  const continuation = continuationRef;

  // ── balance fetch + focus revalidation ────────────────────────────
  const loadBalance = useCallback(async () => {
    try {
      const b = await gatewayFetch('/balance');
      setBalance(b.balance);
    } catch (e) {
      if (e instanceof GatewayError && e.status === 401) return;
      setBalance(null);
    }
  }, []);

  useEffect(() => {
    loadBalance();
    const onFocus = () => loadBalance();
    const onBalance = () => loadBalance();
    window.addEventListener('focus', onFocus);
    window.addEventListener('veyrnox:balance-changed', onBalance);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('veyrnox:balance-changed', onBalance);
    };
  }, [loadBalance]);

  // Template-specific preparation happens before upload and is frozen on the run for retries.
  const uneditedTemplate = prompt === fidelity?.sourcePrompt;
  const prepareTemplateRun = useCallback(async (inputs) => {
    if (photoContract) {
      if ((templateImageCount > photoContract.requiredReferences.imageMax || (photoContract.class === 'bound' && templateImageCount !== photoContract.slotCount)) || Object.entries(sources).some(([slot, value]) => slot !== 'image' && sourceList(value).length)) {
        const error = new Error('template_references_invalid');
        error.name = 'GatewayError'; error.code = 'template_references_invalid'; throw error;
      }
      for (const source of sourceList(sources.image)) {
        if (!source.file) continue;
        let bitmap;
        let problem;
        try {
          bitmap = await createImageBitmap(source.file);
          problem = templatePhotoError(photoContract, bitmap.width, bitmap.height, templateImageCount);
        } catch { /* Unknown dimensions: let server media inspection decide. */ }
        finally { bitmap?.close(); }
        if (problem) {
          setAttachNotice(t(problem));
          const error = new Error('template_references_invalid');
          error.name = 'GatewayError'; error.code = 'template_references_invalid'; throw error;
        }
      }
    }
    if (uneditedTemplate && !cinemaOn && !characterOn) {
      inputs.prompt = templateBoundPrompt(fidelity, inputs.prompt, modelId, templateImageCount);
    }
    const templateId = uneditedTemplate && !cinemaOn && !characterOn && (fidelity?.class !== 'bound' || templateImageCount === fidelity.slotCount)
      ? fidelityTemplateId(fidelity, inputs.prompt, modelId, inputs) : undefined;
    if (templateId && inputs.negative_prompt) inputs.negative_prompt = inputs.negative_prompt.slice(0, fidelity.negativeMax ?? 2000).trimEnd();
    return templateId;
  }, [photoContract, templateImageCount, sources, t, uneditedTemplate, fidelity, cinemaOn, characterOn, modelId]);

  // ── submit ────────────────────────────────────────────────────────
  // N outputs are N separate generations: each its own key, debit, refund path
  // and job. Sent one at a time; the first failure stops the rest, and none is
  // ever retried under a new key.
  async function onSubmit() {
    if (draftRecovery.restoring || draftRecovery.blocked || attachConverting || sourcesConverting) return;
    const stillCurrent = draftRecovery.transferCurrent || (() => true);
    if (!stillCurrent()) return;
    if (inFlight.current || sending || generating || !model || balance == null || payable > balance) return;
    if (unsupportedSource) { setError(LOCAL_ERRORS.source_type_unsupported); return; }
    if (catalogStatus !== 'live' || sourceBlocked) return;
    if (templateData && templateBlocked) return;
    inFlight.current = true;
    if (model.gated) { inFlight.current = false; setError(LOCAL_ERRORS.model_gated); return; }
    if (animationMismatch) { inFlight.current = false; setError(LOCAL_ERRORS.source_required); return; }
    if (needsReattach) { inFlight.current = false; setError(LOCAL_ERRORS.source_reattach_required); return; }

    if (overLimit) { inFlight.current = false; setError(LOCAL_ERRORS.source_count_exceeded); return; }
    if (missingSource) { inFlight.current = false; setError(LOCAL_ERRORS.source_required); return; }
    if (missingConsent) { inFlight.current = false; setError(LOCAL_ERRORS.consent_required); return; }
    if (missingPrompt) { inFlight.current = false; setError(LOCAL_ERRORS.inputs_invalid_prompt_missing); return; }
    if (promptTooLong) { inFlight.current = false; setError({ ...LOCAL_ERRORS.inputs_invalid_prompt_too_long, max: number(promptLimit) }); return; }
    if (missingVoice) { inFlight.current = false; setError(LOCAL_ERRORS.inputs_invalid_voice_description); return; }
    if (invalidAudioDuration) { inFlight.current = false; setError(LOCAL_ERRORS.inputs_invalid_duration); return; }
    setError(null);
    setSending(true);
    // The running clock counts from the click: uploads and the request itself are part of the wait (paid QA 2026-12-06).
    const clickedAt = Date.now();
    const submittedTask = getJourney().task;
    const submittedPresentation = {
      model_name: model.name,
      duration_seconds: model.kind === 'video' ? Number(duration.replace('s', '')) : undefined,
      ...(isShort ? { aspect_ratio: '9:16' } : aspectOptions.length ? { aspect_ratio: aspect } : {}),
    };
    const run = (continuation.current?.identity === formIdentity ? continuation.current : null) ?? { ...createBatch(n, () => makeIdempotencyKey()), identity: formIdentity, unit: unitCost, swap: model.swap };
    // A batch id groups the Ready card; it is not an idempotency key and is never sent to the server.
    run.batchId ??= n > 1 ? `batch-${crypto.randomUUID()}` : null;
    continuation.current = run;
    run.quote = quote;
    run.confirm = false;
    const keys = run.keys;
    // An Auto Short takes only its topic; the pipeline picks the format.
    const inputs = isShort ? { topic: prompt.trim() } : {
      prompt: finalPrompt(),
      aspect_ratio: aspectOptions.length ? aspect : undefined,
      ...promptInputs,
      audio_enabled: model.audioOptions?.length > 1 ? audioEnabled : undefined,
      resolution: activeTier && activeTier.id !== model.resolutionTiers.base ? activeTier.id : undefined,
      duration_seconds: !model.swap && model.kind === 'video' ? Number(duration.replace('s', '')) : undefined,
      ...settingsInputs(model, { seed, negative, voice, duration: audioDuration, loop }),
    };
    // strip undefined so server sees a clean object
    Object.keys(inputs).forEach((k) => inputs[k] === undefined && delete inputs[k]);

    let failureCode = null;
    try {
      if (!run.inputs && templateData) run.templateId = await prepareTemplateRun(inputs);
      // Only the slots this model takes; a leftover upload from another model stays local.
      // Each file is uploaded once and its key reused by every request.
      if (!stillCurrent()) return;
      run.sources ??= await mediaGenerationSources(model, sources, uploadSource, { strict: strictOwnerProofSources });
      run.inputs ??= inputs;
      const { references, source_keys, source_assets } = run.sources;
      const anySource = source_keys.length + source_assets.length > 0;
      const { started, error: failure } = await sendInOrder(n, async (i) => {
        const requireCurrent = () => { if (!stillCurrent()) throw new Error('account_changed'); };
        requireCurrent();
        const submitted = await gatewayFetch('/generations', {
          beforeSend: requireCurrent,
          method: 'POST',
          body: JSON.stringify({
            model_id: modelId, swap: run.swap, idempotency_key: keys[i], inputs: inputsForIndex(run.inputs, i, n),
            max_charge_credits: quote.ceilings[i],
            preset: templateStartIdFor(presetParam, templateData, modelId) || undefined,
            template_id: run.templateId,
            references,
            consent: anySource ? true : undefined,
          }),
        });
        // A job that took a free allowance (ADR-0069) cost nothing; the server says so.
        const jobCredits = submitted.free_allowance === true ? 0 : run.unit;
        // The first accepted job replaces the previous click's jobs.
        (i === 0 ? startJobs : addJob)({ job_id: submitted.job_id, state: 'queued', credits: jobCredits, model_id: modelId, ...submittedPresentation });
        if (i === 0) trackJourneyJob(submitted.job_id, model.kind, submittedTask);
        pushJobHistory({
          idempotent: submitted.idempotent, recovering: run.unknown.has(i), job_id: submitted.job_id, submitted_at: clickedAt,
          model_id: modelId,
          credits: jobCredits,
          ...(run.batchId ? { batch_id: run.batchId, batch_size: n, batch_index: i } : {}),
          ...jobHistoryLabels(activeTemplate || keptTemplate, prompt),
        });
        // Replay is optional UX metadata. History is already durable before this best-effort write.
        writeGenerationReplay({ job_id: submitted.job_id, model_id: modelId,
          ...(activeTemplate && prompt === activeTemplate.prompt ? { preset: activeTemplate.id } : { prompt }) });
        if (submitted.balance_after != null) setBalance(submitted.balance_after);
        return submitted;
      }, run, makeIdempotencyKey);
      if (started > 0) notifyBalanceChanged();
      if (failure) {
        if (run.batchId && started > 0 && started < n) resizeJobHistoryBatch(run.batchId, started);
        const err = errorFor(failure);
        const code = submitErrorCode(err.code);
        failureCode = code;
        // A refused price (price_changed, or credit_confirmation_mismatch when the ceiling is off) means the catalog figure is stale: read it again.
        if (code === 'price_changed' || code === 'credit_confirmation_mismatch') reloadCatalog();
        if ((code === 'price_changed' || code === 'credit_confirmation_mismatch') && Number.isInteger(err.expectedCredits) && err.expectedCredits >= 0) {
          // Await a fresh allowance before freezing the confirmation; never reuse the stale banner.
          let fresh = {};
          try { const reply = await gatewayFetch('/free-allowance'); fresh = reply?.enabled ? reply.left : {}; } catch { /* paid quote is safe */ }
          run.unit = err.expectedCredits;
          run.quote = allocationSnapshot(run, run.unit, freeLeftFor(fresh, modelId));
          run.confirm = true;
        } else run.quote = null;
        if (model.kind === 'video' && n > 1) {
          const key = submitErrorCode(code) === 'outcome_unknown' ? 'batchUnknown' : 'batchStopped';
          const note = tOr(t, 'app.workflow.finish.' + key, finishingCopy[key],
            { started:number(started), total:number(n), next:number(started+1) });
          setError({ ...err, code, note });
        } else setError({ ...err, code, note: batchNote(started, n, code) });
      } else continuation.current = null;
    } catch (e) {
      const err = errorFor(e);
      failureCode = submitErrorCode(err.code);
      setError(err);
    } finally {
      // A definitive failure with no accepted or uncertain items needs a new batch key.
      if (failureCode && !run.accepted.some(Boolean) && !run.confirm && !run.unknown.size && failureCode !== 'outcome_unknown') continuation.current = null;
      inFlight.current = false;
      setBatchView(continuation.current ? { ...continuation.current } : null);
      setSending(false);
    }
  }

  // Leaves the running jobs to finish in the background (JobWatcher announces
  // them); the charge stands, so this never claimed to cancel anything.
  function cancel() {
    continuation.current = null;
    setBatchView(null);
    clearJobs();
    setError(null);
  }

  function continueWithGeneratedSound() {
    setContinuationError('');
    const saved = writeVideoSoundContinuation(window.sessionStorage, {
      jobId: job?.job_id,
      assetUrl: job?.asset_url,
      duration: Number(job?.duration_seconds),
    });
    if (!saved) {
      setContinuationError(t('app.create.soundHandoffError'));
      return;
    }
    router.push('/app/create?model=mmaudio-v2-video&continue=faceless-sound');
  }


  return { onSubmit, cancel, continueWithGeneratedSound };
}
