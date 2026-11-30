import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { buildStoryboard, LOOKS, lyricLines, partBounds, pickLines, refitStoryboard, shotCount, textProblem } from '../app/veyrnox/_lib/music/video/storyboard.mjs';
import { createPressStore, findPress, onPressChange, pressVideo, resolvePress } from '../app/veyrnox/_lib/music/video/press.mjs';
import { filterRows } from '../app/veyrnox/_lib/libraryFilter.js';
import { errorKey, needsNewQuote, saysNothingOfPress } from '../app/veyrnox/_lib/music/video/errors.mjs';
import { describeVideo, pollDelay } from '../app/veyrnox/_lib/music/video/view.mjs';
import { collapseMusicVideos } from '../app/veyrnox/_lib/musicVideoGroup.mjs';
import { parseMusicVideoQuote, parseMusicVideoRedo } from '../lib/musicVideoInput.js';
import { translator } from '../lib/i18n/translate.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const ID = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const t = translator('en', { ...(await appMessagesFor('en')), ...(await import('../lib/i18n/messages/app/en.mjs')).default });
const song = { durationMs: 60000, startMs: 0, lengthSeconds: 15 };

test('one shot per started eight seconds', () => {
  assert.deepEqual([5, 8, 9, 15, 16, 17, 24, 25, 30].map(shotCount), [1, 1, 2, 2, 2, 3, 3, 4, 4]);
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
      assert.equal(parseMusicVideoQuote({ version_id: ID(1), start_ms: 0, length_seconds: lengthSeconds, aspect: '9:16', look: text, shots }).ok, true, `${code} ${look} ${lengthSeconds}`);
      assert.ok(shots.every((shot) => !shot.includes(text)), 'the server adds the look, so the storyboard must not');
      assert.equal(new Set(shots).size, shots.length, 'shots differ');
    }
    assert.equal(parseMusicVideoQuote({ version_id: ID(1), start_ms: 0, length_seconds: 8, aspect: '9:16', look: 'own', shots: buildStoryboard(tr, { lyrics: null, part: { ...song, lengthSeconds: 8 } }) }).ok, true);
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

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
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
test('a saved press survives a reload, belongs to its account and works without storage', async () => {
  const disk = memory(), one = store(disk); await pressVideo({ quote, store: one, gateway: gate(fail(undefined, 'network_error')) });
  assert.equal(store(disk).all()[0].key, one.all()[0].key); assert.deepEqual(store(disk, 'b').all(), []);
  const broken = { getItem() { throw new Error(); }, setItem() { throw new Error(); }, removeItem() { throw new Error(); } };
  const s = store(broken, 'broken'), g = gate(fail(undefined, 'network_error'), accepted);
  await pressVideo({ quote, store: s, gateway: g }); await pressVideo({ quote, store: s, gateway: g });
  assert.equal(g.calls[0].body.idempotency_key, g.calls[1].body.idempotency_key);
  disk.setItem('veyrnox_music_video_press_v1:c', '{"bad":1}'); assert.deepEqual(store(disk, 'c').all(), []);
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
  const codes = ['not_found', 'song_not_eligible', 'song_unreadable', 'song_too_large', 'song_read_unavailable', 'invalid_request', 'range_outside_song', 'insufficient_balance', 'account_frozen', 'account_on_hold', 'ai_disabled', 'generation_limit_too_low', 'not_settled', 'source_still_running', 'redo_required', 'not_reusable', 'not_cancellable', 'quote_used', 'quote_expired', 'price_changed', 'too_many_open', 'render_limit', 'look_required', 'prompt_required', 'text_refused', 'screening_unavailable', 'rate_limited', 'limit_reached', 'music_video_paused', 'feature_paused', 'music_video_unavailable', 'provider_admission_paused', 'provider_spend_limit', 'service_unavailable', 'network_error', 'temporarily_unavailable', 'no_token', 'unauthenticated', 'account_changed', 'mfa_required', 'user_not_provisioned', 'idempotency_conflict'];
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
  assert.deepEqual(publicMusicVideoGroup({ id: ID(1), part: 'shot', ordinal: 2, prompt: 'private' }), { music_video: { id: ID(1), part: 'shot', ordinal: 2 } });
  assert.deepEqual(publicMusicVideoGroup({ id: ID(1), part: 'join', ordinal: null }), { music_video: { id: ID(1), part: 'join', ordinal: null } });
  for (const bad of [null, undefined, {}, { id: 'x', part: 'join' }, { id: ID(1), part: 'other' }, { id: ID(1), part: 'shot' }]) assert.deepEqual(publicMusicVideoGroup(bad), {});
});
test('the flag hides the list, the form, the tab and the song action; paid work stays reachable', () => {
  const read = (path) => readFileSync(new URL(`../app/veyrnox/${path}`, import.meta.url), 'utf8');
  for (const page of ['app/music/videos/page.js', 'app/music/videos/new/page.js']) assert.match(read(page), /if \(!appRuntimeFlag\('musicVideo'\)\) notFound\(\);/, page);
  assert.doesNotMatch(read('app/music/videos/[id]/page.js'), /if \(!appRuntimeFlag/);
  assert.match(read('app/music/videos/[id]/page.js'), /enabled=\{appRuntimeFlag\('musicVideo'\)\}/);
  assert.match(read('_components/music/video/VideoDetail.jsx'), /enabled && video\.can_redo/);
  assert.match(read('app/music/layout.js'), /videosMode = serverMode && appRuntimeFlag\('musicVideo'\)/);
  assert.match(read('_components/music/MusicPreviewShell.jsx'), /if \(link\.videos\) return videosMode;/);
  assert.match(read('app/music/songs/[id]/page.js'), /musicVideo=\{appRuntimeFlag\('musicVideo'\)\}/);
});
test('every key the screens build from a state exists in every language', async () => {
  const keys = [...['queued', 'running', 'succeeded', 'reused', 'failed', 'refunded', 'cancelled', 'refundPending'].map((s) => `shotState.${s}`),
    ...['shots', 'waiting', 'joining', 'stored', 'failed', 'cancelled'].map((s) => `phase.${s}`), ...['blank', 'long', 'characters'].map((s) => `problem.${s}`),
    ...LOOKS.flatMap((id) => ['name', 'text'].map((part) => `look.${id}.${part}`))].map((key) => `app.music.video.${key}`);
  const used = new Set();
  for (const file of readdirSync(new URL('../app/veyrnox/_components/music/video/', import.meta.url))) {
    for (const [, key] of readFileSync(new URL(`../app/veyrnox/_components/music/video/${file}`, import.meta.url), 'utf8').matchAll(/'(app\.music\.video\.[a-zA-Z.]+)'/g)) used.add(key);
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
  const late = gate({ videos: [{ id: ID(3), idempotency_key: stale.key }], next_before: null });
  assert.deepEqual(await pressVideo({ saved: stale, store: tab, gateway: late }), { kind: 'accepted', requestId: ID(3), quoteId: ID(2) });
  assert.deepEqual(late.calls.map((c) => c.path), ['/music/videos?limit=20'], 'nothing was submitted');
  const gone = gate({ videos: [], next_before: null });
  assert.deepEqual(await pressVideo({ saved: stale, store: tab, gateway: gone }), { kind: 'gone' }); assert.equal(gone.calls.length, 1);
});
test('a press on its way is not called lost, in this tab or just saved by another', async () => {
  let now = 1_000_000, release; const disk = memory(), make = () => createPressStore(disk, 'way', () => now), s = make();
  let changes = 0; const stop = onPressChange(() => { changes += 1; });
  const done = pressVideo({ quote: { quote_id: ID(6) }, store: s, gateway: () => new Promise((r) => { release = r; }) });
  await new Promise((r) => setTimeout(r));
  const [press] = make().all(); assert.equal(make().isSending(press), true);
  now += 300_000; assert.equal(s.isSending(press), true, 'this tab is still sending it');
  release(accepted); await done; assert.deepEqual(s.all(), []); assert.ok(changes >= 3); stop();
  assert.equal(s.isSending({ ...press, quoteId: ID(5) }), false, 'an old save of a closed page');
  assert.equal(s.isSending({ ...press, quoteId: ID(5), at: now - 1000 }), true);
  assert.equal(s.isSending({ ...press, quoteId: ID(5), at: now - 1000, state: 'unknown' }), false);
});
test('a bought press does not come back when storage stops taking writes', async () => {
  let locked = false; const m = new Map(), disk = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { if (locked) throw new Error('full'); m.set(k, v); } };
  const s = store(disk, 'full'); await pressVideo({ quote, store: s, gateway: async () => { locked = true; return accepted; } });
  assert.deepEqual(s.all(), []);
});
test('a long list does not leave a press unknown: older requests cannot be it', async () => {
  const at = Date.parse('2026-11-30T12:00:00Z'), press = { ...store().start(ID(2)), at };
  let n = 0; const g = async () => { n += 1; return { videos: [{ id: ID(1), idempotency_key: `k${n}`, created_at: new Date(at - n * 10 * 3600_000).toISOString() }], next_before: `c${n}` }; };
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
