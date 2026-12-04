import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as api from '../lib/musicVideoApi.js';

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', C = '33333333-3333-4333-8333-333333333333';
const ON = { APP_RUNTIME_FLAGS: '{"musicVideo":true}', OPENAI_API_KEY: 'k' };
const base = 'https://veyrnox.test/api/v1/music/videos';
const context = { params: Promise.resolve({ id: B }) };
const quoteBody = { version_id: A, start_ms: 1000, length_seconds: 15, aspect: '9:16', resolution: '1080p', look: 'private look', shots: ['private one', 'private two'] };
const redoBody = { request_id: B, ordinals: [2, 1], prompts: { 1: 'private new' } };
const submitBody = { quote_id: A, idempotency_key: 'press-00000001' };
const quoted = { ok: true, quote_id: C, shots: 2, shot_credits: 5, join_credits: 10, total_credits: 20, lines: [], balance: 50, affordable: true, expires_at: 'x' };
const submitted = { ok: true, idempotent: false, request_id: B, shot_job_ids: [A, C], join_job_id: C, total_credits: 20, balance_after: 30 };
const kept = { ok: true, look: 'kept look', shots: ['kept one', 'kept two'] };
const video = { id: B, idempotency_key: 'press-00000001', status: 'failed', aspect: '9:16', length_seconds: 15, song_title: 'Salt', redo_of: null, created_at: 't',
    prompt: 'private', r2_key: 'music/secret',
    shots: [{ ordinal: 1, job_id: A, state: 'REFUNDED', error_code: 'PROVIDER weird', credits: 5, refunded: true, reused: false, prompt: 'private' },
        { ordinal: 2, job_id: C, state: 'STORED', error_code: null, credits: 0, refunded: false, reused: true }],
    join: { job_id: C, state: 'REFUNDED', refunded: true, r2_key: 'secret' },
    receipt: [{ kind: 'shot', ordinal: 1, type: 'debit', credits: 5, created_at: 't', reason: 'private' }],
    charged_credits: 15, refunded_credits: 15, can_cancel: false, can_redo: true };
const ROUTES = {
    song: { fn: api.getMusicVideoSong, file: 'song', method: 'GET', url: `${base}/song?version_id=${A}`, flagged: true, rpc: 'music_video_song_source' },
    quote: { fn: api.postMusicVideoQuote, file: 'quote', method: 'POST', url: `${base}/quote`, body: quoteBody, flagged: true, rpc: 'music_video_quote' },
    redo: { fn: api.postMusicVideoRedoQuote, file: 'redo-quote', method: 'POST', url: `${base}/redo-quote`, body: redoBody, flagged: true, rpc: 'music_video_redo_quote' },
    submit: { fn: api.postMusicVideoSubmit, file: 'submit', method: 'POST', url: `${base}/submit`, body: submitBody, flagged: true, rpc: 'music_video_submit' },
    list: { fn: api.listMusicVideos, file: '', method: 'GET', url: base, rpc: 'music_video_list' },
    get: { fn: (r, d) => api.getMusicVideo(r, context, d), file: '[id]', method: 'GET', url: `${base}/${B}`, rpc: 'music_video_get', context },
    cancel: { fn: (r, d) => api.cancelMusicVideo(r, context, d), file: '[id]/cancel', method: 'POST', url: `${base}/${B}/cancel`, rpc: 'music_video_cancel', context },
};
// One file answers all seven addresses: each route file of its own costs about 18 KiB of the Worker.
const ROUTE_FILE = '../app/api/v1/music/videos/[[...videoPath]]/route.js';
const pathOf = (url) => new URL(url).pathname.slice(new URL(base).pathname.length).split('/').filter(Boolean);
const at = (route) => ({ params: Promise.resolve(pathOf(route.url).length ? { videoPath: pathOf(route.url) } : {}) });
const request = (route, { auth = A, body = route.body, url = route.url, raw } = {}) => new Request(url, {
    method: route.method, headers: { 'content-type': 'application/json', ...(auth === null ? {} : { 'x-veyrnox-auth-id': auth }) },
    ...(route.method === 'POST' ? { body: raw ?? JSON.stringify(body ?? {}) } : {}),
});
async function call(name, { answers = {}, env = ON, measure, screen, req, ...opts } = {}) {
    const route = ROUTES[name], steps = [], logs = [], saved = console.error;
    console.error = (...args) => logs.push(args.join(' '));
    try {
        const response = await route.fn(req || request(route, opts), {
            env, dbcfg: { supabaseUrl: 'https://db.test', serviceRoleKey: 'test' },
            r2cfg: { accountId: 'a', accessKeyId: 'b', secretAccessKey: 'c', bucket: 'd' },
            call: async (rpc, args) => {
                steps.push([rpc, args]);
                const answer = rpc in answers ? answers[rpc] : {
                    consume_upload_request: { ok: true }, music_video_song_source: { ok: true, r2_key: 'music/secret', mime_type: 'audio/mpeg', size_bytes: 9, lyrics: 'la' },
                    music_video_quote: quoted, music_video_redo_quote: { ...quoted, reused: [] }, music_video_redo_text: kept, music_video_submit: submitted,
                    music_video_list: { ok: true, videos: [video], next_before: B }, music_video_get: { ok: true, video },
                    music_video_cancel: { ok: true, idempotent: false, refunded: 2, still_running: 1 },
                }[rpc];
                if (answer instanceof Error) throw answer;
                return answer;
            },
            measure: async (...args) => { steps.push(['measure', args[0]]); return measure || { ok: true, durationMs: 60000 }; },
            screen: async (text) => { steps.push(['screen', text]); return screen || { ok: true }; },
        });
        const body = await response.json();
        assert.equal(response.headers.get('cache-control'), 'no-store');
        for (const word of ['private', 'kept', 'music/secret']) {
            assert.ok(!JSON.stringify(body).includes(word), `${name} answers without ${word}`);
            assert.ok(!logs.join('').includes(word), `${name} logs without ${word}`);
        }
        return { status: response.status, body, steps, names: steps.map(([step]) => step), headers: response.headers };
    } finally { console.error = saved; }
}

