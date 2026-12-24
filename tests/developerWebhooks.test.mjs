import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(
    `export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }`,
));
const { developerApi } = await import('../lib/developerApi.js');
const { developerOpenApi } = await import('../lib/developerOpenApi.js');
const { developerWebhookSecret, runDeveloperWebhookSweep, validateDeveloperWebhookUrl, watchDeveloperGeneration } =
    await import('../lib/developerWebhooks.js');

const USER = '33333333-3333-4333-8333-333333333333';
const CLIENT = '11111111-1111-4111-8111-111111111111';
const HOOK = '44444444-4444-4444-8444-444444444444';
const JOB = '55555555-5555-4555-8555-555555555555';
const URL_OK = 'https://hooks.example.com/veyrnox';
const ON = { APP_RUNTIME_FLAGS: '{"developerWebhooks":true}' };
const cryptoCfg = { raw: new Uint8Array(32).fill(9) };
const cfg = { supabaseUrl: 'https://db.test', serviceRoleKey: 'test-only' };

const request = (path, method = 'GET', body) => new Request(`https://veyrnox.test/api/v1/developer${path}`, {
    method, headers: { 'x-veyrnox-auth-id': USER, 'x-veyrnox-auth-client-id': CLIENT },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

function backend(t, { flags = ON.APP_RUNTIME_FLAGS, ...answers } = {}) {
    const env = {
        SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-only', APP_RUNTIME_FLAGS: flags,
        SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'), ACCOUNT_READ_RATE_LIMIT_ENABLED: 'true',
    };
    const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
    Object.assign(process.env, env);
    t.after(() => {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key]; else process.env[key] = value;
        }
    });
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        const name = new URL(String(url)).pathname.split('/').pop();
        calls.push({ name, args: JSON.parse(init.body) });
        return Response.json({
            consume_account_read_request: { ok: true },
            create_developer_webhook: { ok: true, replayed: false, id: HOOK, created_at: '2026-12-24T10:00:00Z' },
            list_developer_webhooks: { ok: true, webhooks: [], deliveries: [] },
            revoke_developer_webhook: { ok: true },
            ...answers,
        }[name]);
    });
    return calls;
}

test('webhook routes answer 404 while the switch is off', async (t) => {
    const calls = backend(t, { flags: '{}' });
    for (const [path, method] of [['/webhooks', 'GET'], ['/webhooks', 'POST'], [`/webhooks/${HOOK}`, 'DELETE']]) {
        const response = await developerApi(request(path, method, method === 'POST' ? {} : undefined), path.slice(1).split('/'));
        assert.deepEqual([response.status, await response.json()], [404, { error: 'developer_webhooks_not_open' }]);
    }
    assert.deepEqual(calls, []);
});

test('registering returns the signing secret and never sends it to the database', async (t) => {
    const calls = backend(t);
    const response = await developerApi(request('/webhooks', 'POST', { url: URL_OK, idempotency_key: 'first-key', client_id: 'x' }), ['webhooks']);
    const body = await response.json();
    assert.equal(response.status, 201, JSON.stringify(body));
    assert.match(body.signing_secret, /^vxdwhsec_[A-Za-z0-9_-]{43}$/);
    assert.deepEqual([body.id, body.url], [HOOK, URL_OK]);
    const create = calls.find((call) => call.name === 'create_developer_webhook');
    assert.deepEqual(create.args, { p_auth_id: USER, p_client_id: CLIENT, p_url: URL_OK, p_idempotency_key: 'first-key' });
    assert.ok(!JSON.stringify(calls).includes(body.signing_secret));
    assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('a repeated registration returns the same secret with 200', async (t) => {
    backend(t, { create_developer_webhook: { ok: true, replayed: true, id: HOOK, created_at: '2026-12-24T10:00:00Z' } });
    const response = await developerApi(request('/webhooks', 'POST', { url: URL_OK, idempotency_key: 'first-key' }), ['webhooks']);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).signing_secret, await developerWebhookSecret(HOOK, cryptoCfg));
});

test('unsafe addresses and bad keys are refused before the database', async (t) => {
    const calls = backend(t);
    for (const url of ['http://example.com/x', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://localhost/x', 'https://u:p@example.com/',
        'https://example.com:8443/', 'https://a.internal/', 'https://veyrnox.ai/x', 'https://api.veyrnox.ai/x', 'https://VEYRNOX.AI./x',
        'https://veyrnox.someone.workers.dev/x', 'https://2130706433/x', 7, undefined]) {
        assert.equal(validateDeveloperWebhookUrl(url), null, String(url));
        const response = await developerApi(request('/webhooks', 'POST', { url, idempotency_key: 'first-key' }), ['webhooks']);
        assert.deepEqual([response.status, await response.json()], [400, { error: 'webhook_url_invalid' }]);
    }
    assert.equal(validateDeveloperWebhookUrl('https://notveyrnox.ai/x'), 'https://notveyrnox.ai/x');
    const badKey = await developerApi(request('/webhooks', 'POST', { url: URL_OK, idempotency_key: 'short' }), ['webhooks']);
    assert.deepEqual([badKey.status, await badKey.json()], [400, { error: 'idempotency_key_invalid' }]);
    assert.ok(!calls.some((call) => call.name === 'create_developer_webhook'));
});

