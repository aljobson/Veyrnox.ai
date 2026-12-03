import { fetchWithTimeout } from '../fetchWithTimeout';
import { config, OAUTH_BRIDGE_URL } from '../config';
import { beginEmailConfirm, challengeForResend } from './confirmStore';

export interface Session {
    readonly accessToken: string;
    readonly refreshToken: string;
    // Epoch milliseconds.
    readonly expiresAt: number;
}

export class AuthError extends Error {
    constructor(readonly status: number, readonly code: string) {
        super(`auth_${code}`);
        this.name = 'AuthError';
    }
}

export type OAuthProvider = 'apple' | 'google';

export interface TokenResponse {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_code?: string;
    error?: string;
}

export function toSession(body: TokenResponse, now: number): Session {
    if (!body.access_token || !body.refresh_token || typeof body.expires_in !== 'number') {
        throw new AuthError(502, 'malformed_token_response');
    }
    return {
        accessToken: body.access_token,
        refreshToken: body.refresh_token,
        expiresAt: now + body.expires_in * 1000,
    };
}

async function authPost<T = TokenResponse>(path: string, payload: Record<string, unknown>): Promise<T> {
    let res: Response;
    try {
        res = await fetchWithTimeout(fetch, `${config.supabaseUrl}${path}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', apikey: config.publishableKey },
            body: JSON.stringify(payload),
        });
    } catch {
        throw new AuthError(0, 'network');
    }
    const body = (await res.json().catch(() => ({}))) as TokenResponse;
    if (!res.ok) throw new AuthError(res.status, body.error_code || body.error || 'rejected');
    return body as T;
}

async function tokenRequest(grantType: string, payload: Record<string, unknown>, now = Date.now()): Promise<Session> {
    return toSession(await authPost(`/auth/v1/token?grant_type=${encodeURIComponent(grantType)}`, payload), now);
}

// ADR-0026: Turnstile is enforced on the email paths; Supabase verifies the token server-side.
function withCaptcha(payload: Record<string, unknown>, captchaToken: string): Record<string, unknown> {
    return { ...payload, gotrue_meta_security: { captcha_token: captchaToken } };
}

export function signInWithPassword(email: string, password: string, captchaToken: string): Promise<Session> {
    return tokenRequest('password', withCaptcha({ email, password }, captchaToken));
}

/**
 * Ask GoTrue to send the existing account a six-digit email OTP. `create_user`
 * is deliberately false: the sign-in surface must never create an account by
 * accident, and the captcha is consumed by Supabase on this request.
 */
export async function requestEmailCode(email: string, captchaToken: string): Promise<void> {
    await authPost('/auth/v1/otp', withCaptcha({ email, create_user: false }, captchaToken));
}

/** Exchange the six-digit email OTP for the same durable session as other sign-in methods. */
export function verifyEmailCode(email: string, code: string): Promise<Session> {
    return tokenRequest('email', { email, token: code, type: 'email' });
}

// With email confirmation on (production), sign-up returns no session: the user confirms by email first.
export async function signUpWithPassword(
    email: string,
    password: string,
    captchaToken: string,
    now = Date.now(),
): Promise<Session | null> {
    // The confirmation link must come back to the app, not open the website: it returns through our own bridge
    // (the one origin Supabase always allows), which hands the PKCE code to the app (ADR-0106).
    const challenge = await beginEmailConfirm();
    const body = await authPost(confirmPath('/auth/v1/signup'), withCaptcha({ email, password, ...pkceFields(challenge) }, captchaToken));
    return body.access_token ? toSession(body, now) : null;
}

export async function resendSignupEmail(email: string, captchaToken: string): Promise<void> {
    const challenge = await challengeForResend();
    await authPost(confirmPath('/auth/v1/resend'), withCaptcha({ type: 'signup', email, ...pkceFields(challenge) }, captchaToken));
}

function confirmPath(path: string): string {
    return `${path}?redirect_to=${encodeURIComponent(OAUTH_BRIDGE_URL)}`;
}

function pkceFields(challenge: string): Record<string, string> {
    return { code_challenge: challenge, code_challenge_method: 's256' };
}

// Sign-in starts on our own site so iOS names veyrnox.ai in its sign-in prompt, not the
// Supabase project host. The site forwards to Supabase with a fixed return address (ADR-0106).
export function authorizeUrl(provider: OAuthProvider, challenge: string): string {
    const params = new URLSearchParams({ provider, code_challenge: challenge });
    return `${config.apiBase}/auth/mobile/start?${params.toString()}`;
}

export function exchangeAuthCode(code: string, verifier: string): Promise<Session> {
    return tokenRequest('pkce', { auth_code: code, code_verifier: verifier });
}

export function signInWithIdToken(provider: OAuthProvider, idToken: string, nonce: string): Promise<Session> {
    return tokenRequest('id_token', { provider, id_token: idToken, nonce });
}

export function refreshSession(refreshToken: string): Promise<Session> {
    return tokenRequest('refresh_token', { refresh_token: refreshToken });
}

// Best effort: the local session is cleared whether or not this reaches the server.
export async function revokeSession(accessToken: string): Promise<void> {
    try {
        await fetchWithTimeout(fetch, `${config.supabaseUrl}/auth/v1/logout?scope=local`, {
            method: 'POST',
            headers: { apikey: config.publishableKey, Authorization: `Bearer ${accessToken}` },
        });
    } catch {
        // Offline sign-out still clears the device.
    }
}

// A passkey lives on the device, so the first request carries no captcha. The caller
// adds one only after the server refuses with captcha_failed.
export function passkeySignInOptions(captchaToken?: string): Promise<unknown> {
    return authPost<unknown>('/auth/v1/passkeys/authentication/options', captchaToken ? withCaptcha({}, captchaToken) : {});
}

export async function passkeySignInVerify(challengeId: string, credential: Record<string, unknown>, now = Date.now()): Promise<Session> {
    return toSession(await authPost('/auth/v1/passkeys/authentication/verify', { challenge_id: challengeId, credential }), now);
}
