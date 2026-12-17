import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MUSIC_VIDEO_MODEL, MUSIC_VIDEO_RESOLUTIONS, DEFAULT_RESOLUTION, validResolution } from '../app/veyrnox/_lib/music/video/model.mjs';
import { modelNameForId } from '../app/veyrnox/_lib/tokens.js';

const dispatchSource = readFileSync(new URL('../lib/musicVideoDispatch.js', import.meta.url), 'utf8');

test('S3: the model name is the one the registry gives this id', () => {
  assert.equal(MUSIC_VIDEO_MODEL.name, modelNameForId(MUSIC_VIDEO_MODEL.id));
  assert.equal(MUSIC_VIDEO_MODEL.name, 'Veo 3.1 Lite');
});

test('S3: the model endpoint is the one the dispatch accepts', () => {
  assert.ok(dispatchSource.includes(`'${MUSIC_VIDEO_MODEL.endpoint}'`), 'dispatch must accept the model endpoint');
  assert.ok(dispatchSource.includes(`'google/veo3-1-lite-t2v'`));
});

test('S2: the model is 8 s shots at 720p, the only model for AI Music Videos', () => {
  assert.equal(MUSIC_VIDEO_MODEL.shotSeconds, 8);
  assert.equal(MUSIC_VIDEO_MODEL.shotResolution, '720p');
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