test('database refusals become documented codes', async (t) => {
    const answers = { create_developer_webhook: {} };
    backend(t, answers);
    for (const [code, status, error] of [['WEBHOOK_LIMIT', 409, 'webhook_limit'], ['IDEMPOTENCY_CONFLICT', 409, 'idempotency_conflict'],
        ['CLIENT_NOT_APPROVED', 403, 'client_not_approved'], ['RATE_LIMITED', 429, 'rate_limited'], ['NOT_FOUND', 409, 'user_not_provisioned'],
        ['SOMETHING_NEW', 502, 'webhooks_unavailable']]) {
        Object.assign(answers.create_developer_webhook, { ok: false, code });
        const response = await developerApi(request('/webhooks', 'POST', { url: URL_OK, idempotency_key: 'first-key' }), ['webhooks']);
        assert.deepEqual([response.status, (await response.json()).error], [status, error]);
    }
});

test('listing and removing act only for the calling client', async (t) => {
    const calls = backend(t);
    const listed = await developerApi(request('/webhooks'), ['webhooks']);
    assert.deepEqual([listed.status, await listed.json()], [200, { webhooks: [], deliveries: [] }]);
    const removed = await developerApi(request(`/webhooks/${HOOK}`, 'DELETE'), ['webhooks', HOOK]);
    assert.deepEqual([removed.status, await removed.json()], [200, { ok: true }]);
    assert.deepEqual(calls.find((call) => call.name === 'revoke_developer_webhook').args, { p_auth_id: USER, p_client_id: CLIENT, p_id: HOOK });
    const bad = await developerApi(request('/webhooks/nope', 'DELETE'), ['webhooks', 'nope']);
    assert.equal(bad.status, 400);
    const preflight = await developerApi(request('/webhooks', 'OPTIONS'), ['webhooks']);
    assert.match(preflight.headers.get('access-control-allow-methods'), /DELETE/);
});

test('a created generation is watched; a refused one, or the switch off, is not', async () => {
    const watched = [];
    const rpcCall = async (name, args) => { watched.push([name, args]); return 1; };
    const watch = (response, env = ON) => watchDeveloperGeneration(request('/generations', 'POST', {}), response, { env, cfg, rpcCall });
    await watch(Response.json({ job_id: JOB }));
    await watch(Response.json({ error: 'insufficient_credits' }, { status: 402 }));
    await watch(Response.json({ job_id: JOB }), {});
    const expected = ['watch_developer_job', { p_auth_id: USER, p_client_id: CLIENT, p_job_id: JOB }];
    assert.deepEqual(watched, [expected]);
    await watch(Response.json({ error: 'outcome_unknown', job_id: JOB }, { status: 503 }));
    assert.deepEqual(watched, [expected, expected], 'a job that may still be running is watched');
});

test('creating through the developer API watches the new job and returns the answer unchanged', async (t) => {
    const calls = backend(t, { watch_developer_job: 1 });
    const body = { model_id: 'model', idempotency_key: '12345678', confirmed_credits: 1, inputs: {} };
    const create = async () => Response.json({ job_id: JOB, balance_after: 4 });
    const response = await developerApi(request('/generations', 'POST', body), ['generations'], { create });
    assert.deepEqual([response.status, await response.json()], [200, { job_id: JOB, balance_after: 4 }]);
    assert.deepEqual(calls, [{ name: 'watch_developer_job', args: { p_auth_id: USER, p_client_id: CLIENT, p_job_id: JOB } }]);
});

test('a failed watch never changes the generation answer', async (t) => {
    t.mock.method(console, 'error', () => {});
    const response = Response.json({ job_id: JOB, balance_after: 4 });
    await watchDeveloperGeneration(request('/generations', 'POST', {}), response, { env: ON, cfg, rpcCall: async () => { throw new Error('down'); } });
    assert.deepEqual(await response.json(), { job_id: JOB, balance_after: 4 });
});

const event = (over = {}) => ({ id: '66666666-6666-4666-8666-666666666666', claim_key: '77777777-7777-4777-8777-777777777777', webhook_id: HOOK,
    url: URL_OK, type: 'generation.succeeded', occurred_at: '2026-12-24T10:00:00Z', job_id: JOB, ...over });
async function sweep(batches, fetcher, options = {}) {
    const settled = [];
    const queue = [...batches];
    const rpcCall = async (name, args) => {
        if (name === 'developer_webhook_prepare') return { ok: true, revoked: 0, ready: 1 };
        if (name === 'developer_webhook_claim') return queue.shift() || [];
        settled.push(args);
        return { ok: true, state: args.p_delivered ? 'delivered' : 'pending' };
    };
    const out = await runDeveloperWebhookSweep({ env: ON, cfg, cryptoCfg, rpcCall, fetcher, now: () => 1_800_000_000_000, ...options });
    return { out, settled };
}

