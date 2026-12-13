import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createActionLabel, filterModelsForPicker } from '../app/veyrnox/_lib/createModelPicker.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const picker = read('app/veyrnox/app/create/CreateModelList.js');
const action = read('app/veyrnox/app/create/CreateAction.js');

const models = [
  { id: 'wan-2.5-kie', name: 'Wan 2.5', kind: 'video', credits: 19 },
  { id: 'kling-3.0-i2v', name: 'Kling 3.0', kind: 'video', credits: 34, media: { image: { required: true } } },
  { id: 'mmaudio-v2-video', name: 'MMAudio', kind: 'audio', credits: 1, media: { video: { required: true } } },
];

test('model picker search matches names, summaries and required input capabilities', () => {
  assert.deepEqual(filterModelsForPicker(models, 'wan').map((model) => model.id), ['wan-2.5-kie']);
  assert.deepEqual(filterModelsForPicker(models, 'motion control').map((model) => model.id), ['kling-3.0-i2v']);
  assert.deepEqual(filterModelsForPicker(models, 'video ref').map((model) => model.id), ['mmaudio-v2-video']);
  assert.equal(filterModelsForPicker(models, 'missing').length, 0);
});

test('creation actions name the outcome instead of using a generic generate label', () => {
  assert.equal(createActionLabel(models[0]), 'Create video');
  assert.equal(createActionLabel(models[1]), 'Animate image');
  assert.equal(createActionLabel(models[2]), 'Add sound to video');
  assert.equal(createActionLabel({ kind: 'image' }, 4), 'Create 4 images');
  assert.match(action, /createActionLabel\(model, n\)/);
});

test('the modular model picker exposes all-price filtering, search and recovery', () => {
  assert.match(picker, />All<\/button>/);
  assert.match(picker, /placeholder="Search models"/);
  assert.match(picker, /aria-label="Clear model search"/);
  assert.match(picker, /No matching model/);
  assert.match(picker, /Show every model/);
});
