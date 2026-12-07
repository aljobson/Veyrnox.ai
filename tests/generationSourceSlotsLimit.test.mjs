import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SLOT_FILES } from '../lib/multiReference.mjs';
import { publicSlotMax, sourcesForModel } from '../lib/generationSourceSlots.mjs';

test('the slot ceiling in generationSourceSlots matches multiReference.mjs', () => {
  assert.equal(publicSlotMax({ maxFiles: MAX_SLOT_FILES + 5 }), MAX_SLOT_FILES);
});

test('switching models compacts empty positions before applying the target limit', () => {
  const asset = { assetId: 'a' }, dropped = { assetId: 'b' };
  assert.deepEqual(sourcesForModel({ image: [{}, asset] }, { image: { maxFiles: 1 } }), { sources: { image: asset }, dropped: [] });
  assert.deepEqual(sourcesForModel({ image: [{}, asset, {}, dropped] }, { image: { maxFiles: 1 } }), { sources: { image: asset }, dropped: [dropped] });
});
