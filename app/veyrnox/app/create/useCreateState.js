'use client';
import { videoPromptOptions, changeVideoPromptOption } from '../../_lib/videoPromptOptions.mjs';
import { matchesVideo } from '../../_lib/landingDraft';
import { useRouter } from 'next/navigation';
import { useI18n } from '../../../../components/I18nProvider';
import { useRef, useSyncExternalStore, useState, useMemo, useCallback, useEffect } from 'react';
import { localeTag } from '../../../../lib/i18n/locales.mjs';
import { pluralKey, tOr } from '../../../../lib/i18n/translate.mjs';
import { useReceiptLayout } from '../../_lib/useReceiptLayout';
import { useCatalog } from '../../_lib/useCatalog';
import { useOwnerProofCatalog } from '../../_lib/useOwnerProofModels.js';
import { useFreeAllowance } from '../../_lib/useFreeAllowance';
import { starterModel, modelsForGoal } from '../../_lib/starterModels';
import { useTemplateOpening } from '../../_components/TemplateOpening';
import { createPromptModelAvailable } from '../../_lib/templateDraft';
import { swapSceneModel } from '../../_lib/swapSceneForm';
import { plainPrompt } from '../../_lib/plainPrompt.mjs';
import { DEFAULT_CINEMA, buildCinemaPrompt } from '../../_lib/cinema';
import { LOCAL_ERRORS, isFileRefusal } from './createErrors';
import { useStudioJobs } from '../../_lib/useStudioJobs';
import { REFERENCE_LIKENESS_ERROR, SEEDANCE_REFERENCE_MODEL_ID, FRAME_MODEL_ID } from '../../_lib/seedanceReference';
import { useOnlineStatus } from '../../_lib/useOnlineStatus';
import { useCreateArrival } from './useCreateArrival';
import { veyErrorSituation, signalVeyMood } from '../../../../lib/veyMood.js';
import { templateSelectionMatches } from '../../../../lib/templateStartCheck';
import { templateModelId, modelAspectRatios } from '../../_lib/tokens';
import { promptText, promptIsMissing } from '../../_lib/promptBox';
import { templateModelSwapIssue } from '../../_lib/createModelChange.js';
import { templateContract, fidelityBlocked, templatePhotosUnavailable, fidelityTemplateId, templateBoundPrompt } from '../../../../lib/templateClientContract';
import { templateSourceUnsupported } from '../../_lib/templateSourceBlock';
import { imageTemplateNeedsPhoto, imageTemplateModelAvailable } from '../../_lib/imageTemplateModels.js';
import { swapTemplatePromptKept } from '../../_lib/createSwapTemplate.js';
import { filterByTier } from '../../_lib/modelTiers';
import { audioDurationConfig, audioDurationIsInvalid, settingsInputs, voiceIsMissing } from '../../_lib/generationSettings';
import { sourceDurationLimit } from '../../_lib/modelPricing';
import { outputDurationLabel } from '../../_lib/chatMedia';
import { sourceList, generationSourceState, generationSlotKind, hasGenerationSource } from '../../../../lib/generationSourceSlots.mjs';
import { ownerProofExposure, hasOwnerProofExposure } from '../../../../lib/ownerProofOverlay.mjs';
import { fitSources, leftOutFiles, switchOfferFor } from '../../../../lib/createLeftOut.mjs';
import { activeTierOf, sizeForDraft, choseTextOnly, isTextOnlyModel, settledSeconds, switchPrices, unitPrice } from '../../_lib/createSwitchPrice';
import { useSourceFit } from '../../_lib/useSourceFit';
import { isTemplatePromptPlaceholder } from '../../../../lib/templatePromptPlaceholder.js';
import { ownPromptOf } from '../../_lib/privateTemplatePrompt';
import { useTemplatePromptDisplay } from '../../_lib/templatePromptDisplay';
import { GENERATION_PROMPT_MAX } from '../../../../lib/generationPromptLimits.js';
import { promptOverText } from '../../_components/PromptCount';
import { useFirstRunCreate } from '../../_lib/useFirstRunCreate';
import { useVideoQuantity } from './useVideoQuantity';
import { imageCount, allocationSnapshot } from '../../_lib/imageBatch';
import { freeLeftFor } from '../../_lib/freeAllowance';
import { generateHintKey, HINT_CODES } from '../../_lib/generateHint';
import { ERROR_COPY } from '../../_lib/createErrors';
import { refusedSources } from '../../_lib/createReadiness';
import { useCreateJourney } from '../../_lib/useCreateJourney';
import { useCreateSources } from './useCreateSources';
import { frameUploader } from '../../_lib/reframeImage';
import { uploadSourceFile } from '../../_lib/uploadSourceFile';
import { nearestOption } from '../../../../lib/aspectShapes.mjs';
import { buildCharacterPrompt } from '../../_lib/character';
import { isChildPicks } from '../../_lib/characterChildren';
import { withTemplateReferencePriority } from '../../../../lib/templateReferencePriority.js';
import { useCreateSubmit } from './useCreateSubmit';
import { hasCreateArtwork } from '../../_components/CreateArtwork';
const CREATE_CONTROL_TARGETS = Object.freeze({
  prompt: '[data-assistant-target="create.prompt"]',
  models: '[data-assistant-target="create.models"]',
  duration: '[data-assistant-target="create.duration"]',
  aspect: '[data-assistant-target="create.aspect"]',
  upload: '[data-assistant-target="create.upload"]',
  cost: '[data-assistant-target="create.cost"]',
  character: '[data-assistant-target="create.character"]',
  settings: '[data-assistant-target="create.settings"]',
  camera: '[data-assistant-target="create.camera"]',
  resolution: '[data-assistant-target="create.resolution"]',
  count: '[data-assistant-target="create.count"]',
});
// False on the server and first paint, true once the page has hydrated.
const never = () => () => {};
const off = () => false;
const ready = () => true;
export function useCreateState() {
  const router = useRouter();
  const { t, locale } = useI18n();
  const translation = useRef(t);
  translation.current = t;
  const number = value => locale === 'en' ? value : Number(value).toLocaleString(localeTag(locale));
  const creditLabel = value => t(pluralKey(t, locale, 'app.create.credits', value), { count: number(value) });
  const receiptLayout = useReceiptLayout();
  const generationCostLabel = value => value === 0 ? t('publish.plan.colFree') : t('app.create.cost',{count:number(value)});
  const { models: publicModels, live: catalogLive, loading: catalogLoading, reload: reloadCatalog } = useCatalog();
  const catalogModels = useOwnerProofCatalog(publicModels);
  const freeMap = useFreeAllowance(); // ADR-0069: free jobs left today per model; empty while the feature is off
  // Keep starter text read-only until hydration.
  const hydrated = useSyncExternalStore(never, ready, off);
  const [modelId, setModelId] = useState(() => starterModel(catalogModels, 'image')?.id || '');
  const [goal, setGoal] = useState('image');
  const [presetParam, setPresetParam] = useState(null);
  const [templateData, setTemplateData] = useState(); // the whole template behind presetParam, from /api/templates/<id>; undefined until read, null when none
  const openingTemplate = useTemplateOpening(catalogLoading, templateData);
  const [accountEpoch, setAccountEpoch] = useState(0); // bumped when the account changes; drops conversions in flight
  const [swap, setSwap] = useState({ id: null, scene: null, loading: false });
  const swapId = swap.id;
  const models = useMemo(() => {
    const models = catalogModels.filter((m) => createPromptModelAvailable(m));
    if (swapId === null) return models;
    const sceneModel = catalogModels.find(m => m.id === swap.scene?.swapOffer);
    return sceneModel ? [swapSceneModel(sceneModel, swap.scene)] : [];
  }, [catalogModels, swapId, swap.scene]);
  // Bumped at the moment the model or account changes, so a conversion started before cannot land after.
  const sourceEpoch = useRef(0);
  const chooseModel = (id) => { sourceEpoch.current += 1; setModelId(id); };
  const [tier, setTier] = useState(null);
  const [duration, setDuration] = useState('5s');
  const [audioDurations, setAudioDurations] = useState({});
  const [aspect, setAspect] = useState('16:9');
  const [frame, setFrame] = useState('');
  const [sizeChoice, setResolution] = useState('');
  const resolution = typeof sizeChoice === 'string' ? (sizeChoice === '4k' && modelId === 'veo-3.1-lite-kie' ? '' : sizeChoice) : sizeChoice.model === modelId ? sizeChoice.id : '';
  const [videoSound, setVideoSound] = useState(null);
  const [recoveredPrompt, setRecoveredPrompt] = useState(null); // Recovery has no template provenance; preserve its unedited bytes.
  const [typed, setPrompt] = useState(null); // null until the user types or a draft is restored
  const [sources, setSources] = useState({});
  const [templateSlotsBusy, setTemplateSlotsBusy] = useState({});
  const [animationPortrait, setAnimationPortrait] = useState(null);
  const [portraitStatus, setPortraitStatus] = useState('');
  const [libraryFor, setLibraryFor] = useState(null);
  const [drawing, setDrawing] = useState(false);
  // The gateway records consent for face and voice uploads on the job (0096).
  const [consent, setConsent] = useState(true);
  const [cinemaOn, setCinemaOn] = useState(false);
  const [cinema, setCinema] = useState(DEFAULT_CINEMA);
  const [seed, setSeed] = useState('');
  const [negative, setNegative] = useState('');
  const [loop, setLoop] = useState(false);
  const [voice, setVoice] = useState(''); // the voice in words, for a speech model that takes one
  const [characterOn, setCharacterOn] = useState(false);
  const [character, setCharacter] = useState({});
  const [oddlingTransfer, setOddlingTransfer] = useState(null);
  const [count, setCount] = useState(1);
  const [recipeId] = useState(() => typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('recipe'));
  const [plannedFollowup, setPlannedFollowup] = useState(null);
  const [continuationError, setContinuationError] = useState('');
  const [attachNotice, setAttachNotice] = useState('');
  const urlModel = useRef('');
  const [missingModel, setMissingModel] = useState(null);
  const [balance, setBalance] = useState(null);
  const [error, setError] = useState(null);
  const onUnreachable = useCallback(() => setError(LOCAL_ERRORS.poll_unreachable), [setError]);
  useEffect(() => { setError((shown) => (isFileRefusal(shown) ? null : shown)); }, [sources, modelId, frame]);
  const { jobs, generating, startJobs, addJob, clearJobs } = useStudioJobs({ onUnreachable });
  const job = jobs.length === 1 ? jobs[0] : null;
  const likenessRejected = job?.state === 'failed' && job.error_code === REFERENCE_LIKENESS_ERROR && job.model_id === SEEDANCE_REFERENCE_MODEL_ID;
  const frameFallback = models.find((m) => m.id === FRAME_MODEL_ID);
  // True while a batch is still being sent, so New generation cannot clear it halfway.
  const [sending, setSending] = useState(false);
  const online = useOnlineStatus();
  const incomingDraft = useRef(false);
  // Keep the requested ratio until the live catalog (or the complete registry-derived
  // fallback after a failed read) resolves the selected model's real capabilities.
  const incomingAspect = useRef('');
  const arrivalApplied = useRef(false);
  const [strictVideo, setStrictVideo] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('videoFit') ? {} : null);
  const [readyArrival, setReadyArrival] = useState(null);
  const [templateEntry] = useState(() => typeof window !== 'undefined' &&
    ['preset', 'references', 'saveSize'].some(key => new URLSearchParams(window.location.search).get(key)));
  // Ordinary studio entries must not restart (or cancel media loads) when the catalog arrives.
  const arrivalModels = templateEntry ? catalogModels : null;
  const arrivalLoading = templateEntry && catalogLoading;
  const attachSeq = useRef(0);
  const [addFilesOpen, setAddFilesOpen] = useState(false);
  const [attachConverting, setAttachConverting] = useState(false);
  const [sourcePickerConverting, setSourcesConverting] = useState(false);
  const sourcesConverting = sourcePickerConverting || Object.values(templateSlotsBusy).some(Boolean);
  const { draftRecovery, promptFinish } = useCreateArrival({
    swap, sourceEpoch, setModelId, setGoal, setDuration, setPrompt, setPresetParam, setTemplateData, setConsent,
    setAnimationPortrait, setCinemaOn, setCharacterOn, setSeed, setNegative, setSources, incomingDraft, arrivalApplied,
    setStrictVideo, arrivalLoading, arrivalModels, readyArrival, catalogModels, urlModel, setAttachNotice, translation, setPlannedFollowup, incomingAspect,
    setCharacter, setOddlingTransfer, setPortraitStatus, models, modelId, sources, goal, typed, duration, aspect, count, seed,
    negative, voice, audioDurations, cinemaOn, cinema, characterOn, character, setRecoveredPrompt, chooseModel, setAspect,
    setCount, setVoice, setAudioDurations, setCinema, setTier, setResolution, setVideoSound, clearJobs, setError, attachSeq,
    setAttachConverting, setAccountEpoch, catalogLoading, catalogLive, templateData, setMissingModel
  });
  const selectedModel = models.find((m) => m.id === (swap.scene?.swapOffer || modelId));
  const model = selectedModel || null;
  const [promptChoice, setPromptChoice] = useState(null);
  const promptOptions = videoPromptOptions(model, promptChoice);
  const audioEnabled = model?.audioOptions?.length > 1 && model.kind === 'video' ? (videoSound?.model === model.id ? videoSound.value : model.presentation?.audioIncluded ?? true) : undefined;
  // Preserve the submitted model while the next draft changes.
  const resultModel = job ? catalogModels.find((m) => m.id === job.model_id) : null;
  const resultModelName = job?.model_name || resultModel?.name || job?.model_id || 'Generation';
  const soundRequested = recipeId === 'faceless-reel' && plannedFollowup === 'generated-sound' && job?.model_id === 'wan-2.5-kie';
  // Vey's face follows job results from jobHistory.markJobSettled; here, only errors Create shows before a job exists
  // (no credits, a refused prompt).
  const errorCode = error?.code;
  useEffect(() => {
    const situation = veyErrorSituation(errorCode);
    if (situation) signalVeyMood(situation);
  }, [errorCode]);
  const soundEligible = soundRequested && job?.state === 'succeeded' && Boolean(job.asset_url) && Number(job.duration_seconds) <= 8;
  // Completion must not turn an imminent reset click into a charged submission.
  const hasJobs = jobs.length > 0;
  const catalogStatus = catalogLoading ? 'loading' : catalogLive ? 'live' : 'unavailable';
  const activeTemplate = templateSelectionMatches(presetParam, templateData, modelId) ? templateData : null;
  // On any other model the prompt and settings stay, and the run is sent without the template.
  const keptTemplate = !activeTemplate && presetParam && templateData?.id === presetParam ? templateData : null;
  const keptTemplateModel = keptTemplate ? models.find((m) => m.id === templateModelId(keptTemplate)) : null;
  const prompt = promptText(typed, model, receiptLayout && !presetParam && swapId === null && !oddlingTransfer ? t : null); // a sample until then, on picture and clip models only (see promptBox)
  const linkedTemplate = activeTemplate || keptTemplate;
  const linkedTemplateModel = linkedTemplate ? models.find((item) => item.id === templateModelId(linkedTemplate)) : null;
  // Notes beside a model, never a lock: what it would not take from this form. The attached files are named first.
  const modelSwapIssue = (candidate) => {
    const unused = swapId ? 0 : leftOutFiles(candidate.media, fitSources(candidate.media, sources)).length;
    return unused ? { code: 'files', count: unused, name: candidate.name, textOnly: isTextOnlyModel(candidate) }
      : templateModelSwapIssue({ template: linkedTemplate, templateModel: linkedTemplateModel, targetModel: candidate, prompt });
  };
  const modelSwapIssueText = (issue) => issue?.code === 'prompt-too-long'
    ? promptOverText(t, locale, issue.count, issue.max)
    : issue?.code === 'files' ? t(issue.textOnly ? 'app.create.attach.textOnly' : issue.count === 1 ? 'app.create.attach.cantUseFile' : 'app.create.attach.cantUseFiles', { current: issue.name })
      : issue?.code === 'audio-purpose' ? t('app.create.templateAudioModelSwitch') : '';
  // An exact template prompt that points at a source video or audio we cannot supply cannot reproduce its preview (templateSourceBlock).
  const sourceTemplateId = (activeTemplate || keptTemplate)?.id;
  const sourceContract = useMemo(() => swapId ? null : templateContract(activeTemplate || keptTemplate), [swapId, activeTemplate, keptTemplate]);
  // The versioned contract also blocks edited and switched-model runs needing unavailable references.
  const promptNeedsVideo = /@video\s*[_-]?\d|<<<\s*video/i.test(prompt);
  const sourceReferenceBlocked = useMemo(() => !swapId && (fidelityBlocked(sourceContract) || templateSourceUnsupported(activeTemplate || keptTemplate)), [swapId, sourceContract, activeTemplate, keptTemplate]);
  const photosUnavailable = sourceContract?.class === 'bound' && modelId === sourceContract.modelId && (!catalogLive || templatePhotosUnavailable(sourceContract, model?.media));
  const imagePhotoRequired = !choseTextOnly(keptTemplate, catalogLive, model) && imageTemplateNeedsPhoto(activeTemplate || keptTemplate);
  const imagePhotoUnavailable = imagePhotoRequired && (!catalogLive || !imageTemplateModelAvailable(activeTemplate || keptTemplate, model));
  const swapPromptKept = !swapId && swapTemplatePromptKept(activeTemplate || keptTemplate, prompt);
  const templateBlocked = imagePhotoUnavailable || photosUnavailable || sourceReferenceBlocked || swapPromptKept || (!swapId && promptNeedsVideo);
  const sourceBlocked = !!activeTemplate && templateSourceUnsupported(activeTemplate) && prompt === activeTemplate.prompt;
  // The picked model and a linked template's own model stay listed even when the goal or tier filter would hide them.
  const goalModels = modelsForGoal(models, goal, { withPhoto: ['image', 'endImage'].some(slot => sourceList(sources[slot]).some(hasGenerationSource)) });
  const listed = filterByTier(goalModels, tier);
  const visibleModels = [...new Set([model, linkedTemplateModel])].filter(item => item && !listed.some(row => row.id === item.id)).concat(listed);
  // Lengths the gateway will actually sell for this model, from the catalog.
  // Rendering anything else offers a price the server then refuses.
  const durations = (model && model.durations && model.durations.length ? model.durations : [5]).map((s) => `${s}s`);
  const audioDurationControl = audioDurationConfig(model);
  const audioDuration = audioDurationControl
    ? audioDurations[model.id] ?? String(audioDurationControl.defaultValue)
    : '';
  const invalidAudioDuration = audioDurationIsInvalid(model, audioDuration);
  const fixedDurationLabel = model?.presentation?.fixedDurationLabel;
  const sourceDurationMax = sourceDurationLimit(model);
  const templateDuration = sourceDurationMax
    ? t('app.create.duration.follows')
    : model?.kind === 'audio' && audioDurationControl
      ? `${audioDuration} ${t('app.create.seconds')}`
      : (model?.kind === 'video' || model?.kind === 'audio') && fixedDurationLabel
        ? fixedDurationLabel
        : model?.kind === 'video' ? outputDurationLabel(model, Number(duration.replace('s', ''))) : null;
  const fidelity = sourceContract;
  const photoContract = fidelity && !cinemaOn && !characterOn && fidelityTemplateId(fidelity, templateBoundPrompt(fidelity, prompt, modelId, fidelity?.slotCount || 1), modelId, { aspect_ratio: modelAspectRatios(model).length ? aspect : undefined, duration_seconds: model?.kind === 'video' ? Number(duration.replace('s', '')) : undefined, ...settingsInputs(model, { seed, negative, voice, duration: audioDuration }) }) ? fidelity : null;
  const boundCount = fidelity?.class === 'bound' && modelId === fidelity.modelId ? fidelity.slotCount : 0;
  // Keep already attached extra slots visible so the user can remove them before an audited run.
  const media = photoContract && model?.media?.image ? {
    image: { ...model.media.image, maxFiles: Math.min(model.media.image.maxFiles ?? 1, photoContract.slotCount || 1) },
    ...Object.fromEntries(Object.entries(model.media).filter(([slot]) => slot !== 'image' && sourceList(sources[slot]).length)),
  } : imagePhotoRequired && model?.media?.image ? { ...model.media, image: { ...model.media.image, required: true, maxFiles: 1 } } : model?.media || {};
  // Numbered template photos have no place for anything else.
  const takes = boundCount ? { image: { ...media.image, maxFiles: boundCount } } : media;
  // Files the open model cannot use stay on the form and hold Create back; only a tap on Switch moves the page to the offered model.
  const leftOut = catalogStatus === 'live' && model ? leftOutFiles(takes, sources, { positional: boundCount > 0 }) : [];
  const filesLeftOut = leftOut.length > 0;
  const switchOffer = switchOfferFor(models, model, sources, leftOut);
  const [proofExposure, setProofExposure] = useState(null);
  const exposed = ownerProofExposure(proofExposure, modelId, accountEpoch, !!model?.ownerProofImage, sourceList(sources.image).length > 0);
  // Capture the rendered capability before committing a form that can submit.
  if (exposed !== proofExposure) setProofExposure(exposed);
  const strictOwnerProofSources = hasOwnerProofExposure(exposed, modelId, accountEpoch);
  const unsupportedSource = strictOwnerProofSources && !model?.media?.image;
  const sourceRefused = !unsupportedSource && refusedSources(error, { sources, modelId, frame });
  const sourceFit = useSourceFit(media, sources);
  // A private template (ADR-0351 amendment 23) has a placeholder where its prompt was; Edit prompt reads the whole template for the signed-in caller.
  const hydrateTemplate = useCallback((full) => {
    setTemplateData(full);
    setPrompt((current) => (isTemplatePromptPlaceholder(current) ? ownPromptOf(full) : current));
  }, [setTemplateData, setPrompt]);
  const promptDisplay = useTemplatePromptDisplay(activeTemplate || keptTemplate, prompt, undefined, { onHydrate: hydrateTemplate });
  const animationMismatch = !!animationPortrait && (model?.kind !== 'video' || !media.image?.required);
  const { missingSource: missingSlot, needsReattach, overLimit, hasSource: hasUpload } = generationSourceState(media, sources);
  // Only pictures this model actually takes count: a video-only attachment, or a picture kept from another model, never reaches the provider.
  const templateImageSources = Object.entries(media)
    .filter(([slot]) => generationSlotKind(slot) === 'image')
    .flatMap(([slot]) => sourceList(sources[slot]))
    .filter(source => !source?.needsUpload && (source?.file || source?.assetId || source?.sourceKey));
  const templateImageCount = templateImageSources.length;
  const missingSource = filesLeftOut || missingSlot || (imagePhotoRequired && templateImageCount !== 1) || (boundCount && templateImageCount !== boundCount) || (swap.scene && templateImageCount !== swap.scene.people);
  const templateImageSource = templateImageSources.find(source => source?.file || source?.label) || templateImageSources[0] || null;
  const templateImageRequired = Object.entries(media).some(([slot, spec]) => generationSlotKind(slot) === 'image' && spec?.required);
  const missingConsent = false;
  const missingVoice = voiceIsMissing(model, voice);
  const missingPrompt = promptIsMissing(model, prompt);
  // Camera text suits pictures and clips; audio and speech would read it aloud.
  const isShort = !!model?.takesTopic;
  const promptLimit = isShort ? 200 : model?.promptMax || GENERATION_PROMPT_MAX;
  const resultAspect = jobs[0]?.aspect_ratio || (hasJobs ? '16:9' : isShort ? '9:16' : aspect);
  const takesCamera = !isShort && (model?.kind === 'image' || model?.kind === 'video');
  const preparedPromptLength = isShort ? prompt.trim().length : finalPrompt().length;
  const promptTooLong = preparedPromptLength > promptLimit;
  // Only offer aspect ratios explicitly declared by this model's provider contract.
  const ratios = modelAspectRatios(model);
  // Preserve Studio's automatic image framing without changing Create's default shape.
  const aspectOptions = isShort ? [] : model?.kind === 'image' && model.aspects?.includes('auto')
    ? [...ratios, 'auto'] : ratios;
  useFirstRunCreate({ t, blocked: !!strictVideo || !!presetParam || !!activeTemplate || swapId !== null, catalogLoading, recovery: draftRecovery, typed, pickGoal, setPrompt, aspect, aspectOptions, setAspect });
  // Higher tiers cost more; the gateway applies the same multiplier (lib/resolutionTiers.js) and the catalog publishes it.
  const sized = sizeForDraft(model, duration, aspect, !catalogLive || hasUpload || !!(activeTemplate || presetParam || swap.scene || strictVideo));
  const tierOptions = sized?.resolutionTiers?.options || [];
  const activeTier = activeTierOf(sized, resolution);
  const unitCost = swap.scene ? swap.scene.credits : unitPrice(model, activeTier, Number(duration.replace('s', '')));
  const { switchOfferCost, templatePriceModel } = switchPrices({ switchOffer, keptTemplate, templateModel: linkedTemplateModel, model, filesLeftOut, duration, unitCost, resolution, count, freeMap });
  const videoBlocked = !!strictVideo && (!draftRecovery.transferCurrent() || !catalogLive || !matchesVideo(model, strictVideo)
    || (strictVideo.aspect && aspect !== strictVideo.aspect) || duration !== strictVideo.durationSeconds + 's'
    || unitCost !== strictVideo.videoFit.credits);
  // Only a deliberate settings choice releases the incoming quote.
  const edit = setter => value => { setStrictVideo(null); setter(value); };
  const { canBatchVideo, videoCount, setVideoCount } = useVideoQuantity(model, accountEpoch,
    !strictVideo && !presetParam && !keptTemplate && !activeTemplate && !animationPortrait && !oddlingTransfer && swapId === null);
  const n = canBatchVideo ? videoCount : imageCount(model, count);
  // The server decides what is free; the first `freeLeft` jobs of a batch are, the rest cost the catalog price.
  const freeLeft = freeLeftFor(freeMap, modelId);
  const formIdentity = useMemo(() => ({}), [swapId, modelId, prompt, duration, aspect, frame, resolution, audioEnabled, promptChoice, n, seed, negative, voice, audioDuration, cinemaOn, cinema, characterOn, character, sources, consent, presetParam, accountEpoch]);
  const continuation = useRef(null);
  const [batchView, setBatchView] = useState(null);
  const activeBatch = batchView?.identity === formIdentity ? batchView : null;
  // The form a shown result was made from. Once the model, words or settings change, the primary button is Generate
  // again, with the new price, instead of "New generation · No charge" beside a Total that disagrees (paid QA 2026-12-06).
  const [resultForm, setResultForm] = useState(null);
  // Edits made while a job still runs belong to the next draft, not to this result: the button settles on the no-charge
  // reset, so completion never turns the button under a waiting pointer into a paid Generate.
  if (hasJobs && (!resultForm || (generating && resultForm !== formIdentity))) setResultForm(formIdentity);
  if (!hasJobs && resultForm) setResultForm(null);
  const editedAfterResult = hasJobs && !!resultForm && resultForm !== formIdentity && !generating;
  const offerNew = hasJobs && !activeBatch && !editedAfterResult;
  // Why Generate is greyed out (see _lib/generateHint): empty when there is nothing the person can fix.
  const hintKey = generateHintKey({ ready: catalogStatus === 'live' && balance != null, gated: !!model?.gated, sending, hasJobs: hasJobs && !editedAfterResult, promptTooLong,
    needsReattach, overLimit, leftOut: filesLeftOut, missingSource, animationMismatch, missingConsent, missingPrompt, missingVoice, invalidAudioDuration,
    recoveryBlocked: draftRecovery.blocked });
  const hintText = !hintKey ? '' : hintKey === 'reattach' ? t('app.create.reattach')
    : hintKey === 'left_out' ? t('app.create.attach.leftOut')
    : hintKey === 'duration' ? t('app.create.durationInvalid', { min: number(audioDurationControl?.min), max: number(audioDurationControl?.max) })
    : tOr(t, `app.create.error.${HINT_CODES[hintKey]}`, ERROR_COPY[HINT_CODES[hintKey]] || t('app.create.error.unknown'));
  const quote = activeBatch?.quote ?? allocationSnapshot(activeBatch ?? { accepted: Array(n).fill(null), unknown: new Set() }, activeBatch?.unit ?? unitCost, freeLeft);
  const cost = quote.total;
  // Unknown items replay their retained key, so only the rest must be affordable.
  const payable = quote.payable ?? cost;
  const durationKey = durations.join(',');
  // `generating` is derived from `jobs`, which is only set AFTER the await in
  // onSubmit. Between the click and that setState the button stayed enabled,
  // so a second click minted a second idempotency key — a legitimately new
  // job to ledger_debit, and a second debit. The server is idempotent per
  // key; the client was defeating it by changing the key.
  const inFlight = useRef(false);
  useCreateJourney({ model, models, catalogLive, prompt, characterOn, character, sources, duration, aspect, n, cost, balance,
    missingSource: missingSource || draftRecovery.blocked, missingConsent, missingPrompt, missingVoice, animationMismatch, generating, sending, jobs, error, seed, negative, cinemaOn, cinema,
    setModelId, setPrompt, setSources, setConsent, setDuration, setAnimationPortrait });
  // Recheck duration on model switches, once restored Film Studio models have loaded.
  useEffect(() => {
    if (strictVideo || draftRecovery.restoring || catalogLoading || !catalogLive || !model) return;
    const available = durationKey.split(',');
    if (!available.includes(duration)) setDuration(settledSeconds(model, Number(duration.slice(0, -1))) + 's');
  }, [strictVideo, catalogLoading, catalogLive, model, durationKey, duration, draftRecovery.restoring]);
  function setAudioDuration(value) {
    if (!model?.id) return;
    setAudioDurations((previous) => ({ ...previous, [model.id]: value }));
  }
  const { pickSource, templatesOpen, setTemplatesOpen, templatePicking, templatePickError, setTemplatePickError, applyTemplate, attachFiles, switchForFiles, applyDrawing } = useCreateSources({
    draftRecovery, setAttachNotice, setConsent, setSources, media, takes, router, models, t, attachSeq, setAttachConverting,
    setTemplateData, setPresetParam, setGoal, setTier, chooseModel, setPrompt, setDuration, setNegative, modelId,
    aspectOptions, setAspect, incomingAspect, model, sources, setAddFilesOpen, sourceEpoch, switchOffer,
    setDrawing
  });
  const uploadSource = frameUploader(modelId, frame, uploadSourceFile);
  useEffect(() => {
    if (strictVideo || catalogLoading || !model) return;
    const requested = incomingAspect.current;
    if (requested) {
      incomingAspect.current = '';
      if (aspectOptions.includes(requested)) setAspect(requested);
      else if (aspectOptions.length) setAspect(nearestOption(requested, aspectOptions) ?? aspectOptions[0]);
      return;
    }
    if (aspectOptions.length && !aspectOptions.includes(aspect)) setAspect(aspectOptions[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strictVideo, catalogLoading, templateData, model?.id, aspectOptions.join(',')]);
  // Character traits first, the camera description last, within the model's prompt limit. A child is always drawn: no camera words.
  function finalPrompt() {
    let text = (templateData && prompt === templateData.prompt) || prompt === recoveredPrompt ? prompt : plainPrompt(prompt);
    const withCharacter = model?.kind === 'image' && characterOn;
    if (withCharacter) text = buildCharacterPrompt(text, character);
    if (takesCamera && cinemaOn && !(withCharacter && isChildPicks(character))) text = buildCinemaPrompt(text, cinema);
    if (templateData && model?.kind === 'video' && model.media?.image && templateImageCount > 0) {
      text = withTemplateReferencePriority(text, true, model.promptMax || GENERATION_PROMPT_MAX) ?? text;
    }
    return text;
  }
  // A refusal keeps what this press sent, so the form knows when the same files are still in it.
  const setSubmitError = (next) => setError(next && { ...next, sent: { sources, modelId, frame } });
  const { onSubmit, cancel, continueWithGeneratedSound } = useCreateSubmit({
    setBalance, prompt, fidelity, photoContract, templateImageCount, sources, setAttachNotice, t, cinemaOn, characterOn,
    modelId, draftRecovery, attachConverting, sourcesConverting, inFlight, sending, generating, model, balance, payable,
    unsupportedSource, setError: setSubmitError, catalogStatus, sourceBlocked: sourceBlocked || videoBlocked, templateData, templateBlocked, animationMismatch, needsReattach,
    overLimit, missingSource, missingConsent, missingPrompt, promptTooLong, promptLimit, number, missingVoice, invalidAudioDuration, setSending,
    duration, isShort, aspectOptions, aspect, continuation, formIdentity, n, unitCost, quote, finalPrompt, activeTier, audioEnabled, promptInputs: promptOptions.inputs, seed,
    negative, voice, audioDuration, loop, uploadSource, strictOwnerProofSources, presetParam, startJobs, addJob,
    activeTemplate, keptTemplate, reloadCatalog, setBatchView, clearJobs, setContinuationError, job, router
  });
  // The Ready card's Make another reopens this form with that result's recipe, without a page load.
  const cancelRef = useRef(cancel);
  useEffect(() => { cancelRef.current = cancel; });
  useEffect(() => {
    const makeAnother = (event) => {
      const search = event.detail?.search;
      if (typeof search !== 'string' || !search.startsWith('?')) return;
      cancelRef.current();
      arrivalApplied.current = false;
      setStrictVideo(null);
      setReadyArrival({ search, at: Date.now() });
    };
    window.addEventListener('veyrnox:ready-make-another', makeAnother);
    return () => window.removeEventListener('veyrnox:ready-make-another', makeAnother);
  }, []);
  function pickGoal(nextGoal) {
    const next = starterModel(models, nextGoal);
    setGoal(nextGoal);
    setTier(null);
    // A goal chip is a browsing filter, not a request to discard a linked
    // template. If that template's model already satisfies the chosen goal,
    // keep the exact model/reference pair intact. Switching to another media
    // kind is the deliberate replacement path and clears the attribution.
    if (activeTemplate && model && (nextGoal === 'all' || model.kind === nextGoal)) return;
    setPresetParam(null);
    chooseModel(next?.id || '');
  }
  function focusCreateControl(target) {
    if (target === 'upload' && templateImageCount === 0) {
      setAddFilesOpen(true);
      return;
    }
    const selector = CREATE_CONTROL_TARGETS[target];
    if (!selector) return;
    const assistantTarget = selector.match(/"([^"]+)"/)[1];
    window.dispatchEvent(new CustomEvent('vx:open-create-target', { detail: { target: assistantTarget } }));
    requestAnimationFrame(() => focusVisibleCreateControl(target));
  }
  function focusVisibleCreateControl(target) {
    const selector = CREATE_CONTROL_TARGETS[target];
    const section = selector ? document.querySelector(selector) : null;
    if (!section) return;
    section.scrollIntoView({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    const focusable = [
      'button:not([disabled])',
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
    ].join(',');
    const candidates = [
      ...(section.matches(focusable) ? [section] : []),
      ...section.querySelectorAll('[aria-pressed="true"]:not([disabled])'),
      ...section.querySelectorAll(focusable),
    ];
    const control = candidates.find((candidate, index) => candidates.indexOf(candidate) === index
      && (typeof candidate.getClientRects !== 'function' || candidate.getClientRects().length > 0)) || section;
    if (control === section && !section.hasAttribute('tabindex')) section.tabIndex = -1;
    control.focus({ preventScroll: true });
  }
  const showArtwork = receiptLayout && !jobs.length && !job && !presetParam && !activeTemplate && !keptTemplate && !openingTemplate && swapId === null && !oddlingTransfer && hasCreateArtwork(model?.kind);
  return {
    canBatchVideo, videoCount, setVideoCount, clipCatalog: catalogModels,
    workflowReady: hydrated && catalogStatus === 'live' && !strictVideo && !presetParam && !keptTemplate &&
      !activeTemplate && !animationPortrait && !oddlingTransfer && swapId === null && !missingModel &&
      !draftRecovery.restoring && !draftRecovery.blocked && !activeBatch && !hasJobs && !sending &&
      !attachConverting && !sourcesConverting && !templatePicking,
    prompt, setPrompt: strictVideo?.expired ? edit(setPrompt) : setPrompt, hydrated, isShort, t, locale, model, preparedPromptLength, promptLimit, promptDisplay, activeTemplate,
    media, photosUnavailable, attachConverting, sourcesConverting, setAddFilesOpen, setTemplatesOpen, draftRecovery, promptFinish, sources,
    modelId, fixedDurationLabel, sourceDurationMax, durations, duration, setDuration: edit(setDuration), accountEpoch, aspectOptions, aspect,
    videoBlocked, videoReason: catalogLoading || arrivalLoading ? null : strictVideo?.expired ? 'expired' : !strictVideo?.videoFit ? 'unavailable'
      : !aspectOptions.includes(strictVideo.aspect) && strictVideo.aspect ? 'format'
      : unitCost !== strictVideo.videoFit.credits ? 'requote' : 'length',
    setAspect: edit(setAspect), count, setCount, catalogStatus, reloadCatalog, goalModels, setTier, tier, linkedTemplate, visibleModels, modelSwapIssue, chooseModel: edit(id => { chooseModel(id); setSources(previous => fitSources(models.find(item => item.id === id)?.media, previous)); }),
    modelSwapIssueText, freeMap, number, receiptLayout, tierOptions, activeTier, setResolution: edit(id => setResolution(id === '4k' && modelId === 'veo-3.1-lite-kie' ? { model: modelId, id } : id)),
    promptSwitches: promptOptions.switches, togglePrompt: edit(({ key, on }) => setPromptChoice(changeVideoPromptOption(model.id, promptChoice, key, on))),
    audioEnabled, toggleVideoSound: edit(() => setVideoSound({ model: model.id, value: !audioEnabled })), models, frame, setFrame,
    audioDurationControl, audioDuration, invalidAudioDuration, setAudioDuration, oddlingTransfer, characterOn, setCharacterOn,
    character, setCharacter, seed, setSeed, negative, setNegative, loop, setLoop, takesCamera, cinemaOn, setCinemaOn, cinema,
    setCinema, jobs, hasJobs, presetParam, keptTemplate, swapId, pickGoal, resultAspect, generating, showArtwork, job,
    resultModelName, likenessRejected, frameFallback, setError, soundEligible, continueWithGeneratedSound, soundRequested,
    continuationError, focusCreateControl, keptTemplateModel, templateDuration, templateImageRequired, templateImageSource,
    templateImageCount, fidelity, templateBlocked, voice, photoContract, boundCount, setVoice, animationPortrait,
    portraitStatus, animationMismatch, missingModel, attachNotice, sourceFit, leftOut, filesLeftOut, switchOffer, switchOfferCost, templatePriceModel, switchForFiles: edit(switchForFiles), addFilesOpen,
    attachFiles, templatesOpen, goal, typed, applyTemplate, templatePicking, templatePickError, setTemplatePickError, libraryFor,
    setLibraryFor, pickSource, drawing, applyDrawing, setDrawing, sourceTemplateId, sending, setTemplateSlotsBusy, setSources,
    setConsent, setSourcesConverting, sourceEpoch, offerNew, cancel, onSubmit, editedAfterResult, sourceBlocked, missingPrompt,
    promptTooLong, missingVoice, balance, payable, missingSource, missingConsent, activeBatch, unsupportedSource, sourceRefused, n, cost,
    creditLabel, generationCostLabel, freeLeft, online, error, swapPromptKept, imagePhotoUnavailable,
    imagePhotoRequired, hintText, swap, setSwap, catalogLoading, openingTemplate
  };
}
