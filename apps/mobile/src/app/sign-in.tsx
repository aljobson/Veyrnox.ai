import { useReleaseLaunchSplash } from '../lib/launchSplash';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Link, useCanGoBack, useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth } from '../auth/AuthProvider';
import { MascotWordmark } from '../components/MascotWordmark';
import { SignedInRedirect } from '../components/SignedInRedirect';
import { Button, Text, AuthProviderButton, themedStyles, useThemedStyles } from '../components/ui';
import { ConsentRow } from '../components/ui/ConsentRow';
import { DEV_MOCK } from '../lib/config';
import { ds, colors, vividHue } from '../theme';
import { t } from '../lib/i18n';
import { playSelection } from '../lib/haptics';
import { captureEvent } from '../lib/analytics/events';
import { useAnnouncement } from '../lib/useAnnouncement';
import { reopenPreAuthOnboarding } from '../lib/preAuthOnboarding';
import { captureIssue } from '../lib/crash';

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
            {showBack ? (
                <View style={{ paddingLeft: insets.left + ds.space.gutter, paddingRight: insets.right + ds.space.gutter }}>
                    <Button variant="tertiary" size="sm" icon="arrowLeft" label={t('preview.back')}
                        onPress={() => void goBack()} containerStyle={styles.backButton} />
                </View>
            ) : null}
            <ScrollView
                style={styles.scroll}
                contentContainerStyle={[styles.screen, {
                    paddingTop: ds.space.lg,
                    paddingRight: insets.right + ds.space.gutter,
                    paddingBottom: insets.bottom + ds.space.xxl,
                    paddingLeft: insets.left + ds.space.gutter,
                }]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
            >
                <View style={styles.hero}>
                    {!creating ? <Text variant="caption" tone="accent">{t('signIn.kicker')}</Text> : null}
                    <MascotWordmark fontSize={32} />
                    <Text variant="display">{creating ? t('tryCreate.signUpTitle') : t('signIn.title')}</Text>
                    <Text tone="secondary">{creating ? t('tryCreate.signUpBody') : t('signIn.subtitle')}</Text>
                    {!creating ? (
                        <View style={styles.promiseRow} accessibilityLabel={t('signIn.promiseLabel')}>
                            <View accessible accessibilityLabel={t('signIn.photo')} style={[styles.promiseTile, styles.promisePhoto]}>
                                <View pointerEvents="none" style={[styles.promiseGlow, styles.promisePhotoGlow]} />
                                <Text style={styles.promiseEmoji} accessibilityElementsHidden importantForAccessibility="no">📸</Text>
                                <Text variant="footnote" style={styles.promiseText}>{t('signIn.photo')}</Text>
                            </View>
                            <View accessible accessibilityLabel={t('signIn.video')} style={[styles.promiseTile, styles.promiseVideo]}>
                                <View pointerEvents="none" style={[styles.promiseGlow, styles.promiseVideoGlow]} />
                                <Text style={styles.promiseEmoji} accessibilityElementsHidden importantForAccessibility="no">🎬</Text>
                                <Text variant="footnote" style={styles.promiseText}>{t('signIn.video')}</Text>
                            </View>
                            <View accessible accessibilityLabel={t('signIn.idea')} style={[styles.promiseTile, styles.promiseIdea]}>
                                <View pointerEvents="none" style={[styles.promiseGlow, styles.promiseIdeaGlow]} />
                                <Text style={styles.promiseEmoji} accessibilityElementsHidden importantForAccessibility="no">✨</Text>
                                <Text variant="footnote" style={styles.promiseText}>{t('signIn.idea')}</Text>
                            </View>
                        </View>
                    ) : null}
                </View>
                {!compact ? (
                    <Link href="/preview" asChild>
                        <Button variant="secondary" label={t('preview.browse')} accessibilityRole="link" accessibilityHint={t('preview.browseHint')} />
                    </Link>
                ) : null}
                <View style={styles.authCard}>
                    <Text variant="title2">{t('signIn.choose')}</Text>
                    <ConsentRow agreed={agreed} onChange={setAgreed} />
                    <Text variant="footnote" tone={agreed ? 'accent' : 'tertiary'}>
                        {t(agreed ? 'signIn.ready' : 'signIn.tickFirst')}
                    </Text>
                    <Button variant="tertiary" icon="key" label={t('passkey.signIn')} disabled={blocked} onPress={() => router.push('/passkey')} />
                    <AuthProviderButton
                        provider="apple"
                        consent={agreed}
                        busy={busy}
                        nativeAvailable={appleNativeAvailable}
                        onPress={() => void run(appleNativeAvailable ? signInWithApple : () => signInWithOAuth('apple'))}
                    />
                    <AuthProviderButton provider="google" consent={agreed} busy={busy} onPress={() => void run(() => signInWithOAuth('google'))} />
                    <AuthProviderButton
                        provider="email"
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
                {busy ? <ActivityIndicator color={colors.accent} accessibilityLabel={t('signIn.busy')} /> : null}
                {error ? (
                    <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
                        {error}
                    </Text>
                ) : null}
            </ScrollView>
        </View>
    );
}

const sheets = themedStyles((p, _ramp, scheme) => ({
    frame: { flex: 1, backgroundColor: p.bg },
    scroll: { flex: 1 },
    backButton: { alignSelf: 'flex-start' },
    screen: { flexGrow: 1, gap: ds.space.lg },
    hero: { gap: ds.space.sm },
    promiseRow: { flexDirection: 'row', gap: ds.space.sm, marginTop: ds.space.sm },
    promiseTile: { flex: 1, minWidth: 0, minHeight: 96, overflow: 'hidden', justifyContent: 'space-between', padding: ds.space.sm, borderRadius: ds.radius.lg, borderWidth: 1 },
    promisePhoto: { backgroundColor: vividHue('pink', scheme).fill, borderColor: vividHue('pink', scheme).edge },
    promiseVideo: { backgroundColor: vividHue('purple', scheme).fill, borderColor: vividHue('purple', scheme).edge },
    promiseIdea: { backgroundColor: vividHue('blue', scheme).fill, borderColor: vividHue('blue', scheme).edge },
    promiseGlow: { position: 'absolute', width: 72, height: 72, borderRadius: 36, top: -34, right: -30, opacity: 0.38 },
    promisePhotoGlow: { backgroundColor: vividHue('pink', scheme).glow },
    promiseVideoGlow: { backgroundColor: vividHue('purple', scheme).glow },
    promiseIdeaGlow: { backgroundColor: vividHue('blue', scheme).glow },
    promiseEmoji: { fontSize: 22, lineHeight: 28 },
    promiseText: { color: '#FFFFFF', fontWeight: '800' },
    authCard: { gap: ds.space.sm, padding: ds.space.md, borderRadius: ds.radius.xl, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
}));
