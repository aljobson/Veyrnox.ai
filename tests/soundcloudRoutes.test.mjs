import test from 'node:test';
import assert from 'node:assert/strict';
import { DELETE, GET as connection } from '../app/api/v1/music/soundcloud/connection/route.js';
import { POST as callback } from '../app/api/v1/music/soundcloud/callback/route.js';
import { POST as connect } from '../app/api/v1/music/soundcloud/connect/route.js';
import { GET as status, POST as publish } from '../app/api/v1/music/songs/[id]/soundcloud-publish/route.js';

const ID = n => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const USER = ID(2), SONG = ID(3), SPACE = ID(4);
const READY = { MUSIC_RUNTIME_FLAGS: '{"soundcloudPublish":true}', SOUNDCLOUD_CLIENT_ID: 'made-up-id', SOUNDCLOUD_CLIENT_SECRET: 'made-up-secret', SOUNDCLOUD_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'), SOUNDCLOUD_CREATOR_PRODUCT_IDS: 'made-up-plan', PUBLIC_HOST: 'https://app.test' };
const params = { params: Promise.resolve({ id: SONG }) };
const ask = (method, body, headers = { 'x-veyrnox-auth-id': ID(1), 'x-veyrnox-auth-session-id': ID(5) }) => new Request('https://app.test/api', { method, headers: { 'content-type': 'application/json', ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });

/** Runs `work` with made-up settings and a database that answers from `answers`; every call made is returned. */
async function withServer(env, answers, work) {
  const settings = { SUPABASE_URL: 'https://db.test', NEXT_PUBLIC_SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'made-up', MUSIC_RUNTIME_FLAGS: undefined, SOUNDCLOUD_CLIENT_ID: undefined, ...env };
  const before = Object.fromEntries(Object.keys(settings).map(key => [key, process.env[key]]));
  const set = values => { for (const [key, value] of Object.entries(values)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } };
  const realFetch = globalThis.fetch;
  const calls = [];
  set(settings);
  globalThis.fetch = async (url, init) => {
    const path = new URL(String(url?.url || url)).pathname.split('/').at(-1);
    calls.push({ path, body: init?.body ? JSON.parse(init.body) : null });
    assert.equal(new URL(String(url?.url || url)).host, 'db.test', 'nothing but the database may be called');
    const tables = { users: [{ id: USER }], music_songs: [{ workspace_id: SPACE }] };
    return Response.json(answers[path] ?? tables[path] ?? null);
  };
  try { return { result: await work(), calls }; } finally { globalThis.fetch = realFetch; set(before); }
}

test('without a signed-in person every address refuses and touches nothing', async () => {
  for (const run of [() => connection(ask('GET', null, {})), () => DELETE(ask('DELETE', null, {})), () => connect(ask('POST', {}, {})), () => callback(ask('POST', {}, {})), () => status(ask('GET', null, {}), params), () => publish(ask('POST', {}, {}), params)]) {
    const { result, calls } = await withServer(READY, {}, run);
    assert.equal(result.status, 401);
    assert.equal(calls.length, 0);
  }
});

test('with the switch off, starting anything answers “not available” before the database is asked', async () => {
  for (const run of [() => connect(ask('POST', { workspace_id: SPACE })), () => callback(ask('POST', { code: 'c', state: 's' })), () => publish(ask('POST', {}), params)]) {
    const { result, calls } = await withServer({}, {}, run);
    assert.equal(result.status, 404);
    assert.equal((await result.json()).error, 'music_soundcloud_unavailable');
    assert.equal(calls.length, 0);
  }
});

test('with the switch on but a setting missing, nothing starts', async () => {
  const { result } = await withServer({ ...READY, SOUNDCLOUD_CREATOR_PRODUCT_IDS: '' }, {}, () => connect(ask('POST', { workspace_id: SPACE })));
  assert.equal(result.status, 503);
  assert.equal((await result.json()).error, 'soundcloud_not_configured');
});

test('with the switch off a person still sees and ends their connection', async () => {
  const row = { connected: true, status: 'connected', username: 'Made Up', permalink_url: 'https://soundcloud.com/made-up' };
  const seen = await withServer({}, { get_soundcloud_connection_status: row }, () => connection(ask('GET')));
  assert.deepEqual(await seen.result.json(), { available: false, connected: true, needs_reconnect: false, username: 'Made Up', url: 'https://soundcloud.com/made-up' });
  assert.match(seen.result.headers.get('cache-control'), /no-store/);
  const ended = await withServer({}, { disconnect_soundcloud_connection: { ok: true } }, () => DELETE(ask('DELETE')));
  assert.deepEqual(await ended.result.json(), { connected: false, revoked: false });
  assert.equal(ended.calls.at(-1).body.p_user_id, USER);
});

test('connect sends the person to SoundCloud and gives the secret half only to the database', async () => {
  const { result, calls } = await withServer(READY, { create_soundcloud_oauth_attempt: { ok: true } }, () => connect(ask('POST', { workspace_id: SPACE })));
  assert.equal(result.status, 200);
  const url = new URL((await result.json()).authorizeUrl);
  assert.equal(url.origin + url.pathname, 'https://secure.soundcloud.com/authorize');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://app.test/music/soundcloud/callback');
  const saved = calls.at(-1).body;
  assert.equal(saved.p_user_id, USER);
  assert.ok(!url.href.includes('made-up-secret') && !url.href.includes(String(saved.p_pkce_verifier_enc)));
});

test('a refused replacement is told plainly', async () => {
  const { result } = await withServer(READY, { create_soundcloud_oauth_attempt: { ok: false, code: 'REPLACEMENT_CONFIRMATION_REQUIRED' } }, () => connect(ask('POST', { workspace_id: SPACE })));
  assert.equal(result.status, 409);
  assert.equal((await result.json()).error, 'replacement_confirmation_required');
});

test('earlier publishes come without internal numbers, and another person’s song is not found', async () => {
  const row = { publish_id: ID(6), version_id: ID(7), sharing: 'public', state: 'published', soundcloud_track_id: '99', soundcloud_permalink_url: 'https://soundcloud.com/a/b', created_at: 'x', updated_at: 'y' };
  const { result } = await withServer({}, { get_soundcloud_publish_status: [row] }, () => status(ask('GET'), params));
  assert.deepEqual(await result.json(), { workspace_id: SPACE, publishes: [{ id: ID(6), version_id: ID(7), sharing: 'public', state: 'published', url: 'https://soundcloud.com/a/b', created_at: 'x', updated_at: 'y' }] });
  const other = await withServer({}, { music_songs: [] }, () => status(ask('GET'), params));
  assert.equal(other.result.status, 404);
});

test('publishing without the rights statement stops before any song is read', async () => {
  const { result, calls } = await withServer(READY, {}, () => publish(ask('POST', { version_id: ID(7), title: 'x', idempotency_key: 'soundcloud.12345678' }), params));
  assert.equal(result.status, 400);
  assert.equal((await result.json()).error, 'rights_confirmation_required');
  assert.deepEqual(calls.map(call => call.path), ['users']);
});
