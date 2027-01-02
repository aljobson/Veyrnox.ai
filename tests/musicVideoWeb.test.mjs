import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { loadMusic } from './helpers/musicCreateHookHarness.mjs';
import { buildProductionLook, CHARACTER_MAX, LOOKS, MUSIC_VIDEO_IDEAS, MUSIC_VIDEO_MODES, lyricLines, partBounds, pickLines, refitStoryboard, shotCount, textProblem, buildStoryboard } from '../app/veyrnox/_lib/music/video/storyboard.mjs';
import { createPressStore, findPress, gatewayFor, onPressChange, pressVideo, resolvePress } from '../app/veyrnox/_lib/music/video/press.mjs';
import { filterRows, kindOfRow } from '../app/veyrnox/_lib/libraryFilter.js';
import { errorKey, needsNewQuote, saysNothingOfPress } from '../app/veyrnox/_lib/music/video/errors.mjs';
import { describeVideo, pollDelay, progressPercent, refreshOlder } from '../app/veyrnox/_lib/music/video/view.mjs';
import { collapseMusicVideos } from '../app/veyrnox/_lib/musicVideoGroup.mjs';
import { parseMusicVideoQuote, parseMusicVideoRedo } from '../lib/musicVideoInput.js';
import { translator } from '../lib/i18n/translate.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const ID = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const t = translator('en', { ...(await appMessagesFor('en')), ...(await import('../lib/i18n/messages/app/en.mjs')).default });
const song = { durationMs: 60000, startMs: 0, lengthSeconds: 15 };

test('one shot per started eight seconds', () => {
  assert.deepEqual([5, 8, 9, 15, 16, 17, 24, 25, 30].map((seconds) => shotCount(seconds)), [1, 1, 2, 2, 2, 3, 3, 4, 4]);
});
test('section tags, stage directions and blank lines are not lyric lines', () => {
  assert.deepEqual(lyricLines('[Verse 1]\nOne line\n\n  (Chorus)\n Two   lines \r\n[Outro]'), ['One line', 'Two lines']);
  assert.deepEqual(lyricLines(null), []);
  assert.equal([...lyricLines('😀'.repeat(400))[0]].length, 120);
  assert.deepEqual(lyricLines('bad\u0007line'), ['badline']);
});
test('lines follow the chosen part of the song and repeat only when there are too few', () => {
  const lines = Array.from({ length: 20 }, (_, i) => `l${i}`);
  assert.deepEqual(pickLines(lines, { ...song, startMs: 0, lengthSeconds: 30 }, 4), ['l1', 'l3', 'l6', 'l8'].map((x) => x));
  assert.ok(pickLines(lines, { ...song, startMs: 45000 }, 2).every((line) => Number(line.slice(1)) >= 15));
  assert.deepEqual(pickLines([], song, 2), [null, null]);
  assert.equal(pickLines(['only'], song, 2).length, 2);
});
test('every look and length builds a storyboard the quote route accepts, in every language', async () => {
  for (const { code } of LOCALES) {
    const tr = translator(code, await appMessagesFor(code));
    for (const look of LOOKS) for (const lengthSeconds of [5, 15, 30]) {
      const part = { ...song, lengthSeconds };
      const shots = buildStoryboard(tr, { lyrics: 'a line\n'.repeat(30), part });
      const text = tr(`app.music.video.look.${look}.text`);
      assert.equal(parseMusicVideoQuote({ version_id: ID(1), start_ms: 0, length_seconds: lengthSeconds, aspect: '9:16', resolution: '720p', look: text, shots }).ok, true, `${code} ${look} ${lengthSeconds}`);
      assert.ok(shots.every((shot) => !shot.includes(text)), 'the server adds the look, so the storyboard must not');
      assert.equal(new Set(shots).size, shots.length, 'shots differ');
    }
    assert.equal(parseMusicVideoQuote({ version_id: ID(1), start_ms: 0, length_seconds: 8, aspect: '9:16', resolution: '1080p', look: 'own', shots: buildStoryboard(tr, { lyrics: null, part: { ...song, lengthSeconds: 8 } }) }).ok, true);
  }
});
test('the prompt hint points at nothing above the box, in every language, on web and app', async () => {
  const old = /\babove\b|arriba|acima|ci-dessus|\boben\b|سبق|ऊपर|выше|上方|위에서|上から/;
  for (const { code } of LOCALES) {
    const hint = (await appMessagesFor(code))['app.music.video.look.help'];
    assert.ok(hint, code);
    assert.doesNotMatch(hint, old, code);
    const app = readFileSync(new URL(`../apps/mobile/src/lib/i18n/messages/${code === 'en' ? 'en/app' : code}.ts`, import.meta.url), 'utf8');
    assert.ok(app.includes(`'app.music.video.look.help': '${hint}'`), `${code}: the app says the same`);
  }
});
test('an edited box survives a new length or look; an untouched one is refilled', () => {
  assert.deepEqual(refitStoryboard({ shots: ['mine', 'b'], edited: [true, false] }, ['x', 'y', 'z']), { shots: ['mine', 'y', 'z'], edited: [true, false, false] });
  assert.deepEqual(refitStoryboard({ shots: ['a', 'mine'], edited: [false, true] }, ['x']), { shots: ['x'], edited: [false] });
  assert.deepEqual(refitStoryboard(null, ['x']), { shots: ['x'], edited: [false] });
});
test('the part stays inside the measured song', () => {
  assert.deepEqual(partBounds(60000, 50000, 30), { startMs: 30000, lengthSeconds: 30, maxStartMs: 30000, maxLength: 30 });
  assert.deepEqual(partBounds(12345, 9000, 30), { startMs: 300, lengthSeconds: 12, maxStartMs: 345, maxLength: 12 });
  assert.equal(partBounds(4999, 0, 5), null);
});
test('text limits equal the server parser', () => {
  assert.equal(textProblem('  ', 200), 'blank'); assert.equal(textProblem('a'.repeat(201), 200), 'long');
  assert.equal(textProblem('a\tb', 200), 'characters'); assert.equal(textProblem('a\nb 😀', 200), null);
  for (const value of [' ', 'a\tb', 'a\u2028b', 'x'.repeat(801)]) {
    assert.ok(textProblem(value, 800)); assert.equal(parseMusicVideoRedo({ request_id: ID(1), ordinals: [1], prompts: { 1: value } }).ok, false);
  }
});
test('Sondo-style direction controls compile to the accepted production look', () => {
  assert.deepEqual(MUSIC_VIDEO_MODES, ['story', 'sing-story', 'sing', 'scenery']);
  assert.deepEqual(MUSIC_VIDEO_IDEAS.map(({ id, mode, lookId }) => [id, mode, lookId]), [
    ['after-hours', 'story', 'neon'], ['studio-memory', 'sing-story', 'film'], ['one-take', 'sing', 'cinematic'], ['elemental', 'scenery', 'nature'],
  ]);
  const look = buildProductionLook({ mode: 'sing-story', character: 'x'.repeat(CHARACTER_MAX), style: 'y'.repeat(79) });
  assert.equal(textProblem(look, 200), null);
  assert.match(look, /^Performance woven through narrative\./);
  assert.doesNotMatch(look, /Main character/, 'the character goes into each shot, not the look');
  assert.equal(buildProductionLook({ mode: 'unknown', character: '', style: 'Noir' }), 'Narrative music video. Noir');
});

