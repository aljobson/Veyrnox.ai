import assert from 'node:assert/strict';
import test from 'node:test';
import { SoundcloudError, authorizeUrl, exchangeCode, readMe, uploadTrack } from '../packages/adapters/music/soundcloud.js';
import { soundcloudConfig, soundcloudPublishEnabled } from '../lib/music/soundcloudConfig.js';
import { completeConnection, endConnection, startConnection } from '../lib/music/soundcloudConnection.js';
import { parsePublish, publicPublish, publishSong } from '../lib/music/soundcloudPublish.js';
import { open, seal, tokenBinding } from '../lib/music/soundcloudTokenCrypto.js';

const USER = '11111111-1111-4111-8111-111111111111';
const SPACE = '22222222-2222-4222-8222-222222222222';
const SONG = '33333333-3333-4333-8333-333333333333';
const VERSION = '44444444-4444-4444-8444-444444444444';
const ENV = { SOUNDCLOUD_CLIENT_ID: 'id', SOUNDCLOUD_CLIENT_SECRET: 'secret', SOUNDCLOUD_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'), PUBLIC_HOST: 'https://example.test' };
const config = soundcloudConfig(ENV);
const ME = { subject: 'soundcloud:users:9', username: 'Ada', permalinkUrl: 'https://soundcloud.com/ada', avatarUrl: null, uploadSecondsLeft: 600 };
const GRANT = { accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: new Date(Date.now() + 3600e3).toISOString() };
const SOUND = new Uint8Array([1, 2, 3]);
const SHA = Buffer.from(await crypto.subtle.digest('SHA-256', SOUND)).toString('hex');
const bound = over => tokenBinding({ env: config.env, workspaceId: SPACE, userId: USER, subject: ME.subject, generation: 1, revision: 1, kind: 'access', ...over });

/** A database stand-in: each function answers from `answers`, and every call is kept. */
function database(answers) {
  const calls = [];
  return { calls, names: () => calls.map(([name]) => name), call: async (name, args) => { calls.push([name, args]); const answer = answers[name]; return typeof answer === 'function' ? answer(args, calls) : answer ?? { ok: true }; } };
}
const answer = (body, status = 200, headers) => async () => new Response(body === null ? null : JSON.stringify(body), { status, headers });

test('the switch is off by default, and every setting is needed before SoundCloud can be used', () => {
  assert.equal(soundcloudPublishEnabled({}), false);
  assert.equal(soundcloudPublishEnabled({ MUSIC_RUNTIME_FLAGS: '{"soundcloudPublish":true}' }), true);
  for (const name of Object.keys(ENV)) assert.equal(soundcloudConfig({ ...ENV, [name]: '' }), null, name);
  assert.equal(soundcloudConfig({ ...ENV, PUBLIC_HOST: 'http://example.test' }), null);
});

test('the four settings are enough: no SoundCloud product ids are read or kept', () => {
  assert.deepEqual(Object.keys(config).sort(), ['clientId', 'clientSecret', 'env', 'key', 'redirectUri']);
  assert.equal(config.redirectUri, 'https://example.test/music/soundcloud/callback');
  assert.deepEqual(soundcloudConfig({ ...ENV, SOUNDCLOUD_CREATOR_PRODUCT_IDS: 'ignored' }), config);
});

test('a stored token opens only for the same person, workspace, account, generation, revision and kind', async () => {
  const sealed = await seal('access-1', bound(), config.key);
  assert.match(sealed, /^\\x[0-9a-f]+$/);
  assert.equal(sealed.includes(Buffer.from('access-1').toString('hex')), false);
  assert.equal(await open(sealed, bound(), config.key), 'access-1');
  for (const over of [{ userId: SPACE }, { workspaceId: USER }, { subject: 'soundcloud:users:8' }, { generation: 2 }, { revision: 2 }, { kind: 'refresh' }, { env: 'https://other.test' }]) await assert.rejects(open(sealed, bound(over), config.key), JSON.stringify(over));
});

test('SoundCloud redirects are refused and never followed with a token', async () => {
  const seen = [];
  const request = async (url, init) => { seen.push([url, init.redirect]); return new Response(null, { status: 302, headers: { Location: 'https://evil.test' } }); };
  await assert.rejects(readMe('t', { request }), error => error instanceof SoundcloudError && error.code === 'soundcloud_redirect_refused');
  assert.deepEqual(seen, [['https://api.soundcloud.com/me', 'manual']]);
});

test('answers from SoundCloud are checked before they are used', async () => {
  await assert.rejects(exchangeCode({ code: 'c', verifier: 'v', redirectUri: 'r' }, config, { request: answer({ access_token: 'a' }) }), { code: 'soundcloud_grant_unexpected' });
  await assert.rejects(readMe('t', { request: answer({ id: 'x', username: 'A' }) }), { code: 'soundcloud_profile_unexpected' });
  await assert.rejects(uploadTrack({ accessToken: 't', audio: SOUND, mimeType: 'audio/wav', fileName: 'a.wav', title: 'T', sharing: 'private' }, { request: answer({}) }), { code: 'soundcloud_track_unexpected' });
  const me = await readMe('t', { request: answer({ id: 9, username: ' Ada ', permalink_url: 'https://soundcloud.com.evil.test/a', avatar_url: 'https://i1.sndcdn.com/a.jpg', subscriptions: [{ product: { id: 'creator-a' } }], quota: { upload_seconds_left: 12 } }) });
  assert.deepEqual(me, { subject: 'soundcloud:users:9', username: 'Ada', permalinkUrl: null, avatarUrl: 'https://i1.sndcdn.com/a.jpg', uploadSecondsLeft: 12 });
});

/** Runs start then finish, the way a person would. */
async function signIn({ sc = {}, answers = {}, stateOf = state => state } = {}) {
  let stored;
  const db = database({
    create_soundcloud_oauth_attempt: args => { stored = args; return { ok: true }; },
    consume_soundcloud_oauth_attempt: args => args.p_state_digest === stored.p_state_digest ? { ok: true, pkce_verifier_enc_hex: stored.p_pkce_verifier_enc.slice(2), expected_connection_generation: 0, purpose: 'connect' } : { ok: false, code: 'OAUTH_ATTEMPT_NOT_FOUND' },
    cleanup_failed_soundcloud_callback: args => ({ ok: true, should_revoke_remote: args.p_has_transient_token && Boolean(args.p_raw_soundcloud_subject), revocation_id: 'r1' }),
    ...answers,
  });
  const ended = [];
  const fake = { exchangeCode: async input => { fake.verifier = input.verifier; return GRANT; }, readMe: async () => ME, disconnect: async token => { ended.push(token); }, ...sc };
  const deps = { call: db.call, config, sc: fake };
  const started = await startConnection({ userId: USER, workspaceId: SPACE, session: 's1', purpose: 'connect' }, deps);
  const url = new URL(started.authorizeUrl);
  const result = await completeConnection({ userId: USER, session: 's1', code: 'c', state: stateOf(url.searchParams.get('state')) }, deps);
  return { url, stored, db, ended, result, fake };
}

test('signing in keeps the secret half on the server and stores only encrypted tokens', async () => {
  const { url, stored, db, result, fake } = await signIn();
  assert.deepEqual(result, { ok: true, username: 'Ada' });
  assert.equal(url.origin + url.pathname, 'https://secure.soundcloud.com/authorize');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://example.test/music/soundcloud/callback');
  assert.equal(url.searchParams.get('code_challenge'), Buffer.from(await crypto.subtle.digest('SHA-256', Buffer.from(fake.verifier))).toString('base64url'));
  assert.equal(JSON.stringify(stored).includes(url.searchParams.get('state')), false);
  assert.equal(url.href.includes(fake.verifier), false);
  const saved = db.calls.find(([name]) => name === 'commit_soundcloud_callback')[1];
  assert.equal(await open(saved.p_access_token_enc, bound(), config.key), 'access-1');
  assert.equal(await open(saved.p_refresh_token_enc, bound({ kind: 'refresh' }), config.key), 'refresh-1');
});

test('a changed or reused sign-in stops before SoundCloud is asked', async () => {
  let asked = 0;
  const sc = { exchangeCode: async () => { asked += 1; return GRANT; } };
  const changed = await signIn({ sc, stateOf: state => `${state[0] === 'A' ? 'B' : 'A'}${state.slice(1)}` });
  assert.equal(changed.result.code, 'OAUTH_ATTEMPT_NOT_FOUND');
  assert.equal((await signIn({ sc, stateOf: () => 'nonsense' })).result.code, 'INVALID_ARGUMENT');
  assert.equal(asked, 0);
});

test('any SoundCloud account connects: no plan or product check is made', async () => {
  const { result, ended, db } = await signIn({ sc: { readMe: async () => ({ ...ME }) } });
  assert.equal(result.ok, true);
  assert.deepEqual(ended, []);
  assert.equal(db.names().includes('commit_soundcloud_callback'), true);
});

test('a refused save also ends the new access', async () => {
  const { result, ended } = await signIn({ answers: { commit_soundcloud_callback: { ok: false, code: 'REPLACEMENT_CONFIRMATION_REQUIRED' } } });
  assert.equal(result.code, 'REPLACEMENT_CONFIRMATION_REQUIRED');
  assert.deepEqual(ended, ['access-1']);
});

test('disconnecting works with no keys at all, and an unclear answer from SoundCloud is recorded as unclear', async () => {
  const local = database({});
  assert.deepEqual(await endConnection({ userId: USER }, { call: local.call, config: null }), { ok: true, remote: 'unknown' });
  assert.equal(local.calls[0][1].p_has_remote_token, false);
  const handoff = { revocation_id: 'r1', workspace_id: SPACE, user_id: USER, soundcloud_subject: ME.subject, connection_generation: 1, token_revision: 1, access_token_enc_hex: await seal('access-1', bound(), config.key) };
  const db = database({ disconnect_soundcloud_connection: { ok: true, revocation_handoff: handoff } });
  const result = await endConnection({ userId: USER }, { call: db.call, config, sc: { disconnect: async () => { throw new SoundcloudError('x', 503); } } });
  assert.deepEqual(result, { ok: true, remote: 'ambiguous' });
  assert.equal(db.calls.at(-1)[1].p_outcome, 'ambiguous');
});

const BODY = { version_id: VERSION, title: 'Night', rights_confirmed: true, idempotency_key: 'publish-0001', tags: ['house', 'late night'] };
async function publish({ sc = {}, answers = {}, audio = {}, bytes = SOUND, checkText = () => true, expires = 3600e3 } = {}) {
  const sent = [];
  const handoff = { ok: true, workspace_id: SPACE, soundcloud_subject: ME.subject, connection_generation: 1, token_revision: 1, token_expires_at: new Date(Date.now() + expires).toISOString(), access_token_enc_hex: await seal('access-1', bound(), config.key) };
  const db = database({
    get_soundcloud_access_token_handoff: handoff,
    accept_soundcloud_publish: { ok: true, publish_id: 'p1', state: 'queued' },
    begin_soundcloud_publish_submission: { ok: true, submission_attempt_id: 'a1', audio_r2_key: 'k', audio_sha256: SHA },
    ...answers,
  });
  const fake = { readMe: async () => ME, uploadTrack: async input => { sent.push(input); return { trackId: '77', permalinkUrl: 'https://soundcloud.com/ada/night' }; }, ...sc };
  const result = await publishSong({ userId: USER, workspaceId: SPACE, songId: SONG, input: parsePublish(BODY) }, { call: db.call, config, sc: fake, checkText, findAudio: async () => ({ sha256: SHA, mimeType: 'audio/wav', bytes: 3, seconds: 30, ...audio }), loadAudio: async () => bytes });
  return { db, sent, result, finished: db.calls.find(([name]) => name === 'finish_soundcloud_publish_submission')?.[1] };
}

test('the request must confirm the rights, and sharing is private unless public is chosen', () => {
  assert.equal(parsePublish(BODY).sharing, 'private');
  assert.equal(parsePublish(BODY).tagList, 'house "late night"');
  assert.equal(parsePublish({ ...BODY, sharing: 'public' }).sharing, 'public');
  for (const [over, error] of [[{ rights_confirmed: 'yes' }, 'rights_confirmation_required'], [{ title: ' ' }, 'title_invalid'], [{ sharing: 'all' }, 'sharing_invalid'], [{ tags: ['a"b'] }, 'tags_invalid'], [{ version_id: 'x' }, 'version_id_invalid'], [{ idempotency_key: 'x' }, 'idempotency_key_invalid'], [{ description: 4 }, 'description_invalid']]) assert.equal(parsePublish({ ...BODY, ...over }).error, error);
});

test('a song is checked, sent once and recorded', async () => {
  const { result, sent, finished } = await publish();
  assert.deepEqual(result, { ok: true, publishId: 'p1', state: 'published', permalinkUrl: 'https://soundcloud.com/ada/night' });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].sharing, 'private');
  assert.equal(finished.p_soundcloud_track_id, '77');
});

