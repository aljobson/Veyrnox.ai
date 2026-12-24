import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import React from 'react';
import ts from 'typescript';
import * as starting from '../app/veyrnox/_lib/music/video/startingSong.mjs';
import * as storyboard from '../app/veyrnox/_lib/music/video/storyboard.mjs';
import { recentSongs } from '../app/veyrnox/_lib/music/recentSongs.mjs';
import * as videoModel from '../app/veyrnox/_lib/music/video/model.mjs';
import * as cutsCaptions from '../app/veyrnox/_lib/music/video/cutsCaptions.mjs';
const require = createRequire(import.meta.url);
const old = { id: 'old', version_id: 'old-version', title: 'Paper Lanterns', audio_url: '/api/v1/jobs/old/asset', created_at: '2026-12-06T00:00:00.000Z' };
const newest = { ...old, id: 'new', version_id: 'new-version', title: 'Neon Rain', created_at: '2026-12-07T00:00:00.000Z' };

async function mount(t, { initialSong, draft = { song: { versionId: old.version_id, title: old.title, audioUrl: old.audio_url } }, refusal, listError, songs = [old, newest], models = false, words = null, ideas = new Map() } = {}) {
  const values = [], dependencies = [], effects = [];
  let index = 0;
  const react = { ...React, useCallback: fn => fn, useRef: initial => { const i = index++; return values[i] ??= { current: initial }; },
    useState(initial) { const i = index++; if (!(i in values)) values[i] = typeof initial === 'function' ? initial() : initial; return [values[i], v => { values[i] = typeof v === 'function' ? v(values[i]) : v; }]; },
    useEffect(fn, deps) { const i = index++; if (!dependencies[i] || deps.some((d, j) => d !== dependencies[i][j])) { dependencies[i] = deps; effects.push(fn); } },
  };
  const calls = [], saves = [];
  const fetch = async path => {
    calls.push(path);
    if (path === '/music/songs?limit=50') { if (listError) throw listError; return { songs }; }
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
    '../../../_lib/music/video/model.mjs': videoModel, '../../../_lib/music/video/cutsCaptions.mjs': cutsCaptions,
    './VideoParts': { useVideoText: () => ({ t: key => key }) }, './useVideoPress': { videoPressStore: () => ({ bought: () => false }) },
    '../../../_lib/landingDraft': { MUSIC_VIDEO_DRAFT: 'music-video', takeLandingDraft: () => words },
    './VideoDraft': { readVideoDraft: () => draft, saveVideoDraft(...args) { saves.push(args); }, clearVideoDraft() {},
      readVideoIdea: account => ideas.get(account) ?? null, saveVideoIdea: (account, value) => { if (value) ideas.set(account, value); else ideas.delete(account); } },
  };
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => mocks[id] ?? (id === 'react/jsx-runtime' ? require(id) : {}), loaded, loaded.exports);
  const before = globalThis.window;
  globalThis.window = { setTimeout, clearTimeout };
  t.after(() => { globalThis.window = before; });
  const render = () => { index = 0; const form = loaded.exports.useVideoForm({ account: 'person', initialSong, models }); effects.splice(0).forEach(fn => fn()); return form; };
  render(); effects.splice(0).forEach(fn => fn());
  await new Promise(resolve => setTimeout(resolve, 15));
  return { form: render(), calls, saves, render };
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

test('words from the home prompt box fill the prompt and are kept, over a new song and over a saved draft', async t => {
  const fresh = await mount(t, { words: 'neon rooftop dance' });
  assert.equal(fresh.form.look, 'neon rooftop dance');
  assert.equal(fresh.saves.at(-1)[1].look, 'neon rooftop dance');
  const resumed = await mount(t, { words: 'neon rooftop dance', draft: { song: { versionId: old.version_id, title: old.title }, look: 'older words', savedAt: newest.created_at } });
  assert.equal(resumed.form.song.title, 'Paper Lanterns');
  assert.equal(resumed.form.look, 'neon rooftop dance');
});

test('a home idea with no song yet waits for this account until a song holds it', async t => {
  const ideas = new Map();
  const first = await mount(t, { words: 'neon rooftop dance', songs: [], draft: null, ideas });
  assert.equal(first.form.song, null);
  assert.equal(ideas.get('person'), 'neon rooftop dance');
  first.form.setLook('neon rooftop dance at dawn'); first.render();
  assert.equal(ideas.get('person'), 'neon rooftop dance at dawn');
  const back = await mount(t, { draft: null, ideas });
  assert.equal(back.form.song.title, 'Neon Rain');
  assert.equal(back.form.look, 'neon rooftop dance at dawn');
  assert.equal(back.saves.at(-1)[1].look, 'neon rooftop dance at dawn');
  assert.equal(ideas.size, 0);
});

test('automatic preselection preserves the old draft until a person edits', async t => {
  const page = await mount(t);
  assert.equal(page.form.song.title, 'Neon Rain');
  assert.deepEqual(page.saves, []);
  page.form.setLook('My own direction'); page.render();
  assert.equal(page.saves.length, 1);
  assert.equal(page.saves[0][1].song.title, 'Neon Rain');
});
test('resuming without edits does not save or advance the timestamp', async t => {
  const page = await mount(t, { draft: { song: { versionId: old.version_id, title: old.title }, savedAt: newest.created_at } });
  assert.equal(page.form.song.title, 'Paper Lanterns');
  assert.deepEqual(page.saves, []);
});
test('failed list still resumes the saved draft', async t => {
  const page = await mount(t, { listError: { status: 503 } });
  assert.equal(page.form.song.title, 'Paper Lanterns');
  assert.equal(page.form.initialSongList.error.status, 503);
  assert.deepEqual(page.saves, []);
});
test('Change song discards the initial list so the picker can refresh', async t => {
  const page = await mount(t);
  page.form.changeSong();
  assert.equal(page.render().initialSongList, undefined);
});

