import { readAccountDestinationAspect } from '../../../lib/firstProfileStore';
import { useOwnerProofCreate } from '../../../lib/useOwnerProofCreate'; import { SmartCutShapeHint, SmartCutShapeSession } from '../../../components/create/SmartCutShapeHint';
import { useTemplateContract } from '../../../lib/useTemplateContract'; import { internalModelId } from '../../../lib/publicModelIds';
import { phonePhotoHints } from '../../../lib/templatePhotoHintText'; import { templatePhotosUnavailable, templateRouteContract, templateBoundPrompt, fidelityBlocked, fidelityTemplateId } from '../../../lib/templateFidelity';
import { fetchSwapScene, swapSceneModel, type SwapScene } from '../../../lib/swapScenes';
import { fetchFreeAllowance } from '../../../lib/freeAllowance'; import { captureHandoffOwner } from '../../../lib/accountHandoffStore';
import { createFormSheets as sheets } from '../../../components/create/createFormStyles';
import { rememberFilmJob } from '../../../lib/filmGenerationReturns';
import { rememberSubmitted } from '../../../lib/submittedRequests';
import { acceptedSettings, createHandoff, nearestDuration, skillPromptHref } from '../../../lib/createHandoff';
import { useAnnouncement } from '../../../lib/useAnnouncement';
import { rawText } from '../../../lib/i18n/translate';
import { Image } from 'expo-image';
import { CostTick, CreateResult, type ResultBatch } from '../../../components/create/CreateResult';
import { refreshBalance } from '../../../lib/createResult';
import { getCacheUser, subscribeCacheUser } from '../../../lib/appCache';
import { KeyboardFormScrollView } from '../../../components/KeyboardFormScrollView';
import { KeyboardScreen } from '../../../components/KeyboardScreen';
import { CreateArtwork, sampleFor } from '../../../components/create/CreateArtwork';
import { PriceReceipt } from '../../../components/create/PriceReceipt';
import { CreateStatusNotes, costLine } from '../../../components/create/CreateStatusNotes';
import { RevealOnFirstLayout } from '../../../components/create/RevealOnFirstLayout';
import { ModelUnavailable } from '../../../components/create/ModelUnavailable';
import { FormHeader } from '../../../components/create/FormHeader';
import { ModelPickerSheet } from '../../../components/create/ModelPickerSheet';
import { useModelSwitch } from '../../../components/create/useModelSwitch';
import { ResolutionVariantChips, hasResolutionVariants, useFrameChoice } from '../../../components/create/ResolutionVariantChips';
import { SectionLabel } from '../../../components/create/SectionLabel';
import { SourceDurationCard } from '../../../components/create/SourceDurationCard';
import { Text, TextField, Button, Card, Chip, themedStyles, useThemedStyles } from '../../../components/ui';
import { GENERATION_PROMPT_MAX } from '../../../lib/promptLimits';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'; import { useSwapRedirect } from '../../../lib/templateSwap/availability';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, View } from 'react-native';
import { useAuth } from '../../../auth/AuthProvider';
import { API_BASE, ApiError } from '../../../lib/api';
import { canDraw } from '../../../lib/drawOnImage';
import { consentFirst, createGenerationSubmit, isPriceRefusal, quotedUnit, withConfirmedUnit, generationSignature, unknownGenerationOutcome, type ChargeSnapshot, generationMessage, type SubmitRequest } from '../../../lib/generationSubmit'; import { aiConsent } from '../../../lib/aiConsentStore'; import { useConsentOnEntry } from '../../../lib/consentOnEntry';
import { CameraPanel } from '../../../components/CameraPanel';
import { CharacterPanel } from '../../../components/CharacterPanel';
import { CreateOptions, type OptionValues } from '../../../components/CreateOptions';
import { AttachMore, UploadLimitNote } from '../../../components/create/AttachMore';
import { TemplatePhotoSlots } from '../../../components/TemplatePhotoSlots';
import { SourcePicker } from '../../../components/SourcePicker'; import { TemplatePhotoExample } from '../../../components/templates/TemplatePhotoExample';
import { TemplateBanner } from '../../../components/TemplateBanner';
import { DEFAULT_CINEMA, buildCinemaPrompt, type Cinema } from '../../../lib/cinemaCamera';
import { recoverCreateDraft } from '../../../lib/recoverCreateDraft';
import { useCreateDraftPersistence } from '../../../lib/useCreateDraftPersistence';
import { firstRunEnabled, captureSignupDecision, retireSignupDraft } from '../../../lib/signupDraft';
import { clearDraft, connectDraftAccount } from '../../../lib/createDraftStore';
import { modelChoices, type CreateDraft, audioLengthInvalid, freeLeftFor, hasAnyOption, imageCount, inputsForIndex, optionsFor, resolveAudio, resolveResolution, resolveTier, seedIsInvalid, settingsInputs, takesImageCount, voiceIsMissing } from '../../../lib/createOptions';
import { loadVibe } from '../../../lib/creatorProfileStore';
import { defaultAspect, readDestinationAspect } from '../../../lib/creatorTaste';
import { TemplatePromptReady } from '../../../components/templates/TemplatePromptReady'; import { fetchPrivatePrompt, placeholderTemplateId } from '../../../lib/privateTemplate'; import { hostOf, nearestAspect, parseRatio, activeTemplate, normalizeTemplateCarry, templateOnOriginalModel } from '../../../lib/templateHandoff';
import { buildCharacterPrompt, sanitizePicks, type Picks } from '../../../lib/oddlingsBuilder';
import { useBalance } from '../../../lib/useBalance'; import { noteLocalSubmission, resizeLocalSubmissionBatch } from '../../../lib/celebrate';
import { shortfall } from '../../../lib/lowBalance';
import { useFreeLeftState } from '../../../lib/useFreeLeft';
import { isAudioDriven, isSoundPass, isSpeechModel, missingNeedKey, missingRequiredSlots } from '../../../lib/createModelKind';
import { estimateCredits, fetchCatalog, kindOf, promptRequired, textInput, type CatalogModel } from '../../../lib/media';
import { expectedDurationMs } from '../../../lib/generationProgress';
import { MIN_TARGET, selectedState } from '../../../lib/a11y';
import { portraitAsPickedFile, startOddlingId } from '../../../lib/oddlingsAnimate';
import { legacyReferences, replaceSlotReferences, slotsFor, type GenerationReference, type PickedFile, type SlotName } from '../../../lib/sources';
import { ds } from '../../../theme';
import { plural, t } from '../../../lib/i18n';
import { creativeFeature } from '../../../lib/creativeFeatures';
import { consumeCreativeSourceHandoff, readCreativeSourceHandoff } from '../../../lib/creativeSourceHandoff';
const PLACEHOLDER: Record<string, string> = { topic: 'form.topicPlaceholder' };
export default function CreateWithModel() {
    const styles = useThemedStyles(sheets);
    const { modelId: linkedModelId, swap, prompt: presetPrompt, duration: presetDuration, aspect: presetAspect, startOddling, tpl, tid, tmodel, tneeds, tsource, tratio, tposter, tnegative, recipe, sourceHandoff, switched, followup, kind, sourceJob, filmId, shotId, promptVersion, promptContext, photoGuide } = useLocalSearchParams<{ photoGuide?: string; modelId: string; swap?: string; prompt?: string; duration?: string; aspect?: string; startOddling?: string; tpl?: string; tid?: string; tmodel?: string; tneeds?: string; tsource?: string; tratio?: string; tposter?: string; tnegative?: string; recipe?: string; sourceHandoff?: string; switched?: string; followup?: string; kind?: string; sourceJob?: string; filmId?: string; shotId?: string; promptVersion?: string; promptContext?: string }>(); useSwapRedirect(tid); const modelId = /* a link carries the public id (nano-banana-a1); the catalog uses the internal one */ typeof linkedModelId === 'string' ? internalModelId(linkedModelId) : linkedModelId;
    // A template also brings its name, picture, shape and what it needs; each is checked before it is used.
    const template = useMemo(() => activeTemplate({ tpl, tid, tmodel, tneeds, tsource, tratio, tposter, tnegative }, modelId, ['veyrnox.ai', hostOf(API_BASE)]), [tpl, tid, tmodel, tneeds, tsource, tratio, tposter, tnegative, modelId]);
    const templatePreset = templateOnOriginalModel({ tmodel }, modelId);
    const handedSources = useMemo(() => readCreativeSourceHandoff(typeof sourceHandoff === 'string' ? sourceHandoff : undefined, typeof recipe === 'string' ? recipe : undefined, modelId), [modelId, recipe, sourceHandoff]);
    const { api, generation: accountEpoch, beginSessionTask } = useAuth();
    const router = useRouter();
    const profileEpoch = firstRunEnabled() ? accountEpoch : 0;
    const sceneServices = useRef({ api, router, beginSessionTask });
    const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
    useEffect(() => { sceneServices.current = { api, router, beginSessionTask }; }, [api, router, beginSessionTask]);
    const loadedEntry = useRef<{ swap?: string; modelId: string } | null>(null);
    const [publicModel, setModel] = useState<CatalogModel | null>(null);
    const [swapScene, setSwapScene] = useState<SwapScene | null>(null);
    // A template (ADR-0120) opens this form with its prompt and length filled in; both stay editable.
    const [prompt, setPrompt] = useState(typeof presetPrompt === 'string' ? presetPrompt : ''); const [revealedPrompt, setRevealedPrompt] = useState<string | null>(null); const [revealing, setRevealing] = useState<'idle' | 'loading' | 'error'>('idle');
    const [duration, setDuration] = useState<number | null>(null);
    const [busy, setBusy] = useState(false); const asking = useRef(false); // set while the AI agreement is being asked
    // Storage keys of the files already uploaded, by slot, and the slots still uploading.
    const [references, setReferences] = useState<readonly GenerationReference[]>(() => handedSources?.references ?? legacyReferences(handedSources?.uploaded ?? {}, handedSources?.fromLibrary ?? {}));
    const [sending, setSending] = useState<Partial<Record<SlotName, boolean>>>({});
    const [error, setError] = useState<string | null>(null); useConsentOnEntry(aiConsent, asking, setError); // AI consent on entry, before a prompt (QA 2026-12-07)
    const [opts, setOpts] = useState<OptionValues>({ aspect: null, count: 1, seed: '', negative: template?.negativePrompt || '', voice: '', audioSeconds: '' });
    const [cameraOn, setCameraOn] = useState(false);
    const [cinema, setCinema] = useState<Cinema>(DEFAULT_CINEMA);
    const [characterOn, setCharacterOn] = useState(false);
    const [character, setCharacter] = useState<Picks>({});
    const [restored, setRestored] = useState(false);
    const [recoveredPrompt, setRecoveredPrompt] = useState<string | null>(null);
    const [note, setNote] = useState<string | null>(null);
    useAnnouncement(note);
    // "Animate this portrait" (Oddlings): the cast portrait goes into the image slot like any picked file.
    const startId = startOddlingId(startOddling);
    const [startFile, setStartFile] = useState<PickedFile | null>(null);
    const [startProblem, setStartProblem] = useState<string | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);
    const { left: freeMap, loading: freeLoading } = useFreeLeftState(refreshKey);
    const [publicCatalog, setCatalog] = useState<CatalogModel[]>([]); const { catalog, model, unsupportedProofSource, removeProofImage } = useOwnerProofCreate({ publicCatalog, publicModel, swapScene, accountEpoch, references, startFile, setReferences, setStartFile, setError }); const frame = useFrameChoice(model?.id);
    const [results, setResults] = useState<ResultBatch | null>(null);
    const [complete, setComplete] = useState(false);
    const [settled, setSettled] = useState(0);
    const [attaching, setAttaching] = useState(false);
    const [confirmed, setConfirmed] = useState(0);
    const batch = useRef(0);
    const balanceSeq = useRef(0);
    const retry = useRef<{ signature: string; request: SubmitRequest; count: number; unit: number; quote?: ChargeSnapshot } | null>(null);
    const balance = useBalance();
    // The same request keeps its keys (one per image), so a retry after a dropped connection is charged once.
    const pending = useRef(createGenerationSubmit());
    const { unsaved, draftReady, draftForm, editDraft, beginRecovery, finishRecovery, flushDraft } = useCreateDraftPersistence({ model, prompt, duration, opts, cameraOn, cinema, characterOn, character }, sceneServices);
    useEffect(() => {
        const clear = () => { void Image.clearMemoryCache?.().catch(() => {}); batch.current++; balanceSeq.current++; pending.current.reset(); retry.current = null; setResults(null); setConfirmed(0); setComplete(false); setSettled(0); setBusy(false); setPrompt(''); setReferences([]); if (firstRunEnabled()) setOpts(value => ({ ...value, aspect: null })); unsaved.current = null; draftReady.current = false; };
        const unsubscribe = subscribeCacheUser(clear);
        return () => { unsubscribe(); batch.current++; balanceSeq.current++; };
    }, [draftReady, unsaved]);
    function newGeneration() {
        if (busy) return;
        batch.current++; balanceSeq.current++; pending.current.reset(); retry.current = null;
        setResults(null); setConfirmed(0); setComplete(false); setSettled(0); setError(null); setNote(null);
    }
    useEffect(() => {
        // Changing any identity input drops the quote and continuation, even if later changed back.
        if (!retry.current) return;
        batch.current++; balanceSeq.current++; pending.current.reset(); retry.current = null;
        setResults(null); setConfirmed(0); setComplete(false); setSettled(0); setError(null); setNote(null);
        // busy stays set: the submit lock holds until the outstanding request settles (its finally clears it).
    }, [swap, modelId, prompt, duration, opts, references, cameraOn, cinema, characterOn, character, template?.id]);
    useEffect(() => {
        consumeCreativeSourceHandoff(typeof sourceHandoff === 'string' ? sourceHandoff : undefined, typeof recipe === 'string' ? recipe : undefined, modelId);
    }, [modelId, recipe, sourceHandoff]);
    useEffect(() => {
        let live = true;
        const current = captureHandoffOwner();
        const session = sceneServices.current.beginSessionTask();
        const valid = () => live && current() && session.current();
        const recovery = beginRecovery();
        const sceneChanged = loadedEntry.current?.swap !== swap;
        const entryChanged = sceneChanged || loadedEntry.current?.modelId !== modelId;
        if (entryChanged && (swap !== undefined || loadedEntry.current?.swap !== undefined)) { setModel(null); setSwapScene(null); setError(null); }
        loadedEntry.current = { swap, modelId };
        fetchCatalog()
            .then(async (all) => {
                await recovery.ready;
                if (!valid()) return;
                setCatalog(all);
                const scene = swap !== undefined ? await fetchSwapScene(sceneServices.current.api, swap) : null;
                if (!valid()) return;
                if (scene && scene.swapOffer !== modelId) { sceneServices.current.router.replace({ pathname: '/create/[modelId]', params: { modelId: scene.swapOffer, swap: scene.id } }); return; }
                setSwapScene(scene);
                const raw = all.find((m) => m.id === (scene?.swapOffer ?? modelId)) ?? null;
                const found = raw && scene ? swapSceneModel(raw, scene) : raw;
                setModel(found);
                if (found && kindOf(found.modality) === 'video') {
                    const wanted = Number(presetDuration);
                    setDuration(nearestDuration(found, wanted));
                }
                if (!found) setError(t('form.modelGone'));
                if (!found) return;
                const o = optionsFor(found);
                if (scene) { if (sceneChanged) { setPrompt(''); setReferences([]); setOpts({ aspect: null, count: 1, seed: '', negative: '', voice: '', audioSeconds: '' }); setCameraOn(false); setCharacterOn(false); } return; }
                // Where the person said the result will land (the vibe check) picks the opening ratio; no answer keeps 16:9.
                const vibe = await loadVibe();
                if (!valid()) return;
                // A template that has a shape of its own opens in the model's nearest one; otherwise the usual default.
                const guidedAspect = handedSources?.aspect;
                const handedAspect = nearestAspect(parseRatio(presetAspect), o.aspects);
                const aspect = handedAspect ?? (guidedAspect && o.aspects.includes(guidedAspect) ? guidedAspect : null) ?? nearestAspect(template?.ratio ?? null, o.aspects) ?? nearestAspect(parseRatio(await (firstRunEnabled() ? readAccountDestinationAspect(sceneServices.current.api, session) : readDestinationAspect())), o.aspects) /* where it will go (ADR-0339) */ ?? defaultAspect(o.aspects, vibe?.answers ?? null);
                if (!valid()) return;
                const base: OptionValues = { aspect, count: 1, seed: '', negative: template?.negativePrompt || '', voice: '', audioSeconds: '' };
                // Defaults and handoff intent still apply when typing has cancelled ordinary draft recovery.
                setOpts(value => ({ ...value, aspect: value.aspect ?? base.aspect, negative: value.negative || base.negative }));
                setReferences(handedSources?.references ?? legacyReferences(handedSources?.uploaded ?? {}, handedSources?.fromLibrary ?? {}));
                setNote(kind === 'prompt-unavailable' ? t('handoff.promptUnavailable') : [switched === '1' ? t('handoff.switchedModel', { model: found.name }) : null, handedSources?.adjusted ? t('handoff.referencesAdjusted', { count: handedSources.adjusted }) : null].filter(Boolean).join(' ') || null);
                if (handedSources?.settings) {
                    const saved = acceptedSettings(found, handedSources.settings);
                    setPrompt(typeof presetPrompt === 'string' ? presetPrompt : '');
                    setOpts({ ...saved.opts, aspect: handedAspect ?? saved.opts.aspect ?? aspect }); frame.set(saved.frame ?? '');
                    setCameraOn(saved.cameraOn); setCinema(saved.cinema); setCharacterOn(saved.characterOn); setCharacter(saved.character);
                    draftReady.current = true;
                    return;
                }
                // A template brings its own words; only a form opened bare gets the unsent draft back.
                if (typeof presetPrompt === 'string' || handedSources?.picks) {
                    setPrompt(typeof presetPrompt === 'string' ? presetPrompt : '');
                    if (handedSources?.picks) {
                        const picks = sanitizePicks(handedSources.picks);
                        if (kindOf(found.modality) === 'image' && textInput(found)?.key === 'prompt') {
                            setCharacter(picks);
                            setCharacterOn(true);
                        } else setPrompt(buildCharacterPrompt(typeof presetPrompt === 'string' ? presetPrompt : '', picks));
                    }
                    setOpts(base);
                    draftReady.current = true;
                    return;
                }
                if (recovery.edited()) {
                    await connectDraftAccount(getCacheUser(), sceneServices.current.api);
                    if (valid()) finishRecovery(false);
                    return;
                }
                const shown = await recoverCreateDraft(found, base, handedAspect, {
                    userId: getCacheUser(), current: () => valid() && !recovery.edited(), api: sceneServices.current.api, words: draftForm.current,
                }, { setPrompt, setRecoveredPrompt: (d: CreateDraft) => setRecoveredPrompt(d.prompt), setDuration, setOpts, setCameraOn, setCinema, setCharacterOn, setCharacter, setRestored });
                if (valid()) finishRecovery(shown);
            })
            .catch(() => { if (valid()) setError(t(swap !== undefined ? 'form.modelGone' : 'form.modelLoad')); });
        return () => { live = false; };
    }, [profileEpoch, swap, modelId, presetDuration, presetAspect, handedSources, presetPrompt, template, switched, beginRecovery, finishRecovery, draftReady]);
    // Carried into the form that Attach from device reopens: the words typed so far and the template that started it.
    const attachCarry = useMemo(() => {
        const out: Record<string, string> = {};
        const add = (key: string, value: unknown) => { if (typeof value === 'string' && value !== '') out[key] = value; };
        out.prompt = prompt;
        if (duration !== null) add('duration', String(duration));
        add('aspect', opts.aspect ?? undefined);
        add('recipe', recipe); add('followup', followup ?? handedSources?.followup); if (kind !== 'prompt-unavailable') add('kind', kind); add('sourceJob', sourceJob); add('startOddling', startOddling);
        add('filmId', filmId); add('shotId', shotId); add('promptVersion', promptVersion); add('promptContext', promptContext); add('photoGuide', photoGuide);
        add('tpl', tpl); add('tid', tid); add('tmodel', tmodel); add('tneeds', tneeds); add('tsource', tsource); add('tratio', tratio); add('tposter', tposter); add('tnegative', opts.negative);
        return normalizeTemplateCarry(out, modelId);
    }, [modelId, prompt, duration, opts.aspect, opts.negative, tpl, tid, tmodel, tneeds, tsource, tratio, tposter, recipe, followup, handedSources, kind, sourceJob, startOddling, filmId, shotId, promptVersion, promptContext, photoGuide]);
    const takesStartImage = !!model && slotsFor(model).some((s) => s.slot === 'image' && s.kind === 'image');
    useEffect(() => {
        if (!startId || !takesStartImage) return;
        let live = true;
        setStartProblem(null);
        portraitAsPickedFile(startId).then(
            (file) => { if (!live) return; if (file) setStartFile(file); else setStartProblem(t('oddlings.animate.loadFailed')); },
            () => { if (live) setStartProblem(t('oddlings.animate.loadFailed')); },
        );
        return () => { live = false; };
    }, [startId, takesStartImage]);
    const modelSwitch = useModelSwitch(flushDraft, useCallback(() => setError(t('form.modelLoad')), []));
    const discardDraft = useCallback(() => {
        editDraft(() => setPrompt(''));
        setOpts((o) => ({ ...o, seed: '', negative: '', count: 1, voice: '', audioSeconds: '' }));
        setCameraOn(false);
        setCharacterOn(false);
        setCharacter({});
        setRestored(false);
        const session = sceneServices.current.beginSessionTask();
        const decision = captureSignupDecision();
        clearDraft(undefined, session.user ?? undefined, sceneServices.current.api, () => session.current() && decision(), draftForm.current).catch(() => undefined);
    }, [editDraft, draftForm]);
    const { contract: loadedContract, loading: contractLoading, retry: retryContract } = useTemplateContract(swapScene ? null : template?.id);
    if (!model || (swap !== undefined && swapScene?.id !== swap)) return <ModelUnavailable error={error} fromTemplate={!!template || !!tpl} />;
    const isVideo = kindOf(model.modality) === 'video';
    const options = optionsFor(model), tier = resolveTier(options, opts.tier);
    const unit = swapScene?.credits ?? estimateCredits(model, duration, tier);
    const n = imageCount(model, opts.count);
    const resolution = resolveResolution(model, options, opts.resolution);
    const audio = resolveAudio(model, options, opts.audio);
    const freeLeft = freeLoading ? 0 : freeLeftFor(freeMap, model.id);
    // The camera words go into the prompt for image and video models; the price and the model do not change.
    const takesCharacter = kindOf(model.modality) === 'image' && textInput(model)?.key === 'prompt';
    const takesCamera = (kindOf(model.modality) === 'image' || isVideo) && textInput(model)?.key === 'prompt' && !isAudioDriven(model) && !isSoundPass(model), speech = isSpeechModel(model);
    // Character first, then the camera, as on the web. Both only rewrite the prompt.
    const withCharacter = takesCharacter && characterOn ? buildCharacterPrompt(prompt, character) : prompt === presetPrompt || prompt === recoveredPrompt ? prompt : prompt.trim();
    const text = takesCamera && cameraOn ? buildCinemaPrompt(withCharacter, cinema) : withCharacter;
    const text_ = textInput(model);
    const promptTooLong = !!text_ && text.length > text_.max;
    const contract = swapScene ? null : loadedContract; const contractMissing = !swapScene && !!templateRouteContract(template?.id) && !contract;
    const photoContract =  !cameraOn && !characterOn && fidelityTemplateId(contract, templateBoundPrompt(contract, text, modelId, contract?.slotCount || 1), modelId, { ...settingsInputs(options, { seed: opts.seed, negative: opts.negative, aspect: opts.aspect, voice: opts.voice, audioSeconds: opts.audioSeconds, resolution, audio, tier }), duration_seconds: isVideo ? duration : null }) ? contract : null;
    const boundCount = contract?.class === 'bound' && modelId === contract.modelId ? contract.slotCount || 0 : 0; const photosUnavailable = contract?.class === 'bound' && modelId === contract.modelId && templatePhotosUnavailable(contract, model?.capabilities?.media);
    const slots = slotsFor(model, swapScene).filter(slot => !photoContract || slot.slot === 'image' || references.some(ref => ref.slot === slot.slot)).map(slot => photoContract ? { ...slot, maxFiles: Math.min(slot.maxFiles ?? 1, photoContract.slotCount || 1), minSide: Math.max(slot.minSide || 0, photoContract.minPhotoDimension) } : slot);
    const waiting = attaching || Object.values(sending).some(Boolean);
    // New files join the latest references (never a stale copy), within each slot's room; the slot pickers show them
    // without remounting, so an upload in progress is never aborted.
    const placeAttached = (added: GenerationReference[]) => {
        setReferences(all => {
            const next = [...all];
            for (const ref of added) {
                const room = slots.find(x => x.slot === ref.slot)?.maxFiles ?? 1;
                const same = (x: GenerationReference) => x.origin === ref.origin && (x.origin === 'upload' ? x.key === (ref as typeof x).key : x.asset_id === (ref as { asset_id?: string }).asset_id);
                if (!next.some(same) && next.filter(x => x.slot === ref.slot).length < room) next.push(ref);
            }
            return next;
        });
    };
    const hasReference = references.length > 0 || !!startFile;
    const ready = !contractMissing && !photosUnavailable && (!boundCount || references.length === boundCount) && !fidelityBlocked(contract, template ? text : '') && (!photoContract || (references.length <= photoContract.requiredReferences.imageMax && references.every(ref => ref.slot === 'image'))) && (!swapScene || (references.length === swapScene.people && references.every(ref => ref.slot === 'image'))) && !waiting && !promptTooLong && slots.every(slot => (!slot.required || references.some(ref => ref.slot === slot.slot)) && references.filter(ref => ref.slot === slot.slot).length <= (slot.maxFiles ?? 1)) && (!promptRequired(model) || !!text.trim()) && !seedIsInvalid(opts.seed) && !voiceIsMissing(options, opts.voice) && !audioLengthInvalid(options, opts.audioSeconds);
    const requestPrompt = !cameraOn && !characterOn ? templateBoundPrompt(contract, text, modelId, references.length) : text;
    let request: SubmitRequest = { analyticsKind: kindOf(model.modality), modelId: model.id, swap: swapScene?.id, prompt: requestPrompt, templateId: prompt === contract?.sourcePrompt && !cameraOn && !characterOn && (contract?.class !== 'bound' || references.length === contract.slotCount) ? fidelityTemplateId(contract, requestPrompt, modelId, { ...settingsInputs(options, { seed: opts.seed, negative: opts.negative, aspect: opts.aspect, voice: opts.voice, audioSeconds: opts.audioSeconds, resolution, audio, tier }), duration_seconds: !swapScene && isVideo ? duration : null }) : undefined, confirmedCredits: unit, durationSeconds: !swapScene && isVideo ? duration : null, references, sourceRights: hasReference ? true : undefined, textKey: text_?.key, extraInputs: settingsInputs(options, { seed: opts.seed, negative: opts.negative, aspect: opts.aspect, voice: opts.voice, audioSeconds: opts.audioSeconds, resolution, audio, tier }), preset: !swapScene && templatePreset ? template?.id ?? undefined : undefined };
    if (request.templateId && typeof request.extraInputs?.negative_prompt === 'string') request = { ...request, extraInputs: { ...request.extraInputs, negative_prompt: request.extraInputs.negative_prompt.trimEnd() } };
    const templatePromptHidden = !!template && isVideo && !swapScene && typeof presetPrompt === 'string' && prompt === presetPrompt && revealedPrompt !== presetPrompt; const signature = generationSignature(request, n);
    const revealTemplatePrompt = async () => { const id = placeholderTemplateId(prompt); if (id) { setRevealing('loading'); const full = await fetchPrivatePrompt(api, id); if (!full) { setRevealing('error'); return; } setRecoveredPrompt(full.own); setPrompt(full.own); } setRevealing('idle'); setRevealedPrompt(prompt); }; // private template: Edit prompt reads the words (ADR-0351 am. 23)
    const matchingRetry = retry.current?.signature === signature ? retry.current : null;
    // Only an unchanged request retains its confirmed items and retry price.
    const quote = matchingRetry?.quote ?? pending.current.snapshot(request, n, matchingRetry?.unit ?? unit, freeLeft);
    const price = quote.total, stillNeeded = missingRequiredSlots(model, references, !!startFile);
    const stageLine = template ? t('create.workspace.stageTemplate', { name: template.title })
        : hasReference && stillNeeded.length ? t('create.workspace.stageNeeds', { items: stillNeeded.join(', ') }) : t(hasReference ? 'create.workspace.stageReference' : text.trim() ? 'create.workspace.stagePrompt' : 'create.workspace.stageEmpty');
    const modelLabel = swapScene?.name ?? creativeFeature(typeof recipe === 'string' ? recipe : undefined)?.title ?? model.name;
    async function generate() {
        if (unsupportedProofSource || !model || (!ready && !matchingRetry) || busy || freeLoading || waiting || !(await consentFirst(aiConsent, asking, setError))) return;
        if (retry.current && !matchingRetry) newGeneration();
        const run: NonNullable<typeof retry.current> = matchingRetry ?? { signature, request, count: n, unit };
        retry.current = run;
        const generation = batch.current; const momentId = `create:${generation}:${Date.now()}`;
        const owner = getCacheUser(); const session = sceneServices.current.beginSessionTask();
        const decision = captureSignupDecision();
        const current = () => generation === batch.current && owner === getCacheUser() && session.current() && decision();
        setBusy(true); setError(null); setNote(null);
        let started = matchingRetry ? confirmed : 0;
        let firstId: string | null = null;
        try {
            await pending.current.run(api, withConfirmedUnit(run.request, run.unit), run.count, count => { started = count; if (current()) setConfirmed(previous => Math.max(previous, count)); }, (id, index) => {
                firstId = firstId ?? id;
                if (!current()) return;
                if (owner) void retireSignupDraft(owner, current);
                void rememberFilmJob(id, attachCarry, prompt);
                const extraInputs = inputsForIndex(run.request.extraInputs ?? {}, index, run.count); noteLocalSubmission(id, { momentId, size: run.count, index, modelId: model.id, prompt });
                void rememberSubmitted(id, { ...run.request, extraInputs }, attachCarry, { opts: { ...opts, count: 1, seed: extraInputs.seed === undefined ? opts.seed : String(extraInputs.seed) }, cameraOn, cinema, characterOn, character });
                setResults(previous => previous ? { ...previous, ids: previous.ids.includes(id) ? previous.ids : [...previous.ids, id] } : { ids: [id], modelId: model.id, kind: kindOf(model.modality), aspect: opts.aspect, duration, count: run.count, prompt, momentId });
            }, quote);
            if (!current()) return;
            clearDraft(undefined, owner, sceneServices.current.api, current, draftForm.current).catch(() => undefined);
            // A single Faceless Reel clip still opens its job page, where the sound step is offered (ADR-0279).
            const facelessSound = recipe === 'faceless-reel' && (followup ?? handedSources?.followup) === 'generated-sound' && model.id === 'wan-2.5-kie' && duration !== null && duration <= 8;
            if (run.count === 1 && firstId && facelessSound) router.replace({ pathname: '/job/[id]', params: { id: firstId, followup: 'faceless-sound' } });
            else setComplete(true);
        } catch (err) {
            if (!current()) return;
            if (started > 0 && started < run.count) resizeLocalSubmissionBatch(momentId, started);
            // A refused price (price_changed, or credit_confirmation_mismatch with the ceiling off) means the shown figure is stale:
            // take the server's quote, else re-read the catalog, show it in the receipt and confirm that figure on the next press.
            let unitNow = quotedUnit(err);
            if (unitNow === null && isPriceRefusal(err) && !swapScene) {
                const all = await fetchCatalog().catch(() => null), again = all?.find(m => m.id === model.id);
                if (all && again && current()) { setCatalog(all); setModel(again); unitNow = estimateCredits(again, duration, resolveTier(optionsFor(again), opts.tier)); }
            }
            if (!current()) return;
            if (unitNow !== null) {
                const fresh = await fetchFreeAllowance(api).catch(() => ({}));
                if (!current()) return;
                retry.current = { ...run, unit: unitNow, quote: pending.current.snapshot(run.request, run.count, unitNow, freeLeftFor(fresh, model.id)) };
            } else retry.current = { ...run, quote: undefined };
            setError(generationMessage(err));
            if (run.count > 1) setNote(t(unknownGenerationOutcome(err) ? 'opt.startedUnknown' : 'opt.started', { started: String(started), count: String(run.count), next: String(started + 1) }));
        } finally {
            // Always release the lock here: a reset mid-request keeps busy set until the request settles.
            setBusy(false);
            if (current()) {
                setRefreshKey(key => key + 1);
                void refreshBalance(api, owner, current, balanceSeq);
            }
        }
    }
    const generation = batch.current;
    const owner = getCacheUser();
    const resultSettled = () => { if (generation !== batch.current) return; setSettled(count => count + 1); void refreshBalance(api, owner, () => generation === batch.current, balanceSeq); };
    const inProgress = complete && settled < (results?.ids.length ?? 0);
    const payable = quote.payable ?? price;
    const missing = complete ? 0 : shortfall(balance, payable);
    const disabled = busy || waiting || inProgress || (!complete && (unsupportedProofSource || freeLoading || (!ready && !matchingRetry) || missing > 0));
    // A swap scene, a Tools recipe or a bound template is made for one model; anywhere else the model row opens the picker.
    const choices = modelChoices(catalog, model, references.length > 0), changeModel = choices.length > 1 && !swapScene && !creativeFeature(typeof recipe === 'string' ? recipe : undefined) && !boundCount && !busy && !waiting ? modelSwitch.open : undefined;
    const needKey = complete || busy || waiting || inProgress || missing > 0 ? null : missingNeedKey(model, references, !!startFile, promptRequired(model) && !text.trim());
    const needText = needKey ? t(needKey) : null;
    const expectedMinutes = isVideo && (busy || inProgress) ? Math.max(1, Math.round(expectedDurationMs(model.id, 'video') / 60000)) : 0;
    // ADR-0380 phase 5: the price is printed once, in the receipt, under the kind's artwork.
    const receiptLayout = firstRunEnabled(), artwork = receiptLayout && !template && !swapScene && !hasReference && !recipe ? sampleFor(kindOf(model.modality), model.name) : null;
    const plainGenerate = n > 1 ? t('opt.generateCount', { count: String(n) }) : t('slip.generate');
    const generateLabel = matchingRetry?.quote ? t('app.create.confirmPrice', { credits: String(price) }) : `${n > 1 ? t('opt.generateCount', { count: String(n) }) : t('slip.generate')}. ${costLine(price, n, freeLeft, unit)}`;
    return (
        <SmartCutShapeSession key={owner}><KeyboardScreen style={styles.screen}>
            <Stack.Screen options={{ title: t('label.Create') }} />
            <KeyboardFormScrollView ref={scrollRef} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
                <FormHeader modelLabel={modelLabel} modality={kindOf(model.modality) ?? model.modality} stageLine={stageLine} stage={results ? <RevealOnFirstLayout scroll={scrollRef}><CreateResult api={api} batch={results} catalog={catalog} onTerminal={resultSettled} /></RevealOnFirstLayout> : artwork ? <CreateArtwork kind={artwork} /> : undefined}
                    onChangeModel={changeModel} onTemplates={!template && !results ? () => router.push('/create/presets') : undefined} />
                <ModelPickerSheet visible={modelSwitch.picking} models={choices} currentId={model.id} freeLeft={freeMap} onClose={modelSwitch.close} onPick={(id) => void modelSwitch.change(model, catalog.find(m => m.id === id), (target) => createHandoff(target, attachCarry, { opts, cameraOn, cinema, characterOn, character, frame: frame.value }, references, handedSources ?? undefined))} />
                {contract && !boundCount && <Text accessibilityLiveRegion="polite">{t(contract.photoGuidance)}</Text>}{photosUnavailable && <Text tone="danger" accessibilityLiveRegion="polite">{t('presets.fidelity.photosUnavailable')}</Text>}
                {contractMissing && (contractLoading ? <ActivityIndicator /> : <><Text accessibilityLiveRegion="polite">{t('presets.couldnotloadtemplatesCheckyourconnection')}</Text><Button label={t('recovery.retry')} onPress={retryContract} /></>)}
                {fidelityBlocked(contract, template ? text : '') && <Text tone="danger" accessibilityLiveRegion="polite">{t('public.TemplateRecipe.sourceVideoUnsupported')}</Text>}{template && !templatePreset && <Text accessibilityLiveRegion="polite">{t('presets.fidelity.modelSwitch')}</Text>}
                {template && !fidelityBlocked(contract, text) && !request.templateId && <Text accessibilityLiveRegion="polite">{t('presets.fidelity.previewNotice')}</Text>}
                <SmartCutShapeHint api={api} video={isVideo} options={options.aspects} value={opts.aspect} onChange={aspect => editDraft(() => setOpts(current => ({ ...current, aspect })))} />
                {template ? <TemplateBanner template={template} aspect={options.aspects.length ? opts.aspect : null} /> : null}
                {startId && takesStartImage ? <Text variant="caption" tone="tertiary" style={styles.consent} accessibilityLiveRegion="polite">{startProblem ?? t('oddlings.animate.startNote')}</Text> : null}
                {['swap-recast', 'swap-quick'].includes(model.id) ? <Text variant="caption" tone="secondary" style={styles.consent}>{t('app.create.swapConsentNotice')}</Text> : null}
                {photoGuide === 'scene' && !boundCount && !photosUnavailable && kindOf(model.modality) === 'image' && <TemplatePhotoExample kind="scene" />}{slots.length && !photosUnavailable ? (
                    <View style={styles.section}>
                        <View style={styles.sectionTop}>
                            <SectionLabel style={styles.sectionLabel}>{t('create.workspace.references')}</SectionLabel>
                            <SectionLabel style={styles.sectionMeta}>{t('create.workspace.referencesMeta')}</SectionLabel>
                        </View>
                        <UploadLimitNote model={model} />
                        <View pointerEvents={attaching ? 'none' : 'auto'} style={{ gap: ds.space.md }}>
                        {boundCount ? <TemplatePhotoSlots key={`${template?.id}:${modelId}`} count={boundCount} hints={phonePhotoHints(contract)} model={model} api={api} references={references} onReferences={setReferences} onBusy={busy => setSending(previous => ({ ...previous, image: busy }))} /> : slots.map((s) => (
                            <SourcePicker
                                key={s.slot}
                                slot={s}
                                drawable={canDraw(model) && s.slot === 'image'}
                                frame={frame.value} tokens={model.id === 'seedance-2.0-reference' || /@(Image|Video|Audio)\d/i.test(prompt)}
                                api={api}
                                references={references.filter(ref => ref.slot === s.slot)}
                                onReferences={files => { setReferences(all => replaceSlotReferences(all, s.slot, files)); }}
                                onChange={() => {}}
                                onLibrary={() => {}}
                                onBusy={(b) => setSending((x) => ({ ...x, [s.slot]: b }))}
                                initial={s.slot === 'image' ? startFile : null}
                                initialReady={references.some(ref => ref.slot === s.slot)}
                                hint={s.slot === 'image' && model.id === 'seedance-2.0-reference' ? t('app.create.referenceLikenessNotice') : s.slot === 'image' && template?.needs ? t('create.template.needs', { what: template.needs }) : undefined}
                            />
                        ))}
                        </View>
                    </View>
                ) : null}
                {!swapScene && !boundCount && <View style={styles.section}><AttachMore hasSlots={slots.length > 0} api={api} current={model} carry={attachCarry} settings={{ opts, cameraOn, cinema, characterOn, character, frame: frame.value }} references={references} previous={handedSources ?? undefined} blocked={waiting} onBusy={setAttaching} onPlaced={placeAttached} /></View>}
                {text_ ? (
                    <View style={styles.section}>
                        <View style={styles.sectionTop}>
                            <SectionLabel style={styles.sectionLabel}>{text_.key === 'topic' ? t('form.topic') : speech ? t('create.workspace.script') : t('create.workspace.prompt')}</SectionLabel>
                            {templatePromptHidden ? null : <Text variant="footnote" tone="secondary">{text.length}/{text_.max}</Text>}
                        </View>
                        {templatePromptHidden ? <TemplatePromptReady status={revealing} onEdit={revealTemplatePrompt} /> : <TextField {...(revealedPrompt !== null && revealedPrompt === presetPrompt ? { autoFocus: true } : {})}
                            style={[styles.prompt, text_.key === 'topic' && styles.topic]}
                            value={prompt}
                            onChangeText={value => editDraft(() => setPrompt(value))}
                            placeholder={t(PLACEHOLDER[text_.key] ?? (speech ? 'form.describeSpeech' : isSoundPass(model) ? 'form.describeSoundPass' : promptRequired(model) ? 'form.describeCreate' : isVideo ? 'form.describeMotion' : kindOf(model.modality) === 'audio' ? 'form.describeSound' : 'form.describeChange'))}
                            placeholderTextColor={styles.mutedInk.color}
                            accessibilityLabel={rawText(text_.key === 'topic' ? t('form.topic') : speech ? t('create.workspace.script') : t('mobile.prompt'))}
                            multiline
                        />}
                        {promptTooLong ? <Text tone="danger" accessibilityLiveRegion="polite">{t(text_.key === 'topic' ? 'public.TemplateRecipe.topicTooLong' : text_.max < GENERATION_PROMPT_MAX ? 'public.TemplateRecipe.promptTooLong' : 'public.TemplateRecipe.productPromptTooLong', { count: text.length, max: text_.max })}</Text> : null}
                        {templatePromptHidden ? null : <View style={styles.skillsRow}>
                            <Text variant="caption" tone="tertiary" style={styles.skillsIntro}>{t('create.workspace.skills')}</Text>
                            <Button variant="tertiary" accessibilityRole="link" onPress={() => router.push(skillPromptHref('prompt-writer', prompt, model.id))} label={t('create.workspace.promptWriter')} />
                            <Button variant="tertiary" accessibilityRole="link" onPress={() => router.push(skillPromptHref('fix-my-prompt', prompt, model.id))} label={t('create.workspace.fixPrompt')} />
                        </View>}
                    </View>
                ) : null}
                {restored ? (
                    <View style={styles.restored}>
                        <Text variant="body" tone="secondary" accessibilityLiveRegion="polite" style={styles.restoredText}>{t('opt.draftRestored')}</Text>
                        <Button variant="tertiary" accessibilityRole="button" accessibilityLabel={t('opt.draftClear')} onPress={discardDraft} label={t('opt.draftClear')} />
                    </View>
                ) : null}
                {((isVideo && model.durations.length > 1) || hasResolutionVariants(model, catalog) || hasAnyOption(options) || takesImageCount(model) || takesCharacter || takesCamera) ? (
                    <View style={styles.settingsSection}>
                        <View style={styles.sectionTop}>
                            <SectionLabel style={styles.sectionLabel}>{t('create.workspace.settings')}</SectionLabel>
                            {changeModel ? <Pressable accessibilityRole="button" accessibilityLabel={rawText(`${t('create.workspace.settingsMeta')}. ${t('chat.model.change')}`)} onPress={changeModel} hitSlop={12}><SectionLabel style={[styles.sectionMeta, styles.accentInk]}>{t('create.workspace.settingsMeta')}</SectionLabel></Pressable> : <SectionLabel style={styles.sectionMeta}>{t('create.workspace.settingsMeta')}</SectionLabel>}
                        </View>
                        {isVideo && model.durations.length > 1 ? (
                            <View style={styles.chips}>
                                {model.durations.map((d) => (
                                    <Chip key={d} label={receiptLayout && duration === d ? rawText(plural('form.seconds', d)) : t('create.lengthCost', { value1: d, credits: String(estimateCredits(model, d, tier)) })} accessibilityRole="button" accessibilityLabel={`${rawText(plural('form.seconds', d))}, ${t('create.workspace.cost', { credits: String(estimateCredits(model, d, tier)) })}`} accessibilityState={selectedState(duration === d)} selected={duration === d} onPress={() => editDraft(() => setDuration(d))} />
                                ))}
                            </View>
                        ) : null}
                        {frame.node}<ResolutionVariantChips hideSelectedPrice={receiptLayout} model={model} catalog={catalog} duration={duration} onPick={(id) => void modelSwitch.change(model, catalog.find(m => m.id === id), (target) => createHandoff(target, attachCarry, { opts, cameraOn, cinema, characterOn, character, frame: frame.value }, references, handedSources ?? undefined))} />
                        {hasAnyOption(options) || takesImageCount(model) ? <CreateOptions options={options} values={opts} showCount={takesImageCount(model)} resolution={resolution} audio={audio} tier={tier} tierLabel={(id) => receiptLayout && id === tier ? (id === '4k' ? '4K' : id) : `${id === '4k' ? '4K' : id} · ${estimateCredits(model, duration, id)}`} outputPrice={receiptLayout ? undefined : plural('opt.outputPriceSame', unit)} onChange={value => editDraft(() => setOpts(value))} /> : null}
                        {takesCharacter ? <CharacterPanel on={characterOn} picks={character} onToggle={value => editDraft(() => setCharacterOn(value))} onChange={value => editDraft(() => setCharacter(value))} /> : null}
                        {takesCamera ? <CameraPanel on={cameraOn} value={cinema} onToggle={value => editDraft(() => setCameraOn(value))} onChange={value => editDraft(() => setCinema(value))} /> : null}
                    </View>
                ) : null}
                <SourceDurationCard model={model} />
                {missing > 0 ? (
                    <View style={styles.short}>
                        <Text variant="callout" tone="secondary" accessibilityLiveRegion="polite" style={styles.shortText}>{plural('create.short', missing, { have: String(balance ?? 0), need: String(payable) })}</Text>
                        <Button variant="tertiary" accessibilityRole="button" accessibilityLabel={t('lowBalance.buy')} onPress={async () => { await flushDraft(); router.push('/credits'); }} label={t('lowBalance.buy')} />
                    </View>
                ) : null}{unsupportedProofSource ? <View><Text variant="body" tone="danger" accessibilityLiveRegion="polite">{t('form.err.sourceMismatch')}</Text><Button variant="secondary" label={t('chat.attach.removeN', { n: 1 })} onPress={removeProofImage} /></View> : null}
                {error ? <Text variant="body" tone="danger" style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
                {error && matchingRetry && !disabled ? <Button variant="secondary" accessibilityRole="button" label={t('recovery.retry')} onPress={() => void generate()} /> : null}
                {note ? <Text variant="caption" tone="tertiary" style={styles.consent} accessibilityLiveRegion="polite">{note}</Text> : null}
                {!complete && results ? <>{receiptLayout ? null : <Text variant="caption">{t('libraryCreate.retryUpTo', { credits: String(price) })}</Text>}<Button variant="secondary" label={t('libraryCreate.newGeneration')} accessibilityLabel={t('libraryCreate.newNoCharge')} disabled={busy} onPress={newGeneration} /></> : null}
                <Card style={styles.costCard}>
                    {receiptLayout ? <PriceReceipt item={[modelLabel, isVideo && duration ? rawText(plural('form.seconds', duration)) : null, n > 1 ? `×${n}` : null].filter(Boolean).join(' · ')} credits={price} /> : null}
                    <View style={styles.costTop}>
                        {receiptLayout ? null : <View>
                            <SectionLabel style={styles.sectionLabel}>{t('create.workspace.total')}</SectionLabel>
                            <CostTick value={price}><Text variant="title1" tone="warning" style={styles.cost} accessibilityLiveRegion="polite">{price === 0 ? t('opt.costFree') : t('create.workspace.cost', { credits: String(price) })}</Text></CostTick>
                        </View>}
                        <Text variant="caption" tone="secondary" style={styles.balance}>{t('create.workspace.balance', { credits: balance === null ? '—' : String(balance) })}</Text>
                    </View>
                    <Button variant="primary" accessibilityRole="button" accessibilityLabel={rawText(inProgress ? t('job.running') : complete ? t('libraryCreate.newNoCharge') : generateLabel)} accessibilityHint={needText ? rawText(needText) : undefined} accessibilityState={{ busy: busy || inProgress, disabled }} disabled={disabled} onPress={complete ? newGeneration : generate} label={inProgress ? t('job.running') : complete ? t('libraryCreate.newGeneration') : matchingRetry?.quote ? generateLabel : receiptLayout ? plainGenerate : price === 0 ? t('create.workspace.generateFree') : t('create.workspace.generate', { credits: String(price) })} loading={busy || inProgress} />
                    <CreateStatusNotes need={needText} expectedMinutes={expectedMinutes} />
                    {receiptLayout ? null : <SectionLabel style={styles.refund}>{t('create.workspace.refund')}</SectionLabel>}
                    <View style={styles.terms}>
                        <Text variant="caption" tone="tertiary">{t('create.workspace.terms')}{' '}</Text>
                        <Button variant="tertiary" size="sm" accessibilityRole="link" onPress={() => void router.push('/legal/terms')} label={t('create.workspace.termsLink')} />
                    </View>
                </Card>
            </KeyboardFormScrollView>
        </KeyboardScreen></SmartCutShapeSession>
    );
}
