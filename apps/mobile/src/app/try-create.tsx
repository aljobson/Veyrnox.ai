import { readIntro, videoHint } from '../lib/introDraft';
import { toolModelForChoice } from '../lib/firstRunShowcaseClips';
import { useReleaseLaunchSplash } from '../lib/launchSplash';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider';
import { OfflineBanner } from '../components/OfflineBanner';
import { GENERATION_PROMPT_MAX } from '../lib/promptLimits';
import { useAnnouncement } from '../lib/useAnnouncement';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { CreateArtwork, sampleFor } from '../components/create/CreateArtwork';
import { PriceReceipt } from '../components/create/PriceReceipt';
import { costLine } from '../components/create/CreateStatusNotes';
import { Button, Card, SegmentedControl, Text, TextField, themedStyles, useThemedStyles } from '../components/ui';
import { starterModel } from '../lib/createOptions';
import { plural, t } from '../lib/i18n';
import { rawText } from '../lib/i18n/translate';
import { estimateCredits, fetchAllCatalog, textInput, type CatalogModel } from '../lib/media';
import { firstRunEnabled, readSignupDraft, writeSignupDraft, type SignupKind } from '../lib/signupDraft';
import { ds } from '../theme';

// ADR-0380: Create and its price before an account. The only network read is the public catalog; nothing is
// uploaded, generated or charged. Generate keeps the words on the phone and goes to sign-up.
export default function TryCreate() {
    const { status } = useAuth();
    useReleaseLaunchSplash(status === 'signedOut' && firstRunEnabled());
    if (!firstRunEnabled() || status === 'signedIn') return <Redirect href="/" />;
    return <SignedOutCreate />;
}

