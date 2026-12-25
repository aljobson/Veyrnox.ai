import test from 'node:test';
import { appleKeys, idToken } from './helpers/appleIdentity.mjs';
import assert from 'node:assert/strict';
import { appleRevocationKey, isAppleAuthorizationCode, revokeAppleAccess } from '../lib/appleTokenRevocation.js';

const SUBJECT = '000123.abcdef.0456';
const CODE = 'c0123456789abcdef.0.mrtxy.AbC-dEf_123';
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64');
const PEM = `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
const env = { APPLE_SIGNIN_KEY: JSON.stringify({ kid: 'ABC123DEFG', key: PEM }) };

const savedFetch = globalThis.fetch;
const savedErr = console.error;
let calls, logged;
test.beforeEach(() => { calls = []; logged = []; console.error = (...a) => logged.push(a.join(' ')); });
test.afterEach(() => { globalThis.fetch = savedFetch; console.error = savedErr; });
function apple({ token = { status: 200, body: { refresh_token: 'r-secret', id_token: idToken(SUBJECT) } }, revoke = { status: 200 } } = {}) {
    globalThis.fetch = async (url, init) => {
        const form = new URLSearchParams(init.body);
        calls.push({ url: String(url), method: init.method, redirect: init.redirect, form });
        if (String(url).endsWith('/auth/keys')) return Response.json(appleKeys);
        const answer = String(url).endsWith('/auth/token') ? token : revoke;
        if (answer.fail) throw new Error('network r-secret');
        return new Response(answer.body ? JSON.stringify(answer.body) : null, { status: answer.status });
    };
}

test('trades the one-time code for a token and revokes that token', async () => {
    apple();
    assert.equal(await revokeAppleAccess(CODE, SUBJECT, env), true);
    assert.deepEqual(calls.map((c) => [c.method, c.url]), [
        ['POST', 'https://appleid.apple.com/auth/token'], ['GET', 'https://appleid.apple.com/auth/keys'], ['POST', 'https://appleid.apple.com/auth/revoke']]);
    assert.ok(calls.every(c => c.redirect === 'manual'));
    const [trade, , revoke] = calls.map((c) => Object.fromEntries(c.form));
    assert.equal(trade.grant_type, 'authorization_code');
    assert.equal(trade.code, CODE);
    assert.equal(trade.client_id, 'ai.veyrnox.app');
    assert.equal(revoke.token, 'r-secret');
    assert.equal(revoke.token_type_hint, 'refresh_token');
    assert.equal(revoke.client_id, 'ai.veyrnox.app');
});

test('signs the client secret the way Apple asks', async () => {
    apple();
    await revokeAppleAccess(CODE, SUBJECT, env);
    const [head, body, signature] = calls[0].form.get('client_secret').split('.');
    const read = (part) => JSON.parse(Buffer.from(part, 'base64url').toString());
    assert.deepEqual(read(head), { alg: 'ES256', kid: 'ABC123DEFG' });
    const claims = read(body);
    assert.equal(claims.iss, 'R54268MWFV');
    assert.equal(claims.sub, 'ai.veyrnox.app');
    assert.equal(claims.aud, 'https://appleid.apple.com');
    assert.ok(claims.exp > Date.now() / 1000 && claims.exp - claims.iat <= 600);
    assert.equal(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey,
        Buffer.from(signature, 'base64url'), new TextEncoder().encode(`${head}.${body}`)), true);
});

test('without a linked Apple identity the one-time code is never exchanged', async () => {
    apple();
    for (const subject of [null, undefined, '']) {
        assert.equal(await revokeAppleAccess(CODE, subject, env), false);
    }
    assert.deepEqual(calls, []);
});

test('only a verified identity for this app and the linked account can revoke access', async () => {
    const mismatched = idToken('someone-else');
    const forged = idToken(SUBJECT).split('.').slice(0, 2).join('.') + '.' + mismatched.split('.')[2];
    for (const answer of [
        mismatched, forged, 'garbage', undefined, idToken(SUBJECT, { exp: 0 }),
        idToken(SUBJECT, { iss: 'elsewhere' }), idToken(SUBJECT, { aud: 'another-app' }),
    ]) {
        calls = [];
        apple({ token: { status: 200, body: { refresh_token: 'r-secret', id_token: answer } } });
        assert.equal(await revokeAppleAccess(CODE, SUBJECT, env), false);
        assert.equal(calls[0].url, 'https://appleid.apple.com/auth/token');
        assert.ok(calls.every(c => !c.url.endsWith('/auth/revoke')));
    }
});

test('without a usable key it makes no call and says it did not revoke', async () => {
    apple();
    for (const value of [undefined, '', 'not json', '[]', 'null', '{}', JSON.stringify({ kid: 'short', key: PEM }), JSON.stringify({ kid: 'ABC123DEFG' })]) {
        assert.equal(appleRevocationKey({ APPLE_SIGNIN_KEY: value }), null);
        assert.equal(await revokeAppleAccess(CODE, SUBJECT, { APPLE_SIGNIN_KEY: value }), false);
    }
    assert.equal(await revokeAppleAccess(CODE, SUBJECT, { APPLE_SIGNIN_KEY: JSON.stringify({ kid: 'ABC123DEFG', key: 'AAAA' }) }), false);
    assert.deepEqual(calls, []);
});

test('a refusal or an outage at Apple is false, never a throw, and nothing secret is logged', async () => {
    for (const answers of [
        { token: { status: 400, body: { error: 'invalid_grant' } } }, { token: { status: 200, body: {} } }, { token: { fail: true } },
        { token: { status: 307 } }, { revoke: { status: 307 } },
        { revoke: { status: 400, body: { error: 'invalid_client' } } }, { revoke: { fail: true } },
    ]) {
        apple(answers);
        assert.equal(await revokeAppleAccess(CODE, SUBJECT, env), false);
    }
    assert.ok(logged.length >= 5);
    for (const secret of [CODE, 'r-secret', der.slice(0, 20)]) assert.ok(!logged.join('\n').includes(secret));
});

test('only a plausible code is accepted', () => {
    assert.equal(isAppleAuthorizationCode(CODE), true);
    for (const value of [undefined, null, 7, '', 'a b', 'x&client_id=y', 'a'.repeat(1025)]) assert.equal(isAppleAuthorizationCode(value), false);
});
