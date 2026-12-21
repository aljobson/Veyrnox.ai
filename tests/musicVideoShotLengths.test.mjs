import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chooseCuts } from '../app/veyrnox/_lib/music/video/beats.mjs';
import { validCuts } from '../app/veyrnox/_lib/music/video/cutsCaptions.mjs';
import { MUSIC_VIDEO_MODELS, MUSIC_VIDEO_SHOT_MODELS } from '../app/veyrnox/_lib/music/video/model.mjs';
import { overflowingShots } from '../app/veyrnox/_lib/music/video/promptRules.mjs';
import { buildStoryboard, shotCount } from '../app/veyrnox/_lib/music/video/storyboard.mjs';
import { MUSIC_VIDEO_TEMPLATES } from '../app/veyrnox/_lib/music/video/templates.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { translator } from '../lib/i18n/translate.mjs';
import { translateEditorRender } from '../lib/editorServerRenderTranslate.js';
import { MAX_SHOTS, parseMusicVideoQuote, parseMusicVideoRedo } from '../lib/musicVideoInput.js';
import { buildMusicVideoTimeline } from '../lib/musicVideoTimeline.js';
import { validProjectDocument } from '../lib/projectDocument.js';

// MUSIC-VIDEO-SHOT-LENGTHS: the storyboard, the cuts, the server check and the join follow the chosen model's shot length.
const A = '11111111-1111-4111-8111-111111111111';
const body = (model, seconds, count, extra = {}) => ({ version_id: A, start_ms: 0, length_seconds: seconds, aspect: model.aspects[0], look: 'Neon',
  shots: Array.from({ length: count }, (_, i) => `Shot ${i + 1}`), model: model.id, ...extra });
const ok = (value) => parseMusicVideoQuote(value).ok;

test('one shot per started shot length, at and just past each length, and at the longest part', () => {
  const counts = (shotSeconds) => [shotSeconds, shotSeconds + 1, 15, 30].map((seconds) => shotCount(seconds, shotSeconds));
  assert.deepEqual([8, 6, 5].map(counts), [[1, 2, 2, 4], [1, 2, 3, 5], [1, 2, 3, 6]]);
  assert.equal(shotCount(30), 4, 'no length given is the default model');
  assert.equal(MAX_SHOTS, 6);
});

test('the server takes exactly the number of shots the chosen model needs, for every length', () => {
  for (const model of MUSIC_VIDEO_MODELS) for (let seconds = 5; seconds <= 30; seconds += 1) {
    const count = Math.ceil(seconds / model.shotSeconds);
    assert.equal(ok(body(model, seconds, count)), true, `${model.id} ${seconds}`);
    for (const wrong of [count - 1, count + 1]) assert.equal(ok(body(model, seconds, wrong)), false, `${model.id} ${seconds} ${wrong}`);
  }
});

test('cuts are checked against the model: a segment longer than its shot is refused', () => {
  const [lite, , kling] = MUSIC_VIDEO_MODELS;
  assert.equal(kling.shotSeconds, 5);
  assert.equal(ok(body(kling, 14, 3, { cuts_ms: [4800, 9500] })), true);
  assert.equal(ok(body(kling, 14, 3, { cuts_ms: [5001, 9500] })), false);
  assert.equal(ok(body(kling, 14, 3, { cuts_ms: [7000] })), false);
  assert.equal(ok(body(lite, 14, 2, { cuts_ms: [7000] })), true);
  assert.equal(validCuts([7000], 14), true);
  assert.equal(validCuts([7000], 14, 5), false);
});

test('only the off-sale Veo models are withheld, Veo 3.1 Lite takes both shapes, and Hailuo is refused in portrait', () => {
  const asked = (model, aspect) => parseMusicVideoQuote(body(model, 15, shotCount(15, model.shotSeconds), { aspect }));
  const refused = { ok: false, error: 'invalid_request' };
  // 0724 (UAT C-3): the supplier retired Veo 3.1 and Veo 3.1 Fast; the quote refuses them before any charge.
  assert.deepEqual(MUSIC_VIDEO_SHOT_MODELS.filter((m) => !m.offered).map((m) => m.id), ['veo-3.1-fast-kie', 'veo-3.1-kie']);
  for (const id of ['veo-3.1-fast-kie', 'veo-3.1-kie']) {
    const gone = MUSIC_VIDEO_SHOT_MODELS.find((m) => m.id === id);
    for (const aspect of ['9:16', '16:9']) assert.deepEqual(asked(gone, aspect), refused, `${id} ${aspect}`);
  }
  const lite = MUSIC_VIDEO_MODELS.find((m) => m.id === 'veo-3.1-lite-kie');
  for (const aspect of ['9:16', '16:9']) assert.equal(asked(lite, aspect).ok, true, aspect);
  const hailuo = MUSIC_VIDEO_MODELS.find((m) => m.id === 'hailuo-02-kie');
  assert.deepEqual(asked(hailuo, '9:16'), refused);
  assert.equal(asked(hailuo, '16:9').ok, true);
});

