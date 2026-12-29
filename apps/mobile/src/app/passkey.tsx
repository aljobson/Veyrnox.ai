import { useReleaseLaunchSplash } from '../lib/launchSplash';
import { Text as StatusText } from '../components/ui/Text';
import { useRouter } from 'expo-router';
import { SignedInRedirect } from '../components/SignedInRedirect';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { TurnstileView } from '../auth/TurnstileView';
import { CAPTCHA_FINISH_LIMIT_MS, CAPTCHA_LOAD_LIMIT_MS, useCaptchaLimit } from '../auth/useCaptchaLimit';
import type { TurnstileMessage } from '../lib/auth/turnstile';
import { AuthError } from '../lib/auth/supabaseAuth';
import { passkeyGate, passkeysServerAvailable, passkeySignInErrorKey } from '../lib/passkeys';
import { touchTarget } from '../lib/a11y';
import { t } from '../lib/i18n';
import { colors, fonts } from '../theme';

export default function PasskeyAuth() {
    const { status } = useAuth();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    useReleaseLaunchSplash(status === 'signedOut');
    if (status === 'signedIn') return <SignedInRedirect />;
    return (
        <ScrollView style={styles.screen} contentContainerStyle={[styles.body, {
            paddingTop: insets.top + 24,
            paddingRight: insets.right + 24,
            paddingBottom: insets.bottom + 24,
            paddingLeft: insets.left + 24,
        }]}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('public.vey.back')} style={touchTarget} onPress={() => (router.canGoBack() ? router.back() : router.replace('/sign-in'))}>
                <Text style={styles.back}>{t('public.vey.back')}</Text>
            </Pressable>
            <Text accessibilityRole="header" style={styles.heading}>{t('passkey.title')}</Text>
            {passkeyGate() ? <PasskeyAttempt /> : <StatusText variant="inherit" style={styles.message} accessibilityLiveRegion="polite">{t('passkey.err.off')}</StatusText>}
        </ScrollView>
    );
}

function PasskeyAttempt() {
    const { signInWithPasskey } = useAuth();
    // A passkey lives on the device, so the first try carries no captcha. The check
    // appears only after the server refuses with captcha_failed.
    const [needCaptcha, setNeedCaptcha] = useState(false);
    const [captcha, setCaptcha] = useState<string | null>(null);
    const [captchaError, setCaptchaError] = useState(false);
    // Cloudflare is showing its box and waits for the person to tick it.
    const [captchaWaiting, setCaptchaWaiting] = useState(false);
    const [resetKey, setResetKey] = useState(0);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const inFlight = useRef(false);
    const { start: startCaptchaLimit, stop: stopCaptchaLimit } = useCaptchaLimit();

    useEffect(() => {
        if (!needCaptcha) return;
        startCaptchaLimit(CAPTCHA_LOAD_LIMIT_MS, () => setCaptchaError(true));
        return stopCaptchaLimit;
    }, [needCaptcha, resetKey, startCaptchaLimit, stopCaptchaLimit]);

    function onCaptcha(m: TurnstileMessage) {
        if (m.type === 'ready' || m.type === 'interactive') {
            // It can load after the time limit above, so an earlier "could not load" is no longer true.
            const waiting = m.type === 'interactive' && m.on;
            if (waiting) stopCaptchaLimit();
            else startCaptchaLimit(CAPTCHA_FINISH_LIMIT_MS, () => setCaptchaError(true));
            setCaptchaWaiting(waiting);
            if (m.type === 'ready' || waiting) setCaptchaError(false);
            return;
        }
        stopCaptchaLimit();
        setCaptchaWaiting(false);
        if (m.type === 'token') {
            setCaptcha(m.token);
            setCaptchaError(false);
        } else {
            setCaptcha(null);
            setCaptchaError(m.type !== 'expired');
        }
    }

    async function submit() {
        if (!passkeyGate() || inFlight.current || (needCaptcha && !captcha)) return;
        inFlight.current = true;
        setBusy(true);
        setMessage(null);
        const token = needCaptcha ? captcha : null;
        try {
            if (!(await passkeysServerAvailable())) {
                setMessage(t('passkey.err.off'));
                return;
            }
            await signInWithPasskey(token ?? undefined);
        } catch (err) {
            if (!token && err instanceof AuthError && err.code === 'captcha_failed') {
                setNeedCaptcha(true);
                setMessage(t('passkey.err.captcha'));
            } else {
                const key = passkeySignInErrorKey(err);
                if (key) setMessage(t(key));
            }
        } finally {
            if (token) {
                setCaptcha(null);
                setCaptchaError(false);
                setResetKey((k) => k + 1);
            }
            inFlight.current = false;
            setBusy(false);
        }
    }

    const ready = !busy && (!needCaptcha || captcha !== null);
    return <>
        {needCaptcha ? <TurnstileView resetKey={resetKey} onMessage={onCaptcha} /> : null}
        {needCaptcha && !captcha && !captchaError ? <Text style={styles.message}>{t(captchaWaiting ? 'email.securityFirst' : 'email.checking')}</Text> : null}
        {captchaError ? <StatusText variant="inherit" style={styles.error} accessibilityRole="alert">{t('email.captchaFailed')}</StatusText> : null}
        <Pressable accessibilityRole="button" accessibilityLabel={t('passkey.continue')} accessibilityState={{ busy, disabled: !ready }}
            disabled={!ready} style={[styles.submit, !ready && styles.off]} onPress={() => void submit()}>
            {busy ? <ActivityIndicator color={colors.accentInk} /> : <Text style={styles.submitText}>{t('passkey.continue')}</Text>}
        </Pressable>
        {busy ? <StatusText variant="inherit" style={styles.message} accessibilityLiveRegion="polite">{t('passkey.busy')}</StatusText> : null}
        {message ? <StatusText variant="inherit" style={styles.message} accessibilityLiveRegion="polite">{message}</StatusText> : null}
    </>;
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    body: { gap: 12 },
    heading: { color: colors.text, fontFamily: fonts.display, fontSize: 28 },
    back: { color: colors.accent },
    message: { color: colors.muted },
    error: { color: colors.danger },
    submit: { ...touchTarget, backgroundColor: colors.accent, borderRadius: 12, paddingVertical: 16, alignItems: 'center' },
    submitText: { color: colors.accentInk, fontWeight: '600', fontSize: 16 },
    off: { opacity: 0.4 },
});
