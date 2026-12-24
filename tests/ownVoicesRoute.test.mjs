import assert from 'node:assert/strict';
import { register } from 'node:module';
import test, { afterEach, beforeEach } from 'node:test';
import { OWN_VOICE_CONSENT_VERSION } from '../lib/ownVoices.js';

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) { return next(s === 'next/server' ? 'next/server.js' : s,c); }`));
const { DELETE, GET, POST } = await import('../app/api/v1/own-voices/route.js');

const AUTH = '22222222-2222-4222-8222-222222222222';
const VOICE = '11111111-1111-4111-8111-111111111111';
const ON = '{"ownVoice":true}';
const RESERVE = {
  action: 'reserve', name: 'Me', content_type: 'audio/wav', size_bytes: 1000, own_voice_confirmed: true,
  consent_version: OWN_VOICE_CONSENT_VERSION, idempotency_key: 'attempt-1',
};
const ENV = {
  SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_SERVICE_ROLE_KEY: 'test', R2_ACCOUNT_ID: 'acc',
  R2_ACCESS_KEY_ID: 'key', R2_SECRET_ACCESS_KEY: 'test', R2_BUCKET: 'bucket', ACCOUNT_READ_RATE_LIMIT_ENABLED: 'true',
};
const realFetch = globalThis.fetch;
const realEnv = { ...process.env };
let calls;

/** Answers each database function by name; an unlisted one fails the test. */
function database(answers) {
  globalThis.fetch = async (url, init) => {
    const name = new URL(url).pathname.split('/').pop();
    calls.push({ name, args: init?.body ? JSON.parse(init.body) : null });
    assert.ok(Object.hasOwn(answers, name), `unexpected database call: ${name}`);
    return Response.json(answers[name]);
  };
}

const request = (method, body, auth = AUTH) => new Request('http://x/api/v1/own-voices', {
  method, headers: { 'Content-Type': 'application/json', ...(auth === null ? {} : { 'x-veyrnox-auth-id': auth }) },
  ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
});
const names = () => calls.map(call => call.name);

beforeEach(() => {
  calls = [];
  Object.assign(process.env, ENV, { APP_RUNTIME_FLAGS: ON });
  database({});
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const key of [...Object.keys(ENV), 'APP_RUNTIME_FLAGS']) {
    if (realEnv[key] === undefined) delete process.env[key]; else process.env[key] = realEnv[key];
  }
});

test('every verb refuses a missing, empty or malformed identity before the database', async () => {
  for (const auth of [null, '', 'not-a-uuid']) {
    for (const [handler, method, body] of [[GET, 'GET'], [POST, 'POST', RESERVE], [DELETE, 'DELETE', { id: VOICE }]]) {
      const response = await handler(request(method, body, auth));
      assert.equal(response.status, 401, `${method} ${auth}`);
      assert.deepEqual(await response.json(), { error: 'not_authenticated' });
    }
  }
  assert.deepEqual(calls, []);
});

test('with the switch off saving answers 404, while listing and deleting still work', async () => {
  process.env.APP_RUNTIME_FLAGS = '{}';
  const save = await POST(request('POST', RESERVE));
  assert.equal(save.status, 404);
  assert.deepEqual(await save.json(), { error: 'own_voices_unavailable' });
  assert.deepEqual(calls, []);

  database({ consume_account_read_request: { ok: true }, own_voice_read: { ok: true, voices: [] } });
  const list = await GET(request('GET'));
  assert.equal(list.status, 200);
  assert.deepEqual(await list.json(), { voices: [], offer: null });

  database({ consume_social_post_write_request: { ok: true }, own_voice_remove: { ok: true } });
  assert.equal((await DELETE(request('DELETE', { id: VOICE }))).status, 200);
  assert.deepEqual(calls.at(-1), { name: 'own_voice_remove', args: { p_auth_id: AUTH, p_id: VOICE } });
});

test('a rate-limited caller gets 429 and reaches no voice function', async () => {
  const limited = { ok: false, code: 'RATE_LIMITED', retry_after_seconds: 7 };
  database({ consume_account_read_request: limited, consume_social_post_write_request: limited });
  for (const response of [await GET(request('GET')), await POST(request('POST', RESERVE)), await DELETE(request('DELETE', { id: VOICE }))]) {
    assert.equal(response.status, 429);
    assert.equal(response.headers.get('retry-after'), '7');
  }
  assert.equal(names().some(name => name.startsWith('own_voice_')), false);
});

test('a bad body is refused before the database', async () => {
  assert.equal((await POST(request('POST', 'nope'))).status, 400);
  assert.equal((await POST(request('POST', { ...RESERVE, own_voice_confirmed: false }))).status, 400);
  assert.equal((await POST(request('POST', { ...RESERVE, name: 'x'.repeat(5000) }))).status, 413);
  assert.equal((await DELETE(request('DELETE', { id: "x' OR 1=1" }))).status, 400);
  assert.deepEqual(calls, []);
});

test('a save is recorded for the verified caller and returns one upload address', async () => {
  database({
    consume_social_post_write_request: { ok: true },
    own_voice_reserve: { ok: true, id: VOICE, status: 'pending', r2_key: 'own-voices/a.wav', idempotent: false },
  });
  const response = await POST(request('POST', RESERVE));
  const body = await response.json();
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(body.id, VOICE);
  assert.match(body.upload_url, /own-voices\/a\.wav\?/);
  assert.equal(calls.at(-1).args.p_auth_id, AUTH);
  assert.equal(calls.at(-1).args.p_consent_version, OWN_VOICE_CONSENT_VERSION);
});

test('database trouble answers a plain 502 and never a storage key', async t => {
  t.mock.method(console, 'error', () => {});
  database({ consume_account_read_request: { ok: true }, own_voice_read: { ok: false, code: 'SECRET_DETAIL' }, model_catalog: [] });
  const refused = await GET(request('GET'));
  assert.equal(refused.status, 502);
  assert.deepEqual(await refused.json(), { error: 'voices_unavailable' });

  const voice = { id: VOICE, name: 'Me', status: 'ready', r2_key: 'own-voices/a.wav' };
  database({ consume_account_read_request: { ok: true }, own_voice_read: { ok: true, voices: [voice] }, model_catalog: [] });
  const [listed] = (await (await GET(request('GET'))).json()).voices;
  assert.equal(Object.hasOwn(listed, 'r2_key'), false);
});
