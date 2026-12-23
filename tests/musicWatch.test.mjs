import test from 'node:test';
import assert from 'node:assert/strict';
import { dropMusicWatch, musicResultId, musicWatchPath, musicWatchResults, noteMusicRequest, readMusicWatch } from '../lib/musicWatch.mjs';
import { WATCH_MAX_AGE_MS } from '../app/veyrnox/_lib/generationClaim.mjs';

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const store = () => { const map = new Map(); return { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) }; };
const helpers = { resultId: (g, c) => c.job_id || c.id, resultTarget: (g, c) => (c.song_id || g.song_id ? `/app/music/songs/${c.song_id || g.song_id}` : null) };
const NOW = 1_800_000_000_000;

test('every paid music request is watched, from whichever page sent it', () => {
  const cases = [
    ['/music/generations', { generation_id: id(1) }, `/music/generations/${id(1)}`],
    [`/music/songs/${id(9)}/covers`, { generation_id: id(2) }, `/music/generations/${id(2)}`],
    [`/music/songs/${id(9)}/extends`, { generation_id: id(3) }, `/music/generations/${id(3)}`],
    [`/music/songs/${id(9)}/sections`, { generation_id: id(4) }, `/music/generations/${id(4)}`],
    [`/music/songs/${id(9)}/replacements`, { generation_id: id(5) }, `/music/generations/${id(5)}`],
    [`/music/songs/${id(9)}?phase=confirm`, { generation_id: id(6) }, `/music/generations/${id(6)}`],
    [`/music/songs/${id(9)}/stems`, { request_id: id(7) }, `/music/stem-requests/${id(7)}`],
    [`/music/songs/${id(9)}/target-stems`, { request_id: id(8) }, `/music/target-stem-requests/${id(8)}`],
    [`/music/songs/${id(9)}/track-adds`, { request_id: id(10) }, `/music/track-add-requests/${id(10)}`],
    ['/music/videos/submit', { request_id: id(11) }, `/music/videos/${id(11)}`],
  ];
  for (const [path, body, expected] of cases) {
    const storage = store();
    noteMusicRequest(storage, 'a', 'POST', path, body, NOW);
    assert.deepEqual(readMusicWatch(storage, 'a', NOW).map(musicWatchPath), [expected], path);
  }
});
test('quotes, reads and other routes are not watched', () => {
  const storage = store();
  noteMusicRequest(storage, 'a', 'GET', '/music/generations', { generation_id: id(1) }, NOW);
  noteMusicRequest(storage, 'a', 'POST', '/music/generation-quotes', { quote_id: id(1) }, NOW);
  noteMusicRequest(storage, 'a', 'POST', '/generations', { job_id: id(1) }, NOW);
  noteMusicRequest(storage, undefined, 'POST', '/music/generations', { generation_id: id(1) }, NOW);
  assert.deepEqual(readMusicWatch(storage, 'a', NOW), []);
});
test('a replayed answer is watched, because the first one may have been lost, and keeps its first time', () => {
  const storage = store();
  noteMusicRequest(storage, 'a', 'POST', '/music/generations', { generation_id: id(1), idempotent: true }, NOW);
  noteMusicRequest(storage, 'a', 'POST', '/music/generations', { generation_id: id(1), idempotent: true }, NOW + 5000);
  assert.deepEqual(readMusicWatch(storage, 'a', NOW + 6000).map(r => r.at), [NOW]);
});
test('a watch belongs to one account, ends after an hour and can be dropped', () => {
  const storage = store();
  noteMusicRequest(storage, 'a', 'POST', '/music/generations', { generation_id: id(1) }, NOW);
  assert.equal(readMusicWatch(storage, 'b', NOW).length, 0);
  assert.equal(readMusicWatch(storage, 'a', NOW + 60 * 60 * 1000).length, 0);
  assert.equal(readMusicWatch(storage, 'a', NOW + 1000).length, 1);
  const live = store();
  noteMusicRequest(live, 'a', 'POST', '/music/generations', { generation_id: id(1) });
  dropMusicWatch(live, 'a', id(1));
  assert.deepEqual(readMusicWatch(live, 'a'), []);
});
test('a song announces its finished takes, a failure announces nothing, a running one waits', () => {
  const row = { kind: 'generation', id: id(1), at: NOW };
  const answer = (state, a, b) => ({ id: id(1), state, title: 'Tide', candidates: [{ ordinal: 1, state: a, job_id: id(2), song_id: id(3) }, { ordinal: 2, state: b, job_id: id(4), song_id: null }] });
  assert.equal(musicWatchResults(row, answer('running', 'ready', 'running'), helpers), null);
  assert.deepEqual(musicWatchResults(row, answer('partial', 'ready', 'refunded'), helpers), [{ id: id(2), name: 'Tide', target: `/app/music/songs/${id(3)}` }]);
  assert.deepEqual(musicWatchResults(row, answer('refunded', 'refunded', 'refunded'), helpers), []);
});
test('stems and music videos announce one result each', () => {
  assert.deepEqual(musicWatchResults({ kind: 'stems' }, { id: id(1), state: 'ready', job_id: id(2), song_id: id(3) }, helpers), [{ id: id(2), name: undefined, target: `/app/music/songs/${id(3)}` }]);
  const video = status => ({ id: id(5), status, song_title: 'Tide', join: { job_id: id(6) } });
  assert.equal(musicWatchResults({ kind: 'video' }, video('joining'), helpers), null);
  assert.deepEqual(musicWatchResults({ kind: 'video' }, video('stored'), helpers), [{ id: id(6), name: 'Tide', target: `/app/music/videos/${id(5)}` }]);
  assert.deepEqual(musicWatchResults({ kind: 'video' }, video('failed'), helpers), []);
});
test('storage that cannot be read or written never throws', () => {
  const broken = { getItem() { throw new Error('off'); }, setItem() { throw new Error('off'); } };
  noteMusicRequest(broken, 'a', 'POST', '/music/generations', { generation_id: id(1) }, NOW);
  assert.deepEqual(readMusicWatch(broken, 'a', NOW), []);
});
test('two takes without job ids are two results, whichever page reads them', () => {
  const answer = { id: id(1), state: 'succeeded', candidates: [{ ordinal: 1, state: 'ready' }, { ordinal: 2, state: 'ready' }] };
  const ids = musicWatchResults({ kind: 'generation', id: id(1) }, answer, { ...helpers, resultId: musicResultId }).map(r => r.id);
  assert.deepEqual(ids, [`music:${id(1)}:1`, `music:${id(1)}:2`]);
});
test('a request is watched for exactly as long as its result can still be claimed', () => {
  const storage = store();
  noteMusicRequest(storage, 'a', 'POST', '/music/generations', { generation_id: id(1) }, NOW);
  assert.equal(readMusicWatch(storage, 'a', NOW + WATCH_MAX_AGE_MS - 1).length, 1);
  assert.equal(readMusicWatch(storage, 'a', NOW + WATCH_MAX_AGE_MS).length, 0);
});
