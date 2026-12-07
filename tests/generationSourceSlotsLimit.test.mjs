import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SLOT_FILES } from '../lib/multiReference.mjs';
import { publicSlotMax, sourcesForModel, generationSourceState, hasUnsupportedSources } from '../lib/generationSourceSlots.mjs';

test('the slot ceiling in generationSourceSlots matches multiReference.mjs', () => {
  assert.equal(publicSlotMax({ maxFiles: MAX_SLOT_FILES + 5 }), MAX_SLOT_FILES);
});

test('switching models compacts empty positions before applying the target limit', () => {
  const asset = { assetId: 'a' }, dropped = { assetId: 'b' };
  assert.deepEqual(sourcesForModel({ image: [{}, asset] }, { image: { maxFiles: 1 } }), { sources: { image: asset }, dropped: [] });
  assert.deepEqual(sourcesForModel({ image: [{}, asset, {}, dropped] }, { image: { maxFiles: 1 } }), { sources: { image: asset }, dropped: [dropped] });
});

test('display-only sources retain consent, required slots and model-switch accounting', () => {
  for (const source of [{ id: 'asset' }, { label: 'Photo', previewUrl: 'blob:photo' }]) {
    const media = { image: { required: true, maxFiles: 1 } };
    const sources = { image: [{}, source] };
    assert.deepEqual(generationSourceState(media, sources), { needsReattach: false, overLimit: false, hasSource: true, missingSource: false });
    assert.deepEqual(sourcesForModel(sources, media), { sources: { image: source }, dropped: [] });
    assert.deepEqual(sourcesForModel(sources, {}), { sources: {}, dropped: [source] });
    assert.equal(hasUnsupportedSources({}, sources), true);
    assert.equal(generationSourceState(media, { image: [source, source] }).overLimit, true);
  }
  for (const source of [{}, null, undefined]) {
    assert.equal(generationSourceState({ image: { required: true } }, { image: [source] }).missingSource, true);
    assert.equal(hasUnsupportedSources({}, { image: [source] }), false);
  }
});
