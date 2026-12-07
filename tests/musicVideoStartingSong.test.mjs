import assert from 'node:assert/strict';
import test from 'node:test';
import { startingSong } from '../app/veyrnox/_lib/music/video/startingSong.mjs';
import { readVideoDraft, saveVideoDraft, pressedWith } from '../app/veyrnox/_components/music/video/VideoDraft.js';
const song = (title, created_at) => ({ id: title, title, version_id: title, audio_url: '/api/v1/jobs/example/asset', created_at });
const old = song('Paper Lanterns', '2026-12-06T10:00:00.000Z');
const newest = song('Neon Rain', '2026-12-07T10:00:00.000Z');
const draft = { song: { versionId: old.version_id, title: old.title, audioUrl: old.audio_url }, part: { startMs: 0, lengthSeconds: 15, aspect: '9:16' }, board: { shots: ['one'], edited: [false] }, look: '' };
test('newest creation beats legacy draft and updated list order', () => {
  assert.deepEqual(startingSong({ songs: [old, newest], draft }), { song: newest, resumeDraft: false });
});
test('a draft saved at or after newest creation resumes', () => {
  assert.deepEqual(startingSong({ songs: [newest], draft: { ...draft, savedAt: newest.created_at } }), { song: draft.song, resumeDraft: true });
});
test('no ready songs resumes the draft; absent draft leaves the picker', () => {
  assert.deepEqual(startingSong({ songs: [{ ...newest, audio_url: null }, { ...newest, version_id: null }], draft }), { song: draft.song, resumeDraft: true });
  assert.equal(startingSong({ songs: [], draft: null }), null);
});
test('ties and missing dates preserve list order', () => {
  for (const date of [newest.created_at, undefined]) {
    const first = { ...old, created_at: date }, second = { ...newest, created_at: date };
    assert.equal(startingSong({ songs: [first, second] }).song, first);
  }
});
test('draft timestamps round trip and do not change press identity', t => {
  const before = globalThis.window, store = new Map();
  globalThis.window = { localStorage: { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) } };
  t.after(() => { globalThis.window = before; });
  saveVideoDraft('owner', { ...draft, pressed: 'quote' });
  const saved = readVideoDraft('owner');
  assert.equal(new Date(saved.savedAt).toISOString(), saved.savedAt);
  assert.equal(pressedWith('owner', { ...saved, savedAt: '2020-01-01T00:00:00.000Z' }), 'quote');
  saveVideoDraft('owner', { ...saved, savedAt: '2020-01-01T00:00:00.000Z', pressed: 'next' });
  assert.notEqual(readVideoDraft('owner').savedAt, '2020-01-01T00:00:00.000Z');
});

test('a dated draft resumes against an undated newest song', () => {
  for (const created_at of [undefined, 'invalid']) assert.equal(startingSong({ songs: [{ ...newest, created_at }], draft: { ...draft, savedAt: old.created_at } }).resumeDraft, true);
});
test('saving an identical form keeps its original timestamp so a later song wins', t => {
  const before = globalThis.window, store = new Map();
  globalThis.window = { localStorage: { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) } };
  t.after(() => { globalThis.window = before; });
  store.set('veyrnox_music_video_draft_v1:owner', JSON.stringify({ ...draft, savedAt: old.created_at }));
  saveVideoDraft('owner', readVideoDraft('owner'));
  assert.equal(readVideoDraft('owner').savedAt, old.created_at);
  assert.equal(startingSong({ songs: [newest], draft: readVideoDraft('owner') }).song, newest);
});

test('an explicit press refreshes savedAt even for the same form', t => {
  const before = globalThis.window, store = new Map();
  globalThis.window = { localStorage: { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) } };
  t.after(() => { globalThis.window = before; });
  store.set('veyrnox_music_video_draft_v1:owner', JSON.stringify({ ...draft, pressed: 'quote', savedAt: old.created_at }));
  saveVideoDraft('owner', readVideoDraft('owner'));
  assert.equal(readVideoDraft('owner').savedAt, old.created_at);
  saveVideoDraft('owner', { ...draft, pressed: 'quote' }, { markPressed: true });
  assert.notEqual(readVideoDraft('owner').savedAt, old.created_at);
});