test('a singing video without a typed character still pins one performer in every shot', () => {
  for (const mode of ['sing', 'sing-story']) {
    const look = buildProductionLook({ mode, character: '', style: 'y'.repeat(79) });
    assert.match(look, /Same performer in every shot/);
    assert.equal(textProblem(look, 200), null, `${mode} default must fit the server look limit`);
  }
  // A typed character wins over the default; scenery and story have no performer to pin.
  const typed = buildProductionLook({ mode: 'sing', character: 'Red-haired drummer', style: 'Noir' });
  assert.doesNotMatch(typed, /Same performer/);
  assert.match(typed, /Singing to camera, face visible/);
  assert.doesNotMatch(buildProductionLook({ mode: 'story', character: '', style: 'Noir' }), /Singing to camera/);
  assert.doesNotMatch(buildProductionLook({ mode: 'scenery', character: '', style: 'Noir' }), /Singing to camera/);
  assert.doesNotMatch(buildProductionLook({ mode: 'scenery', character: '', style: 'Noir' }), /Same performer/);
  assert.doesNotMatch(buildProductionLook({ mode: 'story', character: '', style: 'Noir' }), /Same performer/);
});

const memory = () => { const m = new Map(); return { get length() { return m.size; }, key: (i) => [...m.keys()][i], getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } }; };
const fail = (status, code, body) => Object.assign(new Error('x'), { status, code, body });
const quote = { quote_id: ID(2), total_credits: 56 };
const accepted = { request_id: ID(3), shot_job_ids: [], join_job_id: ID(4), total_credits: 56, balance_after: 9 };
const gate = (...answers) => { const calls = []; const g = async (path, init) => { calls.push({ path, body: init?.body ? JSON.parse(init.body) : null });
  const next = answers.shift(); if (next instanceof Error) throw next; if (typeof next === 'function') return next(); return next; }; g.calls = calls; return g; };
const store = (storage = memory(), owner = 'a') => createPressStore(storage, owner, () => 1_000_000);

