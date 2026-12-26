'use client';
import { templateOfferedDurations } from '../_lib/templateOfferedDurations.js';
import { templatePhotoExampleKind } from '../../../lib/templatePhotoGuidance.mjs';
import { templatePhotosUnavailable, templateContract, templatePhotoError, templateBoundPrompt, fidelityTemplateId, fidelityBlocked } from '../../../lib/templateClientContract';
import { FilePicture } from './SourcePreview';
import { TemplatePhotoSlots } from './TemplatePhotoSlots';
import { rich } from '../../../lib/i18n/rich';
import { useI18n } from '../../../components/I18nProvider.jsx';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { PromptOver, promptUse } from './PromptCount';
import { writeTemplateChatDraft } from '../_lib/chatTemplateDraft';
import { useCatalog } from '../_lib/useCatalog';
import { FILM_STUDIO_ENABLED } from '../_lib/filmStudioSwitch';
import { writeFilmStarter } from '../_lib/filmTemplateDraft';
import { withTemplateText } from '../_lib/privateTemplatePrompt';
import { writeStudioDraft } from '../_lib/landingDraft';
import { clearTemplateMediaHandoff, TEMPLATE_IMAGE_ACCEPT, templateImageFileError, writeTemplateMediaHandoff } from '../_lib/templateMediaHandoff';
import { prepareUpload } from '../_lib/uploadConvert.mjs';
import { TEMPLATE_PROMPT_MAX, templateModelEligible, createPromptModelAvailable } from '../_lib/templateDraft';
import { clipCredits, modelAspectRatios, templateModelId, presetCredits, presetHref } from '../_lib/tokens';
import { CHAT_USER_TEXT_MAX } from '../../../lib/chatLimits.js';
import { Spinner } from './Spinner';
import { TemplateGenerate } from './TemplateGenerate';
import { TemplateClipComposer } from './TemplateClipComposer';
import { TEMPLATE_CLIP_PROMPT, templateClipPhotoPrompt } from '../../../lib/templateClipPrompt.mjs';
import { inlineBlockReason, clipInlineEligible, templateInputs } from '../_lib/templateGenerate';
import { PHOTO_EDIT_IDS } from '../_lib/tools.js';
import { imageTemplateNeedsPhoto, imageTemplateModelAvailable, REFERENCE_IMAGE_MODEL } from '../_lib/imageTemplateModels.js';
import { SwapComposer } from './SwapComposer.js';
import { SwapAttemptStatus } from './SwapAttemptStatus.js';
import { TemplatePhotoExample } from './TemplatePhotoExample.js';
import { useResolvedSwap, TemplateSwapBoundary, TemplateSwapSummary } from './TemplateSwapBoundary.js';
import { nearestOption } from '../../../lib/aspectShapes.mjs';
import { Icon } from './Icon';

