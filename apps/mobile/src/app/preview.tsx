import { useReleaseLaunchSplash } from '../lib/launchSplash';
import { rawText } from '../lib/i18n/translate';
import { Button, Icon, Text } from '../components/ui';
import { Image } from 'expo-image';
import { Redirect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, FlatList, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider';
import { touchTarget } from '../lib/a11y';
import { fetchTitlesPage, formatDuration, posterUrl, type CinemaTitle } from '../lib/cinema';
import { getLocale, t } from '../lib/i18n';
import { fetchPresets, presetPrice, type Preset } from '../lib/presets';
import { colors } from '../theme';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { captureEvent } from '../lib/analytics/events';
import { firstRunEnabled } from '../lib/signupDraft';
import { reopenPreAuthOnboarding } from '../lib/preAuthOnboarding';
import { captureIssue } from '../lib/crash';
import { hasPrivatePromptToken } from '../lib/privateTemplate';
import { useAnnouncement } from '../lib/useAnnouncement';
import { differentSourceLanguage, previewSynopsisParts, TEMPLATE_CATALOG_SOURCE_LANGUAGE } from '../lib/previewContent';

type Tab = 'templates' | 'cinema';
type PreviewRow = { kind: 'template'; value: Preset } | { kind: 'cinema'; value: CinemaTitle };

// Browse before an account: templates and the Cinema list, from public data only. Playing, creating and buying ask to sign
// in. A signed-in person has no use for this screen and is sent to the app.
export default function Preview() {
    const { status } = useAuth();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    useReleaseLaunchSplash(status === 'signedOut');
    const leaving = useRef(false);
    // Back awaits a keychain write; by then the person may have signed in or left this screen.
    const current = useRef({ mounted: true, status });
    current.current.status = status;
    useEffect(() => { current.current.mounted = true; return () => { current.current.mounted = false; }; }, []);
    const stillHere = () => current.current.mounted && current.current.status === 'signedOut';
    const [tab, setTab] = useState<Tab>('templates');
    const [presets, setPresets] = useState<Preset[] | null>(null);
    const [titles, setTitles] = useState<CinemaTitle[] | null>(null);
    const [presetFailed, setPresetFailed] = useState(false);
    const [cinemaFailed, setCinemaFailed] = useState(false);
    const [selected, setSelected] = useState<{ tab: Tab; id: string } | null>(null);

    const loadPresets = useCallback(() => {
        setPresets(null);
        setPresetFailed(false);
        fetchPresets()
            .then(data => { if (current.current.mounted && current.current.status === 'signedOut') setPresets(data); })
            .catch(() => { if (current.current.mounted && current.current.status === 'signedOut') setPresetFailed(true); });
    }, []);
    const loadCinema = useCallback(() => {
        setTitles(null);
        setCinemaFailed(false);
        fetchTitlesPage(null)
            .then(page => { if (current.current.mounted && current.current.status === 'signedOut') setTitles([...page.titles]); })
            .catch(() => { if (current.current.mounted && current.current.status === 'signedOut') setCinemaFailed(true); });
    }, []);

    useEffect(() => {
        if (status !== 'signedOut') return;
        captureEvent('guest_browse_viewed');
        loadPresets();
        loadCinema();
    }, [loadCinema, loadPresets, status]);

    const goBack = useCallback(async () => {
        if (status !== 'signedOut' || leaving.current) return;
        leaving.current = true;
        try {
            if (router.canGoBack()) router.back();
            else {
                const reopened = await reopenPreAuthOnboarding();
                if (!stillHere()) return;
                if (reopened) router.replace('/onboarding');
                else captureIssue('onboarding_reopen_failed', { source: 'preview' });
            }
        } finally {
            leaving.current = false;
        }
    }, [router, status]);

    useEffect(() => {
        if (status !== 'signedOut') return;
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            void goBack();
            return true;
        });
        return () => subscription.remove();
    }, [goBack, status]);

    // While Back is reopening onboarding, going forward would hand on half-rewritten answers.
    const signIn = () => { if (!leaving.current) router.push({ pathname: '/sign-in', params: { from: 'preview' } }); };
    const loading = tab === 'templates' ? presets === null : titles === null;
    const failed = tab === 'templates' ? presetFailed : cinemaFailed;
    const empty = !loading && !failed && (tab === 'templates' ? presets?.length === 0 : titles?.length === 0);
    const retry = tab === 'templates' ? loadPresets : loadCinema;
    const toggle = (next: { tab: Tab; id: string }) => setSelected(current => current?.tab === next.tab && current.id === next.id ? null : next);
    const rows: PreviewRow[] = tab === 'templates'
        ? (presets ?? []).slice(0, 30).map(value => ({ kind: 'template', value }))
        : (titles ?? []).map(value => ({ kind: 'cinema', value }));
    const loadingMessage = status === 'signedOut' && loading && !failed ? t(tab === 'templates' ? 'preview.loading.templates' : 'preview.loading.cinema') : null;
    useAnnouncement(loadingMessage, { onMount: true });
    if (status === 'signedIn') return <Redirect href="/" />;
    return (
        <View style={[styles.screen, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
            <View style={styles.bar}>
                <Pressable accessibilityRole="button" accessibilityLabel={t('preview.back')} style={[touchTarget, styles.back]} onPress={() => void goBack()}>
                    <Icon name="arrowLeft" size={24} tint={styles.backText.color} />
                </Pressable>
                <Text variant="inherit" style={styles.barTitle} accessibilityRole="header">{t('preview.title')}</Text>
                <View style={styles.barSpacer} />
            </View>
            <View style={styles.tabs}>
                {(['templates', 'cinema'] as const).map((k) => (
                    <Pressable
                        key={k}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: tab === k }}
                        style={[touchTarget, styles.tab, tab === k && styles.tabOn]}
                        onPress={() => setTab(k)}
                    >
                        <Text variant="inherit" numberOfLines={2} style={[styles.tabText, tab === k && styles.tabTextOn]}>{t(k === 'templates' ? 'preview.tab.templates' : 'preview.tab.cinema')}</Text>
                    </Pressable>
                ))}
            </View>
            <FlatList<PreviewRow>
                style={styles.scroll}
                contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 16 }]}
                data={rows}
                keyExtractor={item => `${item.kind}:${item.value.id}`}
                ItemSeparatorComponent={() => <View style={styles.separator} />}
                ListHeaderComponent={<View style={styles.listHeader}>
                    <Text variant="inherit" style={styles.heading} accessibilityRole="header">{t(tab === 'templates' ? 'preview.templates.heading' : 'preview.cinema.heading')}</Text>
                    {loadingMessage ? <View style={styles.loadingState}>
                        <Text variant="inherit" style={styles.note} accessibilityLiveRegion="polite">{loadingMessage}</Text>
                        <LoadingSkeleton label={loadingMessage} variant="posters" />
                    </View> : null}
                    {failed ? <View style={styles.state}>
                        <Text variant="inherit" style={styles.note} accessibilityRole="alert" accessibilityLiveRegion="polite">{t('preview.error')}</Text>
                        <Button variant="secondary" label={t('preview.retry')} onPress={retry} />
                    </View> : null}
                    {empty ? <Text variant="inherit" style={styles.note}>{t(tab === 'templates' ? 'preview.templates.empty' : 'preview.cinema.empty')}</Text> : null}
                </View>}
                renderItem={({ item }) => item.kind === 'template'
                    ? <TemplatePreview preset={item.value} expanded={selected?.tab === 'templates' && selected.id === item.value.id} onToggle={() => toggle({ tab: 'templates', id: item.value.id })} onSignIn={signIn} />
                    : <CinemaPreview title={item.value} expanded={selected?.tab === 'cinema' && selected.id === item.value.id} onToggle={() => toggle({ tab: 'cinema', id: item.value.id })} onSignIn={signIn} />}
                ListFooterComponent={<View style={styles.footer}>
                    {firstRunEnabled() ? (
                        <Pressable accessibilityRole="button" accessibilityLabel={t('tryCreate.open')} style={[styles.primary, touchTarget]} onPress={() => { if (!leaving.current) router.push('/try-create'); }}>
                            <Text variant="inherit" style={styles.primaryText}>{t('tryCreate.open')}</Text>
                        </Pressable>
                    ) : null}
                    <Text variant="inherit" style={styles.note}>{t('preview.footer')}</Text>
                    {/* One primary action: with Try Create above, sign-in steps back. */}
                    <Pressable accessibilityRole="button" accessibilityLabel={t('preview.signIn')} style={[firstRunEnabled() ? styles.secondary : styles.primary, touchTarget]} onPress={signIn}>
                        <Text variant="inherit" style={firstRunEnabled() ? styles.secondaryText : styles.primaryText}>{t('preview.signIn')}</Text>
                    </Pressable>
                </View>}
            />
        </View>
    );
}