function SignedOutCreate() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const styles = useThemedStyles(sheets);
    const params = useLocalSearchParams<{ kind?: string }>();
    const [kind, setKind] = useState<SignupKind>(params.kind === 'song' ? 'song' : params.kind === 'video' ? 'video' : 'image');
    // Each kind keeps its own words; untouched, it shows the filled-in example.
    const [typed, setTyped] = useState<Partial<Record<SignupKind, string>>>({});
    const [hint, setHint] = useState<ReturnType<typeof videoHint> | undefined>(params.kind === 'video' ? undefined : null);
    const edited = useRef(false);
    const [keptModel, setKeptModel] = useState<string | null>(null);
    const [models, setModels] = useState<readonly CatalogModel[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [saveFailed, setSaveFailed] = useState(false);
    const leaving = useRef(false);
    const [saving, setSaving] = useState(false);

    const load = useCallback(() => {
        setFailed(false);
        fetchAllCatalog().then(setModels).catch(() => setFailed(true));
    }, []);
    useEffect(() => { load(); }, [load]);
    useEffect(() => {
        let alive = true;
        if (params.kind === 'video') void readIntro('guest').then(draft => {
            if (alive) setHint(draft?.exited ? videoHint(draft) : null);
        }).catch(() => { if (alive) setHint(null); });
        // Coming back from sign-up (or a restart) shows the words that were kept.
        void readSignupDraft().then(kept => {
            if (!alive || !kept || edited.current || (params.kind && params.kind !== kept.kind)) return;
            setKind(kept.kind);
            setKeptModel(kept.modelId);
            setTyped(own => ({ [kept.kind]: kept.prompt, ...own }));
        });
        return () => { alive = false; };
    }, [params.kind]);

    // A kept model that has since been withdrawn gives way to the current starter; its name and price are on screen.
    const [changing, setChanging] = useState(false);
    const candidates = (models ?? []).filter(m => !m.gated && Number.isSafeInteger(m.credits) && m.credits >= 0 &&
        (kind === 'song' ? m.id === 'ace-step-1.5' : !!starterModel([m], kind)));
    const model = candidates.find(m => m.id === keptModel) ?? (kind === 'song' ? candidates[0] : toolModelForChoice(kind, candidates));
    const videoHelp = kind === 'video' && !keptModel ? hint : null;
    const prompt = typed[kind] ?? ((params.kind === 'video' && kind === 'video') || kind === 'song' ? '' : kind === 'video' ? t('create.firstGoal.example.video') : t('create.firstGoal.example.image'));
    const max = kind === 'song' ? 500 : Math.min(model ? textInput(model)?.max ?? GENERATION_PROMPT_MAX : GENERATION_PROMPT_MAX, GENERATION_PROMPT_MAX);
    // The same figure the signed-in form opens with: the catalog price at the model's first length.
    const price = model ? estimateCredits(model, model.durations[0] ?? null) : null;
    const ready = !!model && price !== null && !!prompt.trim() && prompt.length <= max;

    useAnnouncement(saveFailed ? t('tryCreate.saveFailed') : failed ? t('tryCreate.error') : models && !model ? t('tryCreate.unavailable') : model ? costLine(price ?? 0, 1, 0, price ?? 0) : null);

    const generate = async () => {
        if (!model || !ready || leaving.current) return;
        leaving.current = true;
        setSaving(true);
        setSaveFailed(false);
        const saved = await writeSignupDraft({ kind, modelId: model.id, prompt });
        leaving.current = false;
        setSaving(false);
        if (saved) router.push({ pathname: '/sign-in', params: { from: 'create' } });
        else setSaveFailed(true);
    };

    const browse = () => {
        if (leaving.current || saving) return;
        leaving.current = true;
        router.replace('/preview');
    };

    return (
        <KeyboardAvoidingView style={[styles.screen, { paddingTop: insets.top }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <OfflineBanner />
            <ScrollView
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={[styles.body, { paddingLeft: insets.left + ds.space.gutter, paddingRight: insets.right + ds.space.gutter, paddingBottom: insets.bottom + ds.space.xxl }]}
            >
                <Button variant="tertiary" size="sm" icon="arrowLeft" label={t('preview.back')} containerStyle={styles.back} onPress={() => (router.canGoBack() ? router.back() : router.replace('/preview'))} />
                {videoHelp === undefined ? <LoadingSkeleton label={t('common.loading')} variant="list" /> : <>
                    {kind !== 'song' && sampleFor(kind, model?.name) ? <CreateArtwork kind={kind} /> : null}
                    <Text variant="title1" accessibilityRole="header">{t('create.receipt.title')}</Text>
                    <SegmentedControl<SignupKind>
                        options={[{ value: 'song', label: t('create.firstGoal.audio') }, { value: 'image', label: t('tryCreate.kind.image') }, { value: 'video', label: t('tryCreate.kind.video') }]}
                        value={kind}
                        onChange={next => { edited.current = true; setKind(next); setKeptModel(null); }}
                    />
                    {candidates.length > 1 ? <Button variant="tertiary" label={t('paywallOffer.change')} accessibilityLabel={rawText([t('paywallOffer.change'), model?.name].filter(Boolean).join(' · '))} accessibilityState={{ expanded: changing }} onPress={() => setChanging(!changing)} /> : null}
                    {changing ? candidates.map(item => <Button key={item.id} variant="secondary"
                        label={rawText(item.name + ' · ' + t('app.create.cost', { count: String(estimateCredits(item, item.durations[0] ?? null)) }))}
                        onPress={() => { edited.current = true; setKeptModel(item.id); setChanging(false); }} />) : null}
                    {videoHelp ? <Text tone="secondary">{videoHelp.example}</Text> : null}
                    {/* iOS multiline inputs need the placeholder on their first native mount. */}
                    <TextField placeholder={videoHelp?.placeholder} style={styles.prompt} value={prompt} maxLength={max} multiline accessibilityLabel={t('mobile.prompt')} onChangeText={next => { edited.current = true; setTyped(own => ({ ...own, [kind]: next })); }} />
                    {model && price !== null && !failed ? <PriceReceipt item={[model.name, kind === 'video' ? model.capabilities?.presentation?.fixedDurationLabel ?? (model.durations[0] ? rawText(plural('form.seconds', model.durations[0])) : null) : null].filter(Boolean).join(' · ')} credits={price} /> : <Card style={styles.receipt}>
                        {failed ? (
                            <>
                                <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">{t('tryCreate.error')}</Text>
                                <Button variant="secondary" label={t('tryCreate.retry')} onPress={load} />
                            </>
                        ) : !models ? (
                            <LoadingSkeleton label={t('common.loading')} variant="list" />
                        ) : (
                            <><Text tone="secondary">{t('tryCreate.unavailable')}</Text>
                                <Button variant="secondary" label={t('tryCreate.retry')} onPress={load} /></>
                        )}
                    </Card>}
                    <Button label={price === null ? t('tryCreate.generate') : t('paywallOffer.createPrice', { credits: price })} accessibilityLabel={price === null ? t('tryCreate.generate') : rawText(`${t('tryCreate.generate')}. ${costLine(price, 1, 0, price)}`)} disabled={!ready} loading={saving} onPress={() => void generate()} />
                    <Text variant="footnote" tone="secondary">{t('tryCreate.next')}</Text>
                </>}
                <Button variant="secondary" label={t('onboarding.preview')} accessibilityHint={rawText(t('preview.browseHint'))} disabled={saving} onPress={browse} />
                {saveFailed ? <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">{t('tryCreate.saveFailed')}</Text> : null}
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const sheets = themedStyles((p) => ({
    screen: { flex: 1, backgroundColor: p.bg },
    body: { flexGrow: 1, gap: ds.space.md, paddingTop: ds.space.md },
    back: { alignSelf: 'flex-start' },
    prompt: { minHeight: 120, textAlignVertical: 'top' },
    receipt: { gap: ds.space.sm },
}));
