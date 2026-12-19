import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { GET, POST } from '../app/api/v1/account/handle/route.js';
import { POST as GRANT, DELETE as REVOKE } from '../app/api/v1/account/handle/consent/route.js';

const auth = '11111111-1111-4111-8111-111111111111';
const at = '2026-12-19T06:00:00.000Z';
const surfaces = { cinema: { consented: true, profile_handle: 'old_name' }, music_creator: { consented: false, profile_handle: null }, music_collaboration: { consented: false, profile_handle: null } };
const closed = { state: 'not_open', handle: null, surfaces: Object.fromEntries(Object.keys(surfaces).map(key => [key, { consented: false, profile_handle: null }])) };
const snapshot = (over = {}) => ({ ok: true, phase: 'enforced', handle: 'jan_k7m2qx', surfaces, ...over });
const grantBody = { surface: 'cinema', expected_handle: 'jan_k7m2qx' };
const ENDPOINTS = [
  ['read', GET, 'GET', undefined, 'read_own_handle_state'],
  ['claim', POST, 'POST', {}, 'claim_own_generated_handle'],
  ['grant', GRANT, 'POST', grantBody, 'grant_handle_public_consent'],
  ['revoke', REVOKE, 'DELETE', { surface: 'cinema' }, 'revoke_handle_public_consent'],
];
const WRITES = ENDPOINTS.slice(1);
const request = (method, body, headers = {}) => new Request('https://veyrnox.test/api/v1/account/handle', {
  method, headers: { 'x-veyrnox-auth-id': auth, 'content-type': 'application/json', ...headers },
  ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
});
const failure = (status, body) => () => Response.json(body, { status });
const missing = name => failure(404, { code: 'PGRST202', message: `Could not find the function public.${name}(p_auth_id) in the schema cache` });

let calls;
function stub(results = {}) {
  calls = [];
  const defaults = { consume_account_read_request: { ok: true }, read_own_handle_state: snapshot(), claim_own_generated_handle: snapshot(),
    grant_handle_public_consent: { ok: true, surface: 'cinema', handle: 'jan_k7m2qx', consented_at: at },
    revoke_handle_public_consent: { ok: true, surface: 'cinema', revoked_at: at } };
  globalThis.fetch = async (url, init) => {
    const name = new URL(url).pathname.split('/').pop();
    calls.push({ name, args: JSON.parse(init.body) });
    const result = Object.hasOwn(results, name) ? results[name] : defaults[name];
    if (result instanceof Error) throw result;
    return typeof result === 'function' ? result() : Response.json(result);
  };
}
const names = () => calls.map(call => call.name);
async function expectReply(res, status, body) {
  assert.equal(res.status, status);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), body);
}

beforeEach(() => {
  Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-only', ACCOUNT_HANDLES_ENABLED: 'on' });
  delete process.env.APP_RUNTIME_FLAGS;
  stub();
});

test('identity is checked first and only from the verified header', async () => {
  for (const [, handler, method, body] of ENDPOINTS) for (const id of ['', 'bad']) {
    await expectReply(await handler(request(method, body, { 'x-veyrnox-auth-id': id })), 401, { error: 'not_authenticated' });
  }
  assert.deepEqual(calls, []);
});

test('cross-site requests are refused before any database call', async () => {
  for (const [, handler, method, body] of ENDPOINTS) {
    for (const headers of [{ origin: 'https://evil.test' }, { origin: 'null' }, { 'sec-fetch-site': 'cross-site' }, { 'sec-fetch-site': 'same-site' }]) {
      await expectReply(await handler(request(method, body, headers)), 403, { error: 'origin_forbidden' });
    }
  }
  assert.deepEqual(calls, []);
  assert.equal((await GET(request('GET', undefined, { origin: 'https://veyrnox.test', 'sec-fetch-site': 'same-origin' }))).status, 200);
});

test('off never touches the database', async () => {
  for (const value of [undefined, 'off', 'true', 'ON']) {
    if (value === undefined) delete process.env.ACCOUNT_HANDLES_ENABLED; else process.env.ACCOUNT_HANDLES_ENABLED = value;
    await expectReply(await GET(request('GET')), 200, closed);
    for (const [, handler, method, body] of WRITES) await expectReply(await handler(request(method, body)), 409, { error: 'handles_not_open' });
  }
  assert.deepEqual(calls, []);
});

