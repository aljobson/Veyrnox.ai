'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gatewayFetch, makeIdempotencyKey, notifyBalanceChanged, GatewayError } from './gateway';
import { pushJobHistory } from './jobHistory';
import { useStudioJobs } from './useStudioJobs';
import { useFreeAllowance } from './useFreeAllowance';
import { freeLeftFor } from './freeAllowance';
import { allocationSnapshot } from './imageBatch';
import { cachedSources, fileIdentity, keepUpload, submitTemplate, templateInputs, templateRun, templateRunDead } from './templateGenerate';
import { TEMPLATE_PROMPT_MAX } from './templateDraft';
import { mediaGenerationSources } from './chatMedia';
import { normalizeTemplateClipPrompt, validTemplateClipPrompt } from '../../../lib/templateClipPrompt.mjs';
import { uploadSourceFile } from './uploadSourceFile';
import { jobHistoryLabels } from './templatePromptVisibility.js';

// The template page's Generate (ADR-0120 amendment 1): Create's submit for one item with nothing attached. The run keeps
// its idempotency key across a retry of the same request, the quote caps the charge, a price change asks to confirm,
// and any change to the request drops the continuation. With a photo it is the one start image, uploaded once, sent with
// the rights tick Create records on the job.
export function useTemplateGenerate({ preset, model, prompt, aspect, aspectOptions, durationSeconds, unitCost, photo = null, photos, requiredCount = 0, needsPhoto = false, preparing = false, templateClip = null }) {
  const [balance, setBalance] = useState(null);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const [batchView, setBatchView] = useState(null);
  const onUnreachable = useCallback(() => setError({ code: 'poll_unreachable' }), []);
  const { jobs, generating, startJobs, clearJobs } = useStudioJobs({ onUnreachable });
  const freeMap = useFreeAllowance();
  const continuation = useRef(null);
  const inFlight = useRef(false);
  const uploaded = useRef({});
  const files = photos || (photo ? [photo] : []);
  const photoToken = files.map(fileIdentity);
  const identity = JSON.stringify([model?.id, templateClip ? normalizeTemplateClipPrompt(prompt) : prompt, aspect, durationSeconds, preset.id, photoToken, templateClip?.id]);
  const activeBatch = batchView?.identity === identity ? batchView : null;
  const quote = activeBatch?.quote ?? allocationSnapshot(activeBatch ?? { accepted: [null], unknown: new Set() }, activeBatch?.unit ?? unitCost, model ? freeLeftFor(freeMap, model.id) : 0);
  const payable = quote.payable ?? quote.total;
  const promptBlocked = templateClip ? !validTemplateClipPrompt(prompt) : (!prompt.trim() || prompt.trim().length > (model?.promptMax || TEMPLATE_PROMPT_MAX));
  // While a replacement photo is being prepared the page keeps this mounted (a running job stays on screen) but cannot submit.
  const photoBlocked = preparing || (requiredCount ? files.length !== requiredCount || files.some(file => !file) : needsPhoto && !photo);

  // Signed out: Generate stays pressable and asks for sign-in then, never on page load.
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    let live = true;
    const load = async () => {
      // A background read: a signed-out visitor browsing templates is not asked to sign in until they press Generate (QA 2026-12-06).
      try { const b = await gatewayFetch('/balance', { promptOnAuth: false }); if (live) { setBalance(b.balance); setSignedOut(false); } }
      catch (e) {
        if (!live) return;
        if (e instanceof GatewayError && e.status === 401) setSignedOut(true);
        else setBalance(null);
      }
    };
    load();
    window.addEventListener('focus', load);
    window.addEventListener('veyrnox:balance-changed', load);
    return () => { live = false; window.removeEventListener('focus', load); window.removeEventListener('veyrnox:balance-changed', load); };
  }, []);

  // Changing any input drops the quote and the continuation, even if it is changed back.
  useEffect(() => {
    if (!continuation.current || continuation.current.identity === identity) return;
    continuation.current = null;
    setBatchView(null);
    setError(null);
  }, [identity]);

  async function generate() {
    if (signedOut) { window.dispatchEvent(new CustomEvent('veyrnox:auth-required')); return; }
    if (inFlight.current || sending || generating || !model || balance == null || payable > balance || promptBlocked || photoBlocked) return;
    inFlight.current = true;
    const clickedAt = Date.now();
    setError(null);
    setSending(true);
    const run = templateRun(continuation.current, identity, unitCost, makeIdempotencyKey);
    continuation.current = run;
    const presentation = {
      model_name: model.name,
      duration_seconds: model.kind === 'video' ? durationSeconds : undefined,
      ...(aspectOptions.length ? { aspect_ratio: aspect } : {}),
    };
    const inputs = templateClip ? { duration_seconds: 5, prompt: normalizeTemplateClipPrompt(prompt) } : templateInputs(preset, model, { prompt, aspect, durationSeconds, aspectOptions, withPhoto: files.some(Boolean) });
    let result;
    try {
      result = await submitTemplate({ run, quote, model, preset, inputs, templateClip, makeKey: makeIdempotencyKey, deps: {
        gatewayFetch,
        sources: files.length ? () => cachedSources(uploaded.current, JSON.stringify([model.id, photoToken]), () => mediaGenerationSources(model, { image: files.map(file => ({ file })) }, uploadSourceFile)) : null,
        freeAllowance: async () => { const r = await gatewayFetch('/free-allowance'); return r?.enabled ? r.left : {}; },
        onJob: (submitted, credits) => {
          startJobs({ job_id: submitted.job_id, state: 'queued', credits, model_id: model.id, ...presentation });
          pushJobHistory({ idempotent: submitted.idempotent, recovering: run.unknown.has(0), job_id: submitted.job_id, model_id: model.id, credits, submitted_at: clickedAt, ...jobHistoryLabels(preset, prompt) });
          if (submitted.balance_after != null) setBalance(submitted.balance_after);
        },
      } });
    } finally {
      inFlight.current = false;
    }
    if (!keepUpload(result.error)) uploaded.current = {};
    if (run.accepted.some(Boolean)) notifyBalanceChanged();
    if (result.error) {
      setError(result.error);
      if (templateRunDead(run, result.error)) continuation.current = null;
    } else continuation.current = null;
    setBatchView(continuation.current ? { ...continuation.current } : null);
    setSending(false);
  }

  const confirming = Boolean(activeBatch?.confirm);
  return {
    jobs, generating, sending, error, quote, confirming, balance, promptBlocked, photoBlocked,
    canGenerate: !!model && !promptBlocked && !photoBlocked && !sending && !generating && (signedOut || (balance != null && payable <= balance)),
    generate, clear: () => { clearJobs(); setError(null); },
  };
}