test('a message is signed, minimal and follows no redirect', async () => {
    const sent = [];
    const { out, settled } = await sweep([[event()]], async (url, init) => { sent.push({ url, init }); return new Response(null, { status: 204 }); });
    const [{ url, init }] = sent;
    assert.equal(url, URL_OK);
    assert.equal(init.redirect, 'manual');
    assert.deepEqual(JSON.parse(init.body), { id: event().id, type: 'generation.succeeded', created_at: '2026-12-24T10:00:00Z', data: { job_id: JOB } });
    const secret = await developerWebhookSecret(HOOK, cryptoCfg);
    const expected = createHmac('sha256', secret).update(`1800000000.${init.body}`).digest('hex');
    assert.equal(init.headers['X-Veyrnox-Signature'], `v1=${expected}`);
    assert.equal(init.headers['X-Veyrnox-Timestamp'], '1800000000');
    assert.equal(init.headers['X-Veyrnox-Delivery'], event().id);
    assert.ok(!Object.keys(init.headers).some((name) => /authorization|cookie|apikey/i.test(name)));
    assert.deepEqual([out.delivered, out.failed], [1, 0]);
    assert.deepEqual(settled, [{ p_id: event().id, p_claim_key: event().claim_key, p_delivered: true, p_status: 204, p_error: null }]);
});

test('redirects, errors, timeouts and unsafe stored addresses are recorded as failures', async () => {
    const abort = Object.assign(new Error('slow'), { name: 'AbortError' });
    let reached = 0;
    const cases = [
        [event(), async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1' } }), 302, 'http_302'],
        [event(), async () => new Response('secret detail', { status: 500 }), 500, 'http_500'],
        [event(), async () => { throw abort; }, null, 'timeout'],
        [event(), async () => { throw new Error('dns: private detail'); }, null, 'transport_error'],
        [event({ url: 'https://veyrnox.ai/x' }), async () => { reached += 1; return new Response(); }, null, 'unsafe_destination'],
    ];
    for (const [item, fetcher, status, error] of cases) {
        const { settled } = await sweep([[item]], fetcher);
        assert.deepEqual([settled[0].p_delivered, settled[0].p_status, settled[0].p_error], [false, status, error]);
    }
    assert.equal(reached, 0);
});

test('the sweep keeps claiming until nothing is due, and stops at its time limit', async () => {
    const ok = async () => new Response(null, { status: 200 });
    assert.equal((await sweep([[event()], [event()], [event()]], ok)).settled.length, 3);
    let clock = 0;
    const { settled } = await sweep([[event()], [event()], [event()]], ok, { now: () => { clock += 20_000; return clock; } });
    assert.equal(settled.length, 1);
});

test('one failed settle does not abandon the other messages or the rounds after it', async () => {
    const other = '88888888-8888-4888-8888-888888888888';
    const settled = [];
    const queue = [[event(), event({ id: other })], [event({ id: JOB })]];
    const rpcCall = async (name, args) => {
        if (name === 'developer_webhook_claim') return queue.shift() || [];
        if (name !== 'developer_webhook_settle') return { ok: true };
        if (args.p_id === event().id) throw new Error('database blip');
        settled.push(args.p_id);
        return { ok: true };
    };
    const out = await runDeveloperWebhookSweep({ env: ON, cfg, cryptoCfg, rpcCall, fetcher: async () => new Response(null, { status: 200 }) });
    assert.deepEqual(settled, [other, JOB]);
    assert.deepEqual(out, { ok: true, delivered: 2, failed: 1 });
});

test('the sweep does nothing while off and never throws', async (t) => {
    t.mock.method(console, 'error', () => {});
    const fail = async () => { throw new Error('database down'); };
    assert.deepEqual(await runDeveloperWebhookSweep({ env: {}, cfg, cryptoCfg, rpcCall: fail }), { ok: true, skipped: 'disabled' });
    assert.deepEqual(await runDeveloperWebhookSweep({ env: ON, cfg, cryptoCfg: null, rpcCall: fail }), { ok: false, skipped: 'not_configured' });
    assert.equal((await runDeveloperWebhookSweep({ env: ON, cfg, cryptoCfg, rpcCall: fail })).ok, false);
});

test('each address has its own secret, different from the key it comes from', async () => {
    const one = await developerWebhookSecret(HOOK, cryptoCfg);
    assert.equal(one, await developerWebhookSecret(HOOK, cryptoCfg));
    assert.notEqual(one, await developerWebhookSecret(JOB, cryptoCfg));
    assert.notEqual(one, await developerWebhookSecret(HOOK, { raw: new Uint8Array(32).fill(8) }));
});

test('OpenAPI describes the webhook routes and the message', () => {
    assert.deepEqual(Object.keys(developerOpenApi.paths['/webhooks']), ['get', 'post']);
    assert.ok(developerOpenApi.paths['/webhooks/{webhook_id}'].delete);
    assert.deepEqual(Object.keys(developerOpenApi.webhooks), ['generation.succeeded', 'generation.failed']);
});
