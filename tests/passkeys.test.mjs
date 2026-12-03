import test from 'node:test';
import assert from 'node:assert/strict';

// The module is browser code but its encoders are pure, so they import and run
// under node. Only `atob`/`btoa` are needed, and node has had both since 16.
const { fromB64url, decodeOptions, encodeCredential, signInBody, signInWithPasskey } = await import('../app/lib/passkeys.js');

const bytes = (...n) => new Uint8Array(n);
const toB64url = (u8) => Buffer.from(u8).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

test('base64url decoding round-trips every padding length', () => {
    // 0, 1 and 2 bytes of padding — the case that breaks a naive atob() call.
    for (const len of [1, 2, 3, 4, 5, 32, 64]) {
        const original = Uint8Array.from({ length: len }, (_, i) => (i * 37) % 256);
        assert.deepEqual(fromB64url(toB64url(original)), original, `length ${len}`);
    }
});

test('base64url decoding handles the - and _ alphabet', () => {
    // 0xFB 0xFF encodes to "+/" in standard base64 and "-_" in base64url.
    assert.deepEqual(fromB64url('-_8'), bytes(251, 255));
});

test('decodeOptions turns exactly the WebAuthn buffer fields into bytes', () => {
    const decoded = decodeOptions({
        challenge: toB64url(bytes(1, 2, 3)),
        rp: { id: 'veyrnox.ai', name: 'Veyrnox' },
        user: { id: toB64url(bytes(9, 9)), name: 'a@b.c', displayName: 'A' },
        excludeCredentials: [{ id: toB64url(bytes(7)), type: 'public-key' }],
        timeout: 60000,
    });
    assert.ok(decoded.challenge instanceof Uint8Array);
    assert.deepEqual(decoded.challenge, bytes(1, 2, 3));
    assert.deepEqual(decoded.user.id, bytes(9, 9));
    assert.deepEqual(decoded.excludeCredentials[0].id, bytes(7));
    // Non-buffer fields must survive untouched, including the rp id that
    // every passkey is cryptographically bound to.
    assert.equal(decoded.rp.id, 'veyrnox.ai');
    assert.equal(decoded.user.name, 'a@b.c');
    assert.equal(decoded.timeout, 60000);
});

test('decodeOptions decodes allowCredentials on the sign-in ceremony', () => {
    const decoded = decodeOptions({
        challenge: toB64url(bytes(5)),
        allowCredentials: [{ id: toB64url(bytes(1, 2)), type: 'public-key' }],
    });
    assert.deepEqual(decoded.allowCredentials[0].id, bytes(1, 2));
});

test('decodeOptions tolerates a discoverable-credential ceremony with no lists', () => {
    const decoded = decodeOptions({ challenge: toB64url(bytes(1)) });
    assert.deepEqual(decoded.challenge, bytes(1));
    assert.equal(decoded.allowCredentials, undefined);
});

const credential = (response, extra = {}) => ({
    id: 'cred-id',
    rawId: bytes(1, 2, 3).buffer,
    type: 'public-key',
    getClientExtensionResults: () => ({}),
    response,
    ...extra,
});

test('a registration credential sends attestation and no signature', () => {
    const out = encodeCredential(credential({
        clientDataJSON: bytes(10).buffer,
        attestationObject: bytes(20).buffer,
    }));
    assert.equal(out.id, 'cred-id');
    assert.equal(out.rawId, toB64url(bytes(1, 2, 3)));
    assert.equal(out.response.attestationObject, toB64url(bytes(20)));
    // Sending authentication fields on a registration is how verification
    // fails with an error that names none of this.
    assert.equal(out.response.signature, undefined);
    assert.equal(out.response.authenticatorData, undefined);
});

test('an authentication credential sends signature and no attestation', () => {
    const out = encodeCredential(credential({
        clientDataJSON: bytes(10).buffer,
        authenticatorData: bytes(30).buffer,
        signature: bytes(40).buffer,
        userHandle: bytes(50).buffer,
    }));
    assert.equal(out.response.signature, toB64url(bytes(40)));
    assert.equal(out.response.authenticatorData, toB64url(bytes(30)));
    assert.equal(out.response.userHandle, toB64url(bytes(50)));
    assert.equal(out.response.attestationObject, undefined);
});

test('an absent userHandle is omitted rather than sent as null', () => {
    const out = encodeCredential(credential({
        clientDataJSON: bytes(10).buffer,
        authenticatorData: bytes(30).buffer,
        signature: bytes(40).buffer,
        userHandle: null,
    }));
    assert.ok(!('userHandle' in out.response));
});

test('authenticatorAttachment rides along only when the browser reports it', () => {
    const base = { clientDataJSON: bytes(1).buffer, attestationObject: bytes(2).buffer };
    assert.equal(encodeCredential(credential(base)).authenticatorAttachment, undefined);
    assert.equal(
        encodeCredential(credential(base, { authenticatorAttachment: 'platform' })).authenticatorAttachment,
        'platform',
    );
});