test('the key is saved before the request is sent and removed only when the outcome is known', async () => {
  const s = store(); let during;
  const g = async () => { during = s.all(); return accepted; };
  assert.deepEqual(await pressVideo({ quote, store: s, gateway: g }), { kind: 'accepted', requestId: ID(3), quoteId: ID(2) });
  assert.equal(during.length, 1); assert.equal(during[0].quoteId, ID(2)); assert.match(during[0].key, /^[A-Za-z0-9._-]{8,128}$/);
  assert.deepEqual(s.all(), []);
});
test('every unknown outcome keeps the key, and a retry sends the same body', async () => {
  const unknowns = [fail(undefined, 'network_error'), fail(503, 'music_video_acceptance_unknown'), fail(503, 'service_unavailable'), fail(500, 'gateway_error'), fail(502, 'temporarily_unavailable'), fail(504, 'x'), new TypeError('boom'), { surprising: true }];
  for (const bad of unknowns) {
    const s = store(), g = gate(bad, accepted);
    assert.equal((await pressVideo({ quote, store: s, gateway: g })).kind, 'unknown', bad.code);
    assert.equal(s.all()[0].state, 'unknown');
    assert.equal((await pressVideo({ quote, store: s, gateway: g })).kind, 'accepted');
    assert.deepEqual(g.calls[0].body, g.calls[1].body); assert.deepEqual(Object.keys(g.calls[0].body).sort(), ['idempotency_key', 'quote_id']);
  }
});
test('a refusal before any unknown outcome frees the key', async () => {
  for (const bad of [fail(402, 'insufficient_balance'), fail(409, 'price_changed'), fail(409, 'quote_expired'), fail(429, 'rate_limited'), fail(403, 'ai_disabled'), fail(503, 'music_video_paused'), fail(503, 'feature_paused'), fail(404, 'music_video_unavailable'), fail(401, 'unauthenticated')]) {
    const s = store(); const r = await pressVideo({ quote, store: s, gateway: gate(bad) });
    assert.deepEqual([r.kind, r.error], ['refused', bad]); assert.deepEqual(s.all(), [], bad.code);
  }
});
test('after an unknown outcome a refusal is believed only once the list does not know the key', async () => {
  const page = (videos, next = null) => ({ videos, next_before: next });
  for (const code of ['quote_expired', 'quote_used', 'not_found']) {
    const s = store(), g = gate(fail(undefined, 'network_error'), fail(409, code), page([]));
    await pressVideo({ quote, store: s, gateway: g });
    assert.equal((await pressVideo({ quote, store: s, gateway: g })).kind, 'refused'); assert.deepEqual(s.all(), []);
  }
  const s = store(), g = gate(fail(undefined, 'network_error'), fail(409, 'quote_used'), () => page([{ id: ID(5), idempotency_key: s.all()[0].key }]));
  await pressVideo({ quote, store: s, gateway: g });
  assert.deepEqual(await pressVideo({ quote, store: s, gateway: g }), { kind: 'accepted', requestId: ID(5), quoteId: ID(2) }); assert.deepEqual(s.all(), []);
});
test('an answer that never reached the press rules leaves an unknown press unknown', async () => {
  for (const edge of [fail(401, 'unauthenticated'), fail(401, 'no_token'), fail(403, 'mfa_required'), fail(409, 'account_changed'), fail(429, 'rate_limited'), fail(404, 'music_video_unavailable'), fail(503, 'gateway_not_configured'), fail(402, 'insufficient_balance'), fail(409, 'too_many_open'), fail(409, 'price_changed'), fail(503, 'feature_paused')]) {
    const s = store(), g = gate(fail(undefined, 'network_error'), edge);
    await pressVideo({ quote, store: s, gateway: g });
    const r = await pressVideo({ quote, store: s, gateway: g });
    assert.deepEqual([r.kind, r.error], ['unknown', edge]); assert.equal(s.all().length, 1, edge.code);
  }
  const s = store(), g = gate(fail(undefined, 'network_error'), fail(409, 'quote_expired'), fail(502, 'temporarily_unavailable'));
  await pressVideo({ quote, store: s, gateway: g });
  assert.equal((await pressVideo({ quote, store: s, gateway: g })).kind, 'unknown', 'the list could not be read'); assert.equal(s.all().length, 1);
});
test('a second press while one is in flight sends nothing', async () => {
  const s = store(); let release; const g = gate(() => new Promise((r) => { release = r; }));
  const first = pressVideo({ quote, store: s, gateway: g }), second = await pressVideo({ quote, store: s, gateway: g });
  assert.equal(second.kind, 'busy'); await new Promise((r) => setTimeout(r)); release(accepted); assert.equal((await first).kind, 'accepted'); assert.equal(g.calls.length, 1);
});
test('a saved press survives a reload and belongs to its account', async () => {
  const disk = memory(), one = store(disk); await pressVideo({ quote, store: one, gateway: gate(fail(undefined, 'network_error')) });
  assert.equal(store(disk).all()[0].key, one.all()[0].key); assert.deepEqual(store(disk, 'b').all(), []);
  disk.setItem('veyrnox_music_video_press_v1:c:x', '{"bad":1}'); disk.setItem('veyrnox_music_video_press_v1:c:y', '{'); assert.deepEqual(store(disk, 'c').all(), []);
});
test('a press that cannot be saved is not sent', async () => {
  const silent = { ...memory(), setItem() {}, getItem: () => null, length: 0, key: () => null }, broken = { length: 0, key: () => null, getItem() { throw new Error(); }, setItem() { throw new Error(); }, removeItem() { throw new Error(); } };
  for (const disk of [silent, broken]) {
    const g = gate(accepted), r = await pressVideo({ quote, store: store(disk), gateway: g });
    assert.deepEqual([r.kind, r.error.code, g.calls.length], ['refused', 'storage_blocked', 0]);
  }
});
test('the press keeps what the API really answers apart: refused, or unknown', async () => {
  const { postMusicVideoSubmit } = await import('../lib/musicVideoApi.js');
  const A = '11111111-1111-4111-8111-111111111111';
  const ask = async (result) => {
    const env = { APP_RUNTIME_FLAGS: '{"musicVideo":true}' };
    const response = await postMusicVideoSubmit(new Request('https://veyrnox.test/api/v1/music/videos/submit', { method: 'POST', headers: { 'content-type': 'application/json', 'x-veyrnox-auth-id': A }, body: JSON.stringify({ quote_id: A, idempotency_key: 'press-00000001' }) }),
      { env, dbcfg: { supabaseUrl: 'http://x', serviceRoleKey: 'k' }, call: async () => { if (result instanceof Error) throw result; return result; } });
    const body = await response.json();
    return fail(response.status, response.status === 429 ? 'rate_limited' : body.error, body);
  };
  const codes = ['NOT_FOUND', 'SONG_NOT_ELIGIBLE', 'INSUFFICIENT_BALANCE', 'ACCOUNT_FROZEN', 'ACCOUNT_ON_HOLD', 'AI_DISABLED', 'LIMIT_TOO_LOW', 'NOT_REUSABLE', 'QUOTE_USED', 'QUOTE_EXPIRED', 'PRICE_CHANGED', 'TOO_MANY_OPEN', 'RENDER_LIMIT', 'IDEMPOTENCY_CONFLICT', 'LOOK_REQUIRED', 'PROMPT_REQUIRED', 'RATE_LIMITED', 'NOT_ENABLED', 'PROVIDER_ADMISSION_PAUSED', 'INVALID_CREDITS', 'FEATURE_PAUSED', 'NO_BALANCE_ROW', 'INVALID_INPUTS'];
  for (const result of [...codes.map((code) => ({ ok: false, code })), ...['single', 'user_hour', 'global_day', 'provider_hour', 'closed'].map((scope) => ({ ok: false, code: 'PROVIDER_SPEND_LIMIT', scope, retry_after_seconds: 60 }))]) {
    const error = await ask(result), s = store();
    assert.equal((await pressVideo({ quote, store: s, gateway: gate(error) })).kind, 'refused', JSON.stringify(result));
    assert.notEqual(errorKey(error), 'app.music.video.err.unknown', JSON.stringify(result)); assert.deepEqual(s.all(), []);
  }
  for (const result of [new Error('lost'), null, { ok: true }, { ok: false, code: 'NEVER_HEARD' }]) {
    const s = store(); assert.equal((await pressVideo({ quote, store: s, gateway: gate(await ask(result)) })).kind, 'unknown'); assert.equal(s.all().length, 1);
  }
  for (const odd of [fail(408, 'gateway_error'), fail(425, 'x'), fail(413, 'gateway_error'), fail(400, 'gateway_error')]) {
    const s = store(); assert.equal((await pressVideo({ quote, store: s, gateway: gate(odd) })).kind, 'unknown');
  }
});
test('nothing is sent, or believed, as another account', async () => {
  let who = 'a'; const s = store(memory(), 'a'), calls = [];
  const raw = async (path, init) => { calls.push(path); init?.beforeSend?.(); calls.push('sent'); throw fail(404, 'not_found'); };
  await pressVideo({ quote, store: s, gateway: gate(fail(undefined, 'network_error')) });
  const g = gatewayFor('a', async (path, init) => { who = 'b'; return raw(path, init); }, () => who);
  assert.deepEqual([(await pressVideo({ quote, store: s, gateway: g })).kind, s.all().length, calls.includes('sent')], ['unknown', 1, false]);
  who = 'a';
  const late = gatewayFor('a', async () => { who = 'b'; throw fail(409, 'quote_expired'); }, () => who);
  assert.equal((await pressVideo({ quote, store: s, gateway: late })).kind, 'unknown'); assert.equal(s.all().length, 1);
  who = 'a'; const fresh = store(memory(), 'a');
  const never = gatewayFor('a', async () => { throw fail(401, 'no_token'); }, () => who);
  assert.equal((await pressVideo({ quote, store: fresh, gateway: never })).kind, 'refused'); assert.deepEqual(fresh.all(), []);
});
test('what became of a press is told to every page, and a bought quote is never sent again', async () => {
  const disk = memory(), one = store(disk), two = store(disk);
  await pressVideo({ quote, store: one, gateway: gate(accepted) });
  assert.equal(two.bought(ID(2)), ID(3)); assert.equal(two.bought(undefined), null); assert.equal(store(disk, 'b').bought(ID(2)), null);
  const g = gate(); assert.deepEqual(await pressVideo({ quote, store: two, gateway: g }), { kind: 'accepted', requestId: ID(3), quoteId: ID(2) }); assert.equal(g.calls.length, 0);
  const no = store(); await pressVideo({ quote, store: no, gateway: gate(fail(402, 'insufficient_balance')) }); assert.equal(no.bought(ID(2)), null);
  const again = gate(accepted); assert.equal((await pressVideo({ quote, store: no, gateway: again })).kind, 'accepted'); assert.equal(again.calls.length, 1);
});
test('two presses are two records: one tab cannot drop the key of another', async () => {
  const disk = memory(), a = store(disk), b = store(disk);
  await Promise.all([pressVideo({ quote, store: a, gateway: gate(fail(undefined, 'network_error')) }), pressVideo({ quote: { ...quote, quote_id: ID(7) }, store: b, gateway: gate(fail(undefined, 'network_error')) })]);
  assert.equal(store(disk).all().length, 2);
  await pressVideo({ quote, store: a, gateway: gate(accepted) }); assert.deepEqual(store(disk).all().map((p) => p.quoteId), [ID(7)]);
});
test('looking a press up pages the list, and checking resolves it without sending', async () => {
  const s = store(), g = gate(fail(undefined, 'network_error')); await pressVideo({ quote, store: s, gateway: g });
  const saved = s.all()[0], rows = (n) => Array.from({ length: 20 }, (_, i) => ({ id: ID(7), idempotency_key: `other-${n}-${i}`, created_at: new Date(1_000_000).toISOString() }));
  const l = gate({ videos: rows(1), next_before: ID(7) }, { videos: [{ id: ID(8), idempotency_key: saved.key }], next_before: null });
  assert.deepEqual(await findPress(saved, l), { known: true, requestId: ID(8) });
  assert.equal(l.calls[0].path, '/music/videos?limit=20'); assert.equal(l.calls[1].path, `/music/videos?limit=20&before=${ID(7)}`);
  assert.deepEqual(await resolvePress({ press: saved, store: s, gateway: gate({ videos: [], next_before: null }) }), { kind: 'missing' }); assert.equal(s.all().length, 1);
  assert.equal((await resolvePress({ press: saved, store: s, gateway: gate(fail(502, 'x')) })).kind, 'unknown');
  assert.deepEqual(await resolvePress({ press: saved, store: s, gateway: gate({ videos: [{ id: ID(8), idempotency_key: saved.key }], next_before: null }) }), { kind: 'accepted', requestId: ID(8), quoteId: ID(2) }); assert.deepEqual(s.all(), []);
});

