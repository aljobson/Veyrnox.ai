import { useReleaseLaunchSplash } from '../lib/launchSplash';
import { useCallback, useEffect, useContext, useRef, useState } from 'react';
import { ActivityIndicator, Animated, BackHandler, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Link, useCanGoBack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../auth/AuthProvider';
import { AuthWaveStatusBar, AuthWaveStrip, AuthWaves } from '../components/AuthWaves';
import { AuthIntro, claimAuthIntro } from '../components/AuthIntro';
import { Logo } from '../components/Logo';
import { SignedInRedirect } from '../components/SignedInRedirect';
import { VeyCharacter } from '../components/VeyCharacter';
import { Button, Icon, Text, AuthProviderButton, themedStyles, useThemedStyles } from '../components/ui';
import { FontStatus } from '../components/ui/FontStatus';
import { ConsentRow } from '../components/ui/ConsentRow';
import { DEV_MOCK } from '../lib/config';
import { ds, colors, fonts, loginLook } from '../theme';
import { WAVE_EDGE_ROOM, WAVE_INK, WAVE_INK_MUTED, WAVE_MARK_ACCENT, waveBandHeight } from '../lib/authWaves';
import { t } from '../lib/i18n';
import { playSelection } from '../lib/haptics';
import { captureEvent } from '../lib/analytics/events';
import { useAnnouncement } from '../lib/useAnnouncement';
import { reopenPreAuthOnboarding } from '../lib/preAuthOnboarding';
import { captureIssue } from '../lib/crash';

// Decoration only: the words beside it say the same, so a screen reader skips it. It keeps its size beside large text.
function Emoji({ children }: { children: string }) {
    return <Text variant="title2" tone="primary" accessible={false} accessibilityElementsHidden importantForAccessibility="no" accessibilityRole="none" maxFontSizeMultiplier={1.2}>{children}</Text>;
}

// The mark and name on the waves: white, with the brand's aqua, in both modes.
const WAVE_LOGO = { ...colors, text: WAVE_INK, accent: WAVE_MARK_ACCENT };

const HEADER_LOGO_SIZE = 60;
const HEADER_VEY_WIDTH = 64;

export default function SignIn() {
    const { appleNativeAvailable, signInWithApple, signInWithOAuth, signInWithEmail, status } = useAuth();
    const router = useRouter();
    const { from } = useLocalSearchParams<{ from?: string }>();
    useReleaseLaunchSplash(status === 'signedOut');
    const leaving = useRef(false);
    // Back awaits a keychain write; by then the person may have signed in or left this screen.
    const current = useRef({ mounted: true, status });
    current.current.status = status;
    useEffect(() => { current.current.mounted = true; return () => { current.current.mounted = false; }; }, []);
    const stillHere = () => current.current.mounted && current.current.status === 'signedOut';
    const canGoBack = useCanGoBack();
    const showBack = status === 'signedOut' && (canGoBack || ['preview', 'create', 'onboarding', 'existing'].includes(from ?? ''));
    const personalised = from === 'onboarding';
    const creating = from === 'create';
    const compact = personalised || creating || from === 'existing' || from === 'preview';
    const entrySource = personalised ? 'personalised' : from === 'existing' ? 'existing' : from === 'preview' || creating ? 'preview' : 'direct';
    const insets = useSafeAreaInsets();
    const styles = useThemedStyles(sheets);
    const [busy, setBusy] = useState(false);
    const running = useRef(false);
    const [error, setError] = useState<string | null>(null);
    const [agreed, setAgreed] = useState(false);
    const blocked = busy || !agreed;
    // The waves sit behind the heading and leave with it when the page scrolls. Their height follows the measured heading.
    const scrollY = useRef(new Animated.Value(0)).current;
    const [scrollTop, setScrollTop] = useState(0);
    const [headBottom, setHeadBottom] = useState(0);
    // The intro shows the name in the brand face, so it waits for that face. If it never loads, the intro gives up by itself.
    const brandFontReady = useContext(FontStatus).has(fonts.displayBlack);
    const [playIntro] = useState(() => from === undefined && claimAuthIntro());
    const [revealed, setRevealed] = useState(!playIntro);
    const [introDone, setIntroDone] = useState(!playIntro);
    useAnnouncement(agreed ? t('signIn.ready') : null, { everywhere: true });
    useEffect(() => { if (status === 'signedOut') captureEvent('sign_in_started', { source: entrySource }); }, [entrySource, status]);
    const goBack = useCallback(async () => {
        if (status !== 'signedOut' || leaving.current || running.current) return;
        leaving.current = true;
        // Reopening rewrites the answers a sign-in would hand to the account, so sign-in waits until Back has finished.
        setBusy(true);
        try {
            if (from === 'onboarding' || from === 'existing') {
                const reopened = await reopenPreAuthOnboarding();
                if (!stillHere()) return;
                if (!reopened) {
                    captureIssue('onboarding_reopen_failed', { source: 'sign-in' });
                    return;
                }
                if (router.canGoBack()) router.back();
                else router.replace('/onboarding');
            } else if (router.canGoBack()) router.back();
            else if (from === 'preview' || from === 'create') router.replace('/preview');
        } finally {
            leaving.current = false;
            if (current.current.mounted) setBusy(false);
        }
    }, [from, router, status]);
    useEffect(() => {
        if (!showBack) return;
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            void goBack();
            return true;
        });
        return () => subscription.remove();
    }, [goBack, showBack]);
    async function run(action: () => Promise<void>) {
        if (!agreed || busy || running.current || leaving.current) return;
        running.current = true;
        void playSelection();
        setBusy(true);
        setError(null);
        try {
            // A finished sign-in flips status, and the redirect below takes over; a cancelled one stays here.
            await action();
        } catch {
            setError(t('signIn.failed'));
        } finally {
            running.current = false;
            setBusy(false);
        }
    }

    if (status === 'signedIn') return <SignedInRedirect />;
    return (
        // The ScrollView starts below the status bar, so scrolled content never draws under the clock.
        <View style={[styles.frame, { paddingTop: insets.top }]}>
            <AuthWaveStatusBar />
            <AuthWaves shape={creating ? 'signUp' : 'signIn'} scrollY={scrollY} start={revealed && headBottom > 0}
                height={headBottom ? waveBandHeight(scrollTop - insets.top + headBottom - WAVE_EDGE_ROOM) : undefined} />
            <Animated.ScrollView
                style={styles.scroll}
                onLayout={event => setScrollTop(event.nativeEvent.layout.y)}
                onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
                scrollEventThrottle={16}
                contentContainerStyle={[styles.screen, {
                    paddingTop: ds.space.lg,
                    paddingRight: insets.right + ds.space.gutter,
                    paddingBottom: insets.bottom + ds.space.xxl,
                    paddingLeft: insets.left + ds.space.gutter,
                }]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                <View style={styles.head} onLayout={event => setHeadBottom(event.nativeEvent.layout.y + event.nativeEvent.layout.height)}>
                    {/* Back scrolls away with the heading: its white words must stay on the waves. */}
                    {showBack ? (
                        <Button variant="tertiary" size="sm" label={t('preview.back')}
                            onPress={() => void goBack()} containerStyle={styles.backButton}>
                            <Icon name="arrowLeft" size={20} tint={WAVE_INK} />
                            <Text variant="bodyStrong" style={styles.onWave}>{t('preview.back')}</Text>
                        </Button>
                    ) : null}
                    {/* The logo leads the heading and is larger than the words around it, so the waves do not outweigh it. */}
                    <Logo size={HEADER_LOGO_SIZE} palette={WAVE_LOGO} />
                    {!creating ? <Text variant="caption" style={styles.onWave}>{t('signIn.kicker')}</Text> : null}
                    <Text variant="display" style={styles.onWave}>{creating ? t('tryCreate.signUpTitle') : t('signIn.title')}</Text>
                    {/* The owner asked for Vey back on 2026-12-25. Vey is decoration here, so it adds no button above the consent box. */}
                    <View style={styles.welcomeRow}>
                        <Text style={styles.welcome}>{creating ? t('tryCreate.signUpBody') : t('signIn.subtitle')}</Text>
                        <VeyCharacter width={HEADER_VEY_WIDTH} mood="wave" />
                    </View>
                </View>
                {/* The owner chose this layout by picture on 2026-12-12 and the waves on 2026-12-20. On 2026-12-24 the owner found it
                    too colourful and asked for the brand colours. Keep it unless the owner asks for a change. loginLook.test.tsx pins it. */}
                    {!creating ? (
                        <View style={styles.promiseRow} accessibilityLabel={t('signIn.promiseLabel')}>
                            <View accessible accessibilityLabel={t('signIn.photo')} style={styles.promiseTile}>
                                <Emoji>📸</Emoji>
                                <Text variant="footnote" maxFontSizeMultiplier={1.2} style={styles.promiseText}>{t('signIn.photo')}</Text>
                            </View>
                            <View accessible accessibilityLabel={t('signIn.video')} style={styles.promiseTile}>
                                <Emoji>🎬</Emoji>
                                <Text variant="footnote" maxFontSizeMultiplier={1.2} style={styles.promiseText}>{t('signIn.video')}</Text>
                            </View>
                            <View accessible accessibilityLabel={t('signIn.idea')} style={styles.promiseTile}>
                                <Emoji>✨</Emoji>
                                <Text variant="footnote" maxFontSizeMultiplier={1.2} style={styles.promiseText}>{t('signIn.idea')}</Text>
                            </View>
                        </View>
                    ) : null}
                {!compact ? (
                    <Link href="/preview" asChild>
                        <Button variant="secondary" label={t('preview.browse')} accessibilityRole="link" accessibilityHint={t('preview.browseHint')} />
                    </Link>
                ) : null}
                <View style={styles.authCard}>
                    <Text variant="title2">{t('signIn.choose')}</Text>
                    <ConsentRow agreed={agreed} onChange={setAgreed} />
                    <Text variant="footnote" tone="secondary">{t('signIn.methodsBelow')}</Text>
                    <Text variant="footnote" tone="tertiary" style={agreed && styles.ready}>
                        {t(agreed ? 'signIn.ready' : 'signIn.tickFirst')}
                    </Text>
                    <AuthProviderButton
                        provider="apple"
                        look="login"
                        consent={agreed}
                        busy={busy}
                        nativeAvailable={appleNativeAvailable}
                        onPress={() => void run(appleNativeAvailable ? signInWithApple : () => signInWithOAuth('apple'))}
                    />
                    <AuthProviderButton provider="google" look="login" consent={agreed} busy={busy} onPress={() => void run(() => signInWithOAuth('google'))} />
                    <Button variant="secondary" label={t('passkey.signIn')} disabled={blocked} onPress={() => router.push('/passkey')}
                        accessibilityHint={agreed ? undefined : t('signIn.tickFirst')} style={styles.passkey} disabledStyle={styles.passkeyOff}>
                        <Emoji>🔑</Emoji>
                        <Text variant="bodyStrong" style={[styles.passkeyText, blocked && styles.passkeyWordsOff]}>{t('passkey.signIn')}</Text>
                    </Button>
                    <AuthProviderButton
                        provider="email"
                        look="login"
                        mark={<Emoji>✉️</Emoji>}
                        consent={agreed}
                        busy={busy}
                        onPress={() => {
                            if (blocked) return;
                            // Coming from Generate, the person is signing up, so email opens on that tab.
                            router.push(creating ? { pathname: '/email', params: { mode: 'signUp' } } : '/email');
                        }}
                    />
                </View>
                {!compact && DEV_MOCK ? (
                    <Button
                        variant="tertiary"
                        label={t('signIn.demo')}
                        disabled={blocked}
                        onPress={() => void run(() => signInWithEmail('demo@veyrnox.ai', 'demo-password', 'mock'))}
                    />
                ) : null}
                {busy ? <ActivityIndicator color={styles.ready.color} accessibilityLabel={t('signIn.busy')} /> : null}
                {error ? (
                    <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
                        {error}
                    </Text>
                ) : null}
            </Animated.ScrollView>
            <AuthWaveStrip />
            {introDone ? null : <AuthIntro ready={status === 'signedOut' && brandFontReady} onReveal={() => setRevealed(true)} onDone={() => setIntroDone(true)} />}
        </View>
    );
}

