import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useAuth } from '../../auth/AuthProvider';
import { SourcePicker } from '../SourcePicker';
import { CreateOptions, type OptionValues } from '../CreateOptions';
import { MIN_TARGET } from '../../lib/a11y';
import { byPrice, chatMediaModels, cleanMediaPrompt, makePrice, MAX_MEDIA_PROMPT, MEDIA_KINDS, supportedDuration } from '../../lib/chatMedia';
import { createGenerationSubmit, generationMessage } from '../../lib/generationSubmit';
import { audioLengthInvalid, hasAnyOption, imageCount, optionsFor, resolveAudio, resolveResolution, seedIsInvalid, settingsInputs, voiceIsMissing } from '../../lib/createOptions';
import { defaultAspect } from '../../lib/creatorTaste';
import { plural, t } from '../../lib/i18n';
import { fetchCatalog, isSupported, kindOf, promptRequired, textInput, type CatalogModel, type Kind } from '../../lib/media';
import { useBalance } from '../../lib/useBalance';
import { toSourceAssets } from '../../lib/librarySource';
import { missingRequired, slotsFor, toSourceKeys, type SlotName } from '../../lib/sources';
import { colors } from '../../theme';

interface Props {
    readonly visible: boolean;
    readonly initialPrompt?: string;
    readonly initialKind?: Kind;
    readonly onClose: () => void;
    readonly onJobStarted?: (jobId: string, model: CatalogModel) => void;
    readonly resultNote?: string;
}

