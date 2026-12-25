import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,n){return n(s==='next/server'?'next/server.js':s,c)}`));
const { POST } = await import('../app/api/v1/account/export/route.js');
const { GET } = await import('../app/api/v1/account/export/[exportId]/route.js');
const { EXPORT_SECTIONS } = await import('../lib/privacyExport.js');
const auth = '11111111-1111-4111-8111-111111111111';
const saved = { ...process.env }, savedFetch = globalThis.fetch, savedError = console.error;
let calls, results;
test.beforeEach(() => {
    Object.assign(process.env, { PRIVACY_EXPORT_ENABLED: 'true', ACCOUNT_READ_RATE_LIMIT_ENABLED: 'false', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-role' });
    calls = []; results = {}; console.error = () => {};
    globalThis.fetch = async (url, init) => {
        const name = new URL(url).pathname.split('/').pop(); calls.push({ name, args: JSON.parse(init.body) });
        if (results[name] instanceof Error) throw results[name];
        return Response.json(results[name] ?? { ok: true, rows: [], next: null });
    };
});
test.afterEach(() => {
    globalThis.fetch = savedFetch; console.error = savedError;
    for (const key of ['PRIVACY_EXPORT_ENABLED', 'ACCOUNT_READ_RATE_LIMIT_ENABLED', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']) {
        if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key];
    }
});
const req = (query = '', id = auth, aal = '') => new Request(`https://test/api/v1/account/export/${auth}?${query}`, { headers: { 'x-veyrnox-auth-id': id ?? '', 'x-veyrnox-auth-aal': aal } });
const get = (query = 'section=profile', id = auth, exportId = auth, aal = '') => GET(req(query, id, aal), { params: Promise.resolve({ exportId }) });
const post = (id = auth, aal = '') => POST(req('', id, aal));
async function error(response, status, code) {
    assert.equal(response.status, status); assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal((await response.json()).error, code);
}
test('identity is refused before outbound calls, flag or config', async () => {
    for (const id of [null, '', 'bad']) {
        await error(await post(id), 401, 'not_authenticated'); await error(await get('section=profile', id), 401, 'not_authenticated');
    }
    assert.equal(calls.length, 0);
});
test('only exact true enables; missing config is typed', async () => {
    for (const value of [undefined, 'TRUE', 'false']) {
        if (value === undefined) delete process.env.PRIVACY_EXPORT_ENABLED; else process.env.PRIVACY_EXPORT_ENABLED = value;
        await error(await post(), 404, 'not_found'); await error(await get(), 404, 'not_found');
    }
    process.env.PRIVACY_EXPORT_ENABLED = 'true'; delete process.env.SUPABASE_URL;
    await error(await post(), 503, 'gateway_not_configured'); await error(await get(), 503, 'gateway_not_configured');
    assert.equal(calls.length, 0);
});
test('the shared runtime binding turns the export on only when privacyExport is exactly true', async () => {
    delete process.env.PRIVACY_EXPORT_ENABLED;
    results.start_privacy_export = { ok: true, export_id: auth, as_of: 'now', expires_at: 'later', resumed: false };
    try {
        for (const value of [undefined, 'nope', '{}', '{"privacyExport":"true"}', '{"privacyExport":false}']) {
            if (value === undefined) delete process.env.APP_RUNTIME_FLAGS; else process.env.APP_RUNTIME_FLAGS = value;
            await error(await post(), 404, 'not_found'); await error(await get(), 404, 'not_found');
        }
        assert.equal(calls.length, 0);
        process.env.APP_RUNTIME_FLAGS = '{"privacyExport":true}';
        assert.equal((await post()).status, 200); assert.equal((await get()).status, 200);
    } finally {
        if (saved.APP_RUNTIME_FLAGS === undefined) delete process.env.APP_RUNTIME_FLAGS; else process.env.APP_RUNTIME_FLAGS = saved.APP_RUNTIME_FLAGS;
    }
});
test('start exposes only metadata and forwards assurance', async () => {
    results.start_privacy_export = { ok: true, export_id: auth, as_of: 'now', expires_at: 'later', resumed: true, cursor_salt: 'secret' };
    const res = await post(auth, 'aal2');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { export_id: auth, as_of: 'now', expires_at: 'later', resumed: true, sections: EXPORT_SECTIONS });
    assert.equal(calls[0].args.p_aal, 'aal2'); await post(); assert.equal(calls[1].args.p_aal, 'aal1');
});
test('all start refusals and daily Retry-After', async () => {
    for (const [code, status] of Object.entries({ mfa_required: 403, account_restricted: 403, account_not_found: 404, rate_limited: 429, unknown: 502 })) {
        results.start_privacy_export = { ok: false, error: code, retry_after_seconds: 123 };
        const res = await post(); if (status === 429) assert.equal(res.headers.get('retry-after'), '123');
        await error(res, status, code === 'unknown' ? 'export_unavailable' : code);
    }
});
test('page validates composite, opaque and bigint cursors before any call', async () => {
    const bad = ['section=nope', 'section=profile&after=x', 'section=creations&after=2026-10-20T00:00:00Z',
        'section=creations&key=' + auth, 'section=creations&after=bad&key=' + auth,
        'section=creator_follows&after=2026-10-20T00:00:00Z&key=' + auth, 'section=chat_messages',
        'section=chat_messages&thread=' + auth + '&after=9223372036854775808',
        'section=chat_messages&thread=' + auth + '&after=3&key=' + auth,
        'section=watch_progress&after=2026-10-20T00:00:00Z&key=' + auth];
    for (const query of bad) await error(await get(query), 400, 'invalid_request');
    await error(await get('section=profile', auth, 'bad'), 400, 'invalid_request');
    assert.equal(calls.length, 0);
    await get(`section=chat_messages&thread=${auth}&after=9007199254740993`, auth, auth, 'aal2');
    assert.equal(calls[0].args.p_after, '9007199254740993'); assert.equal(calls[0].args.p_aal, 'aal2');
    assert.equal(calls[0].args.p_key, null); assert.equal('p_page_size' in calls[0].args, false);
    await get(`section=blocks&after=2026-10-20T00:00:00Z&key=${'ab'.repeat(32)}`);
    await get(`section=watch_progress&after=${auth}&key=${auth}`);
});
test('page maps each refusal; ledger reason never leaves Worker', async () => {
    for (const [code, status] of Object.entries({ export_not_found: 404, export_expired: 410, mfa_required: 403, account_restricted: 403, invalid_section: 400, unknown: 502 })) {
        results.read_privacy_export_page = { ok: false, error: code };
        await error(await get(), status, code === 'unknown' ? 'export_unavailable' : code);
    }
    results.read_privacy_export_page = { ok: true, rows: [{ id: auth, delta: 4, reason: 'op-note-secret' }], next: null };
    assert.deepEqual(await (await get('section=credit_history')).json(), { rows: [{ id: auth, delta: 4, kind: 'adjustment' }], next: null });
});
test('a creation error is the public code, never the provider wording, and no error stays null', async () => {
    const stored = [null, 'timeout', 'script_refused', 'Acme Video GmbH: account 4411 out of quota'];
    results.read_privacy_export_page = { ok: true, rows: stored.map(error_code => ({ id: auth, state: 'REFUNDED', error_code })), next: null };
    const body = await (await get('section=creations')).json();
    assert.deepEqual(body.rows, [null, 'timeout', 'topic_refused', 'provider_error'].map(error_code => ({ id: auth, state: 'REFUNDED', error_code })));
});
test('the shared read limiter also guards the start, before an export is recorded', async () => {
    process.env.ACCOUNT_READ_RATE_LIMIT_ENABLED = 'true';
    for (const [rate, status, code, retryAfter] of [
        [{ ok: false, code: 'NOT_FOUND' }, 404, 'account_not_found', null],
        [{ ok: false, code: 'RATE_LIMITED', retry_after_seconds: 12 }, 429, 'read_throttled', '12'],
        [new Error('private database text'), 503, 'rate_limit_unavailable', '30'],
    ]) {
        results.consume_account_read_request = rate; calls = [];
        const res = await post(); assert.equal(res.headers.get('retry-after'), retryAfter);
        await error(res, status, code); assert.deepEqual(calls.map(c => c.name), ['consume_account_read_request']);
    }
    results.consume_account_read_request = { ok: true }; calls = [];
    results.start_privacy_export = { ok: true, export_id: auth, as_of: 'now', expires_at: 'later', resumed: false };
    assert.equal((await post()).status, 200);
    assert.deepEqual(calls.map(c => c.name), ['consume_account_read_request', 'start_privacy_export']);
    for (const [code, status] of Object.entries({ mfa_required: 403, account_restricted: 403, account_not_found: 404, rate_limited: 429 })) {
        results.start_privacy_export = { ok: false, error: code, retry_after_seconds: 123 };
        await error(await post(), status, code);
    }
});
test('limiter distinguishes deleted users, temporary throttles, failure and success', async () => {
    process.env.ACCOUNT_READ_RATE_LIMIT_ENABLED = 'true';
    for (const [rate, status, code] of [
        [{ ok: false, code: 'NOT_FOUND' }, 404, 'export_not_found'],
        [{ ok: false, code: 'RATE_LIMITED', retry_after_seconds: 12 }, 429, 'read_throttled'],
        [new Error('private database text'), 503, 'rate_limit_unavailable'],
    ]) {
        results.consume_account_read_request = rate; calls = [];
        const res = await get(); if (status === 429) assert.equal(res.headers.get('retry-after'), '12');
        await error(res, status, code); assert.equal(calls.length, 1);
    }
    results.consume_account_read_request = { ok: true }; calls = [];
    assert.equal((await get()).status, 200);
    assert.deepEqual(calls.map(c => c.name), ['consume_account_read_request', 'read_privacy_export_page']);
});
test('thrown RPCs do not expose text in answers or logs', async () => {
    const logged = []; console.error = (...args) => logged.push(args);
    results.start_privacy_export = results.read_privacy_export_page = new Error('secret database payload');
    await error(await post(), 502, 'export_unavailable'); await error(await get(), 502, 'export_unavailable');
    assert.deepEqual(logged, [['export_unavailable', { section: 'start', status: 0 }], ['export_unavailable', { section: 'profile', status: 0 }]]);
});
test('a failure log names the section and upstream status and nothing the database or the person wrote', async () => {
    const logged = []; console.error = (...args) => logged.push(args);
    globalThis.fetch = async () => Response.json({ code: 'XX000', message: `secret row of ${auth}` }, { status: 500 });
    await error(await post(), 502, 'export_unavailable'); await error(await get('section=comments'), 502, 'export_unavailable');
    globalThis.fetch = async () => Response.json({ ok: false, error: `secret row of ${auth}` });
    await error(await get('section=music_beats'), 502, 'export_unavailable');
    assert.deepEqual(logged, [
        ['export_unavailable', { section: 'start', status: 500 }],
        ['export_unavailable', { section: 'comments', status: 500 }],
        ['export_unavailable', { section: 'music_beats', status: 200 }],
    ]);
});
const BEAT_READERS = { music_beats: 'read_music_beat_export_page', music_beat_versions: 'read_music_beat_version_export_page' };
test('saved beats and their versions are export sections with their own bounded readers', async () => {
    for (const [section, reader] of Object.entries(BEAT_READERS)) {
        assert.ok(EXPORT_SECTIONS.includes(section), section);
        calls = []; results = { [reader]: { ok: true, rows: [{ id: auth, doc_json: '{"a": 1}' }], next: { after: '2026-10-20T00:00:00Z', key: auth } } };
        const res = await get(`section=${section}&after=2026-10-20T00:00:00Z&key=${auth}`, auth, auth, 'aal2');
        assert.equal(res.status, 200);
        assert.deepEqual(await res.json(), { rows: [{ id: auth, doc_json: '{"a": 1}' }], next: { after: '2026-10-20T00:00:00Z', key: auth } });
        assert.deepEqual(calls, [{ name: reader, args: { p_auth_id: auth, p_aal: 'aal2', p_export_id: auth, p_after: '2026-10-20T00:00:00Z', p_key: auth, p_page_size: null } }]);
        await error(await get(`section=${section}&after=bad&key=${auth}`), 400, 'invalid_request');
    }
});
test('a missing beat reader is empty only while beat cloud saving is off', async () => {
    const savedFlags = process.env.MUSIC_RUNTIME_FLAGS;
    const missing = () => Response.json({ code: 'PGRST202' }, { status: 404 });
    globalThis.fetch = async () => missing();
    try {
        for (const section of Object.keys(BEAT_READERS)) {
            process.env.MUSIC_RUNTIME_FLAGS = '{"ui":true,"beatEditor":true}';
            assert.deepEqual(await (await get(`section=${section}`)).json(), { rows: [], next: null });
            process.env.MUSIC_RUNTIME_FLAGS = '{"ui":true,"beatEditor":true,"beatCloud":true}';
            await error(await get(`section=${section}`), 502, 'export_unavailable');
        }
    } finally {
        if (savedFlags === undefined) delete process.env.MUSIC_RUNTIME_FLAGS; else process.env.MUSIC_RUNTIME_FLAGS = savedFlags;
    }
});
