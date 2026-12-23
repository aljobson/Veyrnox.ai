import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const ID = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const FORM = { song: { versionId: ID(1), title: 't', audioUrl: 'u' }, part: { startMs: 0, lengthSeconds: 21, aspect: '9:16', resolution: '720p' }, lookId: null, look: 'l', mvMode: 'story', character: '', lyricGuide: true, board: { shots: ['a', 'b', 'c'], edited: [false, false, false] } };
const CAPTIONS = [{ text: 'hello there', start_ms: 1000, end_ms: 2500 }];

test('cuts, captions and caption style are part of the bought form; each alone makes it a new one', async () => {
  globalThis.window = { localStorage: memory(), sessionStorage: memory() };
  try {
    const d = await import('../app/veyrnox/_components/music/video/VideoDraft.js');
    const beat = { ...FORM, cutsMs: [7017, 14034], captions: CAPTIONS, captionStyle: 'bottom' };
    d.saveVideoDraft('a', { ...beat, pressed: ID(2) });
    assert.equal(d.pressedWith('a', beat), ID(2));
    assert.equal(d.pressedWith('a', { ...beat, cutsMs: [7000, 14034] }), null, 'cuts');
    assert.equal(d.pressedWith('a', { ...beat, captions: [{ ...CAPTIONS[0], text: 'hello' }] }), null, 'captions');
    assert.equal(d.pressedWith('a', { ...beat, captionStyle: 'top' }), null, 'caption style');
    assert.equal(d.pressedWith('a', FORM), null, 'none of the three');
    const restored = d.readVideoDraft('a');
    assert.deepEqual([restored.cutsMs, restored.captions, restored.captionStyle], [[7017, 14034], CAPTIONS, 'bottom']);
  } finally { delete globalThis.window; }
});

test('a draft saved before this release reads as no cuts and no captions, and keeps its bought mark', async () => {
  globalThis.window = { localStorage: memory(), sessionStorage: memory() };
  try {
    const d = await import('../app/veyrnox/_components/music/video/VideoDraft.js');
    window.localStorage.setItem('veyrnox_music_video_draft_v1:a', JSON.stringify({ ...FORM, pressed: ID(3) }));
    const old = d.readVideoDraft('a');
    assert.deepEqual([old.cutsMs, old.captions, old.captionStyle], [null, null, null]);
    assert.equal(d.pressedWith('a', { ...FORM, cutsMs: null, captions: null, captionStyle: null }), ID(3));
  } finally { delete globalThis.window; }
});

test('a second tab that changed only the captions does not see the first tab’s quote as bought', async () => {
  const shared = memory();
  globalThis.window = { localStorage: shared, sessionStorage: memory() };
  try {
    const d = await import('../app/veyrnox/_components/music/video/VideoDraft.js');
    d.saveVideoDraft('a', { ...FORM, captions: CAPTIONS, captionStyle: 'middle', pressed: ID(4) });
    // The second tab saves its edit to the same browser storage.
    d.saveVideoDraft('a', { ...FORM, captions: null, captionStyle: null });
    assert.equal(d.readVideoDraft('a').pressed, undefined);
    assert.equal(d.pressedWith('a', { ...FORM, captions: CAPTIONS, captionStyle: 'middle' }), null);
  } finally { delete globalThis.window; }
});

