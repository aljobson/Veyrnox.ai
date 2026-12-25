/**
 * Disconnect Sign in with Apple when an account is deleted (ADR-0111 amendment 5).
 * We store no Apple token, so the iPhone app asks Apple for a fresh one-time code at
 * the moment of deletion; it is traded for a token here and that token is revoked.
 *
 * APPLE_SIGNIN_KEY is one Worker secret holding {"kid":"<key id>","key":"<.p8 text>"}
 * (one binding: the Worker is near its cap). Without it nothing is called and the app
 * tells the person how to disconnect by hand. A failure here never stops a deletion.
 */
import { fetchWithTimeout } from './fetchWithTimeout.js';
import { APP_ID, APPLE_TEAM_ID } from './mobileAppLinks.js';

const APPLE = 'https://appleid.apple.com';
const TIMEOUT_MS = 5000;
const SECRET_TTL_S = 300;
const CODE_RE = /^[A-Za-z0-9._-]{1,1024}$/;
const KEY_ID_RE = /^[A-Z0-9]{10}$/;

export const isAppleAuthorizationCode = (value) => typeof value === 'string' && CODE_RE.test(value);

export function appleRevocationKey(env = process.env) {
    try {
        const { kid, key } = JSON.parse(env.APPLE_SIGNIN_KEY);
        return typeof key === 'string' && key && KEY_ID_RE.test(kid) ? { kid, key } : null;
    } catch {
        return null;
    }
}

const encode = (value) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');

async function clientSecret({ kid, key }) {
    const der = Buffer.from(key.replace(/-----[A-Z ]+-----|\s/g, ''), 'base64');
    const signer = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const iat = Math.floor(Date.now() / 1000);
    const unsigned = `${encode({ alg: 'ES256', kid })}.${encode({ iss: APPLE_TEAM_ID, iat, exp: iat + SECRET_TTL_S, aud: APPLE, sub: APP_ID })}`;
    const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signer, new TextEncoder().encode(unsigned));
    return `${unsigned}.${Buffer.from(signature).toString('base64url')}`;
}

const post = (path, form) => fetchWithTimeout(`${APPLE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
}, TIMEOUT_MS);

// The answer comes straight from Apple over TLS, so its identity token is read, not verified again.
const subjectOf = (idToken) => JSON.parse(Buffer.from(String(idToken).split('.')[1] ?? '', 'base64url').toString()).sub;

/** True only when Apple confirmed the revocation for `subject`, the Apple ID linked to the account. */
export async function revokeAppleAccess(code, subject, env = process.env) {
    // Without a linked Apple identity there is nothing to revoke. Leave the one-time code unused.
    if (!subject) return false;
    const key = appleRevocationKey(env);
    if (!key) {
        console.error('[apple-revocation] skipped: the Apple signing credential is missing or malformed');
        return false;
    }
    let step = 'sign';
    try {
        const app = { client_id: APP_ID, client_secret: await clientSecret(key) };
        step = 'token';
        const traded = await post('/auth/token', { ...app, grant_type: 'authorization_code', code });
        const { refresh_token: token, id_token: idToken } = traded.ok ? await traded.json() : {};
        if (typeof token !== 'string' || !token) {
            console.error('[apple-revocation] no token from Apple:', traded.status);
            return false;
        }
        if (subjectOf(idToken) !== subject) {
            console.error('[apple-revocation] skipped: the phone uses a different Apple ID from the account');
            return false;
        }
        step = 'revoke';
        const revoked = await post('/auth/revoke', { ...app, token, token_type_hint: 'refresh_token' });
        if (!revoked.ok) console.error('[apple-revocation] Apple refused the revocation:', revoked.status);
        return revoked.ok;
    } catch (err) {
        console.error(`[apple-revocation] failed at ${step}:`, err?.name);
        return false;
    }
}
