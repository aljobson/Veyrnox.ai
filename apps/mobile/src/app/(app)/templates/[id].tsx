import { SwapComposer } from '../../../components/templates/SwapComposer';
import { swapOfferName } from '../../../../../../app/veyrnox/_lib/templateSwapOffer.js';
import { SwapTemplatePreview } from '../../../components/templates/SwapTemplatePreview';
import { SwapAttemptStatus } from '../../../components/templates/SwapAttemptStatus';
import { useSwapAvailability } from '../../../lib/templateSwap/availability';
import { TEMPLATE_SWAP_RUNTIME } from '../../../lib/templateSwap/runtimeFlag';
import { TemplatePhotoSlots } from '../../../components/TemplatePhotoSlots';
import { TemplateClipComposer } from '../../../components/templates/TemplateClipComposer';
import { stageCreativeSourceHandoff } from '../../../lib/creativeSourceHandoff';
import { phonePhotoHints } from '../../../lib/templatePhotoHintText';
import { templatePhotosUnavailable, templateContract } from '../../../lib/templateFidelity';
import { TEMPLATE_CLIP_PROMPT, templateClipPhotoPrompt, validTemplateClipPrompt } from '../../../../../../lib/templateClipPrompt.mjs';
import { rawText } from '../../../lib/i18n/translate';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Chip, Text, TextField, themedStyles, useThemedStyles } from '../../../components/ui';
import { TemplateAutoPreview } from '../../../components/templates/TemplateAutoPreview';
import { fetchPresets, presetHref, themeTitle, type Preset } from '../../../lib/presets';
import { previewRatio, templatePrice } from '../../../lib/templateFilters';
import { copyText } from '../../../lib/clipboard';
import { t } from '../../../lib/i18n';
import { estimateCredits, fetchCatalog, kindOf, type CatalogModel } from '../../../lib/media';
import { CreateResult } from '../../../components/create/CreateResult';
import { inlineBlockReason, photoSlot, sourceUnsupported, templateRequest } from '../../../lib/templateGenerate';
import { SourcePicker } from '../../../components/SourcePicker';
import type { GenerationReference } from '../../../lib/sources';
import { useTemplateGenerate } from '../../../lib/useTemplateGenerate';
import { templateModelEligible, templateOptions, type TemplateChoices } from '../../../lib/templateChoices';
import { useTemplateClipAvailable, templateClipModel } from '../../../lib/templateClips';
import { GENERATION_PROMPT_MAX } from '../../../lib/promptLimits';
import { KeyboardScreen } from '../../../components/KeyboardScreen';
import { KeyboardFormScrollView } from '../../../components/KeyboardFormScrollView';
import { LoadingSkeleton } from '../../../components/LoadingSkeleton';
import { TemplatePromptReady } from '../../../components/templates/TemplatePromptReady';
import { fetchPrivatePrompt, isTemplatePromptPlaceholder } from '../../../lib/privateTemplate';
import { isOwnTemplatePrompt, isVideoPreset } from '../../../lib/templatePromptVisibility';

// The longest prompt the generations route accepts.
const TEMPLATE_PROMPT_MAX = GENERATION_PROMPT_MAX;

