import { useVideoIntro } from './useVideoIntro';
import { needsPlanForQuote } from '../../lib/paywallPrompt';
import { offerAfterSave, refusedAfterSave } from './offerAfterSave';
import { CreateComposer } from './CreateComposer';
import { PromptBox } from './PromptBox';
import { OptionChip, OptionChipRow } from './OptionChip';
import { CreateOptionLists } from './CreateOptionLists'; import { useOptionLists } from './OptionList'; import { CreateResultPlaceholder } from './CreateResultPlaceholder';
import { CreateTypeTabs, type CreateType } from './CreateTypeTabs'; import { CreateBox, CreateTypeRow } from './CreateBox'; import { useHandedType } from './useHandedType'; import { oneCreateBox } from '../../lib/oneCreateBox';
import { CreateAction } from './CreateAction';
import { CreateJourneyRail, CreateReadiness } from './CreateJourney';
import { createActionKey, inputBlockers, journeyStep } from '../../lib/createJourney';
import type { CreateEntry } from './createEntry';
import { entryOf, useCreateTabReturn, useRequestedType, type CreateHost } from './createHost';
import { AttachSheet, SourceTiles } from './AttachSheet';
import { ComposerStatus } from './ComposerStatus';
import { useIsOffline } from '../OfflineBanner';
import { readAccountDestinationAspect } from '../../lib/firstProfileStore';
import { useOwnerProofCreate } from '../../lib/useOwnerProofCreate'; import { SmartCutShapeHint, SmartCutShapeSession } from './SmartCutShapeHint';
import { useTemplateContract } from '../../lib/useTemplateContract'; import { internalModelId } from '../../lib/publicModelIds';
import { phonePhotoHints } from '../../lib/templatePhotoHintText'; import { templatePhotosUnavailable, templateRouteContract, templateBoundPrompt, fidelityBlocked, fidelityTemplateId } from '../../lib/templateFidelity';
import { fetchSwapScene, swapSceneModel, type SwapScene } from '../../lib/swapScenes';
import { fetchFreeAllowance } from '../../lib/freeAllowance'; import { captureHandoffOwner } from '../../lib/accountHandoffStore';
import { createFormSheets as sheets } from './createFormStyles';
import { rememberFilmJob } from '../../lib/filmGenerationReturns';
import { rememberSubmitted } from '../../lib/submittedRequests';
import { acceptedSettings, createHandoff, leaveType, nearestDuration, referenceKind, returnToType, skillPromptHref } from '../../lib/createHandoff';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { rawText } from '../../lib/i18n/translate';
import { Image } from 'expo-image';
import { CreateResult, type ResultBatch } from './CreateResult';
import { refreshBalance } from '../../lib/createResult';
import { getCacheUser, subscribeCacheUser } from '../../lib/appCache';
import { costLine } from './CreateStatusNotes';
import { RevealOnFirstLayout } from './RevealOnFirstLayout';
import { ModelUnavailable } from './ModelUnavailable';
import { ModelDropdown } from './ModelDropdown';
import { useModelSwitch } from './useModelSwitch';
import { useFrameChoice } from './useFrameChoice';
import { Text, Button, useThemedStyles } from '../ui';
import { GENERATION_PROMPT_MAX } from '../../lib/promptLimits';
import { useRouter } from 'expo-router'; import { useSwapRedirect } from '../../lib/templateSwap/availability';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import { API_BASE, ApiError } from '../../lib/api';
import { canDraw } from '../../lib/drawOnImage';
import { consentFirst, createGenerationSubmit, isPriceRefusal, quotedUnit, withConfirmedUnit, generationSignature, unknownGenerationOutcome, type ChargeSnapshot, generationMessage, type SubmitRequest } from '../../lib/generationSubmit'; import { aiConsent } from '../../lib/aiConsentStore'; import { useConsentOnEntry } from '../../lib/consentOnEntry';
import type { OptionValues } from '../CreateOptions';
import { AttachMore, UploadLimitNote } from './AttachMore';
import { TemplatePhotoSlots } from '../TemplatePhotoSlots';
import { SourcePicker } from '../SourcePicker'; import { TemplatePhotoExample } from '../templates/TemplatePhotoExample';
import { TemplateBanner } from '../TemplateBanner';
import { DEFAULT_CINEMA, buildCinemaPrompt, type Cinema } from '../../lib/cinemaCamera';
import { recoverCreateDraft } from '../../lib/recoverCreateDraft';
import { useCreateDraftPersistence } from '../../lib/useCreateDraftPersistence';
import { releaseDraftTurn } from '../../lib/createDraftTurn';
import { isFormType } from '../../lib/createType';
import { useScreenFront } from '../../lib/useScreenFront';
import { firstRunEnabled, captureSignupDecision, retireSignupDraft } from '../../lib/signupDraft';
import { clearDraft, connectDraftAccount } from '../../lib/createDraftStore';
import { modelChoices, type CreateDraft, audioLengthInvalid, freeLeftFor, imageCount, inputsForIndex, optionsFor, resolveAudio, resolveResolution, resolveTier, seedIsInvalid, settingsInputs, takesImageCount, voiceIsMissing } from '../../lib/createOptions';
import { loadVibe } from '../../lib/creatorProfileStore';
import { defaultAspect, readDestinationAspect } from '../../lib/creatorTaste';
import { TemplatePromptReady } from '../templates/TemplatePromptReady'; import { fetchPrivatePrompt, placeholderTemplateId } from '../../lib/privateTemplate'; import { handedAspect, hostOf, nearestAspect, parseRatio, activeTemplate, templatePhotosMissing, normalizeTemplateCarry, templateOnOriginalModel } from '../../lib/templateHandoff';
import { buildCharacterPrompt, isChildPicks, sanitizePicks, type Picks } from '../../lib/oddlingsBuilder';
import { useBalance } from '../../lib/useBalance'; import { noteLocalSubmission, resizeLocalSubmissionBatch } from '../../lib/celebrate';
import { shortfall } from '../../lib/lowBalance'; import { useFreeLeftState } from '../../lib/useFreeLeft';
import { isAudioDriven, isSoundPass, isSpeechModel, missingNeedKey, missingRequiredSlots } from '../../lib/createModelKind';
import { estimateCredits, fetchCatalog, kindOf, promptRequired, textInput, type CatalogModel } from '../../lib/media';
import { expectedDurationMs } from '../../lib/generationProgress';
import { portraitAsPickedFile, startOddlingId } from '../../lib/oddlingsAnimate';
import { referencesFromHandoff, useCreateAttachments } from './useCreateAttachments';
import { replaceSlotReferences, slotsFor, type PickedFile, type SlotName } from '../../lib/sources';
import { plural, t } from '../../lib/i18n';
import { creativeFeature } from '../../lib/creativeFeatures';
import { consumeCreativeSourceHandoff, readCreativeSourceHandoff } from '../../lib/creativeSourceHandoff';
const PLACEHOLDER: Record<string, string> = { topic: 'form.topicPlaceholder' };
/** The one Image and Video form. The pushed page and the Create tab both show it. */
export function CreateForm({ entry, host }: { readonly entry: CreateEntry; readonly host?: CreateHost }) {
    const styles = useThemedStyles(sheets);
    const { modelId: linkedModelId, swap, prompt: presetPrompt, duration: presetDuration, aspect: presetAspect, startOddling, tpl, tid, tmodel, tneeds, tphotos, tsource, tratio, tposter, tnegative, recipe, sourceHandoff, followup, kind, sourceJob, filmId, shotId, promptVersion, promptContext, photoGuide } = entry; useSwapRedirect(tid); const modelId = /* a link carries the public id (nano-banana-a1); the catalog uses the internal one */ typeof linkedModelId === 'string' ? internalModelId(linkedModelId) : linkedModelId;
    // A template also brings its name, picture, shape and what it needs; each is checked before it is used.
    const template = useMemo(() => activeTemplate({ tpl, tid, tmodel, tneeds, tphotos, tsource, tratio, tposter, tnegative }, modelId, ['veyrnox.ai', hostOf(API_BASE)]), [tpl, tid, tmodel, tneeds, tphotos, tsource, tratio, tposter, tnegative, modelId]);
    const templatePreset = templateOnOriginalModel({ tmodel }, modelId);
    const handedSources = useMemo(() => readCreativeSourceHandoff(typeof sourceHandoff === 'string' ? sourceHandoff : undefined, typeof recipe === 'string' ? recipe : undefined, modelId), [modelId, recipe, sourceHandoff]);
    const { api, generation: accountEpoch, beginSessionTask } = useAuth();
    const router = useRouter();
    const profileEpoch = firstRunEnabled() ? accountEpoch : 0;
    const sceneServices = useRef({ api, router, beginSessionTask });
    const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null), chipsTop = useRef(0), boxTop = useRef(0); const oneBox = oneCreateBox();
    useEffect(() => { sceneServices.current = { api, router, beginSessionTask }; }, [api, router, beginSessionTask]);
    const loadedEntry = useRef<{ swap?: string; modelId: string } | null>(null);
    const [publicModel, setModel] = useState<CatalogModel | null>(null);
    const [swapScene, setSwapScene] = useState<SwapScene | null>(null);
    // A template (ADR-0120) opens this form with its prompt and length filled in; both stay editable.
    const [prompt, setPrompt] = useState(typeof presetPrompt === 'string' ? presetPrompt : ''); const [revealedPrompt, setRevealedPrompt] = useState<string | null>(null); const [revealing, setRevealing] = useState<'idle' | 'loading' | 'error'>('idle');
    const [duration, setDuration] = useState<number | null>(null);
    const [busy, setBusy] = useState(false); const asking = useRef(false); // set while the AI agreement is being asked
    const {
        references, setReferences, setSending, attaching, setAttaching,
        unresolvedFile, setUnresolvedFile, uploading, waiting, placeAttached,
    } = useCreateAttachments(handedSources);
    const [error, setError] = useState<string | null>(null); const front = useScreenFront(!host); useConsentOnEntry(aiConsent, asking, setError, front && (!host || host.askConsent), host?.onConsentAsked); // AI consent on entry, before a prompt (QA 2026-12-07)
    const [opts, setOpts] = useState<OptionValues>({ aspect: null, count: 1, seed: '', negative: template?.negativePrompt || '', voice: '', audioSeconds: '' });
    const [cameraOn, setCameraOn] = useState(false);
    const [cinema, setCinema] = useState<Cinema>(DEFAULT_CINEMA);
    const [characterOn, setCharacterOn] = useState(false);
    const [character, setCharacter] = useState<Picks>({});
    const intro = useVideoIntro(getCacheUser() ?? null, modelId, profileEpoch);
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
    const [settled, setSettled] = useState(0); const [failedBatch, setFailedBatch] = useState<number | null>(null);
    const [sourceSlot, setSourceSlot] = useState<string | null>(null);
    const [confirmed, setConfirmed] = useState(0);
    const batch = useRef(0);
    const balanceSeq = useRef(0);
    const retry = useRef<{ signature: string; request: SubmitRequest; count: number; unit: number; quote?: ChargeSnapshot } | null>(null);
    const balance = useBalance();
    // The same request keeps its keys (one per image), so a retry after a dropped connection is charged once.
    const pending = useRef(createGenerationSubmit());
    const { saved, forgetSaved, unsaved, draftReady, draftForm, editDraft, beginRecovery, finishRecovery, keepBeforeOffer, flushDraft, turn, resaveDraft } = useCreateDraftPersistence({ model, prompt, duration, opts, cameraOn, cinema, characterOn, character }, sceneServices, front);
    useEffect(() => { if (complete) forgetSaved(); }, [complete, forgetSaved]); // sent: the draft is gone from the phone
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
                const linkedAspect = handedAspect(presetAspect, o.aspects);
                const aspect = linkedAspect ?? (guidedAspect && o.aspects.includes(guidedAspect) ? guidedAspect : null) ?? nearestAspect(template?.ratio ?? null, o.aspects) ?? nearestAspect(parseRatio(await (firstRunEnabled() ? readAccountDestinationAspect(sceneServices.current.api, session) : readDestinationAspect())), o.aspects) /* where it will go (ADR-0339) */ ?? defaultAspect(o.aspects, vibe?.answers ?? null);
                if (!valid()) return;
                const base: OptionValues = { aspect, count: 1, seed: '', negative: template?.negativePrompt || '', voice: '', audioSeconds: '' };
                // Defaults and handoff intent still apply when typing has cancelled ordinary draft recovery.
                setOpts(value => ({ ...value, aspect: value.aspect ?? base.aspect, negative: value.negative || base.negative }));
                const received = referencesFromHandoff(handedSources);
                setReferences(received);
                const destinations = slotsFor(found).filter(slot => received.some(ref => ref.slot === slot.slot)).map(slot => slot.label);
                const removed = handedSources?.removed ?? 0;
                const adjustment = [
                    destinations.length ? t('handoff.attachedUnder', { slots: destinations.join(', ') }) : null,
                    handedSources?.unavailable ? t('handoff.reattach', { count: handedSources.unavailable }) : null,
                    removed ? t('handoff.noRoom', { model: found.name, count: removed }) : null,
                ].filter(Boolean).join(' ');
                setNote(kind === 'prompt-unavailable' ? t('handoff.promptUnavailable') : handedSources?.adjusted ? adjustment : null);
                if (handedSources?.settings) {
                    const saved = acceptedSettings(found, handedSources.settings);
                    setPrompt(typeof presetPrompt === 'string' ? presetPrompt : '');
                    setOpts({ ...saved.opts, aspect: linkedAspect ?? saved.opts.aspect ?? aspect }); frame.set(saved.frame ?? '');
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
                const shown = await recoverCreateDraft(found, base, linkedAspect, {
                    userId: getCacheUser(), current: () => valid() && !recovery.edited(), api: sceneServices.current.api, words: draftForm.current,
                }, { setPrompt, setRecoveredPrompt: (d: CreateDraft) => setRecoveredPrompt(d.prompt), setDuration, setOpts, setCameraOn, setCinema, setCharacterOn, setCharacter, setRestored });
                if (valid()) finishRecovery(shown);
            })
            .catch(() => { if (valid()) setError(t(swap !== undefined ? 'form.modelGone' : 'form.modelLoad')); });
        return () => { live = false; };
    }, [profileEpoch, swap, modelId, presetDuration, presetAspect, handedSources, presetPrompt, template, beginRecovery, finishRecovery, draftReady]);
    // Carried into the form that Attach from device reopens: the words typed so far and the template that started it.
    const attachCarry = useMemo(() => {
        const out: Record<string, string> = {};
        const add = (key: string, value: unknown) => { if (typeof value === 'string' && value !== '') out[key] = value; };
        out.prompt = prompt;
        if (duration !== null) add('duration', String(duration));
        add('aspect', opts.aspect ?? undefined);
        add('recipe', recipe); add('followup', followup ?? handedSources?.followup); if (kind !== 'prompt-unavailable') add('kind', kind); add('sourceJob', sourceJob); add('startOddling', startOddling);
        add('filmId', filmId); add('shotId', shotId); add('promptVersion', promptVersion); add('promptContext', promptContext); add('photoGuide', photoGuide);
        add('tpl', tpl); add('tid', tid); add('tmodel', tmodel); add('tneeds', tneeds); add('tphotos', tphotos); add('tsource', tsource); add('tratio', tratio); add('tposter', tposter); add('tnegative', opts.negative);
        return normalizeTemplateCarry(out, modelId);
    }, [modelId, prompt, duration, opts.aspect, opts.negative, tpl, tid, tmodel, tneeds, tphotos, tsource, tratio, tposter, recipe, followup, handedSources, kind, sourceJob, startOddling, filmId, shotId, promptVersion, promptContext, photoGuide]);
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
    const openHere = host?.open;
    const modelSwitch = useModelSwitch(flushDraft, useCallback(() => setError(t('form.modelLoad')), []), useMemo(() => openHere && (route => openHere(entryOf(route))), [openHere]), busy || waiting);
    const lists = useOptionLists<'aspect' | 'count' | 'duration' | 'more' | 'attach'>(modelSwitch.close), openAttach = (slot: string | null) => { setSourceSlot(slot); modelSwitch.close(); lists.setOpen('attach'); };
    useCreateTabReturn(openHere, front, {
        turn, resaveDraft, hasFiles: references.length > 0 || !!startFile || !!handedSources?.left?.references.length, hasWords: !!prompt.trim(),
        blocked: () => busy || waiting || asking.current || !!results || !!retry.current,
        takeWords: words => editDraft(() => setPrompt(words)),
        opens: id => catalog.some(m => m.id === id && !m.gated && isFormType(kindOf(m.modality))),
        refresh: blocked => { fetchCatalog().then(all => { const again = all.find(m => m.id === model?.id); if (!again || blocked()) return; setCatalog(all); setModel(again); setRefreshKey(key => key + 1); }).catch(() => undefined); },
    });
    const switchTo = (id: string, files = references, leaves = false, words = '') => { if (model) void modelSwitch.change(model, catalog.find(m => m.id === id), target => createHandoff(target, words ? { ...attachCarry, prompt: words } : attachCarry, { opts, cameraOn, cinema, characterOn, character, frame: frame.value }, files, { ...handedSources, ...(leaves ? { left: leaveType(model, target, files) } : {}) })); };
    const templatePromptHidden = !!template && !!model && kindOf(model.modality) === 'video' && !swapScene && typeof presetPrompt === 'string' && prompt === presetPrompt && revealedPrompt !== presetPrompt, handed = useHandedType(flushDraft);
    const openType = async (type: CreateType, words = '') => {
        handed.clear(); if (type === 'musicVideo' || type === 'song') return handed.hand(type, oneBox && !templatePromptHidden ? prompt : null); // a template's private prompt never leaves
        if (!model) { host?.openType(type, words); return; }
        lists.setOpen(null); const { model: next, held } = returnToType(catalog, type, handedSources?.left); // back on a type: its own model and the files the other one did not take
        if (next) switchTo(next.id, [...references, ...held], true, words); else setError(t('create.noModels', { kind: t(type === 'image' ? 'library.type.image' : 'library.type.video') }));
    };
    const uploadsFirst = t('features.waitforeveryuploadtofinish'); useRequestedType((type, words) => { setError(now => now === uploadsFirst ? null : now); if (type !== host?.type) return openType(type, words); if (words) editDraft(() => setPrompt(words)); }, !!host && front, { blocked: busy || waiting, words: prompt, onHold: words => { if (waiting && words) setError(uploadsFirst); } });
    const discardDraft = () => {
        editDraft(() => setPrompt(''));
        setOpts((o) => ({ ...o, seed: '', negative: '', count: 1, voice: '', audioSeconds: '', loop: false }));
        setCameraOn(false);
        setCharacterOn(false);
        setCharacter({});
        setRestored(false);
        const session = sceneServices.current.beginSessionTask();
        const decision = captureSignupDecision();
        clearDraft(undefined, session.user ?? undefined, sceneServices.current.api, () => session.current() && decision(), draftForm.current).catch(() => undefined);
    };
    const { contract: loadedContract, loading: contractLoading, retry: retryContract } = useTemplateContract(swapScene ? null : template?.id);
    const offline = useIsOffline();
    if (!model || (swap !== undefined && swapScene?.id !== swap)) return host
        ? <View style={styles.screen}><View style={styles.tabs}><CreateTypeTabs value={host.type} onChange={openType} />{handed.notice(prompt)}</View>
            <ModelUnavailable error={error} fromTemplate={false} recovery={{ label: t(error === t('form.modelGone') ? 'form.modelGoneChoose' : 'recovery.retry'), onPress: host.recover }} /><View style={styles.tabs}>{host.below}</View></View>
        : <ModelUnavailable error={error} fromTemplate={!!template || !!tpl} />;
    const isVideo = kindOf(model.modality) === 'video';
    const facelessSoundRun = recipe === 'faceless-reel' && (followup ?? handedSources?.followup) === 'generated-sound' && model.id === 'wan-2.5-kie';
    const options = optionsFor(model), tier = resolveTier(options, opts.tier);
    const unit = swapScene?.credits ?? estimateCredits(model, duration, tier);
    const n = imageCount(model, opts.count);
    const resolution = resolveResolution(model, options, opts.resolution);
    const audio = resolveAudio(model, options, opts.audio);
    const freeLeft = freeLoading ? 0 : freeLeftFor(freeMap, model.id);
    const takesCharacter = kindOf(model.modality) === 'image' && textInput(model)?.key === 'prompt';
    const takesCamera = (kindOf(model.modality) === 'image' || isVideo) && textInput(model)?.key === 'prompt' && !isAudioDriven(model) && !isSoundPass(model), speech = isSpeechModel(model);
    // Character first, then the camera, as on the web. Both only rewrite the prompt.
    const withCharacter = takesCharacter && characterOn ? buildCharacterPrompt(prompt, character) : prompt === presetPrompt || prompt === recoveredPrompt ? prompt : prompt.trim();
    const text = takesCamera && cameraOn && !(takesCharacter && characterOn && isChildPicks(character)) ? buildCinemaPrompt(withCharacter, cinema) : withCharacter; // a child is drawn: no camera words
    const text_ = textInput(model);
    const promptTooLong = !!text_ && text.length > text_.max;
    const contract = swapScene ? null : loadedContract; const contractMissing = !swapScene && !!templateRouteContract(template?.id) && !contract;
    const photoContract =  !cameraOn && !characterOn && fidelityTemplateId(contract, templateBoundPrompt(contract, text, modelId, contract?.slotCount || 1), modelId, { ...settingsInputs(options, { seed: opts.seed, negative: opts.negative, aspect: opts.aspect, voice: opts.voice, audioSeconds: opts.audioSeconds, resolution, audio, tier, loop: opts.loop }), duration_seconds: isVideo ? duration : null }) ? contract : null;
    const boundCount = contract?.class === 'bound' && modelId === contract.modelId ? contract.slotCount || 0 : 0; const photosUnavailable = contract?.class === 'bound' && modelId === contract.modelId && templatePhotosUnavailable(contract, model?.capabilities?.media);
    const slots = slotsFor(model, swapScene).filter(slot => !photoContract || slot.slot === 'image' || references.some(ref => ref.slot === slot.slot)).map(slot => photoContract ? { ...slot, maxFiles: Math.min(slot.maxFiles ?? 1, photoContract.slotCount || 1), minSide: Math.max(slot.minSide || 0, photoContract.minPhotoDimension) } : slot);
    const hasReference = references.length > 0 || !!startFile;
    const photosMissing = templatePhotosMissing(template, references), ready = !contractMissing && !photosUnavailable && !photosMissing && (!boundCount || references.length === boundCount) && !fidelityBlocked(contract, template ? text : '') && (!photoContract || (references.length <= photoContract.requiredReferences.imageMax && references.every(ref => ref.slot === 'image'))) && (!swapScene || (references.length === swapScene.people && references.every(ref => ref.slot === 'image'))) && !waiting && !promptTooLong && slots.every(slot => (!slot.required || references.some(ref => ref.slot === slot.slot)) && references.filter(ref => ref.slot === slot.slot).length <= (slot.maxFiles ?? 1)) && (!promptRequired(model) || !!text.trim()) && !seedIsInvalid(opts.seed) && !voiceIsMissing(options, opts.voice) && !audioLengthInvalid(options, opts.audioSeconds);
    const requestPrompt = !cameraOn && !characterOn ? templateBoundPrompt(contract, text, modelId, references.length) : text;
    let request: SubmitRequest = { analyticsKind: kindOf(model.modality), modelId: model.id, swap: swapScene?.id, prompt: requestPrompt, templateId: prompt === contract?.sourcePrompt && !cameraOn && !characterOn && (contract?.class !== 'bound' || references.length === contract.slotCount) ? fidelityTemplateId(contract, requestPrompt, modelId, { ...settingsInputs(options, { seed: opts.seed, negative: opts.negative, aspect: opts.aspect, voice: opts.voice, audioSeconds: opts.audioSeconds, resolution, audio, tier, loop: opts.loop }), duration_seconds: !swapScene && isVideo ? duration : null }) : undefined, confirmedCredits: unit, durationSeconds: !swapScene && isVideo ? duration : null, references, sourceRights: hasReference ? true : undefined, textKey: text_?.key, extraInputs: settingsInputs(options, { seed: opts.seed, negative: opts.negative, aspect: opts.aspect, voice: opts.voice, audioSeconds: opts.audioSeconds, resolution, audio, tier, loop: opts.loop }), preset: !swapScene && templatePreset ? template?.id ?? undefined : undefined };
    if (request.templateId && typeof request.extraInputs?.negative_prompt === 'string') request = { ...request, extraInputs: { ...request.extraInputs, negative_prompt: request.extraInputs.negative_prompt.trimEnd() } };
    const signature = generationSignature(request, n);
    const revealTemplatePrompt = async () => { const id = placeholderTemplateId(prompt); if (id) { setRevealing('loading'); const full = await fetchPrivatePrompt(api, id); if (!full) { setRevealing('error'); return; } setRecoveredPrompt(full.own); setPrompt(full.own); } setRevealing('idle'); setRevealedPrompt(prompt); }; // private template: Edit prompt reads the words (ADR-0351 am. 23)
    const matchingRetry = retry.current?.signature === signature ? retry.current : null;
    // Only an unchanged request retains its confirmed items and retry price.
    const quote = matchingRetry?.quote ?? pending.current.snapshot(request, n, matchingRetry?.unit ?? unit, freeLeft);
    const price = quote.total;
    const media = (slot: SlotName) => slots.some(s => s.slot === slot && s.required);
    const action = t(createActionKey(kindOf(model.modality), media('image'), media('video'), n), { count: String(n) });
    const missingPrompt = promptRequired(model) && !text.trim(), missingFiles = photosMissing || (!!boundCount && references.length !== boundCount) || (!!swapScene && references.length !== swapScene.people);
    const blockers = inputBlockers({ input: text_?.key === 'topic' ? 'topic' : speech ? 'script' : 'brief', missingPrompt, missingVoice: voiceIsMissing(options, opts.voice), missingSlots: missingRequiredSlots(model, references, !!startFile), missingSource: unresolvedFile || missingFiles });
    const modelLabel = swapScene?.name ?? creativeFeature(typeof recipe === 'string' ? recipe : undefined)?.title ?? model.name;
    async function generate() {
        if (unsupportedProofSource || !model) return;
        if (balance != null && (missing > 0 || (!complete && needsPlanForQuote(balance, payable)))) return offerAfterSave(
            kindOf(model.modality) === 'video' ? 'video' : 'image', balance, payable,
            sceneServices.current.beginSessionTask(), keepBeforeOffer, () => setError(t('tryCreate.saveFailed')));
        if ((!ready && !matchingRetry) || busy || freeLoading || waiting || !(await consentFirst(aiConsent, asking, setError))) return;
        if (retry.current && !matchingRetry) newGeneration();
        const run: NonNullable<typeof retry.current> = matchingRetry ?? { signature, request, count: n, unit };
        retry.current = run;
        const generation = batch.current; const momentId = `create:${generation}:${Date.now()}`;
        const owner = getCacheUser(); const session = sceneServices.current.beginSessionTask();
        const decision = captureSignupDecision();
        const current = () => generation === batch.current && owner === getCacheUser() && session.current() && decision();
        setBusy(true); setError(null); setNote(null); if (lists.open !== 'attach') lists.setOpen(null);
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
            clearDraft(undefined, owner, sceneServices.current.api, current, draftForm.current).catch(() => undefined); releaseDraftTurn(turn.current);
            // A single Faceless Reel clip still opens its job page, where the sound step is offered (ADR-0279).
            const facelessSound = facelessSoundRun && duration !== null && duration <= 8;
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
            if (err instanceof ApiError && err.status === 402 && err.code !== 'subscription_required') return await refusedAfterSave(
                kindOf(model.modality) === 'video' ? 'video' : 'image', balance ?? 0, current, keepBeforeOffer, () => setError(t('tryCreate.saveFailed')));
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
    const resultSettled = (state: 'succeeded' | 'failed') => { if (generation !== batch.current) return; setSettled(count => count + 1); if (state === 'failed') setFailedBatch(generation); void refreshBalance(api, owner, () => generation === batch.current, balanceSeq); };
    const inProgress = complete && settled < (results?.ids.length ?? 0);
    const payable = quote.payable ?? price;
    const missing = complete ? 0 : shortfall(balance, payable);
    const disabled = busy || waiting || inProgress || (!complete && (unsupportedProofSource || freeLoading || (!ready && !matchingRetry)));
    // A swap scene, a Tools recipe or a bound template is made for one model; anywhere else the model row opens the picker.
    const choices = modelChoices(catalog, model, references.length > 0), changeModel = choices.length > 1 && !swapScene && !creativeFeature(typeof recipe === 'string' ? recipe : undefined) && !boundCount && !busy && !waiting ? () => { lists.setOpen(null); modelSwitch.toggle(); } : undefined;
    const needKey = complete || busy || waiting || inProgress || missing > 0 ? null : missingNeedKey(model, references, !!startFile, missingPrompt);
    const needText = needKey ? t(needKey) : null;
    const expectedMinutes = isVideo && (busy || inProgress) ? Math.max(1, Math.round(expectedDurationMs(model.id, 'video') / 60000)) : 0;
    const generateLabel = matchingRetry?.quote ? t('app.create.confirmPrice', { credits: String(price) }) : `${action}. ${costLine(price, n, freeLeft, unit)}`;
    const sourceItems = boundCount || photosUnavailable ? [] : slots.map(s => {
        const slotRefs = references.filter(ref => ref.slot === s.slot);
        return { key: s.slot, label: s.label, filled: slotRefs.length > 0, maxFiles: s.maxFiles ?? 1, references: slotRefs, content: <View pointerEvents={attaching ? 'none' : 'auto'}>
            <SourcePicker key={s.slot} slot={s} drawable={canDraw(model) && s.slot === 'image'} frame={frame.value}
                tokens={model.id === 'seedance-2.0-reference' || /@(Image|Video|Audio)\d/i.test(prompt)} api={api} references={slotRefs}
                onReferences={files => { setReferences(all => replaceSlotReferences(all, s.slot, files)); }} onChange={() => {}} onLibrary={() => {}}
                onBusy={b => setSending(x => ({ ...x, [s.slot]: b }))} initial={s.slot === 'image' ? startFile : null} initialReady={slotRefs.length > 0}
                hint={s.slot === 'image' && model.id === 'seedance-2.0-reference' ? t('app.create.referenceLikenessNotice') : s.slot === 'image' && template?.needs ? t('create.template.needs', { what: template.needs }) : undefined} />
        </View> };
    });
    // Generated sound takes clips up to 8 seconds; a longer Faceless Reel run says so before it is made (web parity).
    const soundPassTooLong = facelessSoundRun && !results && duration !== null && duration > 8;
    const step = journeyStep({ missingPrompt, blocked: !!blockers.length, working: busy || inProgress, failed: !!results && failedBatch === generation, finished: complete && !inProgress });
    const footer = <CreateAction action={{ accessibilityRole: 'button', accessibilityLabel: rawText(inProgress ? t('job.running') : complete ? t('libraryCreate.newNoCharge') : generateLabel),
        accessibilityHint: needText ? rawText(needText) : undefined, accessibilityState: { busy: busy || inProgress, disabled }, disabled, loading: busy || inProgress, onPress: complete ? newGeneration : generate,
        label: inProgress ? t('job.running') : complete ? t('libraryCreate.newGeneration') : matchingRetry?.quote ? generateLabel : rawText(`${action} · ${price === 0 ? t('library.costFree') : plural('home.credits', price)}`) }} />;
    // Made for one model or one template: there is no other type to switch to. The question gives way as soon as the person writes.
    const typed = !swapScene && !creativeFeature(typeof recipe === 'string' ? recipe : undefined) && !boundCount && isFormType(kindOf(model.modality));
    const question = !prompt.trim() && !results ? host?.question : null;
    const files = <>{boundCount && !photosUnavailable ? <TemplatePhotoSlots key={`${template?.id}:${modelId}`} count={boundCount} hints={phonePhotoHints(contract)} model={model} api={api} references={references} onReferences={setReferences} onBusy={busy => setSending(previous => ({ ...previous, image: busy }))} /> : null}
            {sourceItems.length > 0 && <SourceTiles api={api} items={sourceItems} onPick={openAttach} />}</>;
    return <SmartCutShapeSession key={owner}>
        <CreateComposer scrollRef={scrollRef} footer={footer} inTab={!!host} below={host?.below} result={results || question ? null : <CreateResultPlaceholder />}>
            {typed && !oneBox ? <CreateTypeTabs value={isVideo ? 'video' : 'image'} onChange={openType} disabled={busy || waiting} /> : null}{oneBox ? null : <CreateJourneyRail step={step} />}
            {template ? <TemplateBanner template={template} aspect={options.aspects.length && opts.aspect !== 'auto' ? opts.aspect : null} /> : null}
            {results ? <RevealOnFirstLayout scroll={scrollRef}><CreateResult api={api} batch={results} catalog={catalog} onTerminal={resultSettled} /></RevealOnFirstLayout> : null}
            <CreateBox on={oneBox} top={boxTop}>{oneBox ? null : files}{isVideo && intro && !prompt && !restored ? <Text tone="secondary">{intro.example}</Text> : null}
            {text_ && (!isVideo || intro !== undefined) ? templatePromptHidden ? <TemplatePromptReady status={revealing} onEdit={revealTemplatePrompt} /> : <PromptBox {...(revealedPrompt !== null && revealedPrompt === presetPrompt ? { autoFocus: true } : {})}
                            value={prompt}
                            onChangeText={value => editDraft(() => setPrompt(value))}
                            placeholder={isVideo && intro && !restored ? intro.placeholder : t(PLACEHOLDER[text_.key] ?? (speech ? 'form.describeSpeech' : isSoundPass(model) ? 'form.describeSoundPass' : promptRequired(model) ? (kindOf(model.modality) === 'audio' ? 'form.describeCreate' : 'mobile.describe') : isVideo ? 'form.describeMotion' : kindOf(model.modality) === 'audio' ? 'form.describeSound' : 'form.describeChange'))}
                            placeholderTextColor={styles.mutedInk.color}
                            accessibilityLabel={rawText(text_.key === 'topic' ? t('form.topic') : speech ? t('create.workspace.script') : t('mobile.prompt'))}
                            saved={saved && !results ? t('create.workspace.saved') : undefined}
                            counter={`${text.length}/${text_.max}`} onAttach={() => openAttach(null)}
                            onEnhance={() => router.push(skillPromptHref('prompt-writer', prompt, model.id))} onTemplates={template || results ? undefined : () => router.push('/create/presets')}
                        /> : null}
            {oneBox ? files : null}<AttachSheet scroll={scrollRef} within={oneBox ? boxTop : undefined} visible={lists.open === 'attach'} selected={sourceSlot} onClose={() => lists.setOpen(null)} items={sourceItems}>
                <UploadLimitNote model={model} />
                {!swapScene && !boundCount && <AttachMore freeMap={freeLoading ? null : freeMap} hasSlots={slots.length > 0} api={api} current={model} carry={attachCarry} settings={{ opts, cameraOn, cinema, characterOn, character, frame: frame.value }} references={references} previous={handedSources ?? undefined} blocked={uploading} scroll={scrollRef} onUnresolved={setUnresolvedFile} onBusy={setAttaching} onPlaced={added => placeAttached(slots, added)} onOpen={openHere && (route => openHere(entryOf(route)))} />}
                {photoGuide === 'scene' && !boundCount && !photosUnavailable && kindOf(model.modality) === 'image' && <TemplatePhotoExample kind="scene" />}
            </AttachSheet>
            {['swap-recast', 'swap-quick'].includes(model.id) ? <Text variant="caption" tone="secondary">{t('app.create.swapConsentNotice')}</Text> : null}
            {typed && oneBox ? <CreateTypeRow value={isVideo ? 'video' : 'image'} onChange={type => void openType(type)} disabled={busy || waiting} /> : null}{handed.notice(prompt)}
            <OptionChipRow onLayout={event => { chipsTop.current = event.nativeEvent.layout.y; }}>
                <OptionChip icon="cube" setting={t('create.model')} value={modelLabel} onPress={changeModel} expanded={changeModel ? modelSwitch.picking : undefined} />
                {/* No prompt box (hidden template prompt, or a model without text) means no paperclip: attaching stays one chip away. */}
                {(!text_ || templatePromptHidden) && !swapScene && !boundCount && sourceItems.length === 0 ? <OptionChip icon="paperclip" setting={t('create.workspace.references')} onPress={() => openAttach(null)} /> : null}
                {isVideo && model.durations.length > 1 && <OptionChip icon="timer" setting={t('chat.make.length')} value={rawText(plural('form.seconds', duration ?? 0))} {...lists.opener('duration')} />}
                <SmartCutShapeHint api={api} video={isVideo} options={options.aspects} value={opts.aspect} onChange={aspect => editDraft(() => setOpts(value => ({ ...value, aspect })))} />
                {options.aspects.length > 0 || frame.options ? <OptionChip icon="expand" setting={t('opt.aspect')} value={opts.aspect || frame.value || t('create.frameOriginal')} {...lists.opener('aspect')} /> : null}
                {takesImageCount(model) ? <OptionChip icon="gridFour" setting={t('opt.count')} value={`×${n}`} {...lists.opener('count')} /> : null}
                <OptionChip icon="sliders" setting={t('create.composer.more')} {...lists.opener('more')} />
            </OptionChipRow>
            <CreateOptionLists lists={lists} model={model} catalog={catalog} frame={frame} choices={{ options, resolution, audio, tier }} unit={unit} receipt={firstRunEnabled()}
                opts={opts} onOpts={value => editDraft(() => setOpts(value))} duration={duration} onDuration={value => editDraft(() => setDuration(value))} prompt={prompt} onModel={switchTo}
                character={takesCharacter ? { on: characterOn, picks: character, onToggle: value => editDraft(() => setCharacterOn(value)), onChange: value => editDraft(() => setCharacter(value)) } : null}
                camera={takesCamera ? { on: cameraOn, value: cinema, onToggle: value => editDraft(() => setCameraOn(value)), onChange: value => editDraft(() => setCinema(value)) } : null} />
            {modelSwitch.picking && changeModel ? <RevealOnFirstLayout scroll={scrollRef} from={chipsTop} within={oneBox ? boxTop : undefined}><ModelDropdown visible models={choices} currentId={model.id} freeLeft={freeMap} attachedKinds={references.map(referenceKind)} onPick={switchTo} /></RevealOnFirstLayout> : null}
            </CreateBox>
            <ComposerStatus messages={[
                error ? { text: error, danger: true, action: matchingRetry && !disabled ? <Button variant="tertiary" label={t('recovery.retry')} onPress={() => void generate()} /> : null } : null,
                offline ? { text: t('net.offlineAction'), testID: 'create-offline' } : null,
                promptTooLong && text_ ? { text: t(text_.key === 'topic' ? 'public.TemplateRecipe.topicTooLong' : text_.max < GENERATION_PROMPT_MAX ? 'public.TemplateRecipe.promptTooLong' : 'public.TemplateRecipe.productPromptTooLong', { count: text.length, max: text_.max }), danger: true } : null,
                missing > 0 ? { text: plural('create.short', missing, { have: String(balance ?? 0), need: String(payable) }), action: <Button variant="tertiary" label={t('lowBalance.buy')} onPress={async () => { await flushDraft(); router.push('/credits'); }} /> } : null,
                unsupportedProofSource ? { text: t('form.err.sourceMismatch'), danger: true, action: <Button variant="tertiary" label={t('chat.attach.removeN', { n: 1 })} onPress={removeProofImage} /> } : null,
                photosUnavailable ? { text: t('presets.fidelity.photosUnavailable'), danger: true } : null,
                contractMissing ? { text: t('presets.couldnotloadtemplatesCheckyourconnection'), action: contractLoading ? <ActivityIndicator /> : <Button variant="tertiary" label={t('recovery.retry')} onPress={retryContract} /> } : null,
                fidelityBlocked(contract, template ? text : '') ? { text: t('public.TemplateRecipe.sourceVideoUnsupported'), danger: true } : null,
                // m3c F1: the sound-pass note is a notice, so it sits after everything that blocks Generate.
                soundPassTooLong ? { text: t('facelessReel.soundPassDuration'), testID: 'create-sound-pass-duration' } : null,
                // Why the model changed outranks the general template notices.
                note ? { text: note } : null,
                // One template notice at most: a changed model already says the result will differ.
                template && !templatePreset ? { text: t('presets.fidelity.modelSwitch') }
                    : template && !fidelityBlocked(contract, text) && !request.templateId ? { text: t('presets.fidelity.previewNotice') } : null,
                contract && !boundCount ? { text: t(contract.photoGuidance) } : null,
                startId && takesStartImage ? { text: startProblem ?? t('oddlings.animate.startNote') } : null,
                restored ? { text: t('opt.draftRestored'), action: <Button variant="tertiary" label={t('opt.draftClear')} onPress={discardDraft} /> } : null,
                // The website's line under an empty box. It is last, so it never hides a notice that says something new.
                needKey === 'create.needs.prompt' ? { text: t('app.create.error.inputs_invalid:prompt_missing') } : null,
                expectedMinutes ? { text: t('create.expectedVideo', { minutes: String(expectedMinutes) }), testID: 'create-expected' } : null,
            ]} />
            <CreateReadiness blockers={blockers} />
            {/* A partial batch retries only what is unfinished: the most it can cost stays visible beside any error. */}
            {!complete && results ? <Text variant="caption" tone="secondary">{t('libraryCreate.retryUpTo', { credits: String(price) })}</Text> : null}
            {!complete && results ? <Button variant="secondary" label={t('libraryCreate.newGeneration')} accessibilityLabel={t('libraryCreate.newNoCharge')} disabled={busy} onPress={newGeneration} /> : null}
            {question}
        </CreateComposer>
    </SmartCutShapeSession>;
}
