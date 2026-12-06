import test from 'node:test';
import assert from 'node:assert/strict';
import { RECOGNITION_TAIL_SECONDS, alignCaptions, cueWords, recognitionSamples } from '../app/veyrnox/_lib/music/video/captions.mjs';
import { speechResultCaptions } from '../app/veyrnox/_lib/editorSpeechTiming.mjs';
import { cleanCaptionText, validCaptionText, validCaptions } from '../app/veyrnox/_lib/music/video/cutsCaptions.mjs';

const heard = (text, from, step = 400) => text.split(' ').map((word, i) => ({ text: word, startMs: from + i * step, endMs: from + i * step + 300 }));

test('lyric lines are timed by the words heard, in order', () => {
  const words = [...heard('Salt on my lips tonight', 500), ...heard('under the neon rain', 4000)];
  const found = alignCaptions(['Salt on my lips tonight', 'Under the neon rain!'], words, 15000);
  assert.deepEqual(found.captions, [
    { text: 'Salt on my lips tonight', start_ms: 500, end_ms: 2400 },
    { text: 'Under the neon rain!', start_ms: 4000, end_ms: 5500 },
  ]);
  assert.equal(validCaptions(found.captions, 15), true);
});

test('a loosely heard line is kept; a line not heard is dropped, never invented', () => {
  const words = [...heard('salt on mi lips tonite', 500), ...heard('something else entirely', 6000)];
  const found = alignCaptions(['Salt on my lips tonight', 'Under the neon rain'], words, 15000);
  assert.deepEqual(found.captions.map((c) => c.text), ['Salt on my lips tonight']);
  assert.equal(alignCaptions(['Under the neon rain'], heard('nothing like it', 0), 15000), null);
});

test('lines stay sorted, at least half a second, inside the part, and at most ten', () => {
  const lines = Array.from({ length: 14 }, (_, i) => `line number ${i}`);
  const words = lines.flatMap((line, i) => heard(line, i * 1000, 100));
  const found = alignCaptions(lines, words, 12000);
  assert.equal(found.captions.length, 10);
  assert.equal(validCaptions(found.captions, 12), true);
  assert.ok(found.captions.every((c) => c.end_ms - c.start_ms >= 500 && c.end_ms <= 12000));
});

test('cue words convert frames to milliseconds', () => {
  assert.deepEqual(cueWords([{ start: 30, words: [{ text: 'hi', start: 0, len: 15 }, { text: 'there', start: 15, len: 15 }] }]),
    [{ text: 'hi', startMs: 1000, endMs: 1500 }, { text: 'there', startMs: 1500, endMs: 2000 }]);
});

test('caption text: 1..120 UTF-16 units, no control character, no character outside the BMP', () => {
  assert.equal(validCaptionText('x'.repeat(120)), true);
  assert.equal(validCaptionText('é'.repeat(120)), true);
  for (const bad of ['', ' ', 'x'.repeat(121), 'a\nb', 'a b', 'a\u0085b', 'tab\there', 'emoji \u{1F600}', 'lone \ud800', 7]) {
    assert.equal(validCaptionText(bad), false, JSON.stringify(bad));
  }
  assert.equal(cleanCaptionText('  hey\n you \u{1F600} '), 'hey you');
  assert.equal(cleanCaptionText('x'.repeat(200)).length, 120);
});

test('recognition gets the part clamped to full scale with a silent tail, so a word sung across the end is kept', () => {
  const part = Float32Array.from([0.5, 1.03, -1.2, -0.25]);
  const out = recognitionSamples(part, 2);
  assert.ok(out instanceof Float32Array);
  assert.equal(out.length, part.length + RECOGNITION_TAIL_SECONDS * 2);
  assert.deepEqual([...out.slice(0, 4)], [0.5, 1, -1, -0.25]);
  assert.ok(out.slice(4).every((v) => v === 0));
  // Measured 2026-12-06: the last lyric line ran past a 15 s part and Whisper ended its last word at 15.64 s.
  // Recognition refuses a word that ends past the audio, so with no tail the whole part lost its captions.
  const result = { text: ' comes up.', chunks: [{ text: ' comes', timestamp: [14.62, 14.92] }, { text: ' up.', timestamp: [14.92, 15.64] }] };
  assert.ok(speechResultCaptions(result, 15).error);
  assert.equal(speechResultCaptions(result, 15 + RECOGNITION_TAIL_SECONDS).error, undefined);
  const words = cueWords(speechResultCaptions(result, 15 + RECOGNITION_TAIL_SECONDS).cues);
  const found = alignCaptions(['Dancing till the morning sun comes up'], [...heard('Dancing till the morning sun', 13120, 300), ...words], 15000);
  assert.equal(found.captions.at(-1).end_ms <= 15000, true);
});
