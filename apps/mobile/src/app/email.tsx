import { useReleaseLaunchSplash } from '../lib/launchSplash';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { SignedInRedirect } from '../components/SignedInRedirect';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { TurnstileView } from '../auth/TurnstileView';
import { CAPTCHA_FINISH_LIMIT_MS, CAPTCHA_LOAD_LIMIT_MS, useCaptchaLimit } from '../auth/useCaptchaLimit';
import { useAuth } from '../auth/AuthProvider';
import { AuthError, resendSignupEmail } from '../lib/auth/supabaseAuth';
import { emailAuthMessage, validateEmailForm } from '../lib/auth/emailForm';
import type { TurnstileMessage } from '../lib/auth/turnstile';
import { AuthWaveStatusBar, AuthWaveStrip, AuthWaves } from '../components/AuthWaves';
import { WAVE_EDGE_ROOM, WAVE_INK, WAVE_INK_MUTED, waveBandHeight } from '../lib/authWaves';
import { Button, Text, TextField, AuthProviderButton, SegmentedControl, Icon, themedStyles, useThemedStyles } from '../components/ui';
import { ds } from '../theme';
import { t } from '../lib/i18n';
import { playError, playSelection, playSuccess } from '../lib/haptics';

type Mode = 'signIn' | 'signUp';