test('with musicVideoBeats off the quote body is exactly today’s; on, it carries only what was found', () => {
  const form = read('app/veyrnox/_components/music/video/VideoNew.jsx') + read('app/veyrnox/_components/music/video/VideoMoreControls.jsx');
  assert.match(form, /const beat = beats \? \(speech \? form\.beat : \{ \.\.\.form\.beat, captions: null, captionStyle: null \}\) : NO_BEATS;/,
    'with musicVideoCaptions off a restored draft sends no captions or caption_style (m3b-0 F7, AC8)');
  assert.match(form, /beat: beatBody\(beat\) \}\)/);
  assert.match(form, /shots: board\.shots,/);
  assert.match(form, /\.\.\.\(cutsMs \? \{ cuts_ms: cutsMs \} : \{\}\), \.\.\.\(captions \? \{ captions, caption_style: captionStyle \} : \{\}\)/);
  assert.match(form, /setPart\(next\); setBeat\(NO_BEATS\);/, 'a new part drops cuts and captions made for the old one');
  assert.match(form, /\{beats \? <VideoBeatPanel /);
  assert.match(read('app/veyrnox/app/music/[[...path]]/page.js'), /beats=\{appRuntimeFlag\('musicVideoBeats'\)\}/);
  assert.match(read('app/veyrnox/_components/music/video/MusicVideoLoader.jsx'), /<VideoNew initialSong=\{initialSong\} beats=\{beats\} speech=\{speech\} models=\{models\} ownAudio=\{ownAudio\} \/>/);
  // Captions have their own switch; timing is the server's paid speech analysis, so local inference is not needed.
  assert.match(read('app/veyrnox/app/music/[[...path]]/page.js'), /speech=\{appRuntimeFlag\('musicVideoCaptions'\)\}/);
  assert.match(read('app/veyrnox/_components/music/video/VideoBeatPanel.jsx'), /\{served \? <div>/, 'without the switch the lyrics half is not shown');
  assert.match(read('app/veyrnox/_components/music/video/VideoBeatPanel.jsx'), /const speech = served && Boolean\(song\.jobId\);/);
});

test('lyric timing is the paid speech analysis, charged only on the press that shows its price', () => {
  const panel = read('app/veyrnox/_components/music/video/VideoBeatPanel.jsx');
  assert.doesNotMatch(panel, /recognizeSpeechPCM|localSpeechAvailable/);
  assert.doesNotMatch(panel, /gatewayFetch\(['`]\/music\/videos\/(quote|press)/);
  assert.doesNotMatch(panel, /https?:\/\//);
  assert.match(panel, /\$\{SPEECH_PATH\}\/preflight/);
  // The only paid call is run(); it is reached from the button that shows the price, or for a song already timed (free).
  assert.equal((panel.match(/timing\.run\(|\brun\(0\)/g) || []).length, 2);
  assert.match(panel, /onClick=\{\(\) => timing\.run\(timing\.offer\.credits\)\}/);
  assert.match(panel, /if \(offer\.cached\) run\(0\);/);
  assert.match(panel, /bestCut: true/);
});

test('every new string exists in every app language', async () => {
  const keys = Object.keys((await import('../lib/i18n/messages/app/en/music-video.mjs')).default).filter((k) => /^app\.music\.video\.(beats|captions)\./.test(k));
  assert.equal(keys.length, 23);
  for (const { code } of LOCALES) {
    const m = await appMessagesFor(code);
    for (const k of keys) assert.ok(typeof m[k] === 'string' && m[k].length > 0, `${code} ${k}`);
  }
});

test('a failed timing is told apart from words that did not match, and says when it was refunded', () => {
  const src = read('app/veyrnox/_components/music/video/VideoBeatPanel.jsx');
  assert.match(src, /timing\.state === 'failed' \? t\(timing\.refunded \? 'app\.music\.video\.captions\.refunded' : 'app\.music\.video\.captions\.failed'\)/);
  assert.match(src, /!aligned \? t\('app\.music\.video\.captions\.none'\)/);
});

test('the on/off choices outlive the panel, which remounts for every part', () => {
  const panel = read('app/veyrnox/_components/music/video/VideoBeatPanel.jsx');
  const page = read('app/veyrnox/_components/music/video/VideoNew.jsx');
  assert.doesNotMatch(panel, /useState\(value\.captions !== null\)/);
  assert.match(panel, /const \{ cutsOn, wordsOn, style \} = choice;/);
  assert.match(page, /const \[beatChoice, setBeatChoice\] = useState\(/);
  assert.match(read('app/veyrnox/_components/music/video/VideoMoreControls.jsx'), /choice=\{beatChoice\} onChoice=\{form\.edit\(setBeatChoice\)\}/);
  assert.match(page, /keepMounted open=\{moreOpen\}/);
});
