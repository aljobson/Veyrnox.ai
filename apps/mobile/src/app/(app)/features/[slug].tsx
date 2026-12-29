import { rawText } from '../../../lib/i18n/translate';
import { Text as StatusText } from '../../../components/ui/Text';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../../../auth/AuthProvider';
import { Example } from '../../../components/ExampleCard';
import { PromptBox } from '../../../components/create/PromptBox';
import { SourcePicker } from '../../../components/SourcePicker';
import { creativeFeature, featurePrompt, type CreativeFeature } from '../../../lib/creativeFeatures';
import { readCreativeReuse, type CreativeReuse } from '../../../lib/creativeReuse';
import { skillPromptHref } from '../../../lib/createHandoff';
import { stageCreativeSourceHandoff } from '../../../lib/creativeSourceHandoff';
import { fetchCatalog, type CatalogModel } from '../../../lib/media';
import { requiredNamedSlots, type Slot, type GenerationReference, replaceSlotReferences, type SlotName } from '../../../lib/sources';
import { plural, t } from '../../../lib/i18n';
import { colors, fonts } from '../../../theme';
import { KeyboardScreen } from '../../../components/KeyboardScreen';
import { KeyboardFormScrollView } from '../../../components/KeyboardFormScrollView';

export default function CreativeFeatureDetail() {
    const { slug, sourceJobId, sourceKind } = useLocalSearchParams<{ slug?: string; sourceJobId?: string; sourceKind?: string }>();
    const feature = creativeFeature(typeof slug === 'string' ? slug : undefined);
    if (!feature) return <View style={styles.center}><Stack.Screen options={{ title: t('features.creativetool') }} /><Text style={styles.error}>{t('features.thatcreativetoolisnotavailable')}</Text></View>;
    const requestedReuse = readCreativeReuse(sourceJobId, sourceKind);
    const reuse = requestedReuse && feature.media.includes(requestedReuse.kind) ? requestedReuse : null;
    return <FeatureStudio key={`${feature.slug}:${reuse?.jobId ?? ''}`} feature={feature} reuse={reuse} />;
}

type ModelLookup = { status: 'loading' | 'failed' | 'unavailable' } | { status: 'ready'; model: CatalogModel };

