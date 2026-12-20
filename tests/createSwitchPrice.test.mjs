import test from 'node:test';
import assert from 'node:assert/strict';
import { choseTextOnly, isTextOnlyModel, modelPriceAt, movedFromTemplate, switchPrices } from '../app/veyrnox/_lib/createSwitchPrice.js';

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
test('the Switch price is the whole batch after free jobs and the output tier, not one image', () => {
  const tiers = { resolutionTiers: { base: '1440p', options: [{ id: '1440p', multiplier: 1 }, { id: '4k', multiplier: 2 }] } };
  const offer = { model: { ...image('m', 12), ...tiers } };
  const price = extra => switchPrices({ switchOffer: offer, duration: '5s', resolution: '', count: 1, freeMap: {}, ...extra }).switchOfferCost;
  for (const [count, free, resolution, want] of [
    [1, 0, '', 12], [4, 0, '', 48], [1, 1, '', 0], [4, 1, '', 36], [4, 3, '', 12], [4, 4, '', 0], [4, 9, '', 0],
    [1, 0, '4k', 24], [4, 0, '4k', 96], [4, 2, '4k', 48], [4, 0, '1440p', 48], [4, 0, '720p', 48],
  ]) assert.equal(price({ count, resolution, freeMap: { m: free } }), want, `x${count}, ${free} free, ${resolution || 'base'}`);
  assert.equal(price({ count: 4, freeMap: { other: 4 } }), 48, 'free jobs of another model do not count');
  assert.equal(price({ switchOffer: null }), 0);
});
test('a video Switch price stays one clip at the length the form keeps', () => {
  const price = (model, duration, extra) => switchPrices({ switchOffer: { model }, duration, resolution: '', count: 4, freeMap: {}, ...extra }).switchOfferCost;
  assert.equal(price(clip('k', 135, [5, 10]), '10s'), 270);
  assert.equal(price(clip('k', 135, [5]), '10s'), 135);
  assert.equal(price(clip('k', 135, [5, 10]), '10s', { freeMap: { k: 1 } }), 0);
  assert.equal(price({ ...clip('k', 135, [5, 10]), resolutionTiers: { base: '720p', options: [{ id: '720p', multiplier: 1 }, { id: '1080p', multiplier: 1.5 }] } }, '10s', { resolution: '1080p' }), 406, 'the tier rounds up before the length');
});
