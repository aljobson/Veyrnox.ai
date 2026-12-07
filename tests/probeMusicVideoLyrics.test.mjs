import test from 'node:test';
import assert from 'node:assert/strict';
import { readArgs, isAudio, safeOutputUrl, scribeWords, placement, LYRICS, SPLIT_ENDPOINT, SONG_ENDPOINT } from '../scripts/probe-music-video-lyrics.mjs';
import { buildRequest, parseEndpoint } from '../packages/adapters/crun.js';

test('the lyric probe refuses to spend without a folder and --yes', () => {
  assert.equal(readArgs([]).ok, false);
  assert.equal(readArgs(['--keep', '/tmp/x']).ok, false);
  assert.deepEqual(readArgs(['--keep', '/tmp/x', '--yes']), { ok: true, dir: '/tmp/x' });
});

test('Scribe words become aligner words in milliseconds, without spacing or events', () => {
  const words = scribeWords({ words: [
    { text: 'Hold', start: 1.2, end: 1.5, type: 'word' }, { text: ' ', start: 1.5, end: 1.6, type: 'spacing' },
    { text: '(music)', start: 2, end: 3, type: 'audio_event' }, { text: 'on', start: 1.6, end: 1.9 }, { text: 'bad', start: 3, end: 2 },
  ] });
  assert.deepEqual(words, [{ text: 'Hold', startMs: 1200, endMs: 1500 }, { text: 'on', startMs: 1600, endMs: 1900 }]);
  assert.deepEqual(scribeWords(null), []);
});

test('a clean transcript places every probe lyric line', () => {
  let t = 0;
  const words = LYRICS.flatMap((line) => line.split(' ').map((w) => { t += 400; return { text: w, startMs: t, endMs: t + 300 }; }));
  const got = placement(LYRICS, words, t + 2000);
  assert.equal(got.placed, LYRICS.length);
  assert.equal(placement(LYRICS, [], 45000).placed, 0);
});

test('the probe song and split requests pass the adapter as written', () => {
  assert.equal(buildRequest(parseEndpoint(SONG_ENDPOINT), { mode: 'custom', instrumental: false, suno_model: 'v6', title: 'Probe Morning',
    tags: 'warm indie pop', lyrics: LYRICS.join('\n'), duration: 45 }).ok, true);
  assert.equal(buildRequest(parseEndpoint(SPLIT_ENDPOINT), { task_id: 'task_1', suno_id: 'abc' }).ok, true);
});

test('the probe only downloads from public https hosts', () => {
  assert.equal(safeOutputUrl('https://cdn.example.com/a.mp3'), true);
  for (const bad of ['http://cdn.example.com/a.mp3', 'https://169.254.169.254/latest/meta-data/', 'https://[::1]/x', 'https://localhost/x',
    'https://metadata.internal/x', 'https://cdn.example.com:8443/x', 'https://u:p@cdn.example.com/x', 'https://intranet/x', 'not a url']) {
    assert.equal(safeOutputUrl(bad), false, bad);
  }
});

test('the probe writes only audio bytes to disk', () => {
  const pad = (head) => Uint8Array.from([...head, ...new Array(16).fill(0)]);
  assert.equal(isAudio(pad([0x49, 0x44, 0x33])), true);
  assert.equal(isAudio(pad([0xff, 0xfb])), true);
  assert.equal(isAudio(pad([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WAVE'].map((c) => c.charCodeAt(0))))), true);
  assert.equal(isAudio(pad([...'<html>'].map((c) => c.charCodeAt(0)))), false);
  assert.equal(isAudio(new Uint8Array(4)), false);
});