test('the sign-in challenge carries the Turnstile token GoTrue demands', () => {
    // Confirmed against the live project: this endpoint is captcha-gated
    // because it is a sign-in. Omitting the token fails with captcha_failed
    // before any WebAuthn prompt, which presents as a dead button.
    assert.deepEqual(signInBody('tok-123'), {
        gotrue_meta_security: { captcha_token: 'tok-123' },
    });
});

test('no token means no captcha envelope, for projects with it switched off', () => {
    assert.deepEqual(signInBody(undefined), {});
});

test('a browser refusal is surfaced and never sent to verification', async () => {
    const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const oldKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const oldWindow = globalThis.window;
    const oldNavigator = globalThis.navigator;
    const oldFetch = globalThis.fetch;
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://auth.test';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
    globalThis.window = { PublicKeyCredential: function PublicKeyCredential() {}, isSecureContext: true };
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { credentials: {
        get: async () => { throw Object.assign(new Error('not allowed'), { name: 'NotAllowedError' }); },
    } } });
    const calls = [];
    globalThis.fetch = async (url) => {
        calls.push(String(url));
        return new Response(JSON.stringify({ challenge_id: 'challenge', options: { challenge: 'AQ' } }), { status: 200 });
    };
    try {
        await assert.rejects(signInWithPasskey('captcha'), { name: 'NotAllowedError' });
        assert.equal(calls.length, 1);
        assert.match(calls[0], /\/authentication\/options$/);
    } finally {
        if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl;
        if (oldKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = oldKey;
        globalThis.window = oldWindow;
        Object.defineProperty(globalThis, 'navigator', { configurable: true, value: oldNavigator });
        globalThis.fetch = oldFetch;
    }
});

test('sign-in options drop hints and allowList so the browser offers on-device passkeys, not the QR code', async () => {
    const { localSignInOptions } = await import('../app/lib/passkeys.js');
    const out = localSignInOptions({
        challenge: new Uint8Array([1]),
        hints: ['hybrid'],
        allowCredentials: [{ id: new Uint8Array([2]), type: 'public-key', transports: ['hybrid'] }],
    });
    assert.equal(out.hints, undefined);
    assert.deepEqual(out.allowCredentials, []);
    assert.equal(out.userVerification, 'preferred');
});

test('phoneFirst steers the sheet to the phone with the single hybrid hint, and still sends no allowList', async () => {
    const { localSignInOptions } = await import('../app/lib/passkeys.js');
    const out = localSignInOptions({
        challenge: new Uint8Array([1]),
        hints: ['security-key', 'client-device'],
        allowCredentials: [{ id: new Uint8Array([2]), type: 'public-key', transports: ['internal'] }],
    }, { phoneFirst: true });
    assert.deepEqual(out.hints, ['hybrid']);
    assert.deepEqual(out.allowCredentials, []);
});

test('the phone button on the web sign-in dialog asks for phone first; the main button does not', async () => {
    const fs = await import('node:fs');
    const gate = fs.readFileSync(new URL('../components/AuthGate.jsx', import.meta.url), 'utf8');
    assert.match(gate, /onClick=\{\(\) => startPasskey\(\)\}/);
    assert.match(gate, /onClick=\{\(\) => startPasskey\(true\)\}/);
    assert.match(gate, /t\("authGate\.signInWithPhonePasskey"\)/);
    assert.match(gate, /\{ phoneFirst \}\)/);
});

test('sign-in asks without a captcha first and retries with one only when refused for it', async () => {
    const oldFetch = globalThis.fetch;
    const oldWindow = globalThis.window;
    const oldNavigator = globalThis.navigator;
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://auth.test';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
    globalThis.window = { PublicKeyCredential: function PublicKeyCredential() {}, isSecureContext: true };
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { credentials: {
        get: async () => { throw Object.assign(new Error('x'), { name: 'NotAllowedError' }); },
    } } });
    const bodies = [];
    globalThis.fetch = async (url, init) => {
        bodies.push(JSON.parse(init.body));
        if (bodies.length === 1) return new Response(JSON.stringify({ error_code: 'captcha_failed', msg: 'captcha protection' }), { status: 400 });
        return new Response(JSON.stringify({ challenge_id: 'c', options: { challenge: 'AQ' } }), { status: 200 });
    };
    try {
        await assert.rejects(signInWithPasskey('tok'), { name: 'NotAllowedError' });
        assert.deepEqual(bodies[0], {});
        assert.deepEqual(bodies[1], { gotrue_meta_security: { captcha_token: 'tok' } });
    } finally {
        globalThis.fetch = oldFetch;
        globalThis.window = oldWindow;
        Object.defineProperty(globalThis, 'navigator', { configurable: true, value: oldNavigator });
    }
});