// A compact Create inside the chat. The price is on the button before anything starts, and nothing starts offline.
export function MakePanel({ visible, initialPrompt = '', initialKind = 'image', onClose, onJobStarted, resultNote }: Props) {
    const { api } = useAuth();
    const router = useRouter();
    const [catalog, setCatalog] = useState<CatalogModel[] | null>(null);
    const [kind, setKind] = useState<Kind>('image');
    const [modelId, setModelId] = useState<string | null>(null);
    const [duration, setDuration] = useState<number | null>(null);
    const [prompt, setPrompt] = useState(initialPrompt);
    const [options, setOptions] = useState<OptionValues>({ aspect: null, count: 1, seed: '', negative: '', voice: '', audioSeconds: '' });
    const [uploaded, setUploaded] = useState<Partial<Record<SlotName, string>>>({});
    const [fromLibrary, setFromLibrary] = useState<Partial<Record<SlotName, string>>>({});
    const [uploading, setUploading] = useState<Partial<Record<SlotName, boolean>>>({});
    const [consent, setConsent] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [note, setNote] = useState<string | null>(null);
    const balance = useBalance();
    const pending = useRef(createGenerationSubmit());

    useEffect(() => {
        if (visible && !catalog) fetchCatalog().then(setCatalog, () => setError(t('chat.make.loadFailed')));
    }, [visible, catalog]);
    useEffect(() => {
        if (!visible) return;
        void Promise.resolve().then(() => {
            setKind(initialKind); setModelId(null); setDuration(null); setPrompt(initialPrompt);
            setOptions({ aspect: null, count: 1, seed: '', negative: '', voice: '', audioSeconds: '' });
            setUploaded({}); setFromLibrary({}); setUploading({}); setConsent(false); setError(null); setNote(null);
        });
    }, [visible, initialPrompt, initialKind]);

    function changeKind(next: Kind) {
        setKind(next); setModelId(null); setDuration(null);
        setOptions({ aspect: null, count: 1, seed: '', negative: '', voice: '', audioSeconds: '' });
        setUploaded({}); setFromLibrary({}); setUploading({}); setConsent(false); setError(null); setNote(null);
    }

    function changeModel(next: string) {
        setModelId(next); setDuration(null);
        setOptions({ aspect: null, count: 1, seed: '', negative: '', voice: '', audioSeconds: '' });
        setUploaded({}); setFromLibrary({}); setUploading({}); setConsent(false); setError(null); setNote(null);
    }

    const models = catalog ? byPrice(catalog.filter((m) => {
        if (!isSupported(m) || kindOf(m.modality) !== kind) return false;
        return chatMediaModels([m], kind).length > 0 || Object.keys(m.capabilities?.media ?? {}).length > 0;
    })) : [];
    const model = models.find((m) => m.id === modelId) ?? models[0] ?? null;
    const length = model ? supportedDuration(model, duration) : null;
    const basePrice = model ? makePrice(model, length) : null;
    const modelOptions = model ? optionsFor(model) : null;
    const count = model ? imageCount(model, options.count) : 1;
    const price = basePrice === null ? null : basePrice * count;
    const aspect = modelOptions?.aspects.includes(options.aspect ?? '') ? options.aspect : modelOptions ? defaultAspect(modelOptions.aspects, null) : null;
    const resolution = model && modelOptions ? resolveResolution(model, modelOptions, options.resolution) : null;
    const audio = model && modelOptions ? resolveAudio(model, modelOptions, options.audio) : null;
    const promptMax = model ? textInput(model)?.max ?? MAX_MEDIA_PROMPT : MAX_MEDIA_PROMPT;
    const text = cleanMediaPrompt(prompt, promptMax);
    const slots = model ? slotsFor(model) : [];
    const sourceKeys = toSourceKeys(uploaded);
    const sourceAssets = toSourceAssets(fromLibrary, slots.map((slot) => slot.slot));
    const hasSources = sourceKeys.length > 0 || sourceAssets.length > 0;
    const missingSource = missingRequired(slots, { ...uploaded, ...fromLibrary }).length > 0;
    const waiting = Object.values(uploading).some(Boolean);
    const missingPrompt = !!model && promptRequired(model) && !text;
    const ready = !!model && !busy && !waiting && !missingPrompt && !missingSource && !seedIsInvalid(options.seed)
        && !!modelOptions && !voiceIsMissing(modelOptions, options.voice) && !audioLengthInvalid(modelOptions, options.audioSeconds)
        && (!hasSources || consent) && price !== null && balance !== null && price <= balance;

    async function make() {
        if (!model || !ready || price === null || basePrice === null || !modelOptions) return;
        setBusy(true);
        setError(null);
        setNote(null);
        try {
            const extraInputs = settingsInputs(modelOptions, {
                seed: options.seed, negative: options.negative, aspect, voice: options.voice,
                audioSeconds: options.audioSeconds, resolution, audio,
            });
            const jobId = await pending.current.run(api, {
                modelId: model.id,
                prompt: textInput(model) ? text : '',
                textKey: textInput(model)?.key,
                durationSeconds: kindOf(model.modality) === 'video' ? length : null,
                confirmedCredits: basePrice,
                sources: sourceKeys,
                assets: sourceAssets,
                sourceRights: hasSources ? consent : undefined,
                extraInputs,
            }, count, (started) => { if (started > 1) setNote(t('opt.started', { started: String(started), count: String(count), next: String(started + 1) })); });
            if (jobId) onJobStarted?.(jobId, model);
            onClose();
            router.push(jobId && count === 1 ? { pathname: '/job/[id]', params: { id: jobId } } : '/library');
        } catch (err) {
            setError(generationMessage(err));
        } finally {
            setBusy(false);
        }
    }

    return (
        <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
            <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                <Text style={styles.title} accessibilityRole="header">{t('chat.make.title')}</Text>
                <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={t('chat.make.kind')}>
                    {MEDIA_KINDS.map((k) => (
                        <Pressable key={k} accessibilityRole="radio" accessibilityState={{ selected: kind === k }} style={[styles.chip, kind === k && styles.chipOn]} onPress={() => changeKind(k)}>
                            <Text style={[styles.chipText, kind === k && styles.chipTextOn]}>{t(`chat.make.kind.${k}`)}</Text>
                        </Pressable>
                    ))}
                </View>
                {catalog === null && !error ? <ActivityIndicator color={colors.accent} /> : null}
                {catalog && models.length === 0 ? <Text style={styles.note}>{t('chat.make.none')}</Text> : null}
                {models.map((m) => (
                    <Pressable key={m.id} accessibilityRole="radio" accessibilityLabel={`${m.name}, ${plural('chat.make.from', makePrice(m, null))}`} accessibilityState={{ selected: m.id === model?.id }} style={[styles.model, m.id === model?.id && styles.chipOn]} onPress={() => changeModel(m.id)}>
                        <Text style={styles.name}>{m.name}</Text>
                        <Text style={styles.note}>{plural('chat.make.from', makePrice(m, null))}</Text>
                    </Pressable>
                ))}
                {model && kindOf(model.modality) === 'video' && model.durations.length > 1 ? (
                    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={t('chat.make.length')}>
                        {model.durations.map((d) => (
                            <Pressable key={d} accessibilityRole="radio" accessibilityState={{ selected: length === d }} style={[styles.chip, length === d && styles.chipOn]} onPress={() => setDuration(d)}>
                                <Text style={[styles.chipText, length === d && styles.chipTextOn]}>{t('chat.make.seconds', { n: String(d) })}</Text>
                            </Pressable>
                        ))}
                    </View>
                ) : null}
                {modelOptions && (hasAnyOption(modelOptions) || kind === 'image') ? (
                    <CreateOptions
                        options={modelOptions}
                        values={{ ...options, aspect }}
                        showCount={kind === 'image'}
                        resolution={resolution}
                        audio={audio}
                        outputPrice={plural('opt.outputPriceSame', basePrice ?? 0)}
                        onChange={setOptions}
                    />
                ) : null}
                {slots.map((slot) => (
                    <SourcePicker
                        key={`${model?.id}:${slot.slot}`}
                        slot={slot}
                        api={api}
                        onChange={(key) => {
                            setUploaded((current) => ({ ...current, [slot.slot]: key }));
                            setConsent(false);
                        }}
                        onLibrary={(jobId) => setFromLibrary((current) => ({ ...current, [slot.slot]: jobId }))}
                        onBusy={(value) => setUploading((current) => ({ ...current, [slot.slot]: value }))}
                    />
                ))}
                {hasSources ? (
                    <Pressable accessibilityRole="checkbox" accessibilityLabel={t('form.consent')} accessibilityState={{ checked: consent }} style={styles.consent} onPress={() => setConsent((value) => !value)}>
                        <Text style={styles.consentCheck}>{consent ? '☑' : '□'}</Text>
                        <Text style={styles.note}>{t('form.consent')}</Text>
                    </Pressable>
                ) : null}
                {model && textInput(model) ? <TextInput style={styles.input} value={prompt} onChangeText={setPrompt} multiline maxLength={promptMax} placeholder={t('chat.make.placeholder')} accessibilityLabel={t('chat.make.promptLabel')} placeholderTextColor={colors.muted} /> : null}
                {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
                {resultNote ? <Text style={styles.note}>{resultNote}</Text> : null}
                {note ? <Text style={styles.note} accessibilityLiveRegion="polite">{note}</Text> : null}
                {price !== null ? <Text style={styles.note}>{plural('chat.make.buttonPrice', price)} · {t('create.workspace.balance', { credits: String(balance ?? '—') })}</Text> : null}
                <Pressable accessibilityRole="button" accessibilityLabel={price !== null ? plural('chat.make.buttonLabel', price) : t('chat.make.button')} disabled={!ready} style={[styles.go, !ready && styles.off]} onPress={make}>
                    {busy ? <ActivityIndicator color={colors.accentInk} /> : <Text style={styles.goText}>{price !== null ? plural('chat.make.buttonPrice', price) : t('chat.make.button')}</Text>}
                </Pressable>
                <Pressable accessibilityRole="button" style={styles.close} onPress={onClose}><Text style={styles.closeText}>{t('chat.make.close')}</Text></Pressable>
            </ScrollView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { padding: 16, paddingTop: 56, gap: 12 },
    title: { color: colors.text, fontSize: 20, fontWeight: '600' },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { minHeight: MIN_TARGET, justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14 },
    chipOn: { borderColor: colors.accent, backgroundColor: colors.surface },
    chipText: { color: colors.muted },
    chipTextOn: { color: colors.accent },
    model: { minHeight: MIN_TARGET, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 12 },
    name: { color: colors.text, fontSize: 16 },
    note: { color: colors.muted, fontSize: 13 },
    consent: { minHeight: MIN_TARGET, flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 10 },
    consentCheck: { color: colors.accent, fontSize: 20 },
    input: { color: colors.text, backgroundColor: colors.surface, borderRadius: 12, padding: 12, minHeight: 96, maxHeight: 200 },
    error: { color: colors.danger },
    go: { minHeight: MIN_TARGET, borderRadius: 12, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
    goText: { color: colors.accentInk, fontWeight: '600' },
    off: { opacity: 0.4 },
    close: { minHeight: MIN_TARGET, alignItems: 'center', justifyContent: 'center' },
    closeText: { color: colors.accent },
});