// All standalone callers resolve availability; TemplateRecipe passes its shared result.
export function UseTemplate(props) {
  const shared = useResolvedSwap();
  if (props.templateSwap || shared?.offer) return <SwapComposer offer={props.templateSwap || shared.offer} />;
  if (shared?.loading) return <div aria-busy="true" className="min-h-48" />;
  if (shared) return <LegacyUseTemplate {...props} />;
  return <TemplateSwapBoundary key={props.preset.id} id={props.preset.id}><StandaloneUseTemplate {...props} /></TemplateSwapBoundary>;
}
function StandaloneUseTemplate(props) {
  const shared = useResolvedSwap();
  return <><SwapAttemptStatus templateId={props.preset.id} />{shared?.loading ? <div aria-busy="true" className="min-h-48" /> : shared?.offer ? <><TemplateSwapSummary /><SwapComposer offer={shared.offer} /></> : <LegacyUseTemplate {...props} />}</>;
}
// The count sits beside the prompt, above the model picker: tell it the chosen model's limit. A child, so it adds no hook here.
function ReportPromptMax({ max, onChange }) {
  useEffect(() => onChange(max), [max, onChange]);
  return null;
}
export function LegacyUseTemplate({ preset, prompt = preset.prompt, generationBlocked: sourceGenerationBlocked = false, templateClip = null, onPromptMax }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { models, live } = useCatalog();
  const imagePhotoRequired = imageTemplateNeedsPhoto(preset);
  const originalId = templateClip ? templateClip.model : templateModelId(preset);
  const catalogModel = models.find((m) => m.id === originalId) || null;
  const original = templateClip && catalogModel ? { ...catalogModel, credits: templateClip.credits, durations: [5], media: { image: { ...catalogModel.media?.image, required: true, maxFiles: 1 } } } : catalogModel;
  // Hook order is part of the test harness contract: keep these states together and in this order.
  const [pickedModel, setPickedModel] = useState(originalId);
  const [pickedAspect, setPickedAspect] = useState(preset.aspect);
  const [pickedSeconds, setDurationSeconds] = useState(preset.durationSeconds || 5);
  const [targetSeconds, setTargetSeconds] = useState(60);
  const [handoffError, setHandoffError] = useState('');
  const [opening, setOpening] = useState(false);
  const [photo, setPhoto] = useState(null);
  const modelOptions = original && (!imagePhotoRequired || live) && imageTemplateModelAvailable(preset, original) && !original.gated && !original.premium && createPromptModelAvailable(original)
    ? [original, ...(!templateClip && live ? models.filter((m) => m.id !== originalId && templateModelEligible(m, original) && imageTemplateModelAvailable(preset, m)) : [])] : [];
  // A text-to-image template has no image input. Adding a reference image runs it on the image-edit model instead (as a video template runs on its photo model), at that model's catalog price.
  // It starts on REFERENCE_IMAGE_MODEL; every other photo model that follows a prompt can be picked too.
  const referenceModels = !templateClip && !imagePhotoRequired && live && preset.kind === 'image' && original && !original.media?.image?.required
    ? models.filter((m) => PHOTO_EDIT_IDS.has(m.id) && imageTemplateModelAvailable({ kind: 'image', photo: { required: true } }, m) && !m.gated && !m.premium && createPromptModelAvailable(m))
      .sort((a, b) => Number(b.id === REFERENCE_IMAGE_MODEL) - Number(a.id === REFERENCE_IMAGE_MODEL)) : [];
  const referenceModel = referenceModels.find((m) => m.id === pickedModel) || referenceModels[0] || null;
  const model = (photo && referenceModel) || modelOptions.find((m) => m.id === pickedModel) || modelOptions[0] || null;
  const modelChoices = photo && referenceModel ? referenceModels : modelOptions;
  const modelId = model?.id;
  const aspectOptions = templateClip ? [] : modelAspectRatios(model);
  const aspect = nearestOption(pickedAspect || preset.clip?.aspectRatio || preset.previewAspect, aspectOptions) || aspectOptions[0] || null;
  const isVideo = model ? model.kind === 'video' : Boolean(preset.durationSeconds);
  const durationOptions = templateOfferedDurations(model, templateClip);
  const durationSeconds = templateClip ? 5 : isVideo ? (durationOptions.includes(pickedSeconds) ? pickedSeconds : durationOptions[0]) : undefined;
  const costFor = (seconds) => model ? (isVideo ? clipCredits(model.credits, seconds) : model.credits) : presetCredits(preset, models, seconds);
  const credits = costFor(durationSeconds);
  const href = presetHref(preset, durationSeconds, { model: modelId, aspect, templateClip });
  function pickModel(id) {
    setPickedModel(id);
    setPickedAspect(preset.aspect);
    setDurationSeconds(preset.durationSeconds || 5);
  }
  const [clipPrompt, setClipPrompt] = useState(() => templateClipPhotoPrompt(TEMPLATE_CLIP_PROMPT, false));
  const [singlePhotoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [photos, setPhotos] = useState(() => photo ? [photo] : []);
  const [slotBusy, setSlotBusy] = useState({});
  const photoSequence = useRef(0);
  // A server-held template clip has its own gate; the template_id fidelity contract does not apply to it.
  const contract = templateClip ? null : templateContract(preset);
  const boundCount = contract?.class === 'bound' ? contract.slotCount : 0;
  const boundReady = !boundCount || Array.from({ length: boundCount }, (_, i) => photos[i]).every(Boolean);
  const photoBusy = singlePhotoBusy || Object.values(slotBusy).some(Boolean);
  const auditedTemplateId = model && contract ? fidelityTemplateId(contract, templateBoundPrompt(contract, prompt, model.id, boundCount || 1), model.id, templateInputs(preset, model, { prompt, aspect, durationSeconds, aspectOptions })) : undefined;
  const promptBlocked = !templateClip && (!prompt.trim() || prompt.length > TEMPLATE_PROMPT_MAX);
  // Over this model's own limit the page cannot generate, but Create still opens with every word so they can be shortened there.
  const { used, max } = promptUse(prompt, model);
  const photosUnavailable = contract?.class === 'bound' && (!live || templatePhotosUnavailable(contract, model?.media));
  const generationBlocked = photosUnavailable || sourceGenerationBlocked || (live && fidelityBlocked(contract, prompt));
  const generationDisabled = (imagePhotoRequired && !photo) || generationBlocked || promptBlocked || !model || photoBusy || !boundReady;
  const chatBlocked = !prompt.trim() || prompt.length > CHAT_USER_TEXT_MAX;
  const requiredImage = imagePhotoRequired || model?.media?.image?.required === true;
  const optionalReference = Boolean(referenceModel);
  const takesPhoto = requiredImage || optionalReference;
  // Photo image recipes continue to Create; supported template clips generate inline with their fixed model.
  const inline = templateClip ? clipInlineEligible(templateClip, model) : !imagePhotoRequired && inlineBlockReason(preset, model, { photo: true }) === null;

  async function choosePhoto(file) {
    const sequence = ++photoSequence.current;
    setPhotoError('');
    if (templateClip) {
      setClipPrompt(text => templateClipPhotoPrompt(text, false));
    }
    if (!file) {
      setPhoto(null);
      setPhotoBusy(false);
      setHandoffError('');
      return;
    }
    const problem = templateImageFileError(file);
    if (problem) {
      setPhoto(null);
      setHandoffError('mediaFile');
      return;
    }
    setPhoto(null);
    setPhotoBusy(true);
    setHandoffError('');
    try {
      const ready = await prepareUpload(file);
      if (photoSequence.current !== sequence) return;
      if (templateImageFileError(ready)) { setHandoffError('mediaFile'); return; }
      if (auditedTemplateId) {
        let bitmap;
        let dimensionError;
        try {
          bitmap = await createImageBitmap(ready);
          dimensionError = templatePhotoError(contract, bitmap.width, bitmap.height);
        } catch { /* Unknown dimensions: let server media inspection decide. */ }
        finally { bitmap?.close(); }
        if (photoSequence.current !== sequence) return;
        if (dimensionError) { setPhotoError(dimensionError); return; }
      }
      setPhoto(ready);
      if (templateClip) setClipPrompt(text => templateClipPhotoPrompt(text, true));
    } catch {
      if (photoSequence.current === sequence) setHandoffError('mediaFile');
    } finally {
      if (photoSequence.current === sequence) setPhotoBusy(false);
    }
  }

  function use() {
    if (generationDisabled) return;
    // The URL restores the recipe if storage is blocked; preserve edited text.
    if (modelId) {
      let saved = false;
      try { saved = writeStudioDraft(window.sessionStorage, { prompt, model: modelId, aspect, durationSeconds, negativePrompt: preset.negativePrompt, templateId: preset.id }); } catch { /* The unedited URL recipe still works. */ }
      if (!saved && prompt !== preset.prompt) { setHandoffError('studio'); return; }
    }
    if (!clearTemplateMediaHandoff(window)
      || (boundCount ? !writeTemplateMediaHandoff(window, { templateId: preset.id, modelId, images: photos }) : takesPhoto && photo && !writeTemplateMediaHandoff(window, { templateId: preset.id, modelId, image: photo }))) {
      setHandoffError('media');
      return;
    }
    setOpening(true);
    router.push(href);
  }

  async function buildFilm() {
    try {
      // The film plan needs the words themselves; a private template's prompt is read for this signed-in caller (ADR-0351 amendment 23).
      const words = await withTemplateText(prompt);
      if (typeof words !== 'string' || !writeFilmStarter(window.sessionStorage, preset, words, targetSeconds)) throw new Error('not saved');
      router.push('/app/film-studio');
    } catch {
      setHandoffError('studio');
    }
  }

  function handToChat(event) {
    if (chatBlocked) {
      event.preventDefault();
      if (prompt.length > CHAT_USER_TEXT_MAX) setHandoffError('chatLimit');
      return;
    }
    let saved = false;
    try { saved = writeTemplateChatDraft(window.sessionStorage, preset, prompt); } catch { /* Browser storage can be unavailable. */ }
    if (saved) return;
    event.preventDefault();
    setHandoffError('chat');
  }

  const studioAction = !templateClip && <button
      type="button"
      onClick={use}
      disabled={generationDisabled || opening}
      aria-busy={opening || undefined}
      className={`${inline ? 'vx-press mt-3 inline-flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold text-vx-accent hover:bg-vx-accent/10' : 'vx-press mt-4 inline-flex w-full items-center justify-between gap-4 rounded-full bg-vx-accent px-6 py-3.5 font-extrabold text-vx-accent-ink hover:bg-vx-accent-hover'} ${opening ? 'cursor-wait' : 'disabled:opacity-50'}`}
    >
      <span>{inline ? t('presets.use.editBeforeGenerating') : t('label.Continue to Create')}</span>
      {opening
        ? <span className="grid w-[3.5ch] place-items-center"><Spinner size={18} /></span>
        : <span className="font-vx-mono vx-num text-[15px] font-bold"><span className="sr-only">{t('presets.use.cost')} </span>{credits == null ? "—" : `${credits} cr`}</span>}
    </button>;

  return (
    <div className="mt-4 min-w-0">
      {onPromptMax && <ReportPromptMax max={max} onChange={onPromptMax} />}
      {!templateClip && <PromptOver t={t} locale={locale} used={used} max={max} className="mt-3 text-[13px] font-bold" />}
      {boundCount > 0 && !photosUnavailable && <TemplatePhotoSlots key={preset.id} count={boundCount} exampleKind={templatePhotoExampleKind(preset)} files={photos} onChange={(index, file) => setPhotos(previous => Array.from({ length: boundCount }, (_, i) => i === index ? file : previous[i] || null))} onBusy={(index, busy) => setSlotBusy(previous => ({ ...previous, [index]: busy }))} />}
      {takesPhoto && !boundCount && (
        <fieldset className="min-w-0">
          <legend className="text-sm font-semibold">{optionalReference ? t('label.Optional reference') : t('presets.use.photoTitle')}</legend>
          <div className="mt-2 flex min-h-14 flex-wrap items-center gap-2 rounded-xl border border-dashed border-vx-border bg-vx-base p-2.5">
            {photo && !photoBusy ? <FilePicture file={photo} label={photo.name} className="h-16 w-16 rounded-lg object-cover" />
              : <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-vx-panel font-vx-mono text-sm text-vx-accent">{photoBusy ? '…' : '+'}</span>}
            <span role={photoBusy ? 'status' : undefined} className="min-w-16 flex-1 truncate text-xs text-vx-fg-muted">{photoBusy ? t('presets.use.photoPreparing') : photo?.name || t('presets.use.photoHint')}</span>
            <label className="vx-press relative inline-flex min-h-12 shrink-0 cursor-pointer items-center rounded-full border border-vx-accent px-4 text-xs font-extrabold text-vx-accent focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-vx-accent">
              {photo ? t('presets.use.photoReplace') : t('presets.swap.choose')}
              <input type="file" accept={TEMPLATE_IMAGE_ACCEPT} disabled={photoBusy} aria-label={t(photo ? 'presets.use.photoReplace' : 'presets.use.photoChoose')} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" onChange={(event) => { const file = event.target.files?.[0] || null; event.target.value = ''; return choosePhoto(file); }} />
            </label>
            {photo && <button type="button" onClick={() => choosePhoto(null)} aria-label={t('presets.use.photoRemove')} className="vx-press inline-flex min-h-12 min-w-12 items-center justify-center rounded-full text-vx-fg-muted hover:text-vx-fg">×</button>}
          </div>
          <p className="mt-2 text-xs leading-5 text-vx-fg-muted">{t('presets.use.photoPrivacy')}</p>
          {templateClip && <p role="note" className="mt-2 text-xs leading-5 text-vx-fg-muted">{t('app.create.referenceLikenessNotice')}</p>}
          {preset.kind === 'image' && <details className="mt-1">
            <summary className="cursor-pointer py-2 text-xs font-semibold text-vx-fg-muted hover:text-vx-fg">{t('presets.photoExample.title')}</summary>
            <TemplatePhotoExample kind="scene" />
          </details>}
        </fieldset>
      )}
      {imagePhotoRequired && !photo && <p role="status" className="mt-3 text-sm text-vx-fg-muted">{t('presets.use.photoRequired')}</p>}
      {imagePhotoRequired && !model && <p role="status" className="mt-3 text-sm text-vx-fg-muted">{t('presets.fidelity.blocked')}</p>}
      {referenceModel && !photo && <p className="mt-3 text-sm text-vx-fg-muted">{t('presets.use.referenceNote', { model: referenceModel.name, credits: referenceModel.credits })}</p>}
      {photo && referenceModel && <p role="status" className="mt-3 text-sm text-vx-fg-muted">{t('presets.use.referenceSwitched', { model: referenceModel.name })}</p>}
      {model && pickedModel !== originalId && !(photo && referenceModel) && <p role="status" className="mt-3 text-sm text-vx-fg-muted">{t('presets.fidelity.modelSwitch')}</p>}
      {(preset.kind !== 'image' && live && model && !generationBlocked && !auditedTemplateId) && <p role="status" className="mt-3 text-sm text-vx-fg-muted">{t('presets.fidelity.previewNotice')}</p>}
      {photo && contract && !boundCount && <p className="mt-3 text-sm text-vx-fg-muted">{t(contract.photoGuidance)}</p>}
      {generationBlocked && !sourceGenerationBlocked && <p role="status" className="mt-3 text-sm text-vx-fg-muted">{t(photosUnavailable ? 'presets.fidelity.photosUnavailable' : 'public.TemplateRecipe.sourceVideoUnsupported')}</p>}
      {photoError && <p role="alert" className="mt-3 text-sm text-vx-danger">{t(photoError)}</p>}
      {inline && !(generationBlocked || promptBlocked || !model) && (
        <TemplateGenerate preset={preset} model={model} prompt={templateClip ? clipPrompt : prompt} aspect={aspect} aspectOptions={aspectOptions} durationSeconds={durationSeconds} unitCost={credits} photo={takesPhoto ? photo : null} photos={boundCount ? photos : undefined} requiredCount={boundCount} preparing={photoBusy} needsPhoto={requiredImage} templateClip={templateClip} />
      )}
      {!inline && studioAction}
      <p className="mt-2 text-xs leading-5 text-vx-fg-muted">{t("presets.use.refunds")}</p>
      <details className="mt-3 border-t border-vx-border">
        <summary className="cursor-pointer py-3 text-sm font-semibold text-vx-fg-muted hover:text-vx-fg">
          {t('model.facts.heading')}
          <span className="ms-2 font-normal">{[aspect, durationSeconds && t('presets.use.seconds', { count: durationSeconds })].filter(Boolean).join(' · ')}</span>
        </summary>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          {modelChoices.length > 1 && <div className="col-span-2"><dt className="text-vx-fg-muted">{t("label.Models")}</dt><dd><select aria-label={t("label.Model picker")} value={modelId} onChange={(event) => pickModel(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-vx-border bg-vx-panel px-3 py-2 font-bold focus-visible:outline-2 focus-visible:outline-vx-accent">{modelChoices.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select></dd></div>}
          {aspectOptions.length > 0 && <div className="col-span-2 min-w-0"><dt className="text-vx-fg-muted">{t("presets.use.aspect")}</dt><dd><select aria-label={t("presets.use.aspect")} value={aspect} onChange={(event) => setPickedAspect(event.target.value)} className="mt-1 min-h-11 w-full rounded-xl border border-vx-border bg-vx-panel px-3 py-2 font-vx-mono font-bold focus-visible:outline-2 focus-visible:outline-vx-accent">{aspectOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></dd></div>}
          {isVideo && <div className="col-span-2 min-w-0"><dt className="text-vx-fg-muted">{t("presets.use.clip")}</dt><dd><select aria-label={t("presets.use.clipLength")} value={durationSeconds} onChange={(event) => setDurationSeconds(Number(event.target.value))} className="mt-1 min-h-11 w-full min-w-0 rounded-xl border border-vx-border bg-vx-panel px-3 py-2 font-vx-mono font-bold focus-visible:outline-2 focus-visible:outline-vx-accent">{durationOptions.map((seconds) => <option key={seconds} value={seconds}>{t('presets.use.lengthCost', { length: t('presets.use.seconds', { count: seconds }), credits: costFor(seconds) })}</option>)}</select></dd></div>}
        </dl>
        {templateClip && inline && <TemplateClipComposer preset={preset} photo={photo} value={clipPrompt} onChange={setClipPrompt} onRemove={() => choosePhoto(null)} />}
        {inline && studioAction}
        {FILM_STUDIO_ENABLED && !templateClip && isVideo && <div className="mt-4 border-t border-vx-border pt-4">
          <p className="text-sm font-semibold">{t("presets.use.longer")}</p>
          <p className="mt-1 text-[13px] text-vx-fg-muted">{t("presets.use.filmPlan")}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <select aria-label={t("presets.use.target")} value={targetSeconds} onChange={(event) => setTargetSeconds(Number(event.target.value))} className="rounded-lg border border-vx-border bg-vx-base px-3 py-2 text-sm font-bold">
              {[30, 60, 90, 120].map((seconds) => <option key={seconds} value={seconds}>{t('presets.use.seconds', { count: seconds })}</option>)}
            </select>
            <button type="button" onClick={buildFilm} disabled={generationDisabled} className="vx-press rounded-full border border-vx-accent px-5 py-2 text-sm font-extrabold text-vx-accent disabled:opacity-50">{t("presets.use.build")}</button>
          </div>
        </div>}
        <div className="mt-4 border-t border-vx-border pt-4">
          <p className="text-sm font-semibold">{t("presets.use.chatTitle")}</p>
          <p className="mt-1 text-[13px] text-vx-fg-muted">{t("presets.use.chatPlan")}</p>
          <Link href="/app/chat?skill=prompt-writer" onClick={handToChat} aria-disabled={chatBlocked} className="vx-press inline-flex min-h-11 items-center text-sm font-semibold text-vx-accent aria-disabled:opacity-50">
            {t("presets.use.openChat")}
          </Link>
        </div>
      </details>
      {handoffError === 'studio' && <p role="alert" className="mt-3 text-[13px] text-vx-danger">{rich(t('presets.use.handoff'), { studio: <a href={href} className="underline">{t('presets.use.openStudio')}</a> })}</p>}
      {handoffError === 'chat' && <p role="alert" className="mt-3 text-[13px] text-vx-danger">{rich(t('presets.use.chatHandoff'), { chat: <a href="/app/chat?skill=prompt-writer" className="underline">{t('label.LLM Chat')}</a> })}</p>}
      {handoffError === 'chatLimit' && <p role="alert" className="mt-3 text-[13px] text-vx-danger">{t('public.TemplateRecipe.chatMessageTooLong', { count: prompt.length, max: CHAT_USER_TEXT_MAX })}</p>}
      {handoffError === 'mediaFile' && <p role="alert" className="mt-3 text-[13px] text-vx-danger">{t('presets.use.photoInvalid')}</p>}
      {handoffError === 'media' && <p role="alert" className="mt-3 text-[13px] text-vx-danger">{t('presets.use.photoHandoff')}</p>}
    </div>
  );
}
