import { useReleaseLaunchSplash } from '../lib/launchSplash';
import { rawText } from '../lib/i18n/translate';
import { Icon, Text } from '../components/ui';
import { Image } from 'expo-image';
import { Redirect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider';
import { touchTarget } from '../lib/a11y';
import { fetchTitlesPage, posterUrl, type CinemaTitle } from '../lib/cinema';
import { t } from '../lib/i18n';
import { fetchPresets, presetPrice, type Preset } from '../lib/presets';
import { colors } from '../theme';
import { LoadingSkeleton } from '../components/LoadingSkeleton';
import { captureEvent } from '../lib/analytics/events';
import { firstRunEnabled } from '../lib/signupDraft';
import { reopenPreAuthOnboarding } from '../lib/preAuthOnboarding';
import { captureIssue } from '../lib/crash';

type Tab = 'templates' | 'cinema';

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
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (status !== 'signedOut') return;
        captureEvent('guest_browse_viewed');
        let alive = true;
        fetchPresets()
            .then((p) => alive && setPresets(p))
            .catch(() => alive && setFailed(true));
        fetchTitlesPage(null)
            .then((page) => alive && setTitles([...page.titles]))
            .catch(() => alive && setFailed(true));
        return () => {
            alive = false;
        };
    }, [status]);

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

    if (status === 'signedIn') return <Redirect href="/" />;

    // While Back is reopening onboarding, going forward would hand on half-rewritten answers.
    const signIn = () => { if (!leaving.current) router.push({ pathname: '/sign-in', params: { from: 'preview' } }); };
    const tryCreate = () => { if (!leaving.current) router.push('/try-create'); };
    const loading = tab === 'templates' ? presets === null : titles === null;
    return (
        <View style={[styles.screen, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
            <View style={styles.bar}>
                <Pressable accessibilityRole="button" accessibilityLabel={t('preview.back')} style={[styles.back, touchTarget]} onPress={() => void goBack()}>
                    <Icon name="arrowLeft" size={24} tint={styles.backText.color} />
                </Pressable>
                <Text variant="inherit" style={styles.barTitle} accessibilityRole="header">{t('preview.title')}</Text>
                <View style={styles.back} />
            </View>
            <View style={styles.tabs}>
                {(['templates', 'cinema'] as const).map((k) => (
                    <Pressable
                        key={k}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: tab === k }}
                        style={[styles.tab, tab === k && styles.tabOn, touchTarget]}
                        onPress={() => setTab(k)}
                    >
                        <Text variant="inherit" style={[styles.tabText, tab === k && styles.tabTextOn]}>{t(k === 'templates' ? 'preview.tab.templates' : 'preview.tab.cinema')}</Text>
                    </Pressable>
                ))}
            </View>
            <ScrollView contentContainerStyle={styles.body}>
                <Text variant="inherit" style={styles.heading} accessibilityRole="header">{t(tab === 'templates' ? 'preview.templates.heading' : 'preview.cinema.heading')}</Text>
                {loading && !failed ? <LoadingSkeleton label={t('common.loading')} variant="posters" /> : null}
                {failed && loading ? <Text variant="inherit" style={styles.note}>{t('preview.error')}</Text> : null}
                {tab === 'templates'
                    ? (presets ?? []).slice(0, 30).map((p) => (
                          <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={rawText(`${p.title}, ${presetPrice(p)}`)} accessibilityHint={t('preview.signInHint')} style={styles.card} onPress={signIn}>
                              {p.posterUrl ? <Image source={{ uri: p.posterUrl }} style={styles.poster} contentFit="cover" accessibilityIgnoresInvertColors /> : <View style={styles.poster} />}
                              <Text variant="inherit" style={styles.cardTitle} numberOfLines={2}>{p.title}</Text>
                              <Text variant="inherit" style={styles.cardMeta}>{presetPrice(p)}</Text>
                          </Pressable>
                      ))
                    : (titles ?? []).map((c) => (
                          <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={rawText(c.title)} accessibilityHint={t('preview.signInHint')} style={styles.card} onPress={signIn}>
                              <Image source={{ uri: posterUrl(c.id) }} style={styles.poster} contentFit="cover" accessibilityIgnoresInvertColors />
                              <Text variant="inherit" style={styles.cardTitle} numberOfLines={2}>{c.title}</Text>
                              {c.creator ? <Text variant="inherit" style={styles.cardMeta}>{c.creator}</Text> : null}
                          </Pressable>
                      ))}
            </ScrollView>
            <View style={[styles.footer, { paddingBottom: 16 + insets.bottom }]}>
                {firstRunEnabled() ? (
                    <Pressable accessibilityRole="button" style={[styles.primary, touchTarget]} onPress={tryCreate}>
                        <Text variant="inherit" style={styles.primaryText}>{t('tryCreate.open')}</Text>
                    </Pressable>
                ) : null}
                <Text variant="inherit" style={styles.note}>{t('preview.footer')}</Text>
                {/* One primary action: with Try Create above, sign-in steps back. */}
                <Pressable accessibilityRole="button" style={[firstRunEnabled() ? styles.secondary : styles.primary, touchTarget]} onPress={signIn}>
                    <Text variant="inherit" style={firstRunEnabled() ? styles.secondaryText : styles.primaryText}>{t('preview.signIn')}</Text>
                </Pressable>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
    back: { width: 44, alignItems: 'center', justifyContent: 'center' },
    backText: { color: colors.text, fontSize: 32, lineHeight: 36 },
    barTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
    tabs: { flexDirection: 'row', gap: 8, padding: 16, paddingBottom: 0 },
    tab: { flex: 1, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center' },
    tabOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    tabText: { color: colors.text, fontSize: 16, fontWeight: '600' },
    tabTextOn: { color: colors.accentInk },
    body: { padding: 16, gap: 12 },
    heading: { color: colors.text, fontSize: 20, fontWeight: '700' },
    card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
    poster: { height: 160, backgroundColor: colors.border },
    cardTitle: { color: colors.text, fontSize: 16, fontWeight: '600', padding: 10, paddingBottom: 2 },
    cardMeta: { color: colors.money, fontSize: 14, paddingHorizontal: 10, paddingBottom: 10 },
    note: { color: colors.body, fontSize: 15, lineHeight: 22 },
    footer: { padding: 16, gap: 8, borderTopWidth: 1, borderTopColor: colors.border },
    primary: { backgroundColor: colors.accent, borderRadius: 12, alignItems: 'center', paddingHorizontal: 16 },
    primaryText: { color: colors.accentInk, fontSize: 17, fontWeight: '700' },
    secondary: { borderRadius: 12, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', paddingHorizontal: 16 },
    secondaryText: { color: colors.text, fontSize: 17, fontWeight: '700' },
});
