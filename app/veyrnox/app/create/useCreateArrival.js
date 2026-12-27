'use client';
/* eslint-disable react-hooks/immutability -- These arguments alias caller-owned useRef objects, not immutable props. Keep the extracted effects and submit body verbatim. */
import { useEffect, useRef, useState } from 'react';
import { currentFinish, finishPlan, nativeEndpoints } from '../../_lib/referencePlan.mjs';
import { applySwapScene } from '../../_lib/swapSceneForm';
import { sourceList, generationSlotKind, generationSourceState } from '../../../../lib/generationSourceSlots.mjs';
import { internalModelId } from '../../../../lib/publicModelIds.js';
import { musicArrivalHref } from '../../../../lib/musicOnlyModels.js';
import { templateModelId } from '../../_lib/tokens';
import { takeStudioDraft, takeVideoDraft } from '../../_lib/landingDraft';
import { templateArrival, resolveTemplateDraft } from '../../_lib/templateDraft';
import { hasTemplateMediaHandoff, templateMediaHandoffMatches, takeTemplateMediaHandoff, clearTemplateMediaHandoff } from '../../_lib/templateMediaHandoff';
import { takeVideoSoundContinuation } from '../../_lib/resultContinuation';
import { oddlingPortrait, buildOddlingAnimationPrompt } from '../../_lib/oddlingStudio';
import { sanitizeOddlingPicks } from '../../_lib/character';
import { fetchTemplate } from '../../_lib/useTemplates';
import useCreateDraftRecovery from '../../_lib/useCreateDraftRecovery';
import { DEFAULT_CINEMA } from '../../_lib/cinema';
import { starterModel } from '../../_lib/starterModels';
import { imageTemplateNeedsPhoto } from '../../_lib/imageTemplateModels.js';
import { readGenerationReplay } from '../../_lib/generationReplay.mjs';
import { guidedToolById } from '../../_lib/tools';