test('nothing is recorded or sent when the song, account or plan does not allow it', async () => {
  const cases = [
    [{ audio: { bytes: 41 * 1024 * 1024 } }, 'SOUNDCLOUD_FILE_TOO_LARGE'], [{ audio: { sha256: null } }, 'SOUNDCLOUD_FILE_UNSUPPORTED'], [{ checkText: () => false }, 'PUBLICATION_NOT_ALLOWED'],
    [{ sc: { readMe: async () => ({ ...ME, uploadSecondsLeft: 10 }) } }, 'SOUNDCLOUD_QUOTA_EXHAUSTED'],
    [{ sc: { readMe: async () => ({ ...ME, subject: 'soundcloud:users:8' }) } }, 'SOUNDCLOUD_RECONNECT_REQUIRED'], [{ sc: { readMe: async () => { throw new SoundcloudError('x', 503); } } }, 'SOUNDCLOUD_VERIFICATION_UNAVAILABLE'],
  ];
  for (const [options, code] of cases) {
    const { result, sent, db } = await publish(options);
    assert.equal(result.code, code);
    assert.equal(sent.length, 0, code);
    assert.equal(db.names().includes('accept_soundcloud_publish'), false, code);
  }
});

test('an unclear upload answer is kept as unknown and never sent again; a clear refusal is a failure', async () => {
  for (const [status, state] of [[0, 'unknown_outcome'], [200, 'unknown_outcome'], [302, 'unknown_outcome'], [404, 'unknown_outcome'], [500, 'unknown_outcome'], [400, 'failed'], [403, 'failed'], [413, 'failed'], [429, 'failed']]) {
    let tries = 0;
    const { result, finished } = await publish({ sc: { uploadTrack: async () => { tries += 1; throw new SoundcloudError('x', status); } } });
    assert.equal(result.state, state, String(status));
    assert.equal(finished.p_outcome, state);
    assert.equal(tries, 1);
  }
});

