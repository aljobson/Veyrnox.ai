import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MUSIC_VIDEO_MODEL, MUSIC_VIDEO_MODELS, MUSIC_VIDEO_SHOT_MODELS, modelForShape, musicVideoModel, chosenModelId, MUSIC_VIDEO_RESOLUTIONS, DEFAULT_RESOLUTION, validResolution } from '../app/veyrnox/_lib/music/video/model.mjs';
import { MODELS, modelNameForId } from '../app/veyrnox/_lib/tokens.js';
import { LOOK_MAX, SHOT_MAX } from '../app/veyrnox/_lib/music/video/storyboard.mjs';
import { buildRequest } from '../packages/adapters/crun.js';
import { buildRequest as buildKie, parseEndpoint as parseKie } from '../packages/adapters/kie.js';

const dispatchSource = readFileSync(new URL('../lib/musicVideoDispatch.js', import.meta.url), 'utf8');
const kieSource = readFileSync(new URL('../lib/musicVideoKie.js', import.meta.url), 'utf8');

test('S3: the model name is the one the registry gives this id', () => {
  assert.equal(MUSIC_VIDEO_MODEL.name, modelNameForId(MUSIC_VIDEO_MODEL.id));
  assert.equal(MUSIC_VIDEO_MODEL.name, 'Veo 3.1 Lite');
});

test('S3: the model endpoint is the one the dispatch accepts', () => {
  assert.ok(dispatchSource.includes(`'${MUSIC_VIDEO_MODEL.endpoint}'`), 'dispatch must accept the model endpoint');
  assert.ok(dispatchSource.includes(`'google/veo3-1-lite-t2v'`));
});

// MAGI-2 has no entry in the static list (tokens.js): its name and price come from model_catalog. The row is live in
// production at 128 credits: 0668 and 0669 are applied, and nothing is pending for it.
const MAGI = 'magi-2', MAGI_CREDITS = 128;

test('S2: each model has its own shot length, size and shapes', () => {
  assert.deepEqual(MUSIC_VIDEO_SHOT_MODELS.map((m) => [m.id, m.shotSeconds, m.shotResolution, m.aspects.join(' '), m.offered]), [
    ['veo-3.1-lite-kie', 8, '720p', '9:16 16:9', true],
    ['veo-3.1-fast-kie', 8, '720p', '9:16 16:9', false],
    ['kling-2.6-pro-kie', 5, '1080p', '9:16 16:9', true],
    ['seedance-2.0-fast', 5, '720p', '9:16 16:9', true],
    ['magi-2', 5, '1080p', '9:16 16:9', true],
    ['hailuo-02-kie', 6, '768p', '16:9', true],
    ['wan-2.5-kie', 5, '720p', '9:16 16:9', true],
    ['veo-3.1-kie', 8, '720p', '9:16 16:9', false],
  ]);
  assert.deepEqual(MUSIC_VIDEO_MODELS, MUSIC_VIDEO_SHOT_MODELS.filter((m) => m.offered));
});

test('the length and the size are the ones the supplier is asked for, in every shape the model is listed with', () => {
  for (const model of MUSIC_VIDEO_MODELS.filter((m) => m.endpoint.startsWith('crun:'))) for (const aspect_ratio of model.aspects) {
    // Hailuo has no shape field (it always makes 16:9), so its order names none (lib/musicVideoDispatch.js NO_SHAPE).
    const shapeless = model.id === 'hailuo-02-kie';
    const built = buildRequest({ model: model.endpoint.slice(5) }, shapeless ? { prompt: 'A street' } : { prompt: 'A street', aspect_ratio });
    assert.equal(built.ok, true, model.id);
    const { input } = built.body;
    assert.equal(input.duration, model.shotSeconds, model.id);
    assert.equal(input.aspect_ratio, shapeless ? undefined : aspect_ratio, model.id);
    // Kling names its 1080p tier "pro" and has no resolution field. Hailuo and Wan write the size in capitals (768P, 720P).
    if (input.mode) assert.deepEqual([input.mode, model.shotResolution], ['pro', '1080p']);
    else assert.equal(input.resolution.toLowerCase(), model.shotResolution, model.id);
  }
});

test('0727: Hailuo and Wan shots are made on Crun; orders queued on kie before it are still asked for the same length and size', () => {
  assert.equal(musicVideoModel('hailuo-02-kie').endpoint, 'crun:minimax/hailuo-02');
  assert.equal(musicVideoModel('wan-2.5-kie').endpoint, 'crun:wan/2-5-preview-t2v');
  const input = (endpoint, inputs) => buildKie(parseKie(endpoint), { prompt: 'A street', ...inputs }).body?.input;
  for (const aspect_ratio of musicVideoModel('wan-2.5-kie').aspects) {
    assert.deepEqual(input('market:wan/2-5-text-to-video', { aspect_ratio }), { prompt: 'A street', duration: '5', aspect_ratio, resolution: '720p', nsfw_checker: true });
  }
  assert.deepEqual(input('market:hailuo/02-text-to-video-standard'), { prompt: 'A street', duration: '6', nsfw_checker: true });
  assert.equal(input('market:hailuo/02-text-to-video-standard', { aspect_ratio: '16:9' }), undefined);
  for (const [id, endpoint] of [['hailuo-02-kie', 'market:hailuo/02-text-to-video-standard'], ['wan-2.5-kie', 'market:wan/2-5-text-to-video']]) {
    assert.ok(kieSource.includes(`['${id}', { endpoint: '${endpoint}'`), id);
  }
});

