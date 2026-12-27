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
  const copy = { 'app.create.action.video': 'Create video', 'app.create.action.animate': 'Animate image', 'app.create.action.sound': 'Add sound to video', 'app.create.action.images': 'Create {count} images' };
  const t = (key, vars = {}) => (copy[key] || key).replace('{count}', vars.count);
  assert.equal(createActionLabel(models[0], 1, t), 'Create video');
  assert.equal(createActionLabel(models[1], 1, t), 'Animate image');
  assert.equal(createActionLabel(models[2], 1, t), 'Add sound to video');
  assert.equal(createActionLabel({ kind: 'image' }, 4, t), 'Create 4 images');
  assert.match(action, /'app.b90.check' : 'app.b90.create'/);
  assert.match(action, /creditLabel\(payable\)/);
});

test('the modular model picker exposes all-price filtering, search and recovery', () => {
  assert.match(picker, /app\.create\.modelPicker\.all/);
  assert.match(picker, /app\.create\.modelPicker\.search/);
  assert.match(picker, /app\.create\.modelPicker\.clear/);
  assert.match(picker, /app\.create\.modelPicker\.none/);
  assert.match(picker, /app\.create\.modelPicker\.showAll/);
});

test('numbered releases in Create match Studio without substituting an available variant', () => {
  const flash = { id: 'flash', name: 'Seedance 2.6 Flash', kind: 'video' };
  const plain = { id: 'plain', name: 'Seedance 2.6', kind: 'video' };
  assert.deepEqual(filterModelsForPicker([flash], 'Seedance 2.6'), []);
  assert.deepEqual(filterModelsForPicker([flash, plain], 'seedance 2.6'), [plain]);
  assert.deepEqual(filterModelsForPicker([flash], 'Seedance 2.6 Flash'), [flash]);
  assert.deepEqual(filterModelsForPicker([flash, plain], 'Seedance'), [flash, plain]);
});