test('Wan takes 800 characters for the look and the shot together, counted as kie counts them; the form says it first', () => {
  const wan = MUSIC_VIDEO_MODELS.find((m) => m.id === 'wan-2.5-kie'), look = 'L'.repeat(200);
  const sent = (model, shot) => ok(body(model, 5, 1, { look, shots: [shot] }));
  assert.deepEqual([sent(wan, 'a'.repeat(599)), sent(wan, 'a'.repeat(600)), sent(MUSIC_VIDEO_MODELS[0], 'a'.repeat(800))], [true, false, true]);
  assert.deepEqual([sent(wan, '🎵'.repeat(299)), sent(wan, '🎵'.repeat(300))], [true, false], 'an emoji counts as two');
  for (const [shot, over] of [['a'.repeat(599), []], ['a'.repeat(610), [{ ordinal: 1, length: 610, over: 11, max: 599 }]]]) {
    assert.deepEqual(overflowingShots([shot], {}, { look, model: wan }), over);
  }
  assert.deepEqual(overflowingShots(['a'.repeat(800)], {}, { look, model: MUSIC_VIDEO_MODELS[0] }), []);
});

test('a redo can name the fifth and sixth shot, and not a seventh', () => {
  const redo = (ordinals) => parseMusicVideoRedo({ request_id: A, ordinals, prompts: {} }).ok;
  assert.deepEqual([redo([6, 5]), redo([1, 2, 3, 4, 5, 6]), redo([7]), redo([0])], [true, true, false, false]);
});

test('every shot of a longer storyboard differs, in all 11 languages, with and without a template', async () => {
  for (const { code } of LOCALES) {
    const t = translator(code, await appMessagesFor(code));
    for (const templateId of [null, ...MUSIC_VIDEO_TEMPLATES.map((tpl) => tpl.id)]) for (const shotSeconds of [8, 6, 5]) {
      const make = (lengthSeconds) => buildStoryboard(t, { lyrics: null, part: { startMs: 0, lengthSeconds, durationMs: 60000 }, templateId, shotSeconds });
      const shots = make(30);
      assert.equal(shots.length, Math.ceil(30 / shotSeconds));
      assert.equal(new Set(shots).size, shots.length, `${code} ${templateId} ${shotSeconds}`);
      assert.ok(shots.every((shot) => !shot.includes('app.music.video')), code);
      const four = make(4 * shotSeconds);
      assert.deepEqual([shots[0], shots.at(-1)], [four[0], four[3]], 'the opening and the final view keep their places');
    }
  }
});

test('beat cuts for 5 second shots stay inside 5 seconds; a part that fills every shot has none', () => {
  const beats = Array.from({ length: 60 }, (_, i) => i * 500);
  const cuts = chooseCuts({ beats, lengthMs: 13000, shots: 3, shotMs: 5000 });
  assert.ok(validCuts(cuts, 13, 5), JSON.stringify(cuts));
  assert.equal(chooseCuts({ beats, lengthMs: 15000, shots: 3, shotMs: 5000 }), null);
});

// The join.
const order = (seconds, count, extra) => ({ request_id: randomUUID(), join_job_id: randomUUID(), auth_id: randomUUID(), length_seconds: seconds,
  start_ms: 0, song_duration_ms: 60000, aspect: '16:9', resolution: '1080p', song: { job_id: randomUUID(), r2_key: 'song', size_bytes: 100 },
  shots: Array.from({ length: count }, () => ({ job_id: randomUUID(), r2_key: randomUUID(), size_bytes: 4 })), ...extra });
function frames(join, measured) {
  const built = buildMusicVideoTimeline(join, Array(join.shots.length).fill(measured));
  assert.equal(built.error, undefined);
  assert.equal(validProjectDocument(built.document, join.request_id), true);
  assert.equal(translateEditorRender(built.document.timeline, { resolution: join.resolution, frameRate: 30 }).error, undefined);
  return built.document.timeline.video.map((clip) => clip.len);
}

test('an order with its shot length and no cuts is split evenly and fills the part', () => {
  assert.deepEqual(frames(order(30, 6, { shot_seconds: 5 }), 5.04), Array(6).fill(150));
  assert.deepEqual(frames(order(11, 3, { shot_seconds: 5 }), 5.2), [110, 110, 110], 'not 5, 5 and 1 second');
  assert.deepEqual(frames(order(9, 2, { shot_seconds: 8 }), 8), [135, 135]);
});

test('its cuts are kept, and a clip is trimmed to the length that was sold, never stretched', () => {
  assert.deepEqual(frames(order(14, 3, { shot_seconds: 5, cuts_ms: [4800, 9500] }), 5.2), [144, 141, 135]);
  assert.deepEqual(frames(order(5, 1, { shot_seconds: 5 }), 9), [150]);
});

test('an order sold before shot lengths, or with a broken one, is joined exactly as before', () => {
  for (const extra of [{}, { shot_seconds: null }, { shot_seconds: 0 }, { shot_seconds: 5.5 }, { shot_seconds: '5' }, { shot_seconds: 99 }]) {
    assert.deepEqual(frames(order(21, 3, extra), 8), [240, 240, 150], JSON.stringify(extra));
  }
});
