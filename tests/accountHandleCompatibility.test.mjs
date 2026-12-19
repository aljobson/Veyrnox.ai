import test from 'node:test';
import assert from 'node:assert/strict';
import { POST as CINEMA } from '../app/api/v1/social-cinema/profile/route.js';
import { POST as PUBLISH } from '../app/api/v1/music/songs/[id]/publication/route.js';
import { POST as COLLABORATE } from '../app/api/v1/music/collaboration/route.js';

// These three routes must understand the database's refusals before activation, whatever the handle setting says.
Object.assign(process.env, {
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-only', CINEMA_ENABLED: 'true', SOCIAL_CINEMA_PROFILES_ENABLED: 'true',
  MUSIC_SCHEMA_ENABLED: 'true', MUSIC_LIBRARY_ENABLED: 'true', MUSIC_COLLABORATION_ENABLED: 'true', MUSIC_DISTRIBUTION_ENABLED: 'true', MUSIC_PUBLICATION_ENABLED: 'true',
});
const auth = '11111111-1111-4111-8111-111111111111';
const id = '33333333-3333-4333-8333-333333333333';
const key = '22222222-2222-4222-8222-222222222222';
const REFUSALS = { HANDLE_PUBLIC_CONSENT_REQUIRED: 'handle_consent_required', HANDLE_OWNERSHIP_VIOLATION: 'handle_not_assigned',
  HANDLE_INVALID_OR_UNAVAILABLE: 'handle_unavailable_for_use', HANDLE_PUBLICATION_DISABLED: 'handles_not_open' };
const send = (path, body) => new Request(`https://veyrnox.test${path}`, { method: 'POST', body: JSON.stringify(body),
  headers: { 'x-veyrnox-auth-id': auth, 'idempotency-key': key, 'content-type': 'application/json' } });
const publication = { slug: 'night-signal', handle: 'night_signal', status: 'published' };

const ROUTES = [
  { name: 'Cinema profile', rpc: 'create_cinema_profile', outage: 503, ok: { profile_id: id }, status: 201, body: { profile_id: id, idempotent: false },
    run: () => CINEMA(send('/api/v1/social-cinema/profile', { username: 'alice', display_name: 'Alice', bio: '' })),
    args: { p_auth_id: auth, p_idempotency_key: key, p_profile: { username: 'alice', display_name: 'Alice', bio: '' } } },
  { name: 'Music publication', rpc: 'music_publish_song', outage: 502, ok: { ok: true, publication }, status: 201,
    body: { publication: { ...publication, url: '/music/tracks/night-signal', profile_url: '/music/creators/night_signal' } },
    run: () => PUBLISH(send(`/api/v1/music/songs/${id}/publication`, { version_id: id, handle: 'night_signal', display_name: 'Night Signal', allow_comments: false,
      allow_remixes: true, rights_confirmed: true, idempotency_key: 'publish.12345678' }), { params: Promise.resolve({ id }) }) }, // gitleaks:allow -- synthetic idempotency fixture
  { name: 'Music collaboration profile', rpc: 'music_set_collaboration_profile', outage: 502, ok: { ok: true, profile: { handle: 'alice' } }, status: 200, body: { ok: true, profile: { handle: 'alice' } },
    run: () => COLLABORATE(send('/api/v1/music/collaboration', { action: 'profile', handle: 'alice', display_name: 'Alice' })),
    args: { p_auth_id: auth, p_handle: 'alice', p_display_name: 'Alice' } },
];
let calls;
function stub(results) {
  calls = [];
  globalThis.fetch = async (url, init) => {
    const name = new URL(url).pathname.split('/').pop();
    calls.push({ name, args: JSON.parse(init.body) });
    const result = results[name] ?? { consume_account_read_request: { ok: true }, music_get_publication_context: { ok: true, title: 'Night Signal', prompt: 'calm piano' } }[name];
    return result instanceof Response ? result : Response.json(result);
  };
}
const refused = message => Response.json({ code: 'P0001', message, details: 'night_signal alice', hint: null }, { status: 400 });

for (const route of ROUTES) {
  test(`${route.name}: success is unchanged whatever the setting is`, async () => {
    for (const setting of [undefined, 'off', 'on', 'withdraw_only']) {
      if (setting) process.env.ACCOUNT_HANDLES_ENABLED = setting; else delete process.env.ACCOUNT_HANDLES_ENABLED;
      stub({ [route.rpc]: route.ok });
      const res = await route.run();
      assert.equal(res.status, route.status);
      assert.deepEqual(await res.json(), route.body);
      if (route.args) assert.deepEqual(calls.at(-1), { name: route.rpc, args: route.args });
      assert.ok(calls.every(call => !/handle_public_consent|own_handle_state|generated_handle/.test(call.name)), 'never grants, claims or reads a handle');
    }
    delete process.env.ACCOUNT_HANDLES_ENABLED;
  });

  test(`${route.name}: the four known refusals are clear 409 replies`, async () => {
    for (const [message, error] of Object.entries(REFUSALS)) {
      stub({ [route.rpc]: refused(message) });
      const res = await route.run();
      assert.equal(res.status, 409);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await res.json(), { error });
    }
  });

  test(`${route.name}: every other failure keeps its result`, async t => {
    t.mock.method(console, 'error', () => {});
    for (const message of ['HANDLE_PREPARED_STATE_WRITE_DENIED', 'HANDLE_OWNERSHIP_VIOLATION extra', 'duplicate key']) {
      stub({ [route.rpc]: refused(message) });
      const res = await route.run();
      assert.equal(res.status, route.outage);
      assert.deepEqual(await res.json(), { error: 'temporarily_unavailable' });
    }
  });
}

test('collaboration invite and respond are not mapped', async t => {
  t.mock.method(console, 'error', () => {});
  for (const [rpc, body] of [['music_invite_workspace', { action: 'invite', workspace_id: id, handle: 'guest_one', idempotency_key: 'invite.123456' }], // gitleaks:allow -- synthetic idempotency fixture
    ['music_respond_workspace_invite', { action: 'respond', invitation_id: id, decision: 'accept', idempotency_key: 'reply.123456' }]]) { // gitleaks:allow -- synthetic idempotency fixture
    stub({ [rpc]: refused('HANDLE_OWNERSHIP_VIOLATION') });
    assert.equal((await COLLABORATE(send('/api/v1/music/collaboration', body))).status, 502);
  }
});