test('a repeated request reports where the first one is', async () => {
  for (const state of ['submitting', 'published', 'unknown_outcome']) {
    const { result, sent, db } = await publish({ answers: { accept_soundcloud_publish: { ok: true, replayed: true, publish_id: 'p1', state } } });
    assert.equal(result.state, state);
    assert.equal(sent.length, 0);
    assert.equal(db.names().includes('begin_soundcloud_publish_submission'), false);
  }
});

test('a file that changed since it was chosen is not sent', async () => {
  const { result, sent, finished } = await publish({ bytes: new Uint8Array([9]) });
  assert.equal(result.state, 'failed');
  assert.equal(sent.length, 0);
  assert.equal(finished.p_error_code, 'not_sent');
});

test('a failed refresh asks the person to reconnect and is not tried again', async () => {
  let tries = 0;
  const claim = { ok: true, attempt_id: 'f1', workspace_id: SPACE, soundcloud_subject: ME.subject, connection_generation: 1, expected_token_revision: 1, refresh_token_enc_hex: await seal('refresh-1', bound({ kind: 'refresh' }), config.key) };
  const { result, db } = await publish({ expires: 1000, answers: { claim_soundcloud_refresh_attempt: claim }, sc: { refreshTokens: async () => { tries += 1; throw new SoundcloudError('x'); } } });
  assert.equal(result.code, 'SOUNDCLOUD_RECONNECT_REQUIRED');
  assert.equal(tries, 1);
  assert.equal(db.names().includes('fail_soundcloud_refresh_attempt'), true);
});

test('what the page sees has no account number or internal counter, and only a real SoundCloud link', () => {
  const row = { publish_id: 'p1', version_id: VERSION, sharing: 'private', state: 'published', soundcloud_permalink_url: 'javascript:alert(1)', destination_soundcloud_subject: ME.subject, connection_generation: 4, created_at: 'a', updated_at: 'b' };
  assert.deepEqual(publicPublish(row), { id: 'p1', version_id: VERSION, sharing: 'private', state: 'published', url: null, created_at: 'a', updated_at: 'b' });
});

test('the sign-in address is SoundCloud’s own', () => {
  assert.equal(new URL(authorizeUrl({ clientId: 'a', redirectUri: 'https://x.test', state: 's', challenge: 'c' })).hostname, 'secure.soundcloud.com');
});