for (const [name, route] of Object.entries(ROUTES)) {
    test(`${name}: 401 without a caller, with the flag on or off, before anything else`, async () => {
        for (const env of [ON, {}]) for (const auth of [null, '', 'nobody']) {
            const r = await call(name, { env, auth });
            assert.equal(r.status, 401); assert.deepEqual(r.body, { error: 'not_authenticated' }); assert.deepEqual(r.steps, []);
        }
    });
    test(`${name}: the real route file with the flag off`, async () => {
        const handlers = await import(ROUTE_FILE);
        const keys = { APP_RUNTIME_FLAGS: undefined, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test', NEXT_PUBLIC_SUPABASE_URL: 'https://db.test' };
        const saved = Object.fromEntries(Object.keys(keys).map((k) => [k, process.env[k]])), realFetch = globalThis.fetch, realError = console.error;
        for (const [k, v] of Object.entries(keys)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
        const calls = []; console.error = () => {};
        globalThis.fetch = async (url) => { calls.push(String(url)); return Response.json({ ok: false, code: 'NOT_FOUND' }); };
        try {
            const req = request(route), response = await handlers[route.method](req, at(route));
            if (route.flagged) {
                assert.equal(response.status, 404); assert.deepEqual(await response.json(), { error: 'music_video_unavailable' });
                assert.deepEqual(calls, []); assert.equal(req.bodyUsed, false, 'the body is not read');
            } else { assert.equal(response.status, 404); assert.deepEqual(await response.json(), { error: 'not_found' }); assert.equal(calls.length, 1); assert.ok(calls[0].endsWith(route.rpc)); }
        } finally {
            globalThis.fetch = realFetch; console.error = realError;
            for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
        }
    });
    test(`${name}: only a literal true opens the flag; reads and cancel never need it`, async () => {
        for (const flags of ['{}', '{"musicVideo":"true"}', '{"musicVideo":1}', 'nonsense', undefined]) {
            const r = await call(name, { env: { ...ON, APP_RUNTIME_FLAGS: flags } });
            assert.equal(r.status, route.flagged ? 404 : 200);
            if (route.flagged) assert.deepEqual(r.steps, []);
        }
    });
    test(`${name}: an unknown, null or thrown answer`, async () => {
        for (const answer of [{ ok: false, code: 'SOMETHING_NEW', message: 'private' }, { ok: false, code: 'constructor' }]) {
            const r = await call(name, { answers: { [route.rpc]: answer } });
            assert.equal(r.status, 502); assert.deepEqual(r.body, { error: 'temporarily_unavailable' });
        }
        for (const answer of [null, undefined, {}, 'text', { ok: false }, { ok: 'true' }, new Error('private')]) {
            const r = await call(name, { answers: { [route.rpc]: answer } });
            assert.equal(r.status, name === 'submit' ? 503 : 502);
            assert.equal(r.body.error, name === 'submit' ? 'music_video_acceptance_unknown' : 'temporarily_unavailable');
        }
    });
}

// Every code each function can return, read from 0634-0644, ledger_debit (0623) and the spend guard.
const song = { SONG_NOT_ELIGIBLE: [404, 'song_not_eligible'] };
const CODES = {
    song, quote: { ...song, NOT_FOUND: [404, 'not_found'], INVALID_INPUTS: [400, 'invalid_request'], NOT_ENABLED: [503, 'music_video_paused'], RATE_LIMITED: [429, 'rate_limited'] },
    submit: { ...song, NOT_FOUND: [404, 'not_found'], INVALID_INPUTS: [400, 'invalid_request'], IDEMPOTENCY_CONFLICT: [409, 'idempotency_conflict'],
        QUOTE_USED: [409, 'quote_used'], QUOTE_EXPIRED: [409, 'quote_expired'], ACCOUNT_FROZEN: [403, 'account_frozen'], AI_DISABLED: [403, 'ai_disabled'], LIMIT_TOO_LOW: [403, 'generation_limit_too_low'],
        PROMPT_REQUIRED: [422, 'prompt_required'], LOOK_REQUIRED: [422, 'look_required'], NOT_SETTLED: [409, 'not_settled'],
        SOURCE_STILL_RUNNING: [409, 'source_still_running'], NOT_REUSABLE: [409, 'not_reusable'], PRICE_CHANGED: [409, 'price_changed'],
        TOO_MANY_OPEN: [409, 'too_many_open'], RENDER_LIMIT: [409, 'render_limit'], INSUFFICIENT_BALANCE: [402, 'insufficient_balance'],
        RATE_LIMITED: [429, 'rate_limited'], ACCOUNT_ON_HOLD: [403, 'account_on_hold'], NO_BALANCE_ROW: [409, 'user_not_provisioned'],
        INVALID_CREDITS: [503, 'music_video_paused'], PROVIDER_ADMISSION_PAUSED: [503, 'provider_admission_paused'] },
    list: { NOT_FOUND: [404, 'not_found'], INVALID_CURSOR: [400, 'invalid_cursor'] }, get: { NOT_FOUND: [404, 'not_found'] },
    cancel: { NOT_FOUND: [404, 'not_found'], NOT_CANCELLABLE: [409, 'not_cancellable'] },
};
CODES.redo = { ...CODES.quote, NOT_SETTLED: [409, 'not_settled'], SOURCE_STILL_RUNNING: [409, 'source_still_running'],
    REDO_REQUIRED: [409, 'redo_required'], LOOK_REQUIRED: [422, 'look_required'], PROMPT_REQUIRED: [422, 'prompt_required'] };
for (const [name, codes] of Object.entries(CODES)) test(`${name}: every SQL code has its own status and word`, async () => {
    for (const [code, [status, error]] of Object.entries(codes)) {
        const r = await call(name, { answers: { [ROUTES[name].rpc]: { ok: false, code, retry_after_seconds: 17, message: 'private', balance: 3 } } });
        assert.deepEqual([r.status, r.body], [status, { error }], code);
        assert.equal(r.headers.get('retry-after'), status === 429 || status === 503 ? '17' : null, code);
    }
});
test('every code the migrations return for these functions is in the table above', () => {
    const sql = (f) => readFileSync(new URL(`../packages/db/schema/supabase/${f}`, import.meta.url), 'utf8');
    const body = (text, fn) => { const at = text.indexOf(`CREATE OR REPLACE FUNCTION ${fn}(`); assert.ok(at >= 0, fn); return text.slice(at, at + 1 + text.slice(at + 1).search(/\n(?:CREATE|REVOKE|DROP) /)); };
    const redo = sql('0643_music_video_redo.sql'), join36 = sql('0636_music_video_join.sql'), now = sql('0644_music_video_api.sql');
    const source = body(redo, 'private.music_video_redo_source').match(/RETURN '([A-Z_]+)'/g).map((m) => m.slice(8, -1));
    for (const [name, text, extra] of [
        ['quote', body(redo, 'private.music_video_make_quote'), []],
        ['redo', body(redo, 'public.music_video_redo_quote') + body(redo, 'private.music_video_make_quote'), source],
        ['redo', body(now, 'public.music_video_redo_text'), source],
        ['submit', body(now, 'public.music_video_submit'), source],
        ['submit', body(sql('0623_editor_manual_commit_credits.sql'), 'private.ledger_debit_for_admission'), []],
        ['get', body(now, 'public.music_video_get'), []], ['list', body(now, 'public.music_video_list'), []],
        ['cancel', join36.slice(join36.indexOf('FUNCTION public.music_video_cancel'), join36.indexOf('FUNCTION public.sweep_stuck_jobs')), []],
        ['song', body(sql('0634_music_video_admission.sql'), 'public.music_video_song_source'), []],
    ]) {
        const found = new Set([...[...text.matchAll(/'code','([A-Z_]+)'/g)].map((m) => m[1]), ...extra]);
        for (const own of ['PROVIDER_SPEND_LIMIT', 'FEATURE_PAUSED']) found.delete(own); // tested below
        assert.ok(found.size > 0, name);
        for (const code of found) assert.ok(code in CODES[name], `${name} must map ${code}`);
    }
});
test('a paused generation switch gives the existing feature_paused answer', async () => {
    const r = await call('submit', { answers: { music_video_submit: { ok: false, code: 'FEATURE_PAUSED' } } });
    assert.deepEqual([r.status, r.body, r.headers.get('retry-after')], [503, { error: 'feature_paused' }, '15']);
});
test('a spend refusal keeps the existing public wording, and extra detail is limited to ordinals', async () => {
    const spend = async (scope) => call('submit', { answers: { music_video_submit: { ok: false, code: 'PROVIDER_SPEND_LIMIT', scope, retry_after_seconds: 90 } } });
    const user = await spend('user_inflight'); assert.equal(user.status, 429); assert.deepEqual(user.body, { error: 'supplier_spend_limit', retry_after_seconds: 90 });
    const global = await spend('global_day'); assert.equal(global.status, 503); assert.equal(global.headers.get('retry-after'), '90');
    const redo = (a) => call('redo', { answers: { music_video_redo_quote: a } });
    assert.deepEqual((await redo({ ok: false, code: 'REDO_REQUIRED', ordinals: [1, 'private', 9] })).body, { error: 'redo_required', ordinals: [1] });
    assert.deepEqual((await redo({ ok: false, code: 'PROMPT_REQUIRED', ordinal: 2 })).body, { error: 'prompt_required', ordinal: 2 });
});

const long = (n) => '\u{1F3B5}'.repeat(n);
const badText = ['', ' ', '\n', ' \n ', 1, null, [], {}, 'a\tb', 'a\r', 'a\u0000', 'a\u007f', 'a\u0085', 'a\ud800', '\udc00a'];
const BAD = {
    quote: [[], null, 'x', 1, {}, { ...quoteBody, song_duration_ms: 60000 }, { ...quoteBody, duration_ms: 1 }, { ...quoteBody, look: undefined },
        ...['x', null, 1, `${A}0`].map((version_id) => ({ ...quoteBody, version_id })), ...[-1, 1.5, '1', null, 2 ** 53].map((start_ms) => ({ ...quoteBody, start_ms })),
        ...[4, 31, 15.5, '15', null].map((length_seconds) => ({ ...quoteBody, length_seconds })), ...['1:1', '', null, 9].map((aspect) => ({ ...quoteBody, aspect })),
        ...['4k', '1080P', '', null, 9].map((resolution) => ({ ...quoteBody, resolution })),
        ...[...badText, long(201)].map((look) => ({ ...quoteBody, look })), ...[...badText, long(801)].map((s) => ({ ...quoteBody, shots: ['a', s] })),
        ...[[], ['a'], ['a', 'b', 'c'], 'ab', null].map((shots) => ({ ...quoteBody, shots }))],
    redo: [[], null, {}, { ...redoBody, start_ms: 0 }, { ...redoBody, prompts: undefined }, ...['x', null].map((request_id) => ({ ...redoBody, request_id })),
        ...[null, 'x', [0], [5], [1, 1], ['1'], [1.5], [null], [[1]], [1, 2, 3, 4, 1]].map((ordinals) => ({ ...redoBody, prompts: {}, ordinals })),
        ...[null, [], 'x', { 3: 'x' }, { look: 'x' }, { '01': 'x' }, { constructor: 'x' }].map((prompts) => ({ ...redoBody, prompts })),
        ...[...badText, long(801)].map((t) => ({ ...redoBody, prompts: { 1: t } })), ...[...badText, long(201)].map((look) => ({ ...redoBody, look }))],
    submit: [[], null, {}, { ...submitBody, total_credits: 20 }, { ...submitBody, quote_id: 'x' }, ...['short', '', null, 1, 'a b c d e f', 'x'.repeat(129), '\u00e9'.repeat(9)].map((idempotency_key) => ({ ...submitBody, idempotency_key }))],
};
for (const [name, bodies] of Object.entries(BAD)) test(`${name}: bad input reaches nothing`, async () => {
    for (const body of bodies) {
        const r = await call(name, { body, raw: JSON.stringify(body) });
        assert.equal(r.status, 400, JSON.stringify(body)); assert.deepEqual(r.steps, []);
    }
    for (const [raw, status, error] of [['{', 400, 'invalid_json'], ['', 400, 'invalid_json'], [`"${'x'.repeat(50000)}"`, 413, 'body_too_large']]) {
        const r = await call(name, { raw }); assert.deepEqual([r.status, r.body.error], [status, error]); assert.deepEqual(r.steps, []);
    }
});
test('query and path input is exact', async () => {
    for (const query of ['', `?version_id=x`, `?version_id=${A}&version_id=${A}`, `?version_id=${A}&duration_ms=1`]) {
        const r = await call('song', { url: `${base}/song${query}` }); assert.equal(r.status, 400); assert.deepEqual(r.steps, []);
    }
    for (const query of ['?limit=0', '?limit=21', '?limit=-1', '?limit=1.5', '?limit=x', '?limit=', '?limit=5&limit=6', '?before=x', '?user=1']) {
        const r = await call('list', { url: base + query }); assert.equal(r.status, 400, query); assert.deepEqual(r.steps, []);
    }
    assert.deepEqual((await call('list', { url: `${base}?limit=20&before=${B}` })).steps, [['music_video_list', { p_auth_id: A, p_limit: 20, p_before: B }]]);
    assert.deepEqual((await call('list')).steps, [['music_video_list', { p_auth_id: A, p_limit: 10, p_before: null }]]);
    for (const fn of [api.getMusicVideo, api.cancelMusicVideo]) {
        const r = await fn(request(ROUTES.cancel), { params: Promise.resolve({ id: 'x' }) }, { env: ON, call: () => assert.fail() });
        assert.equal(r.status, 400);
    }
});
test('the largest valid bodies pass, counted in code points', async () => {
    const r = await call('quote', { body: { ...quoteBody, length_seconds: 30, look: long(200), shots: Array(4).fill(long(800)) } });
    assert.equal(r.status, 200);
    assert.equal((await call('redo', { body: { ...redoBody, look: 'line\nbreak', prompts: { 1: long(800) } } })).status, 200);
    assert.equal((await call('submit', { body: { ...submitBody, idempotency_key: 'x'.repeat(128) } })).status, 202);
});

test('quote: limiter, song, measure, screen, quote, with the measured length', async () => {
    const r = await call('quote');
    assert.deepEqual(r.names, ['consume_upload_request', 'music_video_song_source', 'measure', 'screen', 'music_video_quote']);
    assert.deepEqual(r.steps[3][1], { look: 'private look', shots: [{ ordinal: 1, text: 'private one' }, { ordinal: 2, text: 'private two' }] });
    assert.deepEqual(r.steps[4][1], { p_auth_id: A, p_version_id: A, p_song_duration_ms: 60000, p_start_ms: 1000, p_length_seconds: 15,
        p_aspect: '9:16', p_resolution: '1080p', p_look: 'private look', p_shot_prompts: ['private one', 'private two'] });
    assert.equal(r.status, 200); assert.equal(r.body.total_credits, 20); assert.equal('ok' in r.body, false);
    assert.equal((await call('quote', { measure: { ok: true, durationMs: 16000 } })).status, 200);
    const legacy = await call('quote', { body: Object.fromEntries(Object.entries(quoteBody).filter(([key]) => key !== 'resolution')) });
    assert.equal(legacy.status, 200); assert.equal(legacy.steps[4][1].p_resolution, '720p');
    const outside = await call('quote', { measure: { ok: true, durationMs: 15999 } });
    assert.deepEqual([outside.status, outside.body], [400, { error: 'range_outside_song' }]); assert.ok(!outside.names.includes('screen'));
});
test('redo: limiter, kept text, screen, quote; no measurement; only supplied text is passed on', async () => {
    const r = await call('redo');
    assert.deepEqual(r.names, ['consume_upload_request', 'music_video_redo_text', 'screen', 'music_video_redo_quote']);
    assert.deepEqual(r.steps[2][1], { look: 'kept look', shots: [{ ordinal: 1, text: 'private new' }, { ordinal: 2, text: 'kept two' }] });
    assert.deepEqual(r.steps[3][1], { p_auth_id: A, p_request_id: B, p_ordinals: [1, 2], p_prompts: { 1: 'private new' } });
    const look = await call('redo', { body: { request_id: B, ordinals: [], prompts: {}, look: 'private look' } });
    assert.deepEqual(look.steps[2][1], { look: 'private look', shots: [] });
    assert.deepEqual(look.steps[3][1].p_prompts, { look: 'private look' });
});
test('redo: missing kept text is asked for before any screening call', async () => {
    const redo = (body, text) => call('redo', { body, answers: { music_video_redo_text: text } });
    for (const [body, text, status, error] of [
        [redoBody, { ok: true, look: '', shots: ['a', 'b'] }, 422, { error: 'look_required' }],
        [redoBody, { ok: true, look: 'x', shots: ['a', ''] }, 422, { error: 'prompt_required', ordinal: 2 }],
        [{ ...redoBody, ordinals: [1, 3] }, { ok: true, look: 'x', shots: ['a', 'b'] }, 400, { error: 'invalid_request' }],
        [redoBody, { ok: true, look: ' \n', shots: ['a', 'b'] }, 422, { error: 'look_required' }],
        [redoBody, { ok: true, look: 'x', shots: ['a', ' \n'] }, 422, { error: 'prompt_required', ordinal: 2 }],
        ...['NOT_FOUND', 'NOT_SETTLED', 'SOURCE_STILL_RUNNING'].map((code) => [redoBody, { ok: false, code }, code === 'NOT_FOUND' ? 404 : 409, { error: code.toLowerCase() }]),
    ]) { const r = await redo(body, text); assert.deepEqual([r.status, r.body], [status, error]); assert.equal(r.names.at(-1), 'music_video_redo_text'); }
    // Replaced text does not need the kept copy.
    assert.equal((await redo({ ...redoBody, look: 'new', prompts: { 1: 'n', 2: 'n' } }, { ok: true, look: '', shots: ['', ''] })).status, 200);
});
for (const name of ['song', 'quote', 'redo']) test(`${name}: a refused limiter, song or screen makes no later call`, async () => {
    for (const [rate, status, error] of [[{ ok: false, code: 'RATE_LIMITED', retry_after_seconds: 9 }, 429, 'rate_limited'],
        [{ ok: false, code: 'NOT_FOUND' }, 409, 'user_not_provisioned'], [null, 502, 'temporarily_unavailable'], [new Error('private'), 502, 'temporarily_unavailable']]) {
        const r = await call(name, { answers: { consume_upload_request: rate } });
        assert.deepEqual([r.status, r.body.error], [status, error]); assert.deepEqual(r.names, ['consume_upload_request']);
        if (status === 429) assert.equal(r.headers.get('retry-after'), '9');
    }
    if (name !== 'redo') for (const [status, error] of [[422, 'song_unreadable'], [503, 'song_read_unavailable'], [404, 'song_not_eligible']]) {
        const r = await call(name, { measure: { ok: false, status, error } });
        assert.deepEqual([r.status, r.body], [status, { error }]); assert.equal(r.names.at(-1), 'measure');
    }
    if (name !== 'song') for (const [screen, status, body] of [
        [{ ok: false, error: 'screening_unavailable' }, 503, { error: 'screening_unavailable' }], [{}, 503, { error: 'screening_unavailable' }],
        [{ ok: false, error: 'text_refused', field: 'look' }, 422, { error: 'text_refused', field: 'look' }],
        [{ ok: false, error: 'text_refused', field: 'shot', ordinal: 2 }, 422, { error: 'text_refused', field: 'shot', ordinal: 2 }],
    ]) { const r = await call(name, { screen }); assert.deepEqual([r.status, r.body], [status, body]); assert.equal(r.names.at(-1), 'screen'); }
});
test('song answers the measured length and the lyrics', async () => {
    const r = await call('song'); assert.deepEqual([r.status, r.body], [200, { duration_ms: 60000, lyrics: 'la' }]);
    const none = await call('song', { answers: { music_video_song_source: { ok: true, r2_key: 'k', lyrics: null } } });
    assert.deepEqual(none.body, { duration_ms: 60000, lyrics: null });
});
test('submit: one RPC with the body key; a malformed acceptance is never a refusal', async () => {
    const r = await call('submit');
    assert.deepEqual(r.steps, [['music_video_submit', { p_auth_id: A, p_quote_id: A, p_idempotency_key: 'press-00000001' }]]);
    assert.equal(r.status, 202); assert.equal(r.body.request_id, B);
    const again = await call('submit', { answers: { music_video_submit: { ...submitted, idempotent: true } } });
    assert.equal(again.status, 200); assert.equal(again.body.idempotent, true);
    for (const broken of [{ request_id: 'x' }, { join_job_id: null }, { shot_job_ids: null }, { shot_job_ids: ['x'] }, { total_credits: '20' }]) {
        const b = await call('submit', { answers: { music_video_submit: { ...submitted, ...broken } } });
        assert.deepEqual([b.status, b.body], [503, { error: 'music_video_acceptance_unknown' }]); assert.ok(b.headers.get('retry-after'));
    }
});
test('list and detail pass ids and ledger facts only', async () => {
    const expected = { id: B, idempotency_key: 'press-00000001', status: 'failed', aspect: '9:16', length_seconds: 15, song_title: 'Salt', redo_of: null, created_at: 't',
        shots: [{ ordinal: 1, job_id: A, state: 'failed', error_code: 'provider_error', credits: 5, refunded: true, reused: false },
            { ordinal: 2, job_id: C, state: 'succeeded', error_code: null, credits: 0, refunded: false, reused: true }],
        join: { job_id: C, state: 'failed', refunded: true }, receipt: [{ kind: 'shot', ordinal: 1, type: 'debit', credits: 5, created_at: 't' }],
        charged_credits: 15, refunded_credits: 15, can_cancel: false, can_redo: true };
    assert.deepEqual((await call('get')).body, expected);
    assert.deepEqual((await call('list')).body, { videos: [expected], next_before: B });
    assert.deepEqual((await call('cancel')).body, { cancelled: true, replayed: false, refunded: 2, still_running: 1 });
    for (const [name, answer] of [['get', { ok: true }], ['list', { ok: true }], ['get', { ok: true, video: {} }]]) {
        assert.equal((await call(name, { answers: { [ROUTES[name].rpc]: answer } })).status, 502);
    }
});
test('a missing database or storage configuration answers 503', async () => {
    const savedError = console.error; console.error = () => {};
    try {
        for (const route of Object.values(ROUTES)) {
            const r = await route.fn(request(route), { env: ON, dbcfg: {}, call: () => assert.fail('no call') });
            assert.equal(r.status, 503);
        }
        const r = await api.getMusicVideoSong(request(ROUTES.song), { env: ON, dbcfg: { supabaseUrl: 'x', serviceRoleKey: 'y' }, r2cfg: {},
            call: async () => ({ ok: true }), measure: () => assert.fail('no read') });
        assert.equal(r.status, 503);
    } finally { console.error = savedError; }
});
test('only the module that screens first names the quote RPCs', () => {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const walk = (dir) => readdirSync(dir).flatMap((name) => { const path = join(dir, name);
        return name === 'node_modules' || name.startsWith('.') ? [] : statSync(path).isDirectory() ? walk(path) : /\.(m?js|jsx|ts|tsx)$/.test(name) ? [path] : []; });
    const files = [...walk(join(root, 'app')), ...walk(join(root, 'lib')), ...walk(join(root, 'packages', 'adapters')), join(root, 'worker.js'), join(root, 'middleware.js')];
    // generatedProductInventory.js is documentation text, never a call.
    const named = files.filter((f) => /music_video_(redo_)?quote\b/.test(readFileSync(f, 'utf8'))).map((f) => relative(root, f)).filter((f) => f !== 'lib/generatedProductInventory.js');
    assert.deepEqual(named, ['lib/musicVideoApi.js']);
    const source = readFileSync(join(root, 'lib/musicVideoApi.js'), 'utf8');
    for (const [fn, rpcName] of [['postMusicVideoQuote', "'music_video_quote'"], ['postMusicVideoRedoQuote', "'music_video_redo_quote'"]]) {
        assert.equal(source.split(rpcName).length, 2, `${rpcName} is called once`);
        const body = source.slice(source.indexOf(`function ${fn}(`)); const call = body.indexOf(rpcName);
        assert.ok(body.indexOf('await screened(') > 0 && body.indexOf('if (unsafe) return unsafe;') < call && call < body.indexOf('\n}\n'), fn);
    }
});

// Which handler ran, and with what, is read from the database calls. `params` is what Next would pass; `raw` is the address.
const decoded = (path) => (path.length && !(path.length === 1 && path[0] === 'index') ? { videoPath: path.map(decodeURIComponent) } : {});
async function routed(method, path, { auth = A, body, flags = ON.APP_RUNTIME_FLAGS, params = decoded(path) } = {}) {
    const handlers = await import(ROUTE_FILE);
    const keys = { APP_RUNTIME_FLAGS: flags, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test', NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', OPENAI_API_KEY: 'k' };
    const saved = Object.fromEntries(Object.keys(keys).map((k) => [k, process.env[k]])), realFetch = globalThis.fetch, realError = console.error;
    Object.assign(process.env, keys);
    const calls = []; console.error = () => {};
    globalThis.fetch = async (url, init) => { calls.push([String(url).split('/').pop(), JSON.parse(init.body)]); return Response.json({ ok: false, code: 'NOT_FOUND' }); };
    try {
        const url = `${base}${path.length ? `/${path.join('/')}` : ''}${path[0] === 'song' ? `?version_id=${A}` : ''}`;
        const req = new Request(url, { method, headers: { 'content-type': 'application/json', ...(auth === null ? {} : { 'x-veyrnox-auth-id': auth }) },
            ...(['GET', 'HEAD'].includes(method) ? {} : { body: JSON.stringify(body ?? {}) }) });
        const response = await handlers[method === 'HEAD' ? 'GET' : method](req, { params: Promise.resolve(params) });
        const text = await response.text();
        return { status: response.status, body: text ? JSON.parse(text) : null, calls, bodyUsed: req.bodyUsed, allow: response.headers.get('allow'), cache: response.headers.get('cache-control') };
    } finally {
        globalThis.fetch = realFetch; console.error = realError;
        for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
}
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const ADDRESSES = [
    { path: [], method: 'GET', first: 'music_video_list', args: { p_auth_id: A } },
    { path: ['song'], method: 'GET', first: 'consume_upload_request', args: { p_auth_id: A } },
    { path: [B], method: 'GET', first: 'music_video_get', args: { p_auth_id: A, p_request_id: B } },
    { path: ['quote'], method: 'POST', first: 'consume_upload_request', args: { p_auth_id: A }, body: quoteBody },
    { path: ['redo-quote'], method: 'POST', first: 'consume_upload_request', args: { p_auth_id: A }, body: redoBody },
    { path: ['submit'], method: 'POST', first: 'music_video_submit', args: { p_auth_id: A, p_quote_id: A, p_idempotency_key: 'press-00000001' }, body: submitBody },
    { path: [B, 'cancel'], method: 'POST', first: 'music_video_cancel', args: { p_auth_id: A, p_request_id: B } },
];
const nothing = (r, status, error, where) => {
    assert.equal(r.status, status, where); assert.deepEqual(r.body, { error }, where); assert.deepEqual(r.calls, [], where);
    assert.equal(r.bodyUsed, false, where); assert.equal(r.cache, 'no-store', where);
};
const UNKNOWN = [[B, 'other'], [B, 'cancel', 'x'], [B, 'x', 'cancel'], [B, 'CANCEL'], ['submit', 'x'], ['quote', 'x', 'y'], ['song', 'x'], [B, 'constructor'], ['a', 'b', 'c', 'd']];

test('one route file, and no other music video route file', async () => {
    assert.deepEqual(Object.keys(await import(ROUTE_FILE)).sort(), [...METHODS].sort());
    const dir = fileURLToPath(new URL('../app/api/v1/music/videos/', import.meta.url));
    assert.deepEqual(readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.js')), [join('[[...videoPath]]', 'route.js')]);
});
test('every address reaches its own handler with its own values', async () => {
    for (const a of ADDRESSES) {
        const r = await routed(a.method, a.path, a), where = `${a.method} /${a.path.join('/')}`;
        assert.equal(r.calls[0]?.[0], a.first, where);
        for (const [k, v] of Object.entries(a.args)) assert.equal(r.calls[0][1][k], v, `${where} ${k}`);
    }
    // Quote and redo quote open with the same call; the next one tells them apart.
    const second = async (path, body) => {
        const handlers = await import(ROUTE_FILE); assert.ok(handlers.POST);
        const saved = globalThis.fetch, calls = [], env = { ...process.env };
        Object.assign(process.env, { APP_RUNTIME_FLAGS: ON.APP_RUNTIME_FLAGS, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test', NEXT_PUBLIC_SUPABASE_URL: 'https://db.test' });
        globalThis.fetch = async (url) => { calls.push(String(url).split('/').pop()); return Response.json(calls.length === 1 ? { ok: true } : { ok: false, code: 'NOT_FOUND' }); };
        try {
            await handlers.POST(new Request(`${base}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-veyrnox-auth-id': A }, body: JSON.stringify(body) }), { params: Promise.resolve({ videoPath: [path] }) });
            return calls[1];
        } finally { globalThis.fetch = saved; for (const k of ['APP_RUNTIME_FLAGS', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'NEXT_PUBLIC_SUPABASE_URL']) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; } }
    };
    assert.equal(await second('quote', quoteBody), 'music_video_song_source');
    assert.equal(await second('redo-quote', redoBody), 'music_video_redo_text');
    for (const r of [await routed('GET', ['not-a-uuid']), await routed('POST', ['not-a-uuid', 'cancel'])]) nothing(r, 400, 'request_id_invalid');
});
test('HEAD answers where GET does', async () => {
    assert.equal((await routed('HEAD', [B])).calls[0][0], 'music_video_get');
    assert.equal((await routed('HEAD', [])).calls[0][0], 'music_video_list');
    const r = await routed('HEAD', ['submit']); assert.equal(r.status, 405); assert.deepEqual(r.calls, []);
});
test('a known address with the wrong method is 405 and does nothing, with the flag on or off', async () => {
    for (const flags of [ON.APP_RUNTIME_FLAGS, '{}']) for (const a of ADDRESSES) for (const method of METHODS.filter((m) => m !== a.method)) {
        const r = await routed(method, a.path, { body: submitBody, flags });
        nothing(r, 405, 'method_not_allowed', `${method} /${a.path.join('/')}`);
        assert.equal(r.allow, a.method === 'GET' ? 'GET, HEAD' : 'POST');
    }
});
test('an unknown address is 404 and does nothing, with the flag on or off', async () => {
    for (const flags of [ON.APP_RUNTIME_FLAGS, '{}']) for (const method of METHODS) for (const path of UNKNOWN) {
        nothing(await routed(method, path, { body: submitBody, flags }), 404, 'not_found', `${method} /${path.join('/')}`);
    }
    // A name every object has is an id, not a handler; names are matched exactly.
    for (const name of ['constructor', 'toString', 'SONG', 'SUBMIT']) {
        nothing(await routed('GET', [name]), 400, 'request_id_invalid', name);
        nothing(await routed('POST', [name], { body: submitBody }), 405, 'method_not_allowed', name);
    }
    nothing(await routed('POST', ['', 'cancel']), 404, 'not_found');
});
test('only the plain spelling of an address reaches a handler', async () => {
    // Next decodes the segments it passes, and drops a lone "index" (an optional catch-all then looks like the list).
    for (const [method, path, params] of [['POST', ['%73ubmit']], ['POST', ['%71uote']], ['POST', ['redo%2Dquote']], ['GET', ['%73ong']],
        ['POST', [B, '%63ancel']], ['GET', [`%32${B.slice(1)}`]], ['GET', ['index']], ['GET', ['%69ndex'], { videoPath: undefined }], ['POST', [`${B}%2Fcancel`]],
        ['POST', ['%2e', 'submit'], { videoPath: ['.', 'submit'] }], ['POST', ['submit'], { videoPath: ['other'] }], ['GET', [B], {}],
        ['POST', ['submit', ''], { videoPath: ['submit'] }], ['POST', [], { videoPath: ['submit'] }], ['GET', [], { videoPath: ['submit'] }],
        ['POST', ['SUBMIT'], { videoPath: ['submit'] }], ['POST', ['submit'], { videoPath: ['SUBMIT'] }], ['POST', [B, 'cancel'], { videoPath: [B, 'other'] }]]) {
        nothing(await routed(method, path, { body: submitBody, ...(params ? { params } : {}) }), 404, 'not_found', `${method} /${path.join('/')}`);
    }
    for (const url of ['https://veyrnox.test/api/v1/music/videosx', 'https://veyrnox.test/api/v1/other/submit']) {
        const { POST } = await import(ROUTE_FILE);
        const r = await POST(new Request(url, { method: 'POST', headers: { 'x-veyrnox-auth-id': A } }), { params: Promise.resolve({ videoPath: ['submit'] }) });
        assert.equal(r.status, 404, url);
    }
});
// tests/identityHeaders.test.mjs reaches only this file's refusal, so this is the caller check for all seven handlers.
test('without a caller every address, method and unknown path is 401 first', async () => {
    for (const method of METHODS) for (const auth of [null, '', 'nobody']) for (const path of [...ADDRESSES.map((a) => a.path), [B, 'other'], ['a', 'b', 'c'], ['%73ubmit'], ['index']]) {
        nothing(await routed(method, path, { auth, body: submitBody }), 401, 'not_authenticated', `${method} /${path.join('/')}`);
    }
});
test('the inventory aliases name exactly the addresses the route answers', () => {
    const rows = JSON.parse(readFileSync(new URL('../scripts/route-inventory-aliases.json', import.meta.url), 'utf8'))['/api/v1/music/videos/:videoPath*'];
    const wanted = ADDRESSES.map((a) => ({ path: ['/api/v1/music/videos', ...a.path.map((p) => (p === B ? ':id' : p))].join('/'), methods: [a.method], gate: 'v1' }));
    const source = readFileSync(new URL(ROUTE_FILE, import.meta.url), 'utf8');
    const named = [...source.matchAll(/case '([^']+)':/g)].map((m) => m[1]).sort();
    assert.deepEqual(named, ADDRESSES.filter((a) => a.path.length === 1 && a.path[0] !== B).map((a) => a.path[0]).sort(), 'a new address needs a row here and an alias');
    assert.deepEqual([...source.matchAll(/second === '([^']+)'/g)].map((m) => m[1]), ['cancel']);
    const key = (r) => r.path; assert.deepEqual([...rows].sort((x, y) => key(x).localeCompare(key(y))), wanted.sort((x, y) => key(x).localeCompare(key(y))));
});
