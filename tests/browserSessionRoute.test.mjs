import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserSessionHandler } from '../lib/browserSession.js';

const cfg = { supabaseUrl: 'https://auth.test', anonKey: 'public-anon' };
const request = (body, headers = {}) => new Request('https://veyrnox.ai/api/auth/session', {
    method: 'POST', headers: { origin: 'https://veyrnox.ai', 'content-type': 'application/json',
        'x-session-request': '1', ...headers }, body: JSON.stringify(body),
});
const session = { access_token: 'access', refresh_token: 'rotated', expires_in: 3600, user: { id: 'user' } };

test('session BFF rejects cross-origin, absent origin, non-JSON and missing custom headers before upstream', async () => {
    const handle = createBrowserSessionHandler(cfg, () => { throw new Error('must not fetch'); });
    for (const headers of [{ origin: 'https://evil.test' }, { origin: '' },
        { 'content-type': 'text/plain' }, { 'x-session-request': '' }, { 'sec-fetch-site': 'cross-site' }]) {
        assert.equal((await handle(request({ action: 'refresh' }, headers))).status, 403);
    }
});

test('establish rotates refresh credentials into a host-only HttpOnly cookie and never returns refresh tokens', async () => {
    let sent;
    const handle = createBrowserSessionHandler(cfg, async (url, init) => {
        sent = { url: String(url), body: JSON.parse(init.body) };
        return Response.json(session);
    });
    const res = await handle(request({ action: 'establish', refresh_token: 'original' }));
    assert.equal(res.status, 200);
    assert.deepEqual(sent.body, { refresh_token: 'original' });
    assert.match(sent.url, /grant_type=refresh_token$/);
    const data = await res.json();
    assert.equal(data.access_token, 'access');
    assert.equal('refresh_token' in data, false);
    assert.match(res.headers.get('set-cookie'), /^__Host-veyrnox_refresh=rotated;/);
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(res.headers.get('set-cookie').includes(flag));
    assert.ok(!res.headers.get('set-cookie').includes('Domain='));
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
});

test('refresh reads only the HttpOnly cookie and logout expires it', async () => {
    let body;
    const handle = createBrowserSessionHandler(cfg, async (_url, init) => {
        body = JSON.parse(init.body); return Response.json(session);
    });
    const refreshed = await handle(request({ action: 'refresh', refresh_token: 'ignored' }, { cookie: '__Host-veyrnox_refresh=cookie-refresh' }));
    assert.equal(refreshed.status, 200);
    assert.deepEqual(body, { refresh_token: 'cookie-refresh' });
    const cleared = await handle(request({ action: 'clear' }));
    assert.match(cleared.headers.get('set-cookie'), /Max-Age=0/);
    const signedOut = await handle(request({ action: 'refresh' }));
    assert.equal(signedOut.status, 200);
    assert.deepEqual(await signedOut.json(), { signed_in: false });
    assert.equal(signedOut.headers.get('set-cookie'), null);
    assert.equal((await handle(request({ action: 'establish', refresh_token: '' }))).status, 401);
});

test('a signed-out answer reaches callers as no_session without a failed request', async () => {
    const { browserSessionRequest } = await import('../app/lib/browserSessionClient.js');
    const saved = globalThis.fetch;
    globalThis.fetch = async () => Response.json({ signed_in: false });
    try {
        await assert.rejects(browserSessionRequest({ action: 'refresh' }), err => err.status === 401 && err.code === 'no_session');
    } finally { globalThis.fetch = saved; }
});

test('transient upstream failures preserve cookies; definitive invalid refresh expires them', async () => {
    for (const status of [429, 502, 400]) {
        const handle = createBrowserSessionHandler(cfg, async () => Response.json({ error_code: 'refresh_token_not_found', msg: 'private detail' }, { status }));
        const res = await handle(request({ action: 'refresh' }, { cookie: '__Host-veyrnox_refresh=old' }));
        assert.equal(res.status, status);
        assert.equal(Boolean(res.headers.get('set-cookie')), status === 400);
        assert.ok(!(await res.text()).includes('private detail'));
    }
});

test('oversized/invalid actions and ambiguous duplicate cookies fail before upstream', async () => {
    const handle = createBrowserSessionHandler(cfg, () => assert.fail('invalid body reached Auth'));
    for (const body of [{ action: 'establish', refresh_token: 'a'.repeat(5000) }, { action: 'unknown' }]) {
        assert.equal((await handle(request(body))).status, 400);
    }
    const duplicated = await handle(request({ action: 'refresh' }, {
        cookie: '__Host-veyrnox_refresh=one; __Host-veyrnox_refresh=two',
    }));
    assert.equal(duplicated.status, 401);
});

test('Origin comparison honors the actual hostname and port without trusting forwarded headers', async () => {
    const handle = createBrowserSessionHandler(cfg, () => assert.fail('clear does not reach Auth'));
    const local = origin => new Request('http://localhost:3100/api/auth/session', { method: 'POST',
        headers: { origin, 'content-type': 'application/json', 'x-session-request': '1',
            'x-forwarded-host': 'attacker.test' }, body: JSON.stringify({ action: 'clear' }) });
    assert.equal((await handle(local('http://localhost:3100'))).status, 200);
    assert.equal((await handle(local('http://localhost:3000'))).status, 403);
    assert.equal((await handle(local('https://attacker.test'))).status, 403);
});