// Template pictures are phone-shaped with the head near the top, so their card is tall and any crop is taken from the bottom.
function Poster({ uri, label, tall }: { uri: string | null; label: string; tall: boolean }) {
    const [failed, setFailed] = useState(!uri);
    useEffect(() => setFailed(!uri), [uri]);
    return <View style={[styles.poster, tall && styles.posterTall]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.posterFallback}><Icon name="image" size={28} /><Text variant="footnote" tone="secondary">{t('preview.posterUnavailable')}</Text></View>
        {uri && !failed ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top" accessibilityLabel={label} accessibilityIgnoresInvertColors onError={() => setFailed(true)} /> : null}
    </View>;
}

function TemplatePreview({ preset, expanded, onToggle, onSignIn }: { preset: Preset; expanded: boolean; onToggle: () => void; onSignIn: () => void }) {
    const prompt = preset.sourcePrompt ?? preset.prompt;
    const promptPrivate = preset.promptPrivate === true || hasPrivatePromptToken(preset.prompt) || hasPrivatePromptToken(preset.sourcePrompt);
    return <View style={styles.card}>
        <Pressable accessibilityRole="button" accessibilityLabel={rawText(`${preset.title}, ${presetPrice(preset)}`)} accessibilityHint={t('preview.detailHint')} accessibilityState={{ expanded }} onPress={onToggle}>
            <Poster uri={preset.posterUrl} label={preset.title} tall />
            <Text variant="inherit" style={styles.cardTitle} numberOfLines={2}>{preset.title}</Text>
            <Text variant="inherit" style={styles.cardMeta}>{presetPrice(preset)}</Text>
        </Pressable>
        {expanded ? <View style={styles.detail}>
            <Text variant="bodyStrong">{preset.modelName}</Text>
            <SourceLanguage code={TEMPLATE_CATALOG_SOURCE_LANGUAGE} />
            {preset.needs ? <Text tone="secondary">{preset.needs}</Text> : null}
            <Text tone="secondary" numberOfLines={4}>{promptPrivate ? t('preview.promptPrivate') : prompt}</Text>
            <Button variant="secondary" label={t('preview.signInToUse')} onPress={onSignIn} />
        </View> : null}
    </View>;
}

function CinemaPreview({ title, expanded, onToggle, onSignIn }: { title: CinemaTitle; expanded: boolean; onToggle: () => void; onSignIn: () => void }) {
    const meta = [title.creator, formatDuration(title.durationSeconds)].filter(Boolean).join(' · ');
    return <View style={styles.card}>
        <Pressable accessibilityRole="button" accessibilityLabel={rawText(title.title)} accessibilityHint={t('preview.detailHint')} accessibilityState={{ expanded }} onPress={onToggle}>
            <Poster uri={posterUrl(title.id)} label={t('cinema.posterfor', { value1: title.title })} tall={false} />
            <Text variant="inherit" style={styles.cardTitle} numberOfLines={2}>{title.title}</Text>
            {meta ? <Text variant="inherit" style={styles.cardMeta}>{meta}</Text> : null}
        </Pressable>
        {expanded ? <View style={styles.detail}>
            <SourceLanguage code={title.language} />
            {title.synopsis ? <Synopsis value={title.synopsis} /> : null}
            <Button variant="secondary" label={t('preview.signInToWatch')} onPress={onSignIn} />
        </View> : null}
    </View>;
}

function SourceLanguage({ code }: { code: string | null | undefined }) {
    const language = differentSourceLanguage(code, getLocale());
    return language ? <Text variant="footnote" tone="secondary" testID="preview-source-language">{t('preview.originalLanguage', { value1: language.name })}</Text> : null;
}

function Synopsis({ value }: { value: string }) {
    return <View style={styles.synopsis}>
        {previewSynopsisParts(value).map((part, index) => part.kind === 'text'
            ? <Text key={index} tone="secondary" style={styles.synopsisText}>{part.value}</Text>
            : <Pressable key={index} accessibilityRole="link" accessibilityLabel={t('preview.licenceLink', { value1: part.host })}
                style={styles.licenceLink} onPress={() => void Linking.openURL(part.href).catch(() => undefined)}>
                <Text variant="footnote" style={styles.licenceLinkText}>{t('preview.licenceLink', { value1: part.host })}</Text>
            </Pressable>)}
    </View>;
}

// On a tablet or in landscape the tabs, headings, cards and Sign in stay one column.
const column = { width: '100%', maxWidth: 512, alignSelf: 'center' } as const;

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    bar: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
    back: { width: 48, height: 48, minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    barSpacer: { width: 48, height: 48 },
    backText: { color: colors.text, fontSize: 32, lineHeight: 36 },
    barTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
    tabs: { ...column, flexDirection: 'row', gap: 8, padding: 16, paddingBottom: 0 },
    tab: { flex: 1, minHeight: 60, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    tabOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    tabText: { width: '100%', minHeight: 44, color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: '600', textAlign: 'center', textAlignVertical: 'center' },
    tabTextOn: { color: colors.accentInk },
    scroll: { flex: 1 },
    body: { ...column, flexGrow: 1, padding: 16 },
    listHeader: { gap: 12, marginBottom: 12 },
    separator: { height: 12 },
    heading: { color: colors.text, fontSize: 20, fontWeight: '700' },
    card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
    poster: { aspectRatio: 16 / 9, backgroundColor: colors.border, overflow: 'hidden' },
    posterTall: { aspectRatio: 4 / 5 },
    posterFallback: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', gap: 6 },
    cardTitle: { color: colors.text, fontSize: 16, fontWeight: '600', padding: 10, paddingBottom: 2 },
    cardMeta: { color: colors.money, fontSize: 14, paddingHorizontal: 10, paddingBottom: 10 },
    note: { color: colors.body, fontSize: 15, lineHeight: 22 },
    loadingState: { gap: 10 },
    detail: { padding: 12, paddingTop: 4, gap: 10, borderTopWidth: 1, borderTopColor: colors.border },
    synopsis: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: 4 },
    synopsisText: { flexShrink: 1 },
    licenceLink: { minHeight: 44, justifyContent: 'center', flexShrink: 1 },
    licenceLinkText: { color: colors.accent, fontWeight: '700', textDecorationLine: 'underline' },
    state: { gap: 10 },
    footer: { marginTop: 8, paddingTop: 16, gap: 8, borderTopWidth: 1, borderTopColor: colors.border },
    primary: { backgroundColor: colors.accent, borderRadius: 12, alignItems: 'center', paddingHorizontal: 16 },
    primaryText: { color: colors.accentInk, fontSize: 17, fontWeight: '700' },
    secondary: { borderRadius: 12, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', paddingHorizontal: 16 },
    secondaryText: { color: colors.text, fontSize: 17, fontWeight: '700' },
});