test('withdraw_only keeps status and withdrawal and refuses new use without a write', async () => {
  process.env.ACCOUNT_HANDLES_ENABLED = 'withdraw_only';
  await expectReply(await GET(request('GET')), 200, { state: 'paused', handle: 'jan_k7m2qx', surfaces });
  stub();
  await expectReply(await POST(request('POST', {})), 409, { error: 'handles_not_open' });
  await expectReply(await GRANT(request('POST', grantBody)), 409, { error: 'handles_not_open' });
  assert.deepEqual(calls, []);
  await expectReply(await REVOKE(request('DELETE', { surface: 'cinema' })), 200, { surface: 'cinema', revoked_at: at });
});

test('each request sends only the verified identity and the validated fields', async () => {
  const args = { read: {}, claim: {}, grant: { p_surface: 'cinema', p_expected_handle: 'jan_k7m2qx' }, revoke: { p_surface: 'cinema' } };
  const bodies = { read: { state: 'active', handle: 'jan_k7m2qx', surfaces }, claim: { state: 'active', handle: 'jan_k7m2qx', surfaces },
    grant: { surface: 'cinema', handle: 'jan_k7m2qx', consented_at: at }, revoke: { surface: 'cinema', revoked_at: at } };
  for (const [kind, handler, method, body, name] of ENDPOINTS) {
    stub();
    await expectReply(await handler(request(method, body)), 200, bodies[kind]);
    assert.deepEqual(calls, [{ name: 'consume_account_read_request', args: { p_auth_id: auth } }, { name, args: { p_auth_id: auth, ...args[kind] } }]);
  }
});

test('invalid bodies are refused before the database, including a chosen handle or a user id', async () => {
  const bad = { claim: ['{', [], null, { handle: 'alice' }, { user_id: auth }], revoke: ['{', {}, { surface: 'x' }, { surface: 'cinema', user_id: auth }],
    grant: ['{', {}, { surface: 'cinema' }, { ...grantBody, expected_handle: 'A' }, { ...grantBody, user_id: auth }] };
  for (const [kind, handler, method] of WRITES) {
    for (const body of bad[kind]) await expectReply(await handler(request(method, body)), 400, { error: 'invalid_body' });
    await expectReply(await handler(request(method, undefined)), 400, { error: 'invalid_body' });
    await expectReply(await handler(request(method, {}, { 'content-type': 'text/plain' })), 400, { error: 'invalid_body' });
    assert.equal((await handler(request(method, 'x'.repeat(70000)))).status, 413);
  }
  assert.deepEqual(calls, []);
});

test('the limiter fails closed and stops the call behind it', async () => {
  const cases = [[{ code: 'RATE_LIMITED', retry_after_seconds: 12 }, 429, 'rate_limited', '12'], [{ code: 'RATE_LIMITED', retry_after_seconds: 900 }, 429, 'rate_limited', '60'],
    [{ code: 'RATE_LIMITED', retry_after_seconds: 0 }, 429, 'rate_limited', '1'], [{ code: 'RATE_LIMITED' }, 429, 'rate_limited', '60'],
    [{ code: 'NOT_FOUND' }, 404, 'account_not_found'], [{}, 503, 'handle_unavailable'], [null, 503, 'handle_unavailable'],
    [new Error('down'), 503, 'handle_unavailable'], [missing('consume_account_read_request'), 503, 'handle_unavailable']];
  for (const [, handler, method, body] of ENDPOINTS) for (const [limiter, status, error, retry] of cases) {
    stub({ consume_account_read_request: limiter });
    const res = await handler(request(method, body));
    if (retry) assert.equal(res.headers.get('retry-after'), retry);
    await expectReply(res, status, { error });
    assert.deepEqual(names(), ['consume_account_read_request']);
  }
});

test('database refusals map to fixed codes', async () => {
  const codes = { INVALID_INPUTS: [400, 'invalid_body'], NOT_FOUND: [404, 'account_not_found'], HANDLE_MISMATCH: [409, 'handle_changed'], PUBLICATION_DISABLED: [409, 'handles_not_open'],
    SOMETHING_NEW: [503, 'handle_unavailable'], toString: [503, 'handle_unavailable'] };
  for (const [, handler, method, body, name] of ENDPOINTS) for (const [code, [status, error]] of Object.entries(codes)) {
    stub({ [name]: { ok: false, code, detail: 'secret' } });
    await expectReply(await handler(request(method, body)), status, { error });
    assert.equal(calls.length, 2, 'never retried');
  }
});