function FeatureStudio({ feature, reuse }: { feature: CreativeFeature; reuse: CreativeReuse | null }) {
    const router = useRouter();
    const { api } = useAuth();
    const [brief, setBrief] = useState('');
    const [script, setScript] = useState<string | null>(null);
    const [lookup, setLookup] = useState<ModelLookup>({ status: 'loading' });
    const [preparingPair, setPreparingPair] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [error, setError] = useState('');
    const [references, setReferences] = useState<readonly GenerationReference[]>(() => reuse ? [{ slot: reuse.kind, origin: 'asset', asset_id: reuse.jobId }] : []);
    const [sending, setSending] = useState<Partial<Record<SlotName, boolean>>>({});
    useEffect(() => {
        let live = true;
        fetchCatalog().then((models) => {
            if (!live) return;
            const match = models.find(item => item.id === feature.model && !item.gated);
            setLookup(match ? { status: 'ready', model: match } : { status: 'unavailable' });
        }, () => { if (live) setLookup({ status: 'failed' }); });
        return () => { live = false; };
    }, [feature.model, attempt]);
    const model = lookup.status === 'ready' ? lookup.model : undefined;
    const required = useMemo(() => feature.media.map((slot) => slot === 'image' ? 'image' : slot === 'video' ? 'video' : 'audio recording'), [feature.media]);
    const slots = useMemo<Slot[]>(() => {
        if (!model) return [];
        return requiredNamedSlots(model, feature.media);
    }, [feature.media, model]);
    const available = !!model && feature.media.every((name) => slots.some((slot) => slot.slot === name));
    // Library selection does not need a provider. Never infer upload limits or unlock review from these slots.
    const canPrepare = feature.slug === 'lip-sync' && !available && lookup.status !== 'loading';
    // Keep both rows mounted while refreshing so their Library names and previews survive.
    const librarySlots: Slot[] = !available && preparingPair ? [
        { kind: 'video', slot: 'video', required: true, label: t('features.sourceVideo') },
        { kind: 'audio', slot: 'audio', required: true, label: t('features.speechTrack') },
    ] : [];
    const pickers = available ? slots : librarySlots;
    function refreshModel() {
        setLookup({ status: 'loading' });
        setAttempt(value => value + 1);
    }
    const waiting = Object.values(sending).some(Boolean);
    const sourcesReady = pickers.every(slot => (!slot.required || references.some(ref => ref.slot === slot.slot)) && references.filter(ref => ref.slot === slot.slot).length <= (slot.maxFiles ?? 1));
    const prompt = featurePrompt(feature, brief);
    const reviewDisabled = !available || waiting;
    const inputsReady = sourcesReady && (!feature.scriptUpload || !!script) && (feature.slug === 'lip-sync' || !!brief.trim());

    async function chooseScript() {
        setError('');
        try {
            const result = await DocumentPicker.getDocumentAsync({ type: ['text/plain', 'text/markdown', '*/*'], copyToCacheDirectory: true, multiple: false });
            if (result.canceled) return;
            const asset = result.assets[0];
            if (!/\.(?:txt|md|markdown)$/i.test(asset.name) || typeof asset.size !== 'number' || asset.size > 128_000) throw new Error('invalid_script');
            const text = (await new File(asset.uri).text()).trim().slice(0, 1000);
            if (!text) throw new Error('invalid_script');
            setBrief(text); setScript(asset.name);
        } catch { setScript(null); setError(t('features.chooseaTXTorMarkdownfileup')); }
    }
    function openCreate() {
        if (reviewDisabled) return;
        if (!inputsReady) {
            setError(!sourcesReady ? t('features.addeveryrequiredsource') : feature.scriptUpload && !script ? t('features.uploadascriptfirst') : t('features.completefirst', { value1: feature.input }));
            return;
        }
        const sourceHandoff = stageCreativeSourceHandoff({ recipe: feature.slug, modelId: feature.model, aspect: feature.kind === 'video' ? '9:16' : '1:1', uploaded: {}, fromLibrary: {}, references, rightsConfirmed: false });
        router.push({ pathname: '/create/[modelId]', params: { modelId: feature.model, prompt: prompt || feature.title, ...(feature.kind === 'video' ? { duration: '5' } : {}), recipe: feature.slug, sourceHandoff } });
    }
    return <KeyboardScreen style={styles.screen}><KeyboardFormScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Stack.Screen options={{ title: feature.title }} />
        <View style={styles.hero}><Text style={styles.kicker}>{feature.group.toUpperCase()} · {feature.kind.toUpperCase()}</Text><Text style={styles.title} accessibilityRole="header">{feature.title}</Text><Text style={styles.lead}>{t('features.followtheguidedsetupthenreviewuploads')}</Text></View>
        <Example feature={feature} />
        <View style={styles.card}>
            <View style={styles.row}><Text style={styles.cardTitle}>{feature.input}</Text><Text style={styles.counter}>{brief.length}/1000</Text></View>
            {feature.scriptUpload ? <><Pressable accessibilityRole="button" style={styles.secondary} onPress={() => void chooseScript()}><Text style={styles.secondaryText}>{script ? t('features.replacescript') : t('features.uploadTXTorMarkdownscript')}</Text></Pressable>{script ? <Text style={styles.note}>{script}</Text> : null}</> : null}
            <PromptBox accessibilityLabel={rawText(feature.input)} value={brief} onChangeText={(value) => { setBrief(value.slice(0, 1000)); setError(''); }} placeholder={feature.placeholder} maxLength={1000}
                onEnhance={() => router.push(skillPromptHref('prompt-writer', brief, model?.id))} />
        </View>
        <View style={styles.card}>
            <Text style={styles.kicker}>{t('features.rEQUIREDSOURCES')}</Text>
            <Text style={styles.cardTitle}>{required.length ? required.join(' + ') : t('features.nomediarequired')}</Text>
            {lookup.status === 'loading' ? <Text style={styles.note}>{t('features.checkingtheliveuploadrequirements')}</Text>
                : lookup.status === 'failed' ? <StatusText variant="inherit" accessibilityRole="alert" style={styles.error}>{t('create.loadError')}</StatusText>
                : !available ? <Text style={styles.note}>{t('features.thelivemodelisnotavailableright')}</Text>
                : !slots.length ? <Text style={styles.note}>{t('features.yourscriptisthesourceforthis')}</Text> : null}
            {canPrepare && !preparingPair ? (
                <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => setPreparingPair(true)}>
                    <Text style={styles.secondaryText}>{t('features.preparePair')}</Text>
                </Pressable>
            ) : null}
            {librarySlots.length ? <Text style={styles.note}>{t('features.pairHint')}</Text> : null}
            {pickers.map(slot => (
                <SourcePicker key={slot.slot} slot={slot} api={api} libraryOnly={!available}
                    references={references.filter(ref => ref.slot === slot.slot)}
                    onReferences={files => setReferences(all => replaceSlotReferences(all, slot.slot, files))}
                    onChange={() => {}} onLibrary={() => {}}
                    onBusy={busy => setSending(current => ({ ...current, [slot.slot]: busy }))}
                    hint={available ? t('features.requiredfor', { value1: feature.title }) : undefined}
                    initialReady={reuse?.kind === slot.slot}
                    initialReadyLabel={reuse?.kind === slot.slot && references.some(ref => ref.origin === 'asset' && ref.asset_id === reuse.jobId) ? t('features.reuse.selected') : undefined} />
            ))}
            {librarySlots.length && sourcesReady ? <StatusText variant="inherit" accessibilityLiveRegion="polite" style={styles.note}>{t('features.pairReady')}</StatusText> : null}
        </View>
        <View style={styles.card}><Text style={styles.kicker}>{t('features.wORKFLOW')}</Text>{feature.steps.map((step, index) => <View key={step} style={styles.step}><Text style={styles.number}>0{index + 1}</Text><Text style={styles.stepText}>{step}</Text></View>)}</View>
        <View style={styles.card}>
            <Text style={styles.kicker}>{t('features.lIVEMODEL')}</Text>
            {lookup.status === 'loading' ? <ActivityIndicator color={colors.accent} />
                : lookup.status === 'failed' ? (
                    <Pressable accessibilityRole="button" style={styles.secondary} onPress={refreshModel}>
                        <Text style={styles.secondaryText}>{t('recovery.retry')}</Text>
                    </Pressable>
                ) : <Text style={styles.cardTitle}>{available ? plural('features.modelCredits', model.credits, { name: feature.title }) : t('features.unavailable')}</Text>}
            {canPrepare && lookup.status !== 'failed' ? (
                <Pressable accessibilityRole="button" style={styles.secondary} onPress={refreshModel}>
                    <Text style={styles.secondaryText}>{t('features.checkModel')}</Text>
                </Pressable>
            ) : null}
            {error ? <StatusText variant="inherit" accessibilityRole="alert" style={styles.error}>{error}</StatusText> : null}
            <Pressable accessibilityRole="button" disabled={reviewDisabled} accessibilityState={{ disabled: reviewDisabled }}
                style={[styles.primary, reviewDisabled && styles.off]} onPress={openCreate}>
                <Text style={styles.primaryText}>{t('features.continuetofinalreview')}</Text>
            </Pressable>
            {available ? <Text style={styles.note}>{t('features.youwillseetheexactpricebefore')}</Text> : null}
        </View>
    </KeyboardFormScrollView></KeyboardScreen>;
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background }, content: { padding: 16, paddingBottom: 80, gap: 14 }, center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background, padding: 24 },
    hero: { gap: 9, paddingVertical: 8 }, kicker: { color: colors.accent, fontSize: 10, fontWeight: '900', letterSpacing: 1.4 }, title: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 38, lineHeight: 40 }, lead: { color: colors.body, fontSize: 15, lineHeight: 23 },
    card: { gap: 12, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }, cardTitle: { color: colors.text, fontSize: 19, fontWeight: '900' }, row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 }, counter: { color: colors.muted, fontSize: 11 },
    note: { color: colors.muted, fontSize: 12, lineHeight: 18 },
    step: { flexDirection: 'row', gap: 12 }, number: { color: colors.accent, fontSize: 12, fontWeight: '900' }, stepText: { flex: 1, color: colors.body, fontSize: 14, lineHeight: 20 },
    link: { color: colors.accent, fontSize: 13, fontWeight: '800', textDecorationLine: 'underline' },
    primary: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: colors.accent, paddingHorizontal: 16 }, primaryText: { color: colors.accentInk, fontSize: 15, fontWeight: '900', textAlign: 'center' }, secondary: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: colors.accent }, secondaryText: { color: colors.accent, fontSize: 14, fontWeight: '800' }, off: { opacity: 0.45 }, error: { color: colors.danger, fontSize: 13, lineHeight: 19 },
});
