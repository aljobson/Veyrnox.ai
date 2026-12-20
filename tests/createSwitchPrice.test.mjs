import test from 'node:test';
import assert from 'node:assert/strict';
import { choseTextOnly, isTextOnlyModel, modelPriceAt, movedFromTemplate } from '../app/veyrnox/_lib/createSwitchPrice.js';

const image = (id, credits, media) => ({ id, kind: 'image', credits, media });
const clip = (id, credits, durations) => ({ id, kind: 'video', credits, durations });

test('a price is for the length on the form, or the first length the model sells', () => {
  assert.equal(modelPriceAt(image('a', 5), 10), 5);
  assert.equal(modelPriceAt(clip('k', 135, [5, 10]), 10), 270);
  assert.equal(modelPriceAt(clip('k', 135, [5]), 10), 135);
});
test('the template line appears only on another model with another price', () => {
  const own = image('own', 5), base = { keptTemplate: {}, templateModel: own, seconds: 5, filesLeftOut: false };
  assert.equal(movedFromTemplate({ ...base, model: image('b', 47), unitCost: 47 }), own);
  assert.equal(movedFromTemplate({ ...base, model: image('b', 5), unitCost: 5 }), null, 'same price');
  assert.equal(movedFromTemplate({ ...base, model: own, unitCost: 7 }), null, 'its own model');
  assert.equal(movedFromTemplate({ ...base, keptTemplate: null, model: image('b', 47), unitCost: 47 }), null, 'no template');
  assert.equal(movedFromTemplate({ ...base, filesLeftOut: true, model: image('b', 47), unitCost: 47 }), null, 'one instruction at a time');
});
test('words only means no file slot of any kind', () => {
  assert.equal(isTextOnlyModel(image('a', 5)), true);
  assert.equal(isTextOnlyModel(image('a', 5, {})), true);
  assert.equal(isTextOnlyModel(image('a', 5, { image: {} })), false);
  assert.equal(isTextOnlyModel(null), false);
});
test('a photo template goes on without its photo only after a switch by hand to a words-only picture model', () => {
  assert.equal(choseTextOnly({}, true, image('a', 5)), true);
  assert.equal(choseTextOnly(null, true, image('a', 5)), false, 'the template\'s own model');
  assert.equal(choseTextOnly({}, false, image('a', 5)), false, 'the catalog is not live');
  assert.equal(choseTextOnly({}, true, image('a', 5, { image: {} })), false);
  assert.equal(choseTextOnly({}, true, clip('k', 135, [5])), false);
});