const shot = (ordinal, state = 'succeeded', extra = {}) => ({ ordinal, job_id: ID(ordinal), state, error_code: null, credits: 23, refunded: false, reused: false, ...extra });
const video = (over = {}) => ({ id: ID(9), status: 'debited', length_seconds: 15, shots: [shot(1), shot(2, 'running')], join: { job_id: ID(8), state: 'queued', refunded: false }, receipt: [], charged_credits: 56, refunded_credits: 0, can_cancel: true, can_redo: false, redo_of: null, ...over });
test('phase and facts of every state', () => {
  let d = describeVideo(video()); assert.deepEqual([d.phase, d.done, d.total, d.live], ['shots', 1, 2, true]);
  d = describeVideo(video({ shots: [shot(1), shot(2)] })); assert.equal(d.phase, 'waiting'); assert.equal(d.live, true);
  d = describeVideo(video({ status: 'joining', shots: [shot(1), shot(2)] })); assert.equal(d.phase, 'joining');
  d = describeVideo(video({ status: 'stored', shots: [shot(1), shot(2)], join: { job_id: ID(8), state: 'succeeded', refunded: false } })); assert.deepEqual([d.phase, d.live], ['stored', false]);
  d = describeVideo(video({ status: 'failed', shots: [shot(1), shot(2, 'failed', { refunded: true })], join: { job_id: ID(8), state: 'failed', refunded: true }, refunded_credits: 33 }));
  assert.deepEqual([d.phase, d.refundedShots, d.keptShots, d.joinRefunded, d.joinOnly, d.live], ['failed', [2], [1], true, false, false]);
  d = describeVideo(video({ status: 'failed', shots: [shot(1), shot(2)], join: { job_id: ID(8), state: 'failed', refunded: true } })); assert.deepEqual([d.joinOnly, d.keptShots, d.refundedShots], [true, [1, 2], []]);
  d = describeVideo(video({ status: 'failed', shots: [shot(1), shot(2, 'running')], join: { job_id: ID(8), state: 'failed', refunded: true } })); assert.deepEqual([d.runningShots, d.live], [[2], true]);
  d = describeVideo(video({ status: 'debited', shots: [shot(1, 'failed', { refunded: false }), shot(2)] })); assert.deepEqual([d.pendingRefundShots, d.live], [[1], true]);
  d = describeVideo(video({ status: 'cancelled', shots: [shot(1, 'failed', { refunded: true }), shot(2, 'running')], join: { job_id: ID(8), state: 'failed', refunded: true } })); assert.deepEqual([d.phase, d.live], ['cancelled', true]);
  d = describeVideo(video({ status: 'failed', shots: [shot(1, 'succeeded', { reused: true, credits: 0 }), shot(2, 'failed', { refunded: true })], join: { job_id: ID(8), state: 'failed', refunded: true } }));
  assert.deepEqual([d.keptShots, d.reusedShots], [[], [1]], 'a reused shot was not charged by this press');
});
test('polling slows on errors, obeys Retry-After and stops when nothing can change', () => {
  assert.equal(pollDelay({ live: false }), null); assert.equal(pollDelay({ live: true, failures: 0 }), 5000);
  assert.equal(pollDelay({ live: true, failures: 1 }), 10000); assert.equal(pollDelay({ live: true, failures: 9 }), 60000);
  assert.equal(pollDelay({ live: true, failures: 1, retryAfter: 45 }), 45000);
});
test('every answer the routes give has words of its own, and nothing promises all credits back', async () => {
  const codes = ['not_found', 'song_not_eligible', 'song_unreadable', 'song_too_large', 'song_read_unavailable', 'invalid_request', 'range_outside_song', 'insufficient_balance', 'account_frozen', 'account_on_hold', 'ai_disabled', 'generation_limit_too_low', 'not_settled', 'source_still_running', 'redo_required', 'not_reusable', 'not_cancellable', 'quote_used', 'quote_expired', 'price_changed', 'too_many_open', 'render_limit', 'look_required', 'prompt_required', 'text_refused', 'screening_unavailable', 'rate_limited', 'limit_reached', 'music_video_paused', 'feature_paused', 'music_video_unavailable', 'provider_admission_paused', 'supplier_capacity_unavailable', 'storage_blocked', 'service_unavailable', 'network_error', 'temporarily_unavailable', 'no_token', 'unauthenticated', 'account_changed', 'mfa_required', 'user_not_provisioned', 'idempotency_conflict'];
  const seen = new Set();
  for (const code of codes) { const key = errorKey({ code }); assert.notEqual(t(key), key, code); assert.notEqual(key, errorKey({ code: 'never_heard' }), code); seen.add(key); }
  assert.ok(seen.size > 25);
  assert.deepEqual(['quote_expired', 'quote_used', 'price_changed', 'not_reusable', 'not_found', 'insufficient_balance', 'too_many_open'].map((code) => needsNewQuote({ code })), [true, true, true, true, true, false, false]);
  const en = (await import('../lib/i18n/messages/app/en/music-video.mjs')).default;
  for (const [key, text] of Object.entries(en)) assert.doesNotMatch(text, /credits returned|all (your )?credits/i, key);
});
test('Library shows one row per press: its join, else its first shot, where the first of them was', () => {
  const mv = (id, part, ordinal) => ({ id: ID(id), part, ordinal });
  const rows = [{ job_id: 'a' }, { job_id: 's2', music_video: mv(1, 'shot', 2) }, { job_id: 's1', music_video: mv(1, 'shot', 1) }, { job_id: 'j1', music_video: mv(1, 'join', null) }, { job_id: 'b' }, { job_id: 't2', music_video: mv(2, 'shot', 2) }, { job_id: 't1', music_video: mv(2, 'shot', 1) }];
  assert.deepEqual(collapseMusicVideos(rows).map((r) => r.job_id), ['a', 'j1', 'b', 't1']);
  assert.deepEqual(collapseMusicVideos(rows)[1].member_ids, ['s2', 's1', 'j1']);
  assert.equal(filterRows(collapseMusicVideos(rows), { favourites: ['s2'] }, []).length, 1, 'a star on a shot is a star on the video');
  const plain = [{ job_id: 'a' }]; assert.equal(collapseMusicVideos(plain), plain);
});
test('GET /jobs passes the group on, and nothing else from the row', async () => {
  const { publicMusicVideoGroup } = await import('../lib/musicVideoGroup.js');
  assert.deepEqual(publicMusicVideoGroup({ id: ID(1), part: 'shot', ordinal: 2, song_title: 'Salt', prompt: 'private' }), { music_video: { id: ID(1), part: 'shot', ordinal: 2, song_title: 'Salt' } });
  assert.deepEqual(publicMusicVideoGroup({ id: ID(1), part: 'join', ordinal: null }), { music_video: { id: ID(1), part: 'join', ordinal: null, song_title: null } });
  for (const bad of [null, undefined, {}, { id: 'x', part: 'join' }, { id: ID(1), part: 'other' }, { id: ID(1), part: 'shot' }]) assert.deepEqual(publicMusicVideoGroup(bad), {});
});
test('production gates protect new work while the Music workflow stays visible', () => {
  const read = (path) => readFileSync(new URL(`../app/veyrnox/${path}`, import.meta.url), 'utf8');
  const page = read('app/music/[[...path]]/page.js');
  assert.match(page, /const enabled = process\.env\.NODE_ENV !== 'production' \|\| \(appRuntimeFlag\('musicVideo'\) && musicUiEnabled\(\)\);/);
  assert.match(page, /if \(!view \|\| \(!enabled && view !== 'video'\)\) return <MusicPageMissing \/>;/);
  assert.match(page, /<MusicVideoLoader [^>]*enabled=\{enabled\}/);
  // A client component a server page names itself is written into every Music route's manifest: the Worker has no room for it.
  assert.doesNotMatch(page, /components\/music\/video\//); assert.match(page, /MusicVideoLoader \} from '..\/..\/..\/_components\/music\/MusicPreviewShell'/);
  assert.match(read('_components/music/video/VideoDetail.jsx'), /enabled && video\.can_redo/);
  assert.match(read('app/music/layout.js'), /videosMode = process\.env\.NODE_ENV !== 'production' \|\| \(serverMode && appRuntimeFlag\('musicVideo'\)\)/);
  assert.match(read('_components/music/MusicPreviewShell.jsx'), /if \(link\.videos\) return videosMode;/);
  assert.match(read('app/music/songs/[id]/page.js'), /musicVideo=\{appRuntimeFlag\('musicVideo'\)\}/);
});

test('the clean composer keeps history reachable and reveals hidden scene errors', () => {
  const source = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoNew.jsx', import.meta.url), 'utf8');
  assert.match(source, /href="\/app\/music\/videos"[\s\S]*app\.music\.video\.back/);
  assert.match(source, /const hiddenProblem = Boolean\(characterProblem \|\| shotProblems\.some\(Boolean\) \|\| \(overflow\.length && !promptOverflow\)\)/);
  assert.match(source, /if \(hiddenProblem\) setMoreOpen\(true\)/);
  // A refused look opens the More panel to show the style choices.
  assert.match(source, /if \(fresh.at !== 'unknown'\) setMoreOpen\(true\)/);
});

test('a refusal is said in the words of its box: never "marked above" where no box is marked', async () => {
  assert.equal(errorKey({ code: 'text_refused' }), 'app.music.video.problem.refused');
  const en = (await import('../lib/i18n/messages/app/en/music-video.mjs')).default;
  assert.match(en['app.music.video.problem.refusedLook'], /Choose another style/);
  assert.doesNotMatch(en['app.music.video.problem.refused'], /marked above/);
});

test('aspect ratio and render quality remain available through their control chips', () => {
  const source = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoNew.jsx', import.meta.url), 'utf8');
  assert.match(source, /ControlPopover[^>]* icon="frameCorners" label=\{t\('app\.music\.video\.part\.shape'\)\}/);
  assert.match(source, /form\.changePart\(\{ aspect \}\)/);
  // Quality is a chip on the form before a song is picked (MUSIC-VIDEO-FORM-01, S1 and S5), not a select in More.
  assert.match(source, /ControlPopover[^>]* icon="sparkle" label=\{t\('app\.music\.video\.output\.quality'\)\}/);
  assert.match(source, /MUSIC_VIDEO_RESOLUTIONS\.map\(res => <button[^>]*onClick=\{\(\) => form\.changePart\(\{ resolution: res \}\)\}/);
  const more = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoMoreControls.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(more, /option value="1080p"/);
});
test('every key the screens build from a state exists in every language', async () => {
  const keys = [...['queued', 'running', 'succeeded', 'reused', 'failed', 'refunded', 'cancelled', 'refundPending'].map((s) => `shotState.${s}`),
    ...['shots', 'waiting', 'joining', 'stored', 'failed', 'cancelled'].map((s) => `phase.${s}`), ...['blank', 'long', 'characters'].map((s) => `problem.${s}`),
    ...LOOKS.flatMap((id) => ['name', 'text'].map((part) => `look.${id}.${part}`)), ...MUSIC_VIDEO_MODES.map((id) => `mode.${id}`),
    ...MUSIC_VIDEO_IDEAS.map(({ id }) => `idea.${id}`)].map((key) => `app.music.video.${key}`);
  const used = new Set();
  for (const file of readdirSync(new URL('../app/veyrnox/_components/music/video/', import.meta.url))) {
    for (const [, key] of readFileSync(new URL(`../app/veyrnox/_components/music/video/${file}`, import.meta.url), 'utf8').matchAll(/'(app\.music\.video\.[a-zA-Z.-]+)'/g)) used.add(key);
  }
  for (const { code } of LOCALES) {
    const messages = await appMessagesFor(code);
    for (const key of [...keys, ...used]) if (key !== 'app.music.video.credits') assert.equal(typeof messages[key], 'string', `${code} ${key}`);
  }
});
test('repeating a press that was settled elsewhere never makes a new key', async () => {
  const disk = memory(), tab = store(disk), other = store(disk), g = gate(fail(undefined, 'network_error'));
  await pressVideo({ quote, store: tab, gateway: g });
  const stale = tab.all()[0];
  await pressVideo({ quote, store: other, gateway: gate(accepted) });
  const late = gate();
  assert.deepEqual(await pressVideo({ saved: stale, store: tab, gateway: late }), { kind: 'accepted', requestId: ID(3), quoteId: ID(2) });
  assert.equal(late.calls.length, 0, 'the saved outcome is enough');
  const bare = store(), gone = gate({ videos: [], next_before: null });
  assert.deepEqual(await pressVideo({ saved: stale, store: bare, gateway: gone }), { kind: 'gone' }); assert.deepEqual(gone.calls.map((c) => c.path), ['/music/videos?limit=20']);
});
test('a press on its way is not called lost, in this tab or just saved by another', async () => {
  let now = 1_000_000, release; const disk = memory(), make = () => createPressStore(disk, 'way', () => now), s = make();
  let changes = 0; const stop = onPressChange(() => { changes += 1; });
  const done = pressVideo({ quote: { quote_id: ID(6), expires_at: null }, store: s, gateway: () => new Promise((r) => { release = r; }) });
  await new Promise((r) => setTimeout(r));
  const [press] = make().all(); assert.equal(make().isSending(press), true);
  now += 300_000; assert.equal(s.isSending(press), true, 'this tab is still sending it');
  release(accepted); await done; assert.deepEqual(s.all(), []); assert.ok(changes >= 3); stop();
  assert.equal(s.isSending({ ...press, quoteId: ID(5) }), false, 'an old save of a closed page');
  assert.equal(s.isSending({ ...press, quoteId: ID(5), at: now - 1000 }), true);
  assert.equal(s.isSending({ ...press, quoteId: ID(5), at: now - 1000, state: 'unknown' }), false);
});
test('a bought press does not come back when storage stops taking writes or removals', async () => {
  let locked = false; const disk = memory(), guard = (fn) => (...args) => { if (locked) throw new Error('full'); return fn(...args); };
  const s = store({ get length() { return disk.length; }, key: disk.key, getItem: disk.getItem, setItem: guard(disk.setItem), removeItem: guard(disk.removeItem) }, 'full');
  await pressVideo({ quote, store: s, gateway: async () => { locked = true; return accepted; } });
  assert.deepEqual(s.all(), []);
});
test('a long list does not leave a press unknown: older requests cannot be it', async () => {
  const at = Date.parse('2026-11-30T12:00:00Z'), press = store().start({ ...quote, expires_at: new Date(at).toISOString() });
  let n = 0; const g = async () => { n += 1; return { videos: [{ id: ID(1), idempotency_key: `k${n}`, created_at: new Date(at - n * 25 * 60_000).toISOString() }], next_before: `c${n}` }; };
  assert.deepEqual(await findPress(press, g), { known: false }); assert.equal(n, 3);
});
test('only answers that say nothing of the press are shown beside an unconfirmed one', async () => {
  for (const code of ['insufficient_balance', 'quote_expired', 'price_changed', 'too_many_open', 'music_video_unavailable', 'gateway_not_configured', 'feature_paused']) assert.equal(saysNothingOfPress({ code }), false, code);
  for (const { code } of LOCALES) { const m = await appMessagesFor(code); const tr = translator(code, m), paused = tr('app.music.video.err.music_video_paused');
    for (const c of ['network_error', 'unauthenticated', 'mfa_required', 'rate_limited', 'service_unavailable', 'temporarily_unavailable']) { assert.equal(saysNothingOfPress({ code: c }), true); assert.notEqual(tr(errorKey({ code: c })), paused); } }
});
test('a Library card of a music video never takes the refunded wording of one job', () => {
  const card = readFileSync(new URL('../app/veyrnox/_components/LibraryJobCard.js', import.meta.url), 'utf8');
  assert.match(card, /row\.music_video && row\.state === 'failed' \? t\('app\.music\.video\.phase\.failed'\)/);
  assert.match(card, /const delta = row\.music_video \|\|/);
});
test('a bought form is known by its exact content, and an edit makes it a new one', async () => {
  const disk = memory(); globalThis.window = { localStorage: disk, sessionStorage: memory() };
  try {
    const d = await import('../app/veyrnox/_components/music/video/VideoDraft.js');
    const form = { song: { versionId: ID(1), title: 't', audioUrl: 'u' }, part: { startMs: 0, lengthSeconds: 8, aspect: '9:16', resolution: '720p' }, lookId: null, look: 'l', mvMode: 'story', character: '', lyricGuide: true, board: { shots: ['a'], edited: [false] } };
    d.saveVideoDraft('a', { ...form, pressed: ID(2) });
    assert.equal(d.pressedWith('a', form), ID(2)); d.saveVideoDraft('a', form); assert.equal(d.readVideoDraft('a').pressed, ID(2), 'saving the same form keeps the mark');
    const edited = { ...form, board: { shots: ['b'], edited: [true] } };
    assert.equal(d.pressedWith('a', edited), null, 'before the edit is saved'); d.saveVideoDraft('a', edited); assert.equal(d.readVideoDraft('a').pressed, undefined);
    d.saveVideoDraft('a', { ...form, pressed: ID(2) });
    assert.equal(d.pressedWith('a', { ...form, mvMode: 'sing' }), null, 'the mode changes the provider request');
    assert.equal(d.pressedWith('a', { ...form, part: { ...form.part, resolution: '1080p' } }), null, 'the render quality changes the final request');
    d.saveRedoDraft('a', ID(9), { chosen: [2, 1], texts: {}, look: '', pressed: ID(2) });
    assert.equal(d.redoPressedWith('a', ID(9), { chosen: [1, 2], texts: {}, look: '' }), ID(2)); assert.equal(d.redoPressedWith('a', ID(9), { chosen: [1], texts: {}, look: '' }), null);
  } finally { delete globalThis.window; }
});

test('a press sent before format 2 matches only its own style and template, and a new press is saved as format 2', async () => {
  const disk = memory(); globalThis.window = { localStorage: disk, sessionStorage: memory() };
  try {
    const d = await import('../app/veyrnox/_components/music/video/VideoDraft.js');
    const form = { song: { versionId: ID(1), title: 't', audioUrl: 'u' }, part: { startMs: 0, lengthSeconds: 8, aspect: '9:16', resolution: '720p' }, lookId: 'cinematic', templateId: null, look: 'l', mvMode: 'story', character: '', lyricGuide: true, board: { shots: ['a'], edited: [false] } };
    const styled = { ...form, lookId: 'neon' }, templated = { ...form, templateId: 'night-drive' };
    // A draft saved before format 2: no format, and its press key left out the style and template.
    const saveOld = () => disk.setItem('veyrnox_music_video_draft_v1:a', JSON.stringify({ ...form, pressed: ID(2) }));
    const reload = () => d.readVideoDraft('a');
    saveOld();
    assert.equal(d.pressedWith('a', form), ID(2), 'unchanged, it still matches its quote');
    d.saveVideoDraft('a', form); assert.equal(reload().pressed, ID(2), 'saved again unchanged, it is still bought');
    assert.equal(d.pressedWith('a', form), ID(2), 'after the save and a reload');
    assert.equal(d.pressedWith('a', styled), null, 'a style change alone is a new form');
    d.saveVideoDraft('a', styled); assert.equal(reload().pressed, undefined, 'the saved style change drops the mark');
    assert.equal(d.pressedWith('a', styled), null, 'after the save and a reload');
    d.saveVideoDraft('a', form); assert.equal(d.pressedWith('a', form), null, 'changed back it is not matched again (as before)');
    saveOld(); assert.equal(d.pressedWith('a', templated), null, 'a template change alone is a new form');
    d.saveVideoDraft('a', { ...styled, pressed: ID(4) }, { markPressed: true });
    assert.equal(reload().format, d.DRAFT_FORMAT, 'a new press is saved as format 2');
    assert.equal(d.pressedWith('a', styled), ID(4), 'the new press matches its own style');
    assert.equal(d.pressedWith('a', { ...styled, lookId: 'film' }), null, 'and no other style, after the reload');
    assert.equal(d.pressedWith('a', { ...styled, templateId: 'night-drive' }), null, 'nor another template');
  } finally { delete globalThis.window; }
});

test('a bought press keeps its key until its outcome is saved, so a reload still finds the video', async () => {
  const box = memory(); let full = false;
  const storage = { get length() { return box.length; }, key: box.key, getItem: box.getItem, removeItem: box.removeItem, setItem: (k, v) => { if (full && k.includes('outcome')) throw new Error('quota'); box.setItem(k, v); } };
  const q = { quote_id: ID(7) }; const s = store(storage, 'full');
  const g = gate(() => { full = true; return accepted; });
  assert.equal((await pressVideo({ quote: q, store: s, gateway: g })).kind, 'accepted');
  const key = g.calls[0].body.idempotency_key;
  assert.deepEqual(s.all(), [], 'this page knows it was bought');
  assert.equal(store(storage, 'full').bought(ID(7)), ID(3));
  assert.deepEqual(await pressVideo({ quote: q, store: s, gateway: gate() }), { kind: 'accepted', requestId: ID(3), quoteId: ID(7) });
  // Another page: its own copy of the module.
  const other = await import('../app/veyrnox/_lib/music/video/press.mjs?another-page');
  const s2 = other.createPressStore(storage, 'full', () => 1_000_000);
  assert.equal(s2.get(ID(7)).key, key); assert.equal(s2.bought(ID(7)), null);
  full = false;
  const found = await other.resolvePress({ press: s2.get(ID(7)), store: s2, gateway: gate({ videos: [{ id: ID(3), idempotency_key: key, created_at: '2026-11-30T00:00:00Z' }], next_before: null }) });
  assert.equal(found.kind, 'accepted'); assert.equal(s2.bought(ID(7)), ID(3)); assert.deepEqual(s2.all(), []);
});
test('a refresh reads every older video that is still live, and keeps the rows it cannot read', async () => {
  const join = { state: 'queued', refunded: false };
  const live = (n) => ({ id: ID(n), status: 'debited', shots: [], join });
  const reads = [];
  const rows = await refreshOlder([live(1), live(2), { ...live(3), status: 'stored', join: { state: 'succeeded', refunded: false } }, live(4)], [live(1)],
    async (id) => { reads.push(id); if (id === ID(4)) throw new Error('offline'); return { status: 'stored' }; });
  assert.deepEqual(reads, [ID(2), ID(4)]);
  assert.deepEqual(rows.map((r) => [r.id, r.status]), [[ID(2), 'stored'], [ID(3), 'stored'], [ID(4), 'debited']]);
});
test('nothing asks for a price or speaks of charges while a press is unresolved; the end and a lone shot are told rightly', () => {
  const read = (name) => readFileSync(new URL(`../app/veyrnox/_components/music/video/${name}`, import.meta.url), 'utf8');
  const receipt = read('VideoReceipt.jsx');
  assert.equal(receipt.match(/onClick=\{onQuote\}/g).length, 5); assert.equal(receipt.match(/disabled=\{(!canQuote \|\| )?noQuote\}/g).length, 5);
  assert.match(receipt, /const noQuote = quoting \|\| held \|\| press\.busy/);
  assert.match(receipt, /held && quoteError && !saysNothingOfPress\(quoteError\) \? null/);
  for (const file of ['VideoNew.jsx', 'VideoRedo.jsx']) { assert.match(read(file), /if \(press\.held(?: \|\| [^)]*)?\) return;/); assert.match(read(file), /=== body && !press\.held \?/); }
  assert.match(read('VideoDetail.jsx'), /<div aria-live="polite">\s*<h2 id="video-state"/);
  assert.match(read('VideoLibraryFacts.jsx'), /const done = part === 'join' && state === 'succeeded'/);
  assert.match(readFileSync(new URL('../app/veyrnox/_components/LibraryJobCard.js', import.meta.url), 'utf8'), /part=\{row\.music_video\.part\}/);
  assert.doesNotMatch(read('VideosHome.jsx'), /slice\(0, PAGE\)/);
});

test('the Video tab of Library has every music video, whatever state its join or shot is in', () => {
  const group = (part, state) => ({ job_id: `${part}-${state}`, state, model_id: part === 'join' ? 'editor-server-render' : 'no-such-model', music_video: { id: ID(9), part, ordinal: part === 'join' ? null : 1 } });
  for (const part of ['join', 'shot']) for (const state of ['queued', 'running', 'succeeded', 'failed']) {
    assert.equal(kindOfRow(group(part, state), []), 'video', `${part} ${state}`);
    assert.equal(filterRows([group(part, state)], { kind: 'video' }, []).length, 1);
    assert.equal(filterRows([group(part, state)], { kind: 'audio' }, []).length, 0);
  }
  assert.equal(kindOfRow({ model_id: 'editor-server-render' }, []), null, 'another saved export is not touched');
});
test('each slider is named by its own words: nothing labelable stands before it in its label', () => {
  const step = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoSongStep.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(step, /<output/);
  for (const name of ['start', 'length']) { assert.ok(step.includes(`<span id={\`\${id}-${name}\`}>`)); assert.ok(step.includes(`data-testid="video-${name}" aria-labelledby={\`\${id}-${name}\`}`)); }
});

test('a video whose shots are being made is running, not queued, for the chip and for the filter; a lone shot keeps its own state', () => {
  const row = (part, ordinal, state) => ({ job_id: `${part}${ordinal}`, state, music_video: { id: ID(9), part, ordinal, song_title: 'Salt' } });
  const rows = [row('join', null, 'queued'), row('shot', 1, 'running')], [card] = collapseMusicVideos(rows);
  assert.equal(card.state, 'running'); assert.equal(rows[0].state, 'queued', 'the row that is polled is untouched');
  assert.equal(filterRows([card], { state: 'running' }, []).length, 1); assert.equal(filterRows([card], { state: 'queued' }, []).length, 0);
  assert.equal(collapseMusicVideos([row('shot', 1, 'queued')])[0].state, 'queued');
  for (const state of ['succeeded', 'failed', 'running']) assert.equal(collapseMusicVideos([row('join', null, state)])[0].state, state);
});
test('the song names the video on the card, in the list and on its page, when it is known', () => {
  const read = (path) => readFileSync(new URL(`../app/veyrnox/_components/${path}`, import.meta.url), 'utf8');
  assert.match(read('LibraryJobCard.js'), /\? row\.music_video\.song_title \|\| t\('app\.music\.video\.title'\)/);
  assert.match(read('LibraryJobCard.js'), /<span dir="auto">\{title\}<\/span>/);
  assert.match(read('music/video/VideosHome.jsx'), /video\.song_title \|\| date\(video\.created_at\)/);
  assert.match(read('music/video/VideoDetail.jsx'), /video\.song_title \? <p dir="auto"/);
});
test('a screen handed on by a client file is known only to the page that takes it, not to every page under that layout', async () => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises');
  const { buildVeyKnowledgeArtifact } = await import('../scripts/lib/vey-knowledge-source.mjs');
  const root = await mkdtemp('/tmp/vey-handed-on-');
  try {
    for (const dir of ['app/a', 'app/b']) await mkdir(`${root}/${dir}`, { recursive: true });
    const put = (name, text) => writeFile(`${root}/app/${name}`, text);
    await put('Screen.js', "'use client';\nexport function Screen() { return <h1>Only the video screen says this</h1>; }\n");
    await put('Shell.js', "'use client';\nexport { Screen } from './Screen';\nexport function Shell({ children }) { return <div><h1>The shell says this</h1>{children}</div>; }\n");
    await put('layout.js', "import { Shell } from './Shell';\nexport default function L({ children }) { return <Shell>{children}</Shell>; }\n");
    await put('a/page.js', "import { Screen } from '../Shell';\nexport default function P() { return <Screen />; }\n");
    await put('b/page.js', "export default function P() { return <h1>Plain page</h1>; }\n");
    const { routes } = await buildVeyKnowledgeArtifact(root);
    const text = (route) => JSON.stringify(routes.find((r) => r.route === route));
    assert.match(text('/a'), /Only the video screen says this/); assert.doesNotMatch(text('/b'), /Only the video screen/);
    for (const route of ['/a', '/b']) assert.match(text(route), /The shell says this/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('progress is a percent of steps: a shot being made counts half, the join is the last step, a stored video is whole', () => {
  const pct = (v) => progressPercent(describeVideo(v));
  assert.equal(pct(video({ shots: [shot(1, 'queued'), shot(2, 'queued')] })), 0);
  assert.equal(pct(video({ shots: [shot(1, 'running'), shot(2, 'running')] })), 33);
  assert.equal(pct(video({ shots: [shot(1), shot(2, 'running')] })), 50);
  assert.equal(pct(video({ shots: [shot(1), shot(2)] })), 67);
  assert.equal(pct(video({ status: 'joining', shots: [shot(1), shot(2)] })), 83);
  assert.equal(pct(video({ status: 'stored', shots: [shot(1), shot(2)], join: { job_id: ID(8), state: 'succeeded', refunded: false } })), 100);
});

test('redo this shot picks only that shot, and only when the video can be redone', async () => {
  const { redoOneShot } = await import('../app/veyrnox/_lib/music/video/view.mjs');
  const shots = [1, 2, 3].map((ordinal) => ({ ordinal, state: 'succeeded' }));
  assert.deepEqual(redoOneShot({ can_redo: true, shots }, 2), [2]);
  assert.equal(redoOneShot({ can_redo: true, shots }, 4), null);
  assert.equal(redoOneShot({ can_redo: false, shots }, 2), null);
  assert.equal(redoOneShot({ shots }, 2), null);
});

test('all mobile sheets pin the prompt, refused styles are marked and the receipt explains enlargement', () => {
  const source = name => readFileSync(new URL('../app/veyrnox/_components/' + name + '.jsx', import.meta.url), 'utf8');
  const page = source('music/video/VideoNew');
  assert.equal(page.match(/<ControlPopover pinnedPrompt=\{look\}/g)?.length, 6);
  assert.match(source('create/ControlPopover'), /small && pinnedPrompt[\s\S]*role="group" aria-label=\{promptLabel\}[\s\S]*max-h-\[3lh\] shrink-0 overflow-y-auto[\s\S]*min-h-\[0px\] overflow-y-auto[\s\S]*\{children\}/);
  assert.match(page, /music-video-settings.*enlarged \? .*quality.enlarged/);
  assert.match(source('music/video/VideoMoreControls'), /id="video-style".*\n.*problem.refusedLook/);
});

test('each focused video mode requests full reveal with or without a Look, in either writing direction', () => {
  const { VideoMoreControls } = loadMusic('app/veyrnox/_components/music/video/VideoMoreControls.jsx', {
    '../../../_lib/music/video/storyboard.mjs': { MUSIC_VIDEO_MODES, LOOKS, MUSIC_VIDEO_IDEAS },
    '../../../_lib/music/video/templates.mjs': { MUSIC_VIDEO_TEMPLATES: [] },
    './VideoParts': { useVideoText: () => ({ t }) },
  });
  for (const look of ['', 'Rain']) {
    const panel = VideoMoreControls({ form: { look, mvMode: 'story' }, touched: {} });
    const rail = panel.props.children.find(child => child?.props?.['data-testid'] === 'music-video-mode-rail');
    assert.equal(rail.props.children.length, MUSIC_VIDEO_MODES.length);
    for (const button of rail.props.children) {
      const calls = [];
      button.props.onFocus({ currentTarget: { scrollIntoView: options => calls.push(options) } });
      assert.deepEqual(calls, [{ block: 'nearest', inline: 'nearest' }]);
    }
  }
});

test('a Music video card names its buttons by the song it shows, not by the hidden lip-sync model (UAT 22 Dec I-12)', async () => {
  const card = readFileSync(new URL('../app/veyrnox/_components/LibraryJobCard.js', import.meta.url), 'utf8');
  // The title the buttons use is the one the card shows, and the part label stands where a model name would.
  assert.match(card, /const title = row\.music_video\s*\? row\.music_video\.song_title \|\| t\('app\.music\.video\.title'\)/);
  assert.match(card, /model: videoPart \|\| modelName \|\| row\.model_id/);
  assert.equal((card.match(/<LibraryCardMenu name=\{title\}>/g) || []).length, 2);
  const { addToEditName } = await import('../app/veyrnox/_lib/libraryCardName.mjs');
  const name = addToEditName('Add to edit', { title: 'QA Harbour Lights 22Dec', model: 'Music video', jobId: 'abcdef1234' });
  assert.equal(name, 'Add to edit: QA Harbour Lights 22Dec · Music video · abcdef12');
  assert.doesNotMatch(name, /LatentSync/);
});
