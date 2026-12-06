import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildMusicVideoTimeline } from '../lib/musicVideoTimeline.js';
import { validProjectDocument } from '../lib/projectDocument.js';
import { translateEditorRender } from '../lib/editorServerRenderTranslate.js';
import { CAPTION_PRESETS, CAPTION_STYLES, CAPTION_TEXT_MAX, MAX_CAPTIONS, validCaptions } from '../app/veyrnox/_lib/music/video/cutsCaptions.mjs';

const fixture = (seconds, extra = {}) => ({ request_id: randomUUID(), join_job_id: randomUUID(), auth_id: randomUUID(),
  length_seconds: seconds, start_ms: 1234, song_duration_ms: 60000, aspect: '9:16', resolution: '720p',
  shots: Array.from({ length: Math.ceil(seconds / 8) }, () => ({ job_id: randomUUID(), r2_key: randomUUID(), size_bytes: 4 })),
  song: { job_id: randomUUID(), r2_key: 'song', size_bytes: 100 }, ...extra });
const accepted = (built, join, resolution = '720p') => {
  assert.equal(validProjectDocument(built.document, join.request_id), true);
  const translated = translateEditorRender(built.document.timeline, { resolution, frameRate: 30 });
  assert.equal(translated.error, undefined, JSON.stringify(translated));
  return translated;
};

test('21 s with cuts [7017, 14034]: 630 frames, each cut within one frame, boundaries rounded once', () => {
  const join = fixture(21, { cuts_ms: [7017, 14034] }), built = buildMusicVideoTimeline(join, [8, 8, 8]);
  const lens = built.document.timeline.video.map((c) => c.len);
  assert.equal(lens.reduce((a, b) => a + b, 0), 630);
  assert.deepEqual(lens, [211, 210, 209]);
  const edges = [lens[0], lens[0] + lens[1]].map((f) => (f * 1000) / 30);
  [7017, 14034].forEach((cut, i) => assert.ok(Math.abs(edges[i] - cut) <= 1000 / 30, `cut ${cut} at ${edges[i]}`));
  assert.equal(built.seconds, 21); accepted(built, join);
});

test('without cuts, or with cuts the shots cannot fill, the sequential fill is used and the join still succeeds', () => {
  const plain = buildMusicVideoTimeline(fixture(21), [8, 8, 8]).document.timeline.video.map((c) => c.len);
  assert.deepEqual(plain, [240, 240, 150]);
  // The first shot measured 7 s, so a 7.9 s first segment cannot come from it.
  const join = fixture(21, { cuts_ms: [7900, 14000] }), built = buildMusicVideoTimeline(join, [7, 8, 8]);
  assert.deepEqual(built.document.timeline.video.map((c) => c.len), [210, 240, 180]);
  accepted(built, join);
  // Invalid stored cuts are ignored, never trusted.
  assert.deepEqual(buildMusicVideoTimeline(fixture(21, { cuts_ms: [1000, 14000] }), [8, 8, 8]).document.timeline.video.map((c) => c.len), plain);
});

test('captions become one text clip each, with the preset placement, clipped to the joined length', () => {
  const captions = [{ text: 'first line', start_ms: 0, end_ms: 2000 }, { text: 'last line', start_ms: 14000, end_ms: 15000 }];
  const join = { ...fixture(15, { captions, caption_style: 'top' }), start_ms: 45000, song_duration_ms: 59500 };
  const built = buildMusicVideoTimeline(join, [8, 8]), tl = built.document.timeline;
  assert.equal(built.seconds, 14.5);
  assert.deepEqual(tl.text.map(({ text, start, len, x, y, size }) => ({ text, start, len, x, y, size })), [
    { text: 'first line', start: 0, len: 60, x: 0.5, ...CAPTION_PRESETS.top },
    { text: 'last line', start: 420, len: 15, x: 0.5, ...CAPTION_PRESETS.top },
  ]);
  accepted(built, join);
});

test('the largest caption contract the quote accepts renders: every preset, both shapes, 720p and 1080p', () => {
  const line = 'W'.repeat(CAPTION_TEXT_MAX);
  const captions = Array.from({ length: MAX_CAPTIONS }, (_, i) => ({ text: line, start_ms: i * 3000, end_ms: i * 3000 + 2900 }));
  assert.equal(validCaptions(captions, 30), true);
  for (const caption_style of CAPTION_STYLES) for (const aspect of ['9:16', '16:9']) for (const resolution of ['720p', '1080p']) {
    const join = fixture(30, { captions, caption_style, aspect, resolution, cuts_ms: [7500, 15000, 22500] });
    const built = buildMusicVideoTimeline(join, [8, 8, 8, 8]);
    assert.equal(built.document.timeline.text.length, MAX_CAPTIONS);
    const translated = accepted(built, join, resolution);
    assert.equal(translated.calls.filter((c) => c.params.command?.op === 'addTextClip').length, MAX_CAPTIONS);
  }
});

test('stored captions that break the contract are ignored, never sent to the renderer', () => {
  const built = buildMusicVideoTimeline(fixture(15, { captions: [{ text: 'a\nb', start_ms: 0, end_ms: 1000 }], caption_style: 'bottom' }), [8, 8]);
  assert.deepEqual(built.document.timeline.text, []);
});