const sheets = themedStyles((p, _, scheme) => ({
    frame: { flex: 1, backgroundColor: p.bg },
    scroll: { flex: 1 },
    backButton: { alignSelf: 'flex-start' },
    screen: { flexGrow: 1, gap: ds.space.lg },
    head: { gap: ds.space.sm, paddingBottom: WAVE_EDGE_ROOM },
    onWave: { color: WAVE_INK },
    welcomeRow: { flexDirection: 'row', alignItems: 'center', gap: ds.space.md },
    welcome: { flex: 1, minWidth: 0, color: WAVE_INK_MUTED },
    ready: { color: loginLook.accent[scheme].accent },
    promiseRow: { flexDirection: 'row', gap: ds.space.sm },
    promiseTile: { flex: 1, minWidth: 0, minHeight: 92, justifyContent: 'space-between', gap: ds.space.sm, padding: ds.space.sm, borderRadius: ds.radius.lg, backgroundColor: loginLook.accent[scheme].wash },
    promiseText: { color: p.textPrimary, fontWeight: '700' },
    passkey: { borderWidth: 1, backgroundColor: p.bgElevated2, borderColor: p.borderStrong },
    passkeyText: { color: p.textPrimary, textAlign: 'center' },
    passkeyOff: { opacity: 1, borderColor: p.borderSubtle },
    passkeyWordsOff: { opacity: loginLook.offWordsOpacity },
    authCard: { gap: ds.space.sm, padding: ds.space.md, borderRadius: ds.radius.xl, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
}));