export default function TemplatePage() {
    const styles = useThemedStyles(sheets);
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const scroll = useRef<ComponentRef<typeof ScrollView>>(null), scrollY = useRef(0), revealAttempt = useRef<string | null>(null), resultTarget = useRef<ComponentRef<typeof View>>(null), revealResult = useRef(false);
    // Place the node below the header; measured against the live offset so old history never decides the target.
    const revealNode = (node: ComponentRef<typeof View> | null) => node?.measureInWindow?.((_x: number, y: number) => scroll.current?.scrollTo({ y: Math.max(0, scrollY.current + y - 160), animated: true }));
    const [preset, setPreset] = useState<Preset | null>(null);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [prompt, setPrompt] = useState('');
    const [clipPrompt, setClipPrompt] = useState(() => templateClipPhotoPrompt(TEMPLATE_CLIP_PROMPT, false));
    const [copied, setCopied] = useState<string | null>(null);
    // The photo and its upload state belong to the model they were picked for.
    // Bumped when the photo is dropped, so the picker remounts empty.
    const [pickerEpoch, setPickerEpoch] = useState(0);
    const [attached, setAttached] = useState<{ modelId: string; refs: readonly GenerationReference[]; busy: boolean } | null>(null);
    const hasExactSourcePrompt = preset?.sourcePromptOrigin === 'community-source-exact' && typeof preset.sourcePrompt === 'string';
    const sourcePromptUnavailable = preset?.sourcePromptStatus === 'unavailable';
    const sourcePromptNotRecorded = preset?.sourcePromptStatus === 'adaptation-only';
    const sourcePromptTruncated = preset?.sourcePromptStatus === 'exact-truncated';
    const sourcePromptDuplicate = typeof preset?.sourcePromptDuplicateOf === 'string';
    const [catalog, setCatalog] = useState<CatalogModel[] | undefined>();
    const [choices, setChoices] = useState<TemplateChoices>({});
    const [revealedId, setRevealedId] = useState<string | null>(null);
    const [revealing, setRevealing] = useState<'idle' | 'loading' | 'error'>('idle');
    const templateClip = useTemplateClipAvailable(id);
    const swapOffer = useSwapAvailability(id);
    const displayPrompt = templateClip && preset ? (hasExactSourcePrompt ? preset.sourcePrompt! : preset.prompt) : prompt;
    const promptHidden = !!preset && revealedId !== preset.id && isVideoPreset(preset) && isOwnTemplatePrompt(preset, displayPrompt);
    const catalogModel = catalog?.find(model => model.id === (templateClip?.model ?? preset?.modelId));
    const original = templateClip && catalogModel ? templateClipModel(catalogModel, templateClip) : catalogModel;
    const models = preset && original && templateModelEligible(original, original)
        ? [original, ...(templateClip ? [] : catalog ?? []).filter(model => model.id !== original.id && templateModelEligible(original, model))] : [];
    const model = models.find(model => model.id === choices.modelId) ?? models[0];
    const options = templateClip ? { aspects: [], durations: [5], aspect: null, duration: 5 } : preset && model ? templateOptions(preset, model, choices) : null;
    // A server-held template clip has its own gate; the template_id fidelity contract does not apply to it.
    const contract = templateClip ? undefined : templateContract(preset?.id);
    const photosUnavailable = templatePhotosUnavailable(contract, model?.capabilities?.media);
    const available = (templateClip || preset?.available) && (catalog === undefined || !!model) && !photosUnavailable;
    // The exact community prompt is the only prompt; edits travel with the choices.
    const promptLabel = t(hasExactSourcePrompt ? 'public.TemplateRecipe.exactCommunityPrompt' : 'mobile.prompt');
    const tooLong = prompt.length > TEMPLATE_PROMPT_MAX;
    // A template that needs no media, or only one photo, generates right here; one that needs more opens Create.
    const unsupported = !templateClip && (sourceUnsupported(preset) || /@video\s*[_-]?\d|<<<\s*video/i.test(prompt));
    const photoSpec = photoSlot(model);
    const photo = photoSpec ? { ...photoSpec, maxFiles: 1 } : null;
    const boundCount = contract?.class === 'bound' ? contract.slotCount || 0 : 0;
    const bslot = photo && contract && model && options && (contract.class === 'bound' || templateRequest(preset!, model, { prompt, aspect: options.aspect, duration: options.duration }).templateId) ? { ...photo, maxFiles: 1, minSide: Math.max(photo.minSide || 0, contract.minPhotoDimension) } : photo;
    const slot = templateClip && photo ? { ...photo, maxFiles: 1, label: t('templateClip.photoName') } : bslot;
    const inline = !photosUnavailable && !unsupported && !!preset && !!model && (!!templateClip || inlineBlockReason(preset, model, { photo: true }) === null);
    const mine = attached && attached.modelId === model?.id ? attached : null;
    const photos = mine?.refs ?? [];
    const photoBusy = mine?.busy === true;
    const photoReady = !photoBusy && (boundCount ? photos.length === boundCount : !slot || photos.length > 0);
    const request = inline && preset && model && options && (templateClip ? validTemplateClipPrompt(clipPrompt) : (!tooLong && prompt.trim())) ? templateRequest(preset, model, { prompt: templateClip ? clipPrompt : prompt, aspect: options.aspect, duration: options.duration, references: slot ? photos : [], sourceRights: true, templateClip: templateClip?.id }) : null;
    const generation = useTemplateGenerate(request, model && options ? estimateCredits(model, options.duration) : 0);
    // A private template (ADR-0351 amendment 23) holds a placeholder; Edit prompt reads the words for this signed-in person.
    const revealPrompt = async () => {
        if (!preset) return;
        if (preset.promptPrivate) {
            setRevealing('loading');
            const full = await fetchPrivatePrompt(generation.api, preset.id);
            if (!full) { setRevealing('error'); return; }
            setPreset({ ...preset, prompt: full.prompt, sourcePrompt: full.sourcePrompt, promptPrivate: false });
            setPrompt(current => isTemplatePromptPlaceholder(current) ? full.own : current);
        }
        setRevealing('idle');
        setRevealedId(preset.id);
    };
    useEffect(() => { setClipPrompt(text => templateClipPhotoPrompt(text, photos.length > 0)); }, [photos.length]);
    useEffect(() => {
        setClipPrompt(templateClipPhotoPrompt(TEMPLATE_CLIP_PROMPT, false));
        let live = true; setLoading(true); setFailed(false); setCopied(null); setChoices({}); setAttached(null); setPickerEpoch(n => n + 1);
        fetchPresets().then(all => { if (live) { const found = all.find(p => p.id === id) ?? null; setPreset(found); setPrompt(found ? (found.sourcePromptOrigin === 'community-source-exact' && found.sourcePrompt ? found.sourcePrompt : found.prompt) : ''); } }).catch(() => { if (live) setFailed(true); }).finally(() => { if (live) setLoading(false); });
        return () => { live = false; };
    }, [id, attempt]);
    useEffect(() => {
        let live = true;
        fetchCatalog().then(models => { if (live) setCatalog(models); }).catch(() => { if (live) setCatalog(undefined); });
        return () => { live = false; };
    }, []);
    useEffect(() => {
        if (!revealResult.current || (!generation.run && !generation.error)) return;
        revealResult.current = false;
        requestAnimationFrame(() => revealNode(resultTarget.current));
    }, [generation.run, generation.error]);
    const body = <KeyboardFormScrollView {...(swapOffer || boundCount ? { ref: scroll, scrollEventThrottle: 32, onScroll: (event: { nativeEvent: { contentOffset: { y: number } } }) => { scrollY.current = event.nativeEvent.contentOffset.y; } } : {})} contentContainerStyle={styles.screen}>
        <Stack.Screen options={{ title: t('presets.templates') }} />
        {TEMPLATE_SWAP_RUNTIME && !swapOffer && <SwapAttemptStatus templateId={id} />}
        {swapOffer ? <>
            <SwapComposer offer={{ ...swapOffer, name: swapOfferName(swapOffer.model, catalog, swapOffer.name) }} revealAttempt={revealAttempt} onReveal={revealNode} />
            {TEMPLATE_SWAP_RUNTIME && <SwapAttemptStatus templateId={id} revealAttempt={revealAttempt} onReveal={revealNode} />}
        </> : loading ? <LoadingSkeleton label={t('common.loading')} variant="detail" /> : failed ? <><Text tone="danger">{t('presets.couldnotloadtemplatesCheckyourconnection')}</Text><Button label={t('recovery.retry')} onPress={() => setAttempt(n => n + 1)} /></> : !preset ? <><Text>{t('presets.thattemplateisnotavailablerightnow')}</Text><Button label={t('presets.templates')} onPress={() => router.push('/create/presets')} /></> : <>
            <View style={styles.row}><Text variant="caption">{themeTitle(preset.category)}</Text>{preset.isNew ? <Text variant="caption">{t('explore.new')}</Text> : null}</View>
            <Text variant="title1" accessibilityRole="header">{preset.title}</Text>
            <Text>{t('libraryCreate.runsOn', { model: model?.name ?? preset.modelName })}</Text>
            {preset.needs ? <Card><Text>{t('presets.needs', { value1: preset.needs })}</Text>{preset.sourceAspect ? <Text>{t('presets.detail.sourceAspect', { aspect: preset.sourceAspect })}</Text> : null}</Card> : null}
            {preset.previewUrl ? <TemplateAutoPreview url={preset.previewUrl} posterUrl={preset.posterUrl} title={preset.title} aspectRatio={previewRatio(preset)} /> : preset.posterUrl ? <Image source={{ uri: preset.posterUrl }} cachePolicy="memory-disk" contentFit="contain" style={{ width: '100%', aspectRatio: previewRatio(preset) }} accessibilityLabel={rawText(preset.title)} /> : null}
            {preset.previewUrl && model && options && options.duration ? <Text variant="caption" tone="secondary">{t('libraryCreate.previewSample', { seconds: String(options.duration) })}</Text> : null}
            {sourcePromptUnavailable ? <Card><Text>{t('public.TemplateRecipe.sourcePromptUnavailable')}</Text></Card> : null}
            {sourcePromptNotRecorded ? <Card><Text>{t('public.TemplateRecipe.sourcePromptNotRecorded')}</Text></Card> : null}
            {templateClip && slot && model && available && inline ? <TemplateClipComposer poster={preset.posterUrl} prompt={clipPrompt} attached={photos.length > 0} onChange={setClipPrompt} picker={<SourcePicker key={`${model.id}:${pickerEpoch}`} slot={slot} api={generation.api} drawable={false} references={photos} onReferences={refs => setAttached(previous => ({ modelId: model.id, refs, busy: previous?.modelId === model.id && previous.busy }))} onBusy={busy => setAttached(previous => previous && previous.modelId !== model.id ? previous : { modelId: model.id, refs: previous?.refs ?? [], busy })} onChange={() => {}} onLibrary={() => {}} />} /> : null}
            {promptHidden ? <TemplatePromptReady onEdit={revealPrompt} status={revealing} /> : null}
            {promptHidden ? null : <TextField {...(revealedId === preset.id ? { autoFocus: true } : {})} label={promptLabel} accessibilityLabel={promptLabel} value={displayPrompt} editable={templateClip ? false : undefined} onChangeText={value => { setPrompt(value); setCopied(null); }} multiline scrollEnabled style={hasExactSourcePrompt ? [styles.promptBox, { writingDirection: 'auto', textAlign: 'auto' }] : styles.promptBox} />}
            {promptHidden ? null : <Button label={t(hasExactSourcePrompt ? 'public.TemplateRecipe.copyExactCommunityPrompt' : 'editor.copy')} onPress={async () => setCopied(t(await copyText(displayPrompt) ? 'libraryCreate.copied' : 'libraryCreate.copyFailed'))} />}
            {copied && !promptHidden ? <Text accessibilityLiveRegion="polite">{copied}</Text> : null}
            {tooLong ? <Text tone="danger" accessibilityLiveRegion="polite">{t('public.TemplateRecipe.productPromptTooLong', { count: prompt.length, max: TEMPLATE_PROMPT_MAX })}</Text> : null}
            {hasExactSourcePrompt ? <Text>{t('public.TemplateRecipe.exactCommunityPromptHelp')}</Text> : null}
            {templateClip ? <><Text>{t('public.TemplateRecipe.templateClipUsed')}</Text><Text>{t('app.create.referenceLikenessNotice')}</Text></> : null}
            {hasExactSourcePrompt && sourcePromptTruncated ? <Card><Text>{t('public.TemplateRecipe.sourcePromptTruncated')}</Text></Card> : null}
            {hasExactSourcePrompt && sourcePromptDuplicate ? <Card><Text>{t('public.TemplateRecipe.sourcePromptDuplicate')}</Text></Card> : null}
            {models.length > 1 ? <><Text>{t('create.model')}</Text><View style={styles.choices}>
                {models.map(option => <Chip key={option.id} label={option.name} accessibilityLabel={rawText(option.name)} selected={model?.id === option.id} onPress={() => { if (option.id !== model?.id) setAttached(null); setChoices({ modelId: option.id }); }} />)}
            </View></> : null}
            {model && model.id !== preset.modelId && <Text accessibilityLiveRegion="polite">{t('presets.fidelity.modelSwitch')}</Text>}
            {(!unsupported && model && options && !templateRequest(preset, model, { prompt, aspect: options.aspect, duration: options.duration }).templateId) && <Text accessibilityLiveRegion="polite">{t('presets.fidelity.previewNotice')}</Text>}
            {contract && !boundCount && <Text>{t(contract.photoGuidance)}</Text>}
            {options && options.aspects.length > 0 ? <><Text>{t('opt.aspect')}</Text><View style={styles.choices}>
                {options.aspects.map(aspect => <Chip key={aspect} label={aspect} accessibilityLabel={rawText(aspect)} selected={options.aspect === aspect} onPress={() => setChoices(previous => ({ ...previous, aspect }))} />)}
            </View></> : null}
            {model && options && options.durations.length > 0 ? <><Text>{t('chat.make.length')}</Text><View style={styles.choices}>
                {options.durations.map(duration => <Chip key={duration} label={t('create.lengthCost', { value1: duration, credits: String(estimateCredits(model, duration)) })} accessibilityLabel={t('create.lengthCost', { value1: duration, credits: String(estimateCredits(model, duration)) })} selected={options.duration === duration} onPress={() => setChoices(previous => ({ ...previous, duration }))} />)}
            </View></> : null}
            <Text tone="warning">{templatePrice(model && options ? { ...preset, credits: estimateCredits(model, options.duration), durationSeconds: options.duration } : preset)}</Text>
            {photosUnavailable ? <Card><Text accessibilityLiveRegion="polite">{t('presets.fidelity.photosUnavailable')}</Text></Card> : unsupported ? <Card><Text accessibilityLiveRegion="polite">{t('public.TemplateRecipe.sourceVideoUnsupported')}</Text></Card> : available && inline ? <>
                {boundCount && model ? <TemplatePhotoSlots key={`${preset.id}:${model.id}:${pickerEpoch}`} count={boundCount} hints={phonePhotoHints(contract)} model={model} api={generation.api} references={photos} onReferences={refs => setAttached(previous => ({ modelId: model.id, refs, busy: previous?.busy || false }))} onBusy={busy => setAttached(previous => ({ modelId: model.id, refs: previous?.refs ?? [], busy }))} /> : !templateClip && slot && model ? <View style={{ gap: 12 }}>
                    <SourcePicker key={`${model.id}:${pickerEpoch}`} slot={slot} api={generation.api} drawable={false} references={photos} onReferences={refs => setAttached(previous => ({ modelId: model.id, refs, busy: previous?.modelId === model.id && previous.busy }))} onBusy={busy => setAttached(previous => previous && previous.modelId !== model.id ? previous : { modelId: model.id, refs: previous?.refs ?? [], busy })} onChange={() => {}} onLibrary={() => {}} />
                </View> : null}
                {boundCount ? <View ref={resultTarget} collapsable={false} /> : undefined}
                {generation.run && model ? <CreateResult api={generation.api} batch={{ ids: [...generation.run.ids], modelId: generation.run.modelId, kind: kindOf(model.modality), aspect: options?.aspect ?? null, duration: options?.duration ?? null, count: 1 }} catalog={catalog ?? []} onTerminal={generation.settled} /> : null}
                {generation.error ? <Text tone="danger" accessibilityLiveRegion="polite">{generation.error}</Text> : null}
                {generation.run
                    ? <Button label={t('libraryCreate.newGeneration')} disabled={generation.busy} onPress={() => { generation.reset(); setAttached(null); setPickerEpoch(n => n + 1); }} />
                    : <Button label={generation.confirming ? t('app.create.confirmPrice', { credits: String(generation.price) }) : t('slip.generate')} disabled={!generation.ready || !photoReady} {...(boundCount ? { loading: generation.busy } : {})} onPress={() => { revealResult.current = !!boundCount; void generation.generate(); }} />}
                {generation.missing > 0 && !generation.run ? <Text accessibilityLiveRegion="polite">{t('form.err.insufficient')}</Text> : null}
                {!templateClip && <Button variant="secondary" label={t('libraryCreate.editBeforeGenerating')} disabled={generation.busy || tooLong || !prompt.trim() || !photoReady} onPress={() => {
                    const href = presetHref(preset, { ...choices, modelId: model?.id, prompt }, catalog);
                    if (boundCount && model) {
                        const sourceHandoff = stageCreativeSourceHandoff({ recipe: 'template', modelId: model.id, references: photos, uploaded: {}, fromLibrary: {}, rightsConfirmed: true });
                        router.push({ ...href, params: { ...href.params, recipe: 'template', sourceHandoff } } as never);
                    } else router.push(href);
                }} />}
            </> : available ? <>
                <Button label={t('libraryCreate.useTemplate')} disabled={tooLong || !prompt.trim()} onPress={() => router.push(presetHref(preset, { ...choices, modelId: model?.id, prompt }, catalog))} />
            </> : <Text>{t('presets.notavailablerightnow')}</Text>}
        </>}
    </KeyboardFormScrollView>;
    return <KeyboardScreen>{swapOffer ? <>
        <View testID="swap-pinned-preview" style={styles.pinnedPreview}>
            {preset && <Text variant="title2" accessibilityRole="header" numberOfLines={1}>{preset.title}</Text>}
            <SwapTemplatePreview id={id} title={preset?.title} previewUrl={preset?.previewUrl} pinned />
        </View>
        {body}
    </> : body}</KeyboardScreen>;
}
const sheets = themedStyles(p => ({ screen: { padding: 20, paddingBottom: 80, gap: 12, backgroundColor: p.bg }, pinnedPreview: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, gap: 8, backgroundColor: p.bg, borderBottomWidth: 1, borderBottomColor: p.borderSubtle }, row: { flexDirection: 'row', gap: 8 }, promptBox: { maxHeight: 180 }, choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 } }));
