"use client";
import { cancelSongHandoff } from "../app/lib/songHandoff.mjs";
import { watchAccountLanguage } from '../app/lib/accountLanguageClient.js';
import LegalLink from './LegalLink';
import { rich } from '../lib/i18n/rich';
import { useI18n } from './I18nProvider.jsx';
/**
 * AuthGate — root-mounted modal listening for veyrnox:auth-required
 * events. Lives under top-level components/ (not packages/studio) so
 * the transpiled-workspace bundle path stays clean — PR #38 bisect.
 * Wire once in app/layout.js. Any studio component that hits a 401 on
 * /api/v1/* dispatches `window.dispatchEvent(new
 * CustomEvent('veyrnox:auth-required'))` and this handler pops the
 * modal.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
    getSession,
    onSessionChange,
    signInWithPassword,
    signUp,
    sendMagicLink,
    signInWithOAuth,
} from "../app/lib/authClient.js";
import { signInWithPasskey, passkeysSupported, isCaptchaRefusal } from "../app/lib/passkeys.js";
import { configuredProviders, readAuthSettings, providerAvailable, passkeyUnavailableReason } from "../app/lib/authProviders.js";
import { Turnstile, TURNSTILE_SITE_KEY } from "./Turnstile.jsx";
import { AppleMark, PasskeyMark, GoogleMark } from "./AuthMarks.jsx";
import PhoneOtpForm from "./PhoneOtpForm.jsx";
import { captchaNotice, noticeAfterCaptchaFailure, noticeAfterCaptchaToken, noticeWhileCaptchaWaits, CAPTCHA_BLOCKED_CODE, CAPTCHA_UNSUPPORTED, CAPTCHA_WAITING } from "../app/lib/turnstileFailure.js";
import { authCallbackUrl, safeAuthReturnPath } from "../app/lib/authReturn.js";

import { useEmailResend } from './useEmailResend.js';
import { humanAuthError } from './humanAuthError.js';
import EmailResendControls from './EmailResendControls.jsx';
import { Icon } from '../app/veyrnox/_components/Icon';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AuthGate() {
    useEffect(() => watchAccountLanguage(), []);
  const { t, locale } = useI18n();
    const [open, setOpen] = useState(false);
    const [mode, setMode] = useState("sign_in");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState(null);
    const [showPassword, setShowPassword] = useState(false);
    const returnTo = useRef(null);
    const running = useRef(false);
    const dialogVersion = useRef(0);
    const emailRef = useRef(null);
    const noticeRef = useRef(null);
    // While an error shows it describes the fields (the message names no single one).
    const errorId = notice?.kind === "error" ? "vx-auth-notice" : undefined;
    // Turnstile (ADR-0026). Tokens are single-use, so every submit bumps
    // captchaReset and the widget issues a fresh one.
    const [captcha, setCaptcha] = useState(null);
    const [captchaReset, setCaptchaReset] = useState(0);
    const captchaRef = useRef(null);
    useEffect(() => { captchaRef.current = captcha; }, [captcha]);
    // The widget's last error code, CAPTCHA_WAITING while it waits for a
    // click, or CAPTCHA_UNSUPPORTED, so a submit without a token can say why.
    const [captchaFailure, setCaptchaFailure] = useState(null);
    // Every entry point uses this dialog. Availability controls whether an
    // action can start, never whether Apple or passkeys disappear from it.
    const oauth = configuredProviders(process.env.NEXT_PUBLIC_AUTH_PROVIDERS);
    const authSettings = useRef(null);
    const [settings, setSettings] = useState(null);

    function resetCaptcha() { setCaptcha(null); setCaptchaReset(n => n + 1); }
    const resendState = useEmailResend({ busy, runningRef: running, setBusy, captcha, captchaRequired: !!TURNSTILE_SITE_KEY, captchaFailure, resetCaptcha,
        setNotice, humanAuthError, t,
        editAddress(flow) { setMode(flow); setPassword(""); emailRef.current?.focus(); },
        focusNotice() { noticeRef.current?.focus(); },
        redirectTo: () => authCallbackUrl(returnTo.current, window.location.origin),
    });
    const resetResend = resendState.reset;
    function chooseMode(next) {
        if (busy || running.current) return;
        resetResend(); resetCaptcha(); setNotice(null); setMode(next);
    }

    function rememberSettings(data) {
        if (!data) return;
        authSettings.current = data;
        setSettings(data);
    }

    useEffect(() => {
        let cancelled = false;
        readAuthSettings(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
            .then((data) => {
                if (!cancelled) rememberSettings(data);
            });
        return () => { cancelled = true; };
    }, []);

    async function settingsBeforeSignIn() {
        if (authSettings.current) return authSettings.current;
        const data = await readAuthSettings(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, 3000);
        rememberSettings(data);
        return data;
    }

    // This dialog appears unannounced on a 401, so it has to take focus and
    // accept Escape — ConfirmDialog already does both. Without it a keyboard
    // user had to Tab blindly through the whole page to reach the modal that
    // had just appeared, and could not dismiss it.
    const panelRef = useRef(null);
    const closeRef = useRef(null);

    useEffect(() => {
        if (!open) return undefined;
        // Remember where focus was so dismissing returns it, rather than
        // dropping the user at the top of the document.
        const previous = document.activeElement;
        closeRef.current?.focus();
        return () => { if (previous && previous.focus) previous.focus(); };
    }, [open]);

    // Keep Tab inside the dialog. Everything behind it stays in the tab order
    // otherwise, which is what aria-modal promises is not the case.
    function onKeyDown(e) {
        if (e.key === "Escape") { dismiss(); return; }
        if (e.key !== "Tab") return;
        const focusable = panelRef.current?.querySelectorAll(
            'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (!focusable || !focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }

    // Listen for the app-wide "please authenticate" signal.
    useEffect(() => {
        function onAuthRequired(ev) {
            // If a session already exists (race with a refresh), skip.
            if (getSession()) return;
            const wanted = ev && ev.detail && ev.detail.mode;
            const wantedReturn = ev && ev.detail && ev.detail.returnTo;
            // Internal path only. It is later placed in the callback URL and
            // must never become an open redirect.
            returnTo.current = safeAuthReturnPath(wantedReturn);
            if (wanted === "sign_up" || wanted === "sign_in" || wanted === "magic") {
                setMode(wanted);
            }
            setOpen(true);
        }
        window.addEventListener("veyrnox:auth-required", onAuthRequired);
        return () => window.removeEventListener("veyrnox:auth-required", onAuthRequired);
    }, []);

    // Deep-link: /any-route?auth=sign_up|sign_in|magic opens the gate on
    // mount via the same event path (so the getSession() short-circuit
    // still applies). Lets static/marketing CTAs target sign-up directly.
    useEffect(() => {
        const p = new URLSearchParams(window.location.search).get("auth");
        if (p === "sign_up" || p === "sign_in" || p === "magic") {
            window.dispatchEvent(new CustomEvent("veyrnox:auth-required", { detail: { mode: p } }));
        }
    }, []);

    // This component is mounted once in the root layout and never unmounts,
    // so what was typed stays in state until something empties it. Left
    // alone, the dialog reopened after a session ended with the last email
    // and password filled in, and Show revealed the password.
    const forgetCredentials = useCallback(() => {
        dialogVersion.current += 1; resetResend();
        setEmail("");
        setPassword("");
        setShowPassword(false);
    }, [resetResend]);
    const close = useCallback(() => {
        setOpen(false);
        forgetCredentials();
        setCaptchaFailure(null);
        setNotice(noticeAfterCaptchaToken);
    }, [forgetCredentials]);
    const dismiss = () => { cancelSongHandoff(); close(); };

    // Close when a session appears (from any tab), and empty the fields when
    // one ends. Only on a change: a repeated "signed out" notice (another 401
    // while the dialog is open) must not wipe what the user is typing.
    const wasSignedIn = useRef(false);
    useEffect(() => {
        wasSignedIn.current = Boolean(getSession());
        return onSessionChange((s) => {
            const signedIn = Boolean(s);
            if (signedIn) close();
            else if (wasSignedIn.current) forgetCredentials();
            wasSignedIn.current = signedIn;
        });
    }, [close, forgetCredentials]);

    // signInWithOAuth is async and ends in a redirect. Unawaited, a throw on
    // the way to that redirect (blocked sessionStorage, missing env) became an
    // unhandled rejection and the button just did nothing.
    async function startOAuth(provider) {
        setNotice(null);
        setBusy(true);
        const data = await settingsBeforeSignIn();
        if (!providerAvailable(data, provider)) {
            setBusy(false);
            setNotice({ kind: "error", text: t('authGate.providerSetup', { provider: provider === 'apple' ? 'Apple' : 'Google' }) });
            return;
        }
        try {
            await signInWithOAuth(provider, authCallbackUrl(returnTo.current, window.location.origin));
        } catch (err) {
            setBusy(false);
            setNotice({ kind: "error", text: humanAuthError(err, t) });
        }
    }

    // A dismissed OS prompt is not a failure: the dialog stays as it was.
    async function startPasskey(phoneFirst = false) {
        setNotice(null);
        const unsupported = passkeyUnavailableReason(null, passkeysSupported(), t);
        if (unsupported) {
            setNotice({ kind: "error", text: unsupported });
            return;
        }
        // No Turnstile up front: a token is sent only if the server refuses without one.
        let tokenUsed = false;
        setBusy(true);
        try {
            const unavailable = passkeyUnavailableReason(await settingsBeforeSignIn(), true, t);
            if (unavailable) {
                setNotice({ kind: "error", text: unavailable });
                return;
            }
            const session = await signInWithPasskey(() => { tokenUsed = true; return captchaRef.current; }, { phoneFirst });
            if (session) close();
        } catch (err) {
            setNotice(isCaptchaRefusal(err) && TURNSTILE_SITE_KEY && !captchaRef.current
                ? captchaNotice(captchaFailure, t)
                : { kind: "error", text: humanAuthError(err, t) });
        } finally {
            setBusy(false);
            // Turnstile tokens are single-use: reset only if one was sent, so a
            // token that arrived meanwhile is not thrown away.
            if (tokenUsed) setCaptchaReset((n) => n + 1);
        }
    }

    async function handleSubmit(e) {
        e.preventDefault();
        if (busy || running.current || resendState.pending) return;
        setNotice(null);
        if (!EMAIL_RE.test(email)) {
            setNotice({ kind: "error", text: t("authGate.enterAValidEmailAddress") });
            return;
        }
        if (mode !== "magic" && password.length < 8) {
            setNotice({ kind: "error", text: t("authGate.passwordMustBeAtLeast8") });
            return;
        }
        if (TURNSTILE_SITE_KEY && !captcha) {
            setNotice(captchaNotice(captchaFailure, t));
            return;
        }
        const version = dialogVersion.current;
        running.current = true;
        setBusy(true);
        try {
            if (mode === "sign_up") {
                const { session, needsConfirmation } = await signUp(email, password, captcha, authCallbackUrl(returnTo.current, window.location.origin));
                if (version !== dialogVersion.current) return;
                if (needsConfirmation) {
                    setPassword("");
                    resendState.begin("sign_up", email);
                    setNotice({ kind: "success", text: t("authGate.checkYourEmailToConfirmYour") });
                } else if (session) {
                    close();
                }
            } else if (mode === "sign_in") {
                await signInWithPassword(email, password, captcha);
                close();
            } else {
                await sendMagicLink(email, captcha, authCallbackUrl(returnTo.current, window.location.origin));
                if (version !== dialogVersion.current) return;
                setPassword("");
                resendState.begin("magic", email);
                setNotice({ kind: "success", text: t("authGate.checkYourEmailForASign") });
            }
        } catch (err) {
            if (version !== dialogVersion.current) return;
            setNotice({ kind: "error", text: humanAuthError(err, t) || t("authGate.signInFailed") });
        } finally {
            running.current = false;
            setBusy(false);
            resetCaptcha();
            if (version === dialogVersion.current) noticeRef.current?.focus();
        }
    }

    if (!open) return null;
    return (
        <div
            role="dialog"
            aria-modal="true" data-auth-prompt
            aria-label={t("authGate.title")}
            ref={panelRef}
            onKeyDown={onKeyDown}
            dir={locale === "ar" ? "rtl" : "ltr"}
            className="vx-overlay fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
        >
            <div className="max-h-full w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-vx-border bg-vx-panel p-5 sm:p-6 shadow-2xl">
                <div className="flex items-start justify-between mb-1">
                    <h2 className="text-lg font-semibold text-vx-fg">
                        {mode === "phone" ? t("authGate.continueWithPhone") : mode === "sign_up" ? t("authGate.createYourAccount") : mode === "magic" ? t("authGate.emailSignInLink") : t("authGate.title")}
                    </h2>
                    <button
                        type="button"
                        ref={closeRef}
                        aria-label={t("authGate.close")}
                        onClick={dismiss}
                        className="-m-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-xl leading-none text-vx-fg-muted hover:text-vx-fg"
                    >
                        ×
                    </button>
                </div>
                <p className="text-sm text-vx-fg-muted mb-4">
                    {t("authGate.creditsRequired")}</p>

                <>
                    <div className="space-y-2 mb-3">
                        <button type="button" onClick={() => startPasskey()} disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-lg bg-vx-base border border-vx-border text-vx-fg font-semibold py-2 text-sm hover:border-vx-accent disabled:opacity-60">
                            <PasskeyMark />
                            {t("authGate.signInWithAPasskey")}</button>
                        <button type="button" onClick={() => startPasskey(true)} disabled={busy} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-vx-base border border-vx-border text-vx-fg-muted font-semibold py-2 text-sm hover:border-vx-accent disabled:opacity-60">
                            {t("authGate.signInWithPhonePasskey")}</button>
                        <button type="button" onClick={() => startOAuth("apple")} disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-lg border border-transparent bg-vx-fg text-vx-base font-semibold py-2 text-sm hover:opacity-90 disabled:opacity-60">
                            <AppleMark />
                            {t("authGate.continueWithApple")}</button>
                        {oauth.google && (
                            <button type="button" onClick={() => startOAuth("google")} disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-lg bg-vx-base border border-vx-border text-vx-fg font-semibold py-2 text-sm hover:border-vx-accent disabled:opacity-60">
                                <GoogleMark />
                                {t("authGate.continueWithGoogle")}</button>
                        )}
                    </div>
                    {settings && (!providerAvailable(settings, "apple") || settings.passkeys_enabled !== true) && (
                        <p className="text-xs text-vx-fg-muted mb-3">
                            {!providerAvailable(settings, "apple") && t("authGate.appleSignInNeedsSetupIn")}
                            {settings.passkeys_enabled !== true && t("authGate.passkeysNeedEnablingInThisEnvironment")}
                        </p>
                    )}
                    <div className="flex items-center gap-3 mb-3 text-xs font-semibold text-vx-fg-faint">
                        <div className="h-px bg-vx-border flex-1" /> {t("authGate.orEmail")}<div className="h-px bg-vx-border flex-1" />
                    </div>
                </>
                {mode === "phone" ? <PhoneOtpForm /> : <form onSubmit={handleSubmit} className="space-y-3">
                    <label className="block">
                        <span className="text-xs text-vx-fg-muted">{t("authGate.email")}</span>
                        <input
                            ref={emailRef}
                            readOnly={!!resendState.pending || busy}
                            type="email"
                            required
                            autoComplete="email" aria-describedby={errorId}
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            className="mt-1 w-full rounded-lg bg-vx-base border border-vx-field px-3 py-2 text-sm text-vx-fg outline-hidden focus:border-vx-accent focus-visible:ring-2 focus-visible:ring-vx-accent/40"
                        />
                    </label>

                    {mode !== "magic" && !resendState.pending && (
                        // Not one wrapping <label>: the button and the hint sat inside
                        // it and were read out as part of the field's name.
                        <div>
                            <label htmlFor="vx-password" className="text-xs text-vx-fg-muted">{t("authGate.password")}</label>
                            <span className="relative mt-1 block">
                                <input
                                    id="vx-password"
                                    type={showPassword ? "text" : "password"}
                                    required
                                    autoComplete={mode === "sign_up" ? "new-password" : "current-password"}
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    minLength={8}
                                    // Safari's generator reads this when it suggests a
                                    // password; a generated one is never in a breach list.
                                    passwordrules={mode === "sign_up" ? "minlength: 12; required: lower; required: upper; required: digit;" : undefined}
                                    aria-describedby={errorId ? `vx-password-hint ${errorId}` : "vx-password-hint"}
                                    className="w-full rounded-lg bg-vx-base border border-vx-field ps-3 pe-16 py-2 text-sm text-vx-fg outline-hidden focus:border-vx-accent focus-visible:ring-2 focus-visible:ring-vx-accent/40"
                                />
                                {/* A typo in a masked 8-character minimum is the
                                    commonest reason a sign-up bounces. */}
                                <button
                                    type="button"
                                    onClick={() => setShowPassword((v) => !v)}
                                    // The name changes with the state, so there is no
                                    // aria-pressed: "Hide password, pressed" says two things.
                                    aria-label={showPassword ? t("authGate.hidePassword") : t("authGate.showPassword")}
                                    className="absolute inset-y-0 end-0 px-3 text-xs font-semibold text-vx-fg-muted hover:text-vx-fg"
                                >
                                    {showPassword ? t("authGate.hide") : t("authGate.show")}
                                </button>
                            </span>
                            {/* Sign-up runs Supabase's leaked-password check (it
                                stays on, CLAUDE.md OWASP #7). Say so before the
                                first attempt rather than only after a rejection. */}
                            <span id="vx-password-hint" className="mt-1 block text-[11px] text-vx-fg-faint">
                                {mode === "sign_up"
                                    ? t("authGate.atLeast8CharactersPasswordsFound")
                                    : t("authGate.atLeast8Characters")}
                            </span>
                        </div>
                    )}

                    <Turnstile
                        onToken={(token) => { setCaptcha(token); if (token) { setCaptchaFailure(null); setNotice(noticeAfterCaptchaToken); } }}
                        onFailure={(code) => { setCaptchaFailure(code); setNotice((n) => noticeAfterCaptchaFailure(n, code, t)); }}
                        onError={() => { setCaptchaFailure(CAPTCHA_BLOCKED_CODE); setNotice(captchaNotice(CAPTCHA_BLOCKED_CODE, t)); }}
                        onWaiting={() => { setCaptchaFailure(CAPTCHA_WAITING); setNotice(n => noticeWhileCaptchaWaits(n, t)); }}
                        onUnsupported={() => { setCaptchaFailure(CAPTCHA_UNSUPPORTED); setNotice((n) => noticeAfterCaptchaFailure(n, CAPTCHA_UNSUPPORTED, t)); }}
                        resetKey={captchaReset}
                    />

                    {/* Always mounted so a screen reader hears the message
                        appear instead of the whole region being inserted. */}
                    <div id="vx-auth-notice" role="status" aria-live="polite" ref={noticeRef} tabIndex={-1} className={notice ? "block rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent" : "sr-only"}>
                        {notice && (
                            <div
                                className={`flex items-start gap-2 text-xs rounded-md px-3 py-2 border ${
                                    notice.kind === "error"
                                        ? "bg-vx-danger/10 text-vx-danger border-vx-danger/30"
                                        : "bg-vx-base text-vx-accent border-vx-accent/30"
                                }`}
                            >
                                <Icon name={notice.kind === "error" ? "close" : "check"} className="mt-0.5" /><span>{notice.text}</span>
                            </div>
                        )}
                    </div>

                    <EmailResendControls state={resendState} busy={busy} t={t} />
                    {!resendState.pending && <button
                        type="submit"
                        disabled={busy}
                        className="vx-press w-full rounded-full bg-vx-accent text-vx-accent-ink font-extrabold py-2.5 text-sm hover:bg-vx-accent-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-vx-accent disabled:opacity-60"
                    >
                        {busy
                            ? t("authGate.working")
                            : mode === "sign_up"
                                ? t("authGate.createAccount")
                                : mode === "magic"
                                    ? t("authGate.sendMagicLink")
                                    : t("oauth.signIn")}
                    </button>}
                </form>}

                <div className="mt-4 flex flex-wrap gap-3 text-xs text-vx-fg-muted">
                    {mode !== "sign_in" && (
                        <button type="button" className="-my-2 py-2 underline hover:text-vx-fg" onClick={() => chooseMode("sign_in")}>
                            {t("authGate.haveAnAccountSignIn")}</button>
                    )}
                    {mode !== "sign_up" && (
                        <button type="button" className="-my-2 py-2 underline hover:text-vx-fg" onClick={() => chooseMode("sign_up")}>
                            {t("authGate.newCreateAnAccount")}</button>
                    )}
                    {mode !== "magic" && (
                        <button type="button" className="-my-2 py-2 underline hover:text-vx-fg" onClick={() => chooseMode("magic")}>
                            {t("authGate.emailMeALinkInstead")}</button>
                    )}
                    {mode !== "phone" && (
                        <button type="button" className="-my-2 py-2 underline hover:text-vx-fg" onClick={() => chooseMode("phone")}>{t("authGate.usePhoneInstead")}</button>
                    )}
                </div>

                <p className="mt-4 text-[10px] text-vx-fg-faint leading-tight">
                    {rich(t('authGate.legal'), { terms: <LegalLink element="a" href="/legal/terms" className="underline hover:text-vx-fg">{t('label.Terms')}</LegalLink>, privacy: <LegalLink element="a" href="/legal/privacy" className="underline hover:text-vx-fg">{t('about.privacy')}</LegalLink> })}
                </p>
            </div>
        </div>
    );
}
