import { AUTH_REDIRECT_URL, OAUTH_BRIDGE_URL } from '../src/lib/config';
import { AuthError, authorizeUrl, exchangeAuthCode, refreshSession, signInWithIdToken } from '../src/lib/auth/supabaseAuth';
import { toBase64Url } from '../src/lib/auth/pkce';

jest.mock('expo-crypto', () => ({
    getRandomBytes: (n: number) => new Uint8Array(n).fill(7),
    digestStringAsync: async () => 'ZGlnZXN0',
    CryptoDigestAlgorithm: { SHA256: 'SHA256' },
    CryptoEncoding: { BASE64: 'base64' },
}));
const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
    getItemAsync: async (k: string) => mockStore.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => { mockStore.set(k, v); },
    deleteItemAsync: async (k: string) => { mockStore.delete(k); },
}));

const tokens = { access_token: 'a', refresh_token: 'r', expires_in: 3600 };

describe('sign-in redirects', () => {
    test('OAuth goes through the site bridge and ends on the app address', () => {
        expect(OAUTH_BRIDGE_URL).toMatch(/^https:\/\/[^/]+\/auth\/mobile$/);
        expect(AUTH_REDIRECT_URL).toBe('ai.veyrnox.app://auth/callback');
    });
});

describe('supabase auth', () => {
    const fetchMock = jest.fn();
    beforeEach(() => {
        fetchMock.mockReset();
        globalThis.fetch = fetchMock as unknown as typeof fetch;
    });

    test('sign-in starts on our own site so iOS names veyrnox.ai, not the Supabase host', () => {
        const url = new URL(authorizeUrl('google', 'chal'));
        expect(url.origin).toBe(new URL(OAUTH_BRIDGE_URL).origin);
        expect(url.hostname).not.toMatch(/supabase/);
        expect(url.pathname).toBe('/auth/mobile/start');
        expect(Object.fromEntries(url.searchParams)).toEqual({ provider: 'google', code_challenge: 'chal' });
    });

    test('Apple sign-in starts on the same route with its own provider', () => {
        const url = new URL(authorizeUrl('apple', 'chal'));
        expect(url.pathname).toBe('/auth/mobile/start');
        expect(url.searchParams.get('provider')).toBe('apple');
    });

    test('exchanges a PKCE code for a session with an absolute expiry', async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify(tokens), { status: 200 }));
        const session = await exchangeAuthCode('code', 'verifier');
        expect(session).toMatchObject({ accessToken: 'a', refreshToken: 'r' });
        expect(session.expiresAt).toBeGreaterThan(Date.now() + 3_500_000);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toContain('grant_type=pkce');
        expect(JSON.parse(init.body)).toEqual({ auth_code: 'code', code_verifier: 'verifier' });
        expect(init.headers.apikey).toMatch(/^sb_publishable_/);
    });

    test('sends the raw nonce with an Apple identity token', async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify(tokens), { status: 200 }));
        await signInWithIdToken('apple', 'idt', 'raw-nonce');
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ provider: 'apple', id_token: 'idt', nonce: 'raw-nonce' });
    });

    test('rejected grants throw a typed error', async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ error_code: 'refresh_token_not_found' }), { status: 400 }));
        await expect(refreshSession('old')).rejects.toMatchObject({ status: 400, code: 'refresh_token_not_found' });
    });

    test('a malformed success body is an error, not a session', async () => {
        fetchMock.mockResolvedValue(new Response(JSON.stringify({ access_token: 'a' }), { status: 200 }));
        await expect(refreshSession('r')).rejects.toBeInstanceOf(AuthError);
    });

    test('network failure is status 0', async () => {
        fetchMock.mockRejectedValue(new TypeError('offline'));
        await expect(refreshSession('r')).rejects.toMatchObject({ status: 0, code: 'network' });
    });

    test('base64url strips padding and swaps the unsafe characters', () => {
        expect(toBase64Url('a+b/c==')).toBe('a-b_c');
    });
});

import { passkeySignInOptions, passkeySignInVerify } from '../src/lib/auth/supabaseAuth';

describe('passkey authentication transport', () => {
    test('options carries the single-use captcha and verify adopts a normal token response', async () => {
        const options = { challenge_id: 'challenge', options: { challenge: 'base64' } };
        const fetchMock = jest.fn().mockResolvedValueOnce(new Response(JSON.stringify(options), { status: 200 }))
            .mockResolvedValueOnce(new Response(JSON.stringify(tokens), { status: 200 }));
        globalThis.fetch = fetchMock;
        expect(await passkeySignInOptions('captcha')).toEqual(options);
        expect(fetchMock.mock.calls[0][0]).toContain('/auth/v1/passkeys/authentication/options');
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ gotrue_meta_security: { captcha_token: 'captcha' } });
        expect(await passkeySignInVerify('challenge', { id: 'credential' }, 1000)).toEqual({ accessToken: 'a', refreshToken: 'r', expiresAt: 3601000 });
        expect(fetchMock.mock.calls[1][0]).toContain('/auth/v1/passkeys/authentication/verify');
        expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ challenge_id: 'challenge', credential: { id: 'credential' } });
    });
    test('options carries no captcha when none is given', async () => {
        const fetchMock = jest.fn().mockResolvedValueOnce(new Response('{}', { status: 200 }));
        globalThis.fetch = fetchMock;
        await passkeySignInOptions();
        expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({});
    });
    test('captcha rejection preserves the typed status and code', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue(new Response(JSON.stringify({ error_code: 'captcha_failed' }), { status: 400 }));
        await expect(passkeySignInOptions('bad')).rejects.toEqual(new AuthError(400, 'captcha_failed'));
    });
});

import { resendSignupEmail } from '../src/lib/auth/supabaseAuth';
describe('signup email resend', () => {
    test('sends signup type and current captcha, returning to the app through the site bridge, without a password', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue(new Response('{}', { status: 200 }));
        await expect(resendSignupEmail('person@example.test', 'fresh-token')).resolves.toBeUndefined();
        const [url, init] = (globalThis.fetch as jest.Mock).mock.calls[0];
        expect(url).toMatch(/\/auth\/v1\/resend\?redirect_to=/);
        expect(new URL(url).searchParams.get('redirect_to')).toBe(OAUTH_BRIDGE_URL);
        expect(init.method).toBe('POST');
        expect(JSON.parse(init.body)).toEqual({ type: 'signup', email: 'person@example.test', gotrue_meta_security: { captcha_token: 'fresh-token' }, code_challenge: expect.any(String), code_challenge_method: 's256' });
    });
    test.each([[429, 'over_email_send_rate_limit'], [400, 'captcha_failed']])('preserves status and code (%s)', async (status, code) => {
        globalThis.fetch = jest.fn().mockResolvedValue(new Response(JSON.stringify({ error_code: code }), { status }));
        await expect(resendSignupEmail('person@example.test', 'fresh')).rejects.toEqual(new AuthError(status, code));
    });
    test('maps an offline resend to the existing network error', async () => {
        globalThis.fetch = jest.fn().mockRejectedValue(new TypeError('offline'));
        await expect(resendSignupEmail('person@example.test', 'fresh')).rejects.toEqual(new AuthError(0, 'network'));
    });
});
