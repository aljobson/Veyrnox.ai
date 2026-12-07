import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import React from 'react';
import ts from 'typescript';
import * as starting from '../app/veyrnox/_lib/music/video/startingSong.mjs';
import * as storyboard from '../app/veyrnox/_lib/music/video/storyboard.mjs';
import { recentSongs } from '../app/veyrnox/_lib/music/recentSongs.mjs';
const require = createRequire(import.meta.url);
const old = { id: 'old', version_id: 'old-version', title: 'Paper Lanterns', audio_url: '/api/v1/jobs/old/asset', created_at: '2026-12-06T00:00:00.000Z' };
const newest = { ...old, id: 'new', version_id: 'new-version', title: 'Neon Rain', created_at: '2026-12-07T00:00:00.000Z' };

async function mount(t, { initialSong, draft = { song: { versionId: old.version_id, title: old.title, audioUrl: old.audio_url } }, refusal } = {}) {
  const values = [], dependencies = [], effects = [];
  let index = 0;
  const react = { ...React, useCallback: fn => fn, useRef: initial => { const i = index++; return values[i] ??= { current: initial }; },
    useState(initial) { const i = index++; if (!(i in values)) values[i] = typeof initial === 'function' ? initial() : initial; return [values[i], v => { values[i] = typeof v === 'function' ? v(values[i]) : v; }]; },
    useEffect(fn, deps) { const i = index++; if (!dependencies[i] || deps.some((d, j) => d !== dependencies[i][j])) { dependencies[i] = deps; effects.push(fn); } },
  };
  const calls = [];
  const fetch = async path => {
    calls.push(path);
    if (path === '/music/songs?limit=50') return { songs: [old, newest] };
    if (path.startsWith('/music/songs/')) return old;
    if (refusal) throw refusal;
    return { duration_ms: 20000, lyrics: null };
  };
  const source = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoNew.jsx', import.meta.url), 'utf8').replace('function useVideoForm(', 'export function useVideoForm(');
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const mocks = {
    react, '../../../_lib/gateway': { gatewayFetch: fetch }, '../../../_lib/music/video/startingSong.mjs': starting,
    '../../../_lib/music/recentSongs.mjs': { recentSongs }, '../../../_lib/music/video/storyboard.mjs': storyboard,
    '../../../_lib/music/video/templates.mjs': { templateById: () => null }, '../../../_lib/music/video/lyricTiming.mjs': { songJobId: () => 'job' },
    './VideoParts': { useVideoText: () => ({ t: key => key }) }, './useVideoPress': { videoPressStore: () => ({ bought: () => false }) },
    './VideoDraft': { readVideoDraft: () => draft, saveVideoDraft() {}, clearVideoDraft() {} },
  };
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => mocks[id] ?? (id === 'react/jsx-runtime' ? require(id) : {}), loaded, loaded.exports);
  const before = globalThis.window;
  globalThis.window = { setTimeout, clearTimeout };
  t.after(() => { globalThis.window = before; });
  const render = () => { index = 0; return loaded.exports.useVideoForm({ account: 'person', initialSong }); };
  render(); effects.splice(0).forEach(fn => fn());
  await new Promise(resolve => setTimeout(resolve, 15));
  return { form: render(), calls };
}

test('newest song wins over a legacy draft, with one reusable list request', async t => {
  const { form, calls } = await mount(t);
  assert.equal(form.song.title, 'Neon Rain');
  assert.deepEqual(calls, ['/music/songs?limit=50', '/music/videos/song?version_id=new-version']);
  assert.equal(form.initialSongList.songs.length, 2);
});
test('explicit song link still wins and does not fetch the initial list', async t => {
  const { form, calls } = await mount(t, { initialSong: 'old' });
  assert.equal(form.song.title, 'Paper Lanterns');
  assert.deepEqual(calls, ['/music/songs/old', '/music/videos/song?version_id=old-version']);
});
for (const refusal of [{ status: 404 }, { status: 422 }, { code: 'song_too_short' }, { code: 'song_not_eligible' }]) {
  test(`refused automatic choice leaves a usable picker without an error (${JSON.stringify(refusal)})`, async t => {
    const { form } = await mount(t, { refusal });
    assert.equal(form.song, null); assert.equal(form.songError, null); assert.equal(form.picking, null);
    assert.equal(form.initialSongList.songs.length, 2);
  });
}