test('outages and malformed replies are 503, never not_open and never a false success', async () => {
  for (const [, handler, method, body, name] of ENDPOINTS) {
    for (const result of [new Error('socket'), failure(500, { message: 'boom' }), failure(404, { code: 'PGRST202', message: 'Could not find the function public.other()' }), null, {}, { ok: true }, [], 'x']) {
      stub({ [name]: result });
      await expectReply(await handler(request(method, body)), 503, { error: 'handle_unavailable' });
      assert.equal(calls.length, 2, 'never retried');
    }
  }
  stub({ claim_own_generated_handle: snapshot({ handle: null }) });
  await expectReply(await POST(request('POST', {})), 503, { error: 'handle_unavailable' });
  stub({ claim_own_generated_handle: snapshot({ phase: 'downgraded' }) });
  await expectReply(await POST(request('POST', {})), 503, { error: 'handle_unavailable' });
  stub({ grant_handle_public_consent: { ok: true, surface: 'cinema', handle: 'other_one', consented_at: at } });
  await expectReply(await GRANT(request('POST', grantBody)), 503, { error: 'handle_unavailable' });
});

test('missing configuration is 503', async () => {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  for (const [, handler, method, body] of ENDPOINTS) await expectReply(await handler(request(method, body)), 503, { error: 'handle_unavailable' });
  assert.deepEqual(calls, []);
});

test('before activation: a missing or prepared database reads not_open and refuses writes', async () => {
  stub({ read_own_handle_state: missing('read_own_handle_state') });
  await expectReply(await GET(request('GET')), 200, closed);
  stub({ read_own_handle_state: snapshot({ phase: 'prepared', handle: null }) });
  await expectReply(await GET(request('GET')), 200, closed);
  for (const [, handler, method, body, name] of WRITES) {
    for (const read of [missing('read_own_handle_state'), snapshot({ phase: 'prepared' })]) {
      stub({ [name]: missing(name), read_own_handle_state: read });
      await expectReply(await handler(request(method, body)), 409, { error: 'handles_not_open' });
    }
    // The write function is gone but the database is live (or unreadable): a fault, not "not open".
    for (const read of [snapshot(), snapshot({ phase: 'downgraded' }), {}, { ok: false, code: 'NOT_FOUND' }, new Error('down')]) {
      stub({ [name]: missing(name), read_own_handle_state: read });
      await expectReply(await handler(request(method, body)), 503, { error: 'handle_unavailable' });
    }
  }
});

test('downgraded: status is paused and withdrawal still works', async () => {
  stub({ read_own_handle_state: snapshot({ phase: 'downgraded' }) });
  await expectReply(await GET(request('GET')), 200, { state: 'paused', handle: 'jan_k7m2qx', surfaces });
  await expectReply(await REVOKE(request('DELETE', { surface: 'cinema' })), 200, { surface: 'cinema', revoked_at: at });
  stub({ revoke_handle_public_consent: { ok: true, surface: 'cinema', revoked_at: null } });
  await expectReply(await REVOKE(request('DELETE', { surface: 'cinema' })), 200, { surface: 'cinema', revoked_at: null });
});

test('repeated claim, grant and withdrawal return the same result', async () => {
  for (const [, handler, method, body] of WRITES) {
    const [first, second] = await Promise.all([handler(request(method, body)), handler(request(method, body))]);
    assert.deepEqual(await first.json(), await second.json());
  }
});

test('logs never carry a handle, a name or the upstream body', async t => {
  const seen = [];
  for (const level of ['log', 'warn', 'error', 'info']) t.mock.method(console, level, (...args) => seen.push(args.map(String).join(' ')));
  for (const [, handler, method, body, name] of ENDPOINTS) {
    stub({ [name]: failure(500, { message: 'secret jan_k7m2qx alice@example.test' }) });
    const text = await (await handler(request(method, body))).text();
    assert.doesNotMatch(text, /secret|jan_k7m2qx|example/);
  }
  assert.ok(seen.length > 0, 'a fault is logged');
  assert.doesNotMatch(seen.join('\n'), /secret|jan_k7m2qx|example|11111111/);
});