export default function EmailAuth() {
    const { status, appleNativeAvailable, signInWithApple, signInWithOAuth, signInWithEmail, signUpWithEmail } = useAuth();
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const asked = useLocalSearchParams<{ mode?: string }>().mode;
    const [mode, setMode] = useState<Mode>(asked === 'signUp' ? 'signUp' : 'signIn');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [captcha, setCaptcha] = useState<string | null>(null);
    const [captchaError, setCaptchaError] = useState(false);
    // Cloudflare's own error code (or load_failed / timeout), shown so a failing check can be reported precisely.
    const [captchaCode, setCaptchaCode] = useState<string | null>(null);
    // Cloudflare is showing its box and waits for the person to tick it.
    const [captchaWaiting, setCaptchaWaiting] = useState(false);
    const [resetKey, setResetKey] = useState(0);
    const [busy, setBusy] = useState(false);
    const [providerBusy, setProviderBusy] = useState<'apple' | 'google' | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const [messageTone, setMessageTone] = useState<'error' | 'success'>('error');
    const running = useRef(false);
    const [pendingEmail, setPendingEmail] = useState<string | null>(null);
    const [resends, setResends] = useState(0);
    const resendCount = useRef(0);
    // Bumped whenever the pending sign-up is cleared, so a late reply cannot touch a newer attempt.
    const attemptId = useRef(0);
    const [deadline, setDeadline] = useState(0);
    const [seconds, setSeconds] = useState(0);
    const emailRef = useRef<ComponentRef<typeof TextInput>>(null);
    const focusEmail = useRef(false);
    useEffect(() => {
        if (!deadline) return;
        const timer = setInterval(() => setSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000))), 1000);
        return () => clearInterval(timer);
    }, [deadline]);
    useEffect(() => {
        if (focusEmail.current && !pendingEmail) { focusEmail.current = false; emailRef.current?.focus(); }
    }, [pendingEmail]);
    function startCooldown() { setDeadline(Date.now() + 60000); setSeconds(60); }
    function clearPending() {
        attemptId.current += 1;
        setPendingEmail(null); setResends(0); resendCount.current = 0; setDeadline(0); setSeconds(0);
    }
    function changeAddress() {
        if (running.current || busy || providerBusy) return;
        focusEmail.current = true; clearPending(); setMode('signUp'); setPassword(''); setPasswordVisible(false);
        setMessage(null); setCaptcha(null); setResetKey(k => k + 1);
    }
    async function resend() {
        if (!pendingEmail || running.current || busy || providerBusy || Date.now() < deadline || resendCount.current >= 5) return;
        if (!captcha) { setMessageTone('error'); setMessage(t('email.securityFirst')); return; }
        running.current = true; setBusy(true);
        const attempt = attemptId.current;
        resendCount.current += 1; setResends(resendCount.current);
        try {
            await resendSignupEmail(pendingEmail, captcha);
            if (attempt !== attemptId.current) return;
            startCooldown(); setMessageTone('success'); setMessage(t('email.emailResent'));
        } catch (err) {
            if (attempt !== attemptId.current) return;
            const rate = err instanceof AuthError && (err.status === 429 || ['over_email_send_rate_limit', 'over_request_rate_limit'].includes(err.code));
            if (rate) startCooldown();
            setMessageTone('error'); setMessage(emailAuthMessage(rate ? 'over_request_rate_limit' : err instanceof AuthError ? err.code : 'unknown'));
        } finally {
            setCaptcha(null); setResetKey(k => k + 1); running.current = false; setBusy(false);
        }
    }
    const styles = useThemedStyles(sheets);
    // The waves sit behind the heading and leave with it when the page scrolls. Their height follows the measured heading.
    const [headBottom, setHeadBottom] = useState(0);
    const [passwordVisible, setPasswordVisible] = useState(false);
    const { start: startCaptchaLimit, stop: stopCaptchaLimit } = useCaptchaLimit();
    const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

    // The check never reported in: the page or Cloudflare did not load.
    useEffect(() => {
        setCaptchaWaiting(false);
        setCaptchaError(false);
        setCaptchaCode(null);
        startCaptchaLimit(CAPTCHA_LOAD_LIMIT_MS, captchaWentQuiet);
        return stopCaptchaLimit;
    }, [resetKey, startCaptchaLimit, stopCaptchaLimit]);
    function captchaWentQuiet() {
        setCaptchaCode('no_response');
        setCaptchaError(true);
    }

    // Sign-in tapped before the check finished: it runs by itself the moment a token arrives.
    const queuedSubmit = useRef(false);
    const submitRef = useRef<() => void>(() => {});
    useEffect(() => {
        if (captcha && queuedSubmit.current) {
            queuedSubmit.current = false;
            submitRef.current();
        }
    }, [captcha]);

    useReleaseLaunchSplash(status === 'signedOut');
    if (status === 'signedIn') return <SignedInRedirect />;

    function onCaptcha(m: TurnstileMessage) {
        if (m.type === 'ready' || m.type === 'interactive') {
            // It can load after the time limit above, so an earlier "could not load" is no longer true.
            const waiting = m.type === 'interactive' && m.on;
            if (waiting) stopCaptchaLimit();
            else startCaptchaLimit(CAPTCHA_FINISH_LIMIT_MS, captchaWentQuiet);
            setCaptchaWaiting(waiting);
            if (m.type === 'ready' || waiting) { setCaptchaError(false); setCaptchaCode(null); }
            if (waiting) setMessage((current) => (current === t('email.checking') ? t('email.securityFirst') : current));
            return;
        }
        stopCaptchaLimit();
        setCaptchaWaiting(false);
        if (m.type === 'token') {
            setCaptcha(m.token);
            setCaptchaError(false);
            // The check is ready now: a "not finished yet" line from an earlier tap would contradict it.
            setMessage((current) => (current === t('email.securityFirst') || current === t('email.checking') ? null : current));
            void playSuccess();
        } else if (m.type === 'expired') {
            setCaptcha(null);
        } else {
            const wasQueued = queuedSubmit.current;
            queuedSubmit.current = false;
            setMessage((current) => (current === t('email.checking') || (wasQueued && current === t('email.securityFirst')) ? null : current));
            setCaptcha(null);
            setCaptchaCode(m.code);
            setCaptchaError(true);
        }
    }

    async function submit() {
        if (pendingEmail) return;
        if (busy || providerBusy || running.current) return;
        const problem = validateEmailForm(email, password, mode === 'signUp');
        if (problem) {
            setMessageTone('error');
            setMessage(problem);
            void playError();
            return;
        }
        if (!captcha) {
            // Not an error: wait for the check and send the form when it passes. A failed check
            // clears this and shows the retry button.
            if (!captchaError) {
                queuedSubmit.current = true;
                setMessageTone('success');
                setMessage(t(captchaWaiting ? 'email.securityFirst' : 'email.checking'));
                return;
            }
            setMessageTone('error');
            setMessage(t('email.securityFirst'));
            void playError();
            return;
        }
        running.current = true;
        setBusy(true);
        setMessage(null);
        const token = captcha;
        try {
            if (mode === 'signIn') {
                await signInWithEmail(email.trim(), password, token);
                void playSuccess();
            } else if (!(await signUpWithEmail(email.trim(), password, token))) {
                setMessageTone('success');
                setMessage(t('email.checkInbox'));
                setMode('signIn');
                setPassword(''); setPasswordVisible(false);
                setPendingEmail(email.trim()); resendCount.current = 0; setResends(0); startCooldown();
                void playSuccess();
            }
        } catch (err) {
            setMessageTone('error');
            setMessage(emailAuthMessage(err instanceof AuthError ? err.code : 'unknown'));
            void playError();
        } finally {
            // A Turnstile token works once, pass or fail.
            setCaptcha(null);
            setResetKey((k) => k + 1);
            running.current = false;
            setBusy(false);
        }
    }

    submitRef.current = () => { void submit(); };

    async function startProvider(provider: 'apple' | 'google') {
        if (busy || providerBusy || running.current) return;
        running.current = true;
        queuedSubmit.current = false;
        void playSelection();
        setProviderBusy(provider);
        setMessage(null);
        try {
            if (provider === 'apple') {
                await (appleNativeAvailable ? signInWithApple() : signInWithOAuth('apple'));
            } else {
                await signInWithOAuth('google');
            }
            void playSuccess();
        } catch {
            setMessageTone('error');
            setMessage(t('signIn.failed'));
            void playError();
        } finally {
            running.current = false;
            setProviderBusy(null);
        }
    }

    function chooseMode(next: Mode) {
        if (running.current || busy || providerBusy || (next === mode && !pendingEmail)) return;
        queuedSubmit.current = false;
        clearPending(); setCaptcha(null); setResetKey(k => k + 1);
        void playSelection();
        setMode(next);
        setMessage(null);
    }

    function openCodeSignIn() {
        queuedSubmit.current = false;
        setMessage(null);
        router.push('/email-code' as Href);
    }

    function retrySecurityCheck() {
        void playSelection();
        queuedSubmit.current = false;
        setCaptcha(null);
        setCaptchaError(false);
        setMessage(null);
        setResetKey((k) => k + 1);
    }

    const authBusy = busy || providerBusy !== null;
    const ready = !authBusy && captcha !== null;
    return (
        <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <AuthWaveStatusBar />
            <ScrollView
                contentContainerStyle={[styles.body, {
                    paddingTop: insets.top + ds.space.lg,
                    paddingRight: insets.right + ds.space.gutter,
                    paddingBottom: insets.bottom + ds.space.xxl,
                    paddingLeft: insets.left + ds.space.gutter,
                }]}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="interactive"
                showsVerticalScrollIndicator={false}
            >
                {/* Inside the scrolling content, so the waves cannot part from the white heading they sit behind. */}
                <AuthWaves shape={mode} start={headBottom > 0}
                    height={headBottom ? waveBandHeight(headBottom - insets.top - WAVE_EDGE_ROOM) : undefined} />
                <View style={styles.head} onLayout={event => setHeadBottom(event.nativeEvent.layout.y + event.nativeEvent.layout.height)}>
                    <Button variant="tertiary" label={t('public.vey.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/sign-in'))}>
                        <Icon name="arrowLeft" size={20} tint={WAVE_INK} />
                        <Text variant="bodyStrong" style={styles.onWave}>{t('public.vey.back')}</Text>
                    </Button>
                    <Text variant="display" style={styles.onWave}>{t(mode === 'signIn' ? 'email.signInTitle' : 'email.signUpTitle')}</Text>
                    <Text style={styles.onWaveMuted}>{t(mode === 'signIn' ? 'email.signInBody' : 'email.signUpBody')}</Text>
                </View>
                <SegmentedControl
                    value={mode}
                    onChange={chooseMode}
                    options={[
                        { value: 'signIn', label: t('oauth.signIn') },
                        { value: 'signUp', label: t('authGate.createAccount') },
                    ]}
                />
                <AuthProviderButton provider="apple" consent busy={authBusy} nativeAvailable={appleNativeAvailable} onPress={() => void startProvider('apple')} />
                <AuthProviderButton provider="google" consent busy={authBusy} onPress={() => void startProvider('google')} />
                <View style={styles.divider}>
                    <View style={styles.line} />
                    <Text variant="footnote" tone="tertiary">
                        {t('email.orUseEmail')}
                    </Text>
                    <View style={styles.line} />
                </View>
                <TextField
                    ref={emailRef}
                    editable={!pendingEmail && !authBusy}
                    label={t('authGate.email')}
                    value={email}
                    onChangeText={setEmail}
                    placeholder={t('email.emailPlaceholder')}
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    textContentType="emailAddress"
                    returnKeyType="next"
                    submitBehavior="submit"
                    onSubmitEditing={() => passwordRef.current?.focus()}
                />
                {!pendingEmail && <TextField
                    ref={passwordRef}
                    label={t('email.passwordTitle')}
                    value={password}
                    onChangeText={setPassword}
                    placeholder={t('email.password')}
                    accessibilityLabel={t('email.passwordLabel')}
                    secureTextEntry={!passwordVisible}
                    autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
                    textContentType={mode === 'signIn' ? 'password' : 'newPassword'}
                    returnKeyType="done"
                    onSubmitEditing={() => {
                        Keyboard.dismiss();
                        if (ready) void submit();
                    }}
                    trailing={
                        <Button
                            size="sm"
                            variant="tertiary"
                            icon={passwordVisible ? 'eyeOff' : 'eye'}
                            label={t(passwordVisible ? 'email.hide' : 'email.show')}
                            accessibilityLabel={t(passwordVisible ? 'email.hidePassword' : 'email.showPassword')}
                            onPress={() => {
                                void playSelection();
                                setPasswordVisible((shown) => !shown);
                            }}
                        />
                    }
                />}
                <View style={styles.security}>
                    <Icon name="shieldCheck" size={20} />
                    <View style={styles.securityCopy}>
                        <Text variant="footnote" tone="tertiary">
                            {t('email.securityTitle')}
                        </Text>
                        {!captcha && !captchaError ? (
                            <Text variant="footnote" tone="tertiary">
                                {t(captchaWaiting ? 'email.securityFirst' : 'email.checking')}
                            </Text>
                        ) : null}
                        {captcha ? (
                            <Text variant="footnote" tone="tertiary">
                                {t('email.securityReady')}
                            </Text>
                        ) : null}
                        {captchaError ? (
                            <Text variant="footnote" tone="danger" accessibilityRole="alert">
                                {t('email.captchaFailed')}{captchaCode ? ` (${captchaCode})` : ''}
                            </Text>
                        ) : null}
                    </View>
                </View>
                <TurnstileView resetKey={resetKey} onMessage={onCaptcha} />
                {captchaError ? <Button variant="tertiary" label={t('email.securityRetry')} onPress={retrySecurityCheck} /> : null}
                {!pendingEmail && <Button label={t(mode === 'signIn' ? 'email.signInCta' : 'email.signUpCta')} loading={busy} disabled={authBusy} onPress={submit} />}
                {mode === 'signIn' && !pendingEmail ? <Button variant="secondary" label={t('email.codeCta')} disabled={authBusy}
                    onPress={openCodeSignIn} /> : null}
                {message ? (
                    <Text
                        tone={messageTone === 'error' ? 'danger' : 'secondary'}
                        accessibilityRole={messageTone === 'error' ? 'alert' : undefined}
                        accessibilityLiveRegion="polite"
                    >
                        {message}
                    </Text>
                ) : null}
                <Text variant="footnote" tone="secondary" accessibilityLiveRegion="polite" style={pendingEmail && resends >= 5 ? undefined : styles.announcement}>
                    {pendingEmail ? resends >= 5 ? t('email.resendLimit') : seconds > 0 ? t('email.resendIn', { seconds: 60 }) : t('email.resendReady') : ''}
                </Text>
                {pendingEmail && <>
                    <Button label={seconds > 0 ? t('email.resendIn', { seconds }) : t('email.resendEmail')}
                        accessibilityLabel={t('email.resendEmailTo', { email: pendingEmail })}
                        loading={busy} disabled={authBusy || seconds > 0 || resends >= 5} onPress={resend} />
                    <Button variant="tertiary" label={t('email.changeAddress')} disabled={authBusy} onPress={changeAddress} />
                </>}
                <Button
                    variant="tertiary"
                    label={t(mode === 'signIn' ? 'email.newHere' : 'authGate.haveAnAccountSignIn')}
                    onPress={() => chooseMode(mode === 'signIn' ? 'signUp' : 'signIn')}
                />
            </ScrollView>
            <AuthWaveStrip />
        </KeyboardAvoidingView>
    );
}
const sheets = themedStyles((p) => ({
    screen: { flex: 1, backgroundColor: p.bg },
    body: { gap: ds.space.md },
    head: { gap: ds.space.md, paddingBottom: WAVE_EDGE_ROOM },
    onWave: { color: WAVE_INK },
    onWaveMuted: { color: WAVE_INK_MUTED },
    divider: { flexDirection: 'row', alignItems: 'center', gap: ds.space.md },
    line: { flex: 1, height: 1, backgroundColor: p.borderSubtle },
    security: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm },
    securityCopy: { flex: 1 },
    announcement: { position: 'absolute', width: 1, height: 1, overflow: 'hidden' },
}));