test('a look and a shot at their full length fit every model that is offered, except Wan', () => {
  for (const model of MUSIC_VIDEO_MODELS.filter((m) => m.id !== 'wan-2.5-kie')) assert.ok(model.promptMax >= LOOK_MAX + SHOT_MAX + 1, model.id);
  assert.ok(MUSIC_VIDEO_SHOT_MODELS.find((m) => m.id === 'wan-2.5-kie').promptMax < LOOK_MAX + SHOT_MAX);
});

test('a model is used only for a shape it makes; the one that cannot make 9:16 falls back to the default', () => {
  assert.equal(modelForShape('kling-2.6-pro-kie', '9:16').id, 'kling-2.6-pro-kie');
  assert.equal(modelForShape('kling-2.6-pro-kie', '1:1'), MUSIC_VIDEO_MODEL);
  for (const id of ['hailuo-02-kie', 'gone', null]) assert.equal(modelForShape(id, '9:16'), MUSIC_VIDEO_MODEL);
});

test('S2: every model has its registry name, and its endpoint is one the dispatch accepts', () => {
  assert.equal(MUSIC_VIDEO_MODELS[0], MUSIC_VIDEO_MODEL, 'the first is the default');
  for (const model of MUSIC_VIDEO_MODELS) {
    if (model.id !== MAGI) assert.equal(model.name, modelNameForId(model.id));
    assert.ok(model.endpoint.startsWith('crun:')
      ? dispatchSource.includes(`['${model.endpoint}', '${model.endpoint.slice(5)}']`)
      : kieSource.includes(`['${model.id}', { endpoint: '${model.endpoint}'`), model.id);
  }
});

test('the default is the cheapest model offered, so a dearer one is always the person’s own choice', () => {
  const price = (id) => (id === MAGI ? MAGI_CREDITS : MODELS.find((model) => model.id === id).credits);
  for (const { id } of MUSIC_VIDEO_MODELS) assert.ok(price(MUSIC_VIDEO_MODEL.id) <= price(id), id);
});

test('only a listed model that is not the default is kept and sent', () => {
  assert.equal(musicVideoModel('kling-2.6'), null);
  assert.equal(chosenModelId('kling-2.6-pro-kie'), 'kling-2.6-pro-kie');
  // 0724 (UAT C-3): Veo 3.1 and Veo 3.1 Fast are off sale, so a saved choice of either falls back to the default.
  assert.equal(chosenModelId('veo-3.1-fast-kie'), null);
  assert.equal(chosenModelId('veo-3.1-kie'), null);
  assert.equal(MUSIC_VIDEO_MODEL.id, 'veo-3.1-lite-kie', 'Veo 3.1 Lite stays the default');
  for (const id of [MUSIC_VIDEO_MODEL.id, '', null, undefined]) assert.equal(chosenModelId(id), null, String(id));
});

test('S5: resolutions are 720p and 1080p, and anything else reads as 720p', () => {
  assert.deepEqual([...MUSIC_VIDEO_RESOLUTIONS], ['720p', '1080p']);
  assert.equal(DEFAULT_RESOLUTION, '720p');
  assert.equal(validResolution('1080p'), '1080p');
  assert.equal(validResolution('720p'), '720p');
  assert.equal(validResolution(undefined), '720p');
  assert.equal(validResolution(null), '720p');
  assert.equal(validResolution('4k'), '720p');
});

const newFormSource = readFileSync(new URL('../app/veyrnox/_components/music/video/VideoNew.jsx', import.meta.url), 'utf8');

test('S1: Model, Length, Shape and Quality are on the form in that order, before a song is picked', () => {
  const at = ['app.music.video.model.label', 'app.music.video.part.length', 'app.music.video.part.shape', 'app.music.video.output.quality']
    .map((key) => newFormSource.indexOf(key));
  for (const index of at) assert.ok(index > 0, 'every setting is on the form');
  assert.deepEqual([...at].sort((a, b) => a - b), at, 'the four settings keep their order');
});

test('S4: Length waits for a song and says why, while Shape and Quality stay open', () => {
  assert.match(newFormSource, /app\.music\.video\.part\.needsSong/);
  assert.match(newFormSource, /song \? null : <p[^>]*>\{t\('app\.music\.video\.part\.needsSong'\)\}/);
});