export function useCreateArrival({
    swap, sourceEpoch: sourceEpochRef, setModelId, setGoal, setDuration, setPrompt, setPresetParam, setTemplateData, setConsent,
    setAnimationPortrait, setCinemaOn, setCharacterOn, setSeed, setNegative, setSources, incomingDraft: incomingDraftRef, arrivalApplied: arrivalAppliedRef,
    setStrictVideo, arrivalLoading, arrivalModels, readyArrival, catalogModels, urlModel: urlModelRef, setAttachNotice, translation, setPlannedFollowup, incomingAspect: incomingAspectRef,
    setCharacter, setOddlingTransfer, setPortraitStatus, models, modelId, sources, goal, typed, duration, aspect, count, seed,
    negative, voice, audioDurations, cinemaOn, cinema, characterOn, character, setRecoveredPrompt, chooseModel, setAspect,
    setCount, setVoice, setAudioDurations, setCinema, setTier, setResolution, setVideoSound, clearJobs, setError, attachSeq: attachSeqRef,
    setAttachConverting, setAccountEpoch, catalogLoading, catalogLive, templateData, setMissingModel
}) {
  const sourceEpoch = sourceEpochRef;
  const incomingDraft = incomingDraftRef;
  const arrivalApplied = arrivalAppliedRef;
  const urlModel = urlModelRef;
  // UAT I-3: the id the link carried (?model=veo-3.1-a1), not the internal id it maps to (veo-3.1-kie).
  const linkModel = useRef('');
  const incomingAspect = incomingAspectRef;
  const [finishing, setFinishing] = useState(null);
  const attachSeq = attachSeqRef;

  useEffect(() => {
    if (!swap.scene) return;
    sourceEpoch.current += 1;
    applySwapScene(swap.scene, { setModelId, setGoal, setDuration, setPrompt });
    setPresetParam(null); setTemplateData(null); setConsent(false); setAnimationPortrait(null);
    setCinemaOn(false); setCharacterOn(false); setSeed(''); setNegative('');
    setSources(current => { for (const item of Object.values(current).flatMap(sourceList)) if (item.file) URL.revokeObjectURL(item.previewUrl); return {}; });
  }, [swap.scene]);

  // ?model=<id> from landing tiles / hero cards. Read once on mount —
  // avoids the Suspense boundary useSearchParams demands on client pages.
  // ?duration=10s and the prompt come from the landing price slip; the
  // duration effect below drops a length the model does not sell.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(readyArrival?.search ?? window.location.search);
    const strict = params.has('videoFit');
    // Song models live in Music; Create would only get a 409 for them.
    const musicHref = strict ? null : musicArrivalHref(params.get('model'));
    if (musicHref) { window.location.replace(musicHref); return; }
    if (strict && arrivalApplied.current) return;
    if (strict) incomingDraft.current = true;
    if (params.has('swap')) { incomingDraft.current = true; return; }
    const replay = !strict && params.get('again') ? readGenerationReplay(params.get('again')) : null;
    const presetId = strict ? null : params.get('preset') || replay?.preset || null;
    // Reserve the incoming recipe before waiting so recovery cannot replace it.
    const referenceKey = !presetId && !strict && !replay && params.has('model') &&
      /^ref-[a-f0-9-]{36}$/.test(params.get('references')) ? params.get('references') : null;
    if (presetId || referenceKey) incomingDraft.current = true;
    if (((presetId || referenceKey) && arrivalApplied.current) || arrivalLoading) return;
    const controller = new AbortController();
    const start = (preset) => {
      arrivalApplied.current = true;
      const requested = internalModelId(params.get('model')) || replay?.model_id || (preset && templateModelId(preset));
      let storedDraft = null;
      try { storedDraft = strict ? takeVideoDraft(params.get('videoFit'), requested) : takeStudioDraft(window.sessionStorage, requested, Date.now(), preset?.id); } catch { /* The URL recipe still works. */ }
      if (strict || storedDraft?.videoFit) {
        const fit = storedDraft?.videoFit;
        if (!strict || !fit?.key || fit.key !== params.get('videoFit') || fit.id !== requested || preset || replay) {
          incomingDraft.current = false;
          setStrictVideo({ expired: true }); return;
        }
        incomingDraft.current = storedDraft.current;
        setStrictVideo(storedDraft);
        setResolution('');
        setAspect(storedDraft.aspect || '');
        setDuration(storedDraft.durationSeconds + 's');
      }
      const arrival = preset ? templateArrival(preset, arrivalModels || [], params, storedDraft) : null;
      const wanted = arrival ? arrival.modelId : requested;
      const hadTemplateMedia = hasTemplateMediaHandoff(window);
      const matchedTemplateMedia = Boolean(preset && templateMediaHandoffMatches(window, preset.id));
      let takenTemplateMedia = null;
      if (preset) takenTemplateMedia = takeTemplateMediaHandoff(window, preset.id, wanted);
      else if (referenceKey) takenTemplateMedia = takeTemplateMediaHandoff(window, referenceKey, wanted);
      else if (!strict && hadTemplateMedia) clearTemplateMediaHandoff(window);
      const arrivalModel = (arrivalModels || catalogModels).find((candidate) => candidate.id === wanted);
      const handedMedia = takenTemplateMedia && arrivalModel?.media?.image && generationSlotKind('image') === 'image' ? takenTemplateMedia : null;
      if (!strict && !preset && !replay && (!referenceKey || handedMedia)) {
        setFinishing(finishPlan(arrivalModel, params, handedMedia));
      }
      if (wanted) {
        if (!preset && params.get('model')) { urlModel.current = wanted; linkModel.current = params.get('model'); }
        setModelId(wanted);
        if (!strict && !preset && !replay && params.get('model')) {
          const sound = params.get('sound');
          // A cold link can precede the live catalogue. Only the selected offer
          // can turn these model-bound preferences into a quote and job inputs.
          if (['on', 'off'].includes(sound)) setVideoSound({ model: wanted, value: sound === 'on' });
          const tier = params.get('resolution');
          if (tier && tier.length <= 24) setResolution({ model: wanted, id: tier });
          const ratio = params.get('aspect');
          if (/^\d{1,3}:\d{1,3}$/.test(ratio)) incomingAspect.current = ratio;
        }
        // Show only the arriving model's kind (video template = video models), not every kind.
        setGoal(catalogModels.find((m) => m.id === wanted)?.kind || 'all');
      }
      setTemplateData(preset ?? null);
      setPresetParam(strict ? null : preset?.id ?? params.get('preset')); // the template's id, from its studio link (an older id resolves to it); sent only while its own model is selected
      if (!strict && /^\d{1,2}s$/.test(params.get('duration') || '')) setDuration(params.get('duration'));
      const videoSoundDraft = !strict && params.get('continue') === 'faceless-sound' && wanted === 'mmaudio-v2-video'
        ? takeVideoSoundContinuation(window.sessionStorage)
        : null;
      const portrait = oddlingPortrait(params.get('oddlingPhoto'));
      const guidedTool = !preset ? guidedToolById(params.get('tool')) : null;
      const guidedDraft = guidedTool && guidedTool.modelIds.includes(wanted) ? { prompt: translation.current(guidedTool.promptKey) } : null;
      const draft = (arrival ? arrival.draft : resolveTemplateDraft(preset, wanted, storedDraft))
        || (replay?.prompt ? { prompt: replay.prompt } : null)
        || (portrait ? { prompt: buildOddlingAnimationPrompt(portrait.id, params.get('motion')), durationSeconds: 5 } : null)
        || guidedDraft
        || (referenceKey ? { prompt: '' } : null);
      if (!strict) incomingDraft.current = Boolean(draft || videoSoundDraft || referenceKey);
      if (videoSoundDraft) {
        setPrompt(videoSoundDraft.prompt);
        setSources({ video: { assetId: videoSoundDraft.jobId, previewUrl: videoSoundDraft.assetUrl, label: videoSoundDraft.label } });
        setConsent(true);
      } else if (draft) setPrompt(draft.prompt);
      const recoveredSources = draft ? storedDraft?.sources : null;
      if (!videoSoundDraft && (recoveredSources || handedMedia)) {
        const preview = file => ({ file, previewUrl: URL.createObjectURL(file) });
        const endpoints = referenceKey && nativeEndpoints(arrivalModel, handedMedia);
        const handedSources = endpoints ? { image: preview(endpoints.image), endImage: preview(endpoints.endImage) }
          : handedMedia ? { image: handedMedia.images ? handedMedia.images.map(preview) : preview(handedMedia.image) } : {};
        setSources({ ...(!referenceKey && recoveredSources || {}), ...handedSources });
        // A reference selected in the prompt still needs the usual rights check.
        setConsent(!referenceKey);
      }
      if (matchedTemplateMedia || referenceKey) setAttachNotice(handedMedia ? '' : translation.current('app.create.templatePhotoHandoff'));
      if (storedDraft?.followup) setPlannedFollowup(storedDraft.followup);
      if (!strict && draft?.aspect) incomingAspect.current = draft.aspect;
      if (draft?.durationSeconds && (preset || !/^\d{1,2}s$/.test(params.get('duration') || ''))) setDuration(`${draft.durationSeconds}s`);
      if (draft?.negativePrompt) setNegative(draft.negativePrompt);
      if (params.get('passport') === '1' && storedDraft?.oddlingPicks) {
        const imported = sanitizeOddlingPicks(storedDraft.oddlingPicks);
        if (Object.keys(imported).length) {
          setCharacter(imported);
          setCharacterOn(true);
          setOddlingTransfer(imported);
        }
      }
      if (portrait) {
        setAnimationPortrait(portrait);
        setPortraitStatus(translation.current('app.create.photoLoading',{name:portrait.name}));
        fetch(portrait.image, { signal: controller.signal }).then(async (response) => {
          if (!response.ok) throw new Error('portrait_load_failed');
          const blob = await response.blob();
          if (blob.type !== 'image/webp' || !blob.size || blob.size > 5 * 1024 * 1024) throw new Error('portrait_invalid');
          if (controller.signal.aborted || (strict && !storedDraft.current())) return;
          const file = new File([blob], `${portrait.id}.webp`, { type: 'image/webp' });
          setSources((current) => ({ ...current, image: { file, previewUrl: portrait.image, label: portrait.name } }));
          setPortraitStatus(translation.current('app.create.photoReady',{name:portrait.name}));
        }).catch(() => {
          if (!controller.signal.aborted) setPortraitStatus(translation.current("app.create.photoFailed"));
        });
      }
    };
    if (presetId) fetchTemplate(presetId).then((preset) => { if (!controller.signal.aborted) start(preset); });
    else start(null);
    return () => controller.abort();
  }, [arrivalLoading, arrivalModels, readyArrival]);

  // A restored upload placeholder only holds Generate while it sits in a slot the chosen model shows: the person can
  // see it and remove or replace it. Unknown until the catalog lists the model.
  const recoveryModel = models.find((m) => m.id === (swap.scene?.swapOffer || modelId));
  const draftRecovery = useCreateDraftRecovery({
    incoming: incomingDraft,
    needsReattach: recoveryModel ? generationSourceState(recoveryModel.media, sources).needsReattach : undefined,
    draft: { modelId, goal, prompt: typed, duration, aspect, count, sources, seed, negative, voice, audioDurations, cinemaOn, cinema, characterOn, character },
    apply: (saved, restoredSources) => {
      setRecoveredPrompt(saved.prompt);
      chooseModel(saved.modelId); setGoal(saved.goal); setPrompt(saved.prompt); setDuration(saved.duration);
      setAspect(saved.aspect); setCount(saved.count); setSeed(saved.seed); setNegative(saved.negative); setVoice(saved.voice);
      setAudioDurations(saved.audioDurations); setCinemaOn(saved.cinemaOn); setCinema({ ...DEFAULT_CINEMA, ...saved.cinema });
      setCharacterOn(saved.characterOn); setCharacter(sanitizeOddlingPicks(saved.character));
      setSources(restoredSources); setConsent(true); setAnimationPortrait(null); setTier(null);
    },
    reset: () => {
      setFinishing(null);
      const privateForm = new URLSearchParams(window.location.search).has('videoFit');
      setStrictVideo(privateForm ? { expired: true } : null); incomingDraft.current = false;
      if (privateForm) arrivalApplied.current = true;
      setPrompt(null); setSources(current => { Object.values(current).flatMap(sourceList).forEach(source => { if (source.file) URL.revokeObjectURL(source.previewUrl); }); return {}; });
      setConsent(true); setGoal('image'); chooseModel(starterModel(catalogModels, 'image')?.id || '');
      setDuration('5s'); setAspect('16:9'); setResolution(''); setCount(1); setCharacterOn(false); setCharacter({}); setOddlingTransfer(null);
      setCinemaOn(false); setCinema(DEFAULT_CINEMA); setSeed(''); setNegative(''); setVoice(''); setAudioDurations({});
      setAnimationPortrait(null); setPresetParam(null); setTier(null); clearJobs(); setError(null);
      // A conversion the previous account started must not land in this one's form.
      sourceEpoch.current += 1; attachSeq.current += 1; setAttachConverting(false); setAttachNotice(''); setAccountEpoch(epoch => epoch + 1);
    },
  });

  // If the selected id isn't in the (live or fallback) catalog, fall back to
  // the goal's start model so cost never silently reads 0.
  // Wait for the live catalog first: the tokens.js fallback lacks newer models,
  // and resetting against it threw away any ?model= it didn't list.
  useEffect(() => {
    if (draftRecovery.restoring || catalogLoading || !catalogLive || !models.length) return;
    // A ?model= arrival and this check can run in the same commit, before the arrival's model reaches state:
    // a listed arriving model is about to be selected, so wait for it instead of replacing it with a starter.
    if (urlModel.current && urlModel.current !== modelId && models.some((m) => m.id === urlModel.current)) return;
    // UAT C-7: a restored draft can replace an unlisted or hidden ?model= before this check runs
    // (/app/create?model=clip-edit opened the last draft's Nano Banana with no word). Say so here too.
    const shown = urlModel.current && urlModel.current !== modelId ? models.find((m) => m.id === modelId) : null;
    if (shown) { setMissingModel({ id: (linkModel.current || urlModel.current).slice(0, 64), name: shown.name, fallbackId: shown.id }); urlModel.current = ''; return; }
    if (models.some((m) => m.id === modelId) || imageTemplateNeedsPhoto(templateData)) { if (modelId === urlModel.current) urlModel.current = ''; return; }
    const first = starterModel(models, goal) || starterModel(models, 'all') || models[0];
    if (modelId && modelId === urlModel.current) setMissingModel({ id: (linkModel.current || modelId).slice(0, 64), name: first.name, fallbackId: first.id });
    urlModel.current = '';
    chooseModel(first.id);
  }, [models, modelId, catalogLoading, catalogLive, goal, draftRecovery.restoring, templateData]);


  const transferCurrent = typeof incomingDraft.current === 'function' ? incomingDraft.current : () => true;
  const promptFinish = currentFinish(finishing, modelId, [...sourceList(sources.image), ...sourceList(sources.endImage)]);
  return { draftRecovery: { ...draftRecovery, transferCurrent }, promptFinish };
}