// ADR-0395: Auth limits refreshes per IP, so the Worker passes on the browser's address.
const forwarding = { ...cfg, secretKey: 'sb_secret_test' };
async function sentHeaders(config, headers) {
    let sent;
    const handle = createBrowserSessionHandler(config, async (_url, init) => { sent = init.headers; return Response.json(session); });
    const res = await handle(request({ action: 'refresh' }, { cookie: '__Host-veyrnox_refresh=old', ...headers }));
    return { res, sent: new Headers(sent) };
}

test('with a secret key, refresh forwards CF-Connecting-IP to Auth as Sb-Forwarded-For', async () => {
    for (const [raw, expected] of [['203.0.113.9', '203.0.113.9'], ['2001:DB8::1', '2001:db8::1']]) {
        const { res, sent } = await sentHeaders(forwarding, { 'cf-connecting-ip': raw });
        assert.equal(res.status, 200);
        assert.equal(sent.get('apikey'), 'sb_secret_test');
        assert.equal(sent.get('sb-forwarded-for'), expected);
        assert.equal(sent.get('authorization'), null);
    }
});

test('an explicitly rejected secret key retries once with the publishable key and no forwarded address', async () => {
    const calls = [];
    const handle = createBrowserSessionHandler(forwarding, async (_url, init) => {
        calls.push(new Headers(init.headers));
        if (calls.length === 1) return Response.json({ message: 'Invalid API key' }, {
            status: 401, headers: { 'sb-error-code': 'UNAUTHORIZED_INVALID_API_KEY' },
        });
        return Response.json(session);
    });
    const res = await handle(request({ action: 'refresh' }, {
        cookie: '__Host-veyrnox_refresh=old', 'cf-connecting-ip': '203.0.113.9',
    }));
    assert.equal(res.status, 200);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].get('apikey'), 'sb_secret_test');
    assert.equal(calls[0].get('sb-forwarded-for'), '203.0.113.9');
    assert.equal(calls[1].get('apikey'), 'public-anon');
    assert.equal(calls[1].get('sb-forwarded-for'), null);
    assert.match(res.headers.get('set-cookie'), /^__Host-veyrnox_refresh=rotated;/);
});

test('the secret fallback keeps definitive refresh rejection sanitized and expires the cookie', async () => {
    let calls = 0;
    const handle = createBrowserSessionHandler(forwarding, async () => {
        calls += 1;
        if (calls === 1) return Response.json({ message: 'Invalid API key' }, {
            status: 401, headers: { 'sb-error-code': 'UNAUTHORIZED_INVALID_API_KEY' },
        });
        return Response.json({ error_code: 'validation_failed', msg: 'private detail' }, { status: 400 });
    });
    const res = await handle(request({ action: 'refresh' }, {
        cookie: '__Host-veyrnox_refresh=old', 'cf-connecting-ip': '203.0.113.9',
    }));
    assert.equal(calls, 2);
    assert.equal(res.status, 400);
    assert.match(res.headers.get('set-cookie'), /Max-Age=0/);
    assert.deepEqual(await res.json(), { error: 'invalid_grant' });
});

test('the publishable-key fallback is not used for user-session or unclassified failures', async () => {
    for (const [status, body, headers] of [
        [400, { error_code: 'refresh_token_not_found' }, {}],
        [401, { error_code: 'unexpected_failure' }, {}],
    ]) {
        let calls = 0;
        const handle = createBrowserSessionHandler(forwarding, async () => {
            calls += 1;
            return Response.json(body, { status, headers });
        });
        await handle(request({ action: 'refresh' }, {
            cookie: '__Host-veyrnox_refresh=old', 'cf-connecting-ip': '203.0.113.9',
        }));
        assert.equal(calls, 1);
    }
});

test('forwarding never uses client-set address headers and falls back without a valid Cloudflare address', async () => {
    const spoofed = { 'x-forwarded-for': '198.51.100.7', forwarded: 'for=198.51.100.7', 'true-client-ip': '198.51.100.7', 'x-real-ip': '198.51.100.7' };
    for (const cf of [undefined, '', 'not-an-ip', '999.1.1.1', '1.2.3.4, 5.6.7.8']) {
        const { sent } = await sentHeaders(forwarding, cf === undefined ? spoofed : { ...spoofed, 'cf-connecting-ip': cf });
        assert.equal(sent.get('sb-forwarded-for'), null, `no forwarded address for ${cf}`);
        assert.equal(sent.get('apikey'), 'public-anon', 'the secret key is only sent with a forwarded address');
    }
    const { sent } = await sentHeaders(forwarding, { ...spoofed, 'cf-connecting-ip': '203.0.113.9' });
    assert.equal(sent.get('sb-forwarded-for'), '203.0.113.9');
});

test('without a secret key the refresh request is unchanged (publishable key, no forwarded address)', async () => {
    const { sent } = await sentHeaders(cfg, { 'cf-connecting-ip': '203.0.113.9' });
    assert.equal(sent.get('apikey'), 'public-anon');
    assert.equal(sent.get('sb-forwarded-for'), null);
});

test('the secret key never reaches a response, even when Auth echoes it back', async () => {
    for (const status of [200, 400, 429, 502]) {
        const handle = createBrowserSessionHandler(forwarding, async () => Response.json(
            status === 200 ? { ...session, apikey: 'sb_secret_test' } : { error_code: 'refresh_token_not_found', msg: 'sb_secret_test' }, { status }));
        const res = await handle(request({ action: 'refresh' }, { cookie: '__Host-veyrnox_refresh=old', 'cf-connecting-ip': '203.0.113.9' }));
        const text = await res.text() + JSON.stringify([...res.headers]);
        assert.ok(!text.includes('sb_secret_test'), `status ${status}`);
    }
});