test('a song that becomes ready after an untouched draft resume still wins on reload', async t => {
  const draft = { song: { versionId: old.version_id, title: old.title, audioUrl: old.audio_url }, savedAt: old.created_at };
  const first = await mount(t, { draft, songs: [old] });
  assert.equal(first.form.song.title, 'Paper Lanterns');
  assert.deepEqual(first.saves, []);
  const second = await mount(t, { draft });
  assert.equal(second.form.song.title, 'Neon Rain');
  assert.deepEqual(second.saves, []);
});

test('the picker consumes the initial list once and refreshes after clearing a search', async t => {
  const values = [], deps = [], effects = [], calls = [];
  let index = 0;
  const react = { ...React,
    useState(initial) { const i = index++; if (!(i in values)) values[i] = initial; return [values[i], value => { values[i] = typeof value === 'function' ? value(values[i]) : value; }]; },
    useRef(initial) { const i = index++; return values[i] ??= { current: initial }; },
    useCallback(fn, next) { const i = index++; if (!deps[i] || next.some((v, j) => v !== deps[i][j])) { deps[i] = next; values[i] = fn; } return values[i]; },
    useEffect(fn, next) { const i = index++; if (!deps[i] || next.some((v, j) => v !== deps[i][j])) { deps[i] = next; effects.push(fn); } },
  };
  const source = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoSongStep.jsx', import.meta.url), 'utf8').replace('function SongPicker(', 'export function SongPicker(');
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const mocks = { react, '../../../_lib/gateway': { gatewayFetch: async path => { calls.push(path); return { songs: [newest] }; } },
    '../../../_lib/music/recentSongs.mjs': { recentSongs }, './VideoParts': { useVideoText: () => ({ t: key => key }) } };
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => mocks[id] ?? (id === 'react/jsx-runtime' ? require(id) : {}), loaded, loaded.exports);
  const before = globalThis.window;
  globalThis.window = { setTimeout: fn => setTimeout(fn, 0), clearTimeout };
  t.after(() => { globalThis.window = before; });
  const initialSongList = { songs: [old], error: null };
  const render = () => { index = 0; const tree = loaded.exports.SongPicker({ onPick() {}, picking: null, initialSongList }); effects.splice(0).forEach(fn => fn()); return tree; };
  const input = tree => tree.props.children.find(child => child?.type === 'input');
  render(); assert.deepEqual(calls, []);
  input(render()).props.onChange({ target: { value: 'Neon' } }); render();
  await new Promise(resolve => setTimeout(resolve, 10));
  input(render()).props.onChange({ target: { value: '' } }); render();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(calls, ['/music/songs?limit=50&q=Neon', '/music/songs?limit=50']);
});

test('derived beat data does not overwrite a preselected draft until the person changes a beat choice', async t => {
  const page = await mount(t);
  page.form.setBeat({ cutsMs: [1000], captions: null, captionStyle: null }); page.render();
  assert.deepEqual(page.saves, []);
  page.form.edit(() => {})();
  page.form.setBeat({ cutsMs: [2000], captions: null, captionStyle: null }); page.render();
  assert.equal(page.saves.length, 1);
  assert.deepEqual(page.saves[0][1].cutsMs, [2000]);
});

const KLING = 'kling-2.6-pro-kie';
test('a model with another shot length refills the shots, keeps the edited one and chooses the cuts again', async t => {
  const page = await mount(t, { models: true });
  page.form.changePart({ lengthSeconds: 15 }); let form = page.render();
  assert.equal(form.board.shots.length, 2);
  form.editShot(0, 'My own first shot'); form = page.render();
  form.setBeat({ cutsMs: [7500], captions: null, captionStyle: null }); form = page.render();
  // Veo 3.1 Fast, the other 8-second model, is off sale (0724, UAT C-3), so the same-length case is not shown here.
  form.chooseModel(KLING); form = page.render();
  assert.equal(form.board.shots.length, 3);
  assert.equal(form.board.shots[0], 'My own first shot');
  assert.equal(form.beat.cutsMs, null);
  form.changePart({ lengthSeconds: 20 }); form = page.render();
  assert.equal(form.board.shots.length, 4, 'a later change of length still uses the chosen model');
});
test('with the switch off a saved model does not change the number of shots', async t => {
  const draft = { song: { versionId: old.version_id, title: old.title }, savedAt: newest.created_at, modelId: KLING, part: { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '720p' }, cutsMs: [7500], captions: null, captionStyle: null };
  const off = await mount(t, { draft });
  assert.deepEqual([off.form.board.shots.length, off.form.beat.cutsMs], [2, [7500]]);
  const on = await mount(t, { draft, models: true });
  assert.deepEqual([on.form.board.shots.length, on.form.beat.cutsMs], [3, null], 'cuts made for 8 second shots are not kept for 5 second ones');
});

test('music video direction accepts a removable owned visual reference', () => {
  const studio = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoNew.jsx', import.meta.url), 'utf8');
  const picker = readFileSync(new URL('../app/veyrnox/_components/PromptAssetPicker.jsx', import.meta.url), 'utf8');
  assert.match(studio, /PromptAssetPicker/);
  assert.match(studio, /Attach your visual/);
  assert.match(studio, /chooseVisualReference/);
  assert.match(studio, /removeVisualReference/);
  assert.match(picker, /app\.music\.promptAssets\.remove/);
});
