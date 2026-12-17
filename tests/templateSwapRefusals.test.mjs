import test from 'node:test';
import assert from 'node:assert/strict';
import { reduceAttempt, swapErrorKey, OFFER_REFRESH_CODES } from '../app/veyrnox/_lib/templateSwapClient.mjs';
import { createSwapStore } from '../app/veyrnox/_lib/templateSwapStore.mjs';
import { createSwapActions } from '../app/veyrnox/_lib/templateSwapActions.mjs';

// KLING-V4-DEFAULT-01 (D7): a refusal about the model key or the confirmed price happens before any debit, so the attempt is
// not charged, and the page reads the offer again so the person sees the current model and price.
const KEY_AND_PRICE = ['model_key_unavailable', 'model_key_invalid', 'confirmed_credits_required', 'credit_confirmation_mismatch'];
const offer = { id: 'test', model: 'kling-o1-reference', credits: 47 };
const pngs = () => [new Blob(['front'], { type: 'image/png' }), new Blob(['crop'], { type: 'image/png' })];

for (const code of KEY_AND_PRICE) {
  test(`D7: ${code} before any answer is not charged, and maps to a fitting message`, () => {
    const next = reduceAttempt({}, { error: { code, status: 400 } });
    assert.equal(next.state, 'not_charged'); assert.equal(next.errorCode, code);
    assert.equal(next.uncertain, undefined);
    assert.ok(OFFER_REFRESH_CODES.has(code), 'the offer is read again');
    assert.match(swapErrorKey(code), /^presets\.swap\.(unavailable|price_changed)$/);
  });
}

test('D7: an attempt already marked uncertain stays unknown after a key or price refusal', () => {
  for (const code of KEY_AND_PRICE) {
    const next = reduceAttempt({ uncertain: true, state: 'unknown' }, { error: { code, status: 400 } });
    assert.equal(next.state, 'unknown', code); assert.equal(next.uncertain, true, code);
  }
});

test('D7: the existing price refusal keeps its message and refresh', () => {
  assert.equal(reduceAttempt({}, { error: { code: 'price_changed', status: 409 } }).state, 'not_charged');
  assert.equal(swapErrorKey('price_changed'), 'presets.swap.price_changed');
  assert.ok(OFFER_REFRESH_CODES.has('price_changed'));
});

test('D7: a key refusal from the submit reads the offer again and leaves the attempt not charged', async () => {
  const refreshed = [];
  const store = createSwapStore({ revoke: () => {} }); store.session('A');
  let key = 0;
  const actions = createSwapActions(store, { makeKey: () => `key-${++key}`, processPhoto: async () => ({ files: pngs() }),
    upload: async () => 'upload-1', gateway: async () => { throw { code: 'model_key_unavailable', status: 400 }; },
    objectURL: () => `blob:${key}`, wait: async () => {}, refreshOffer: id => refreshed.push(id) });
  await actions.choose('test', new Blob(['raw']));
  await actions.submit('test', offer);
  const [attempt] = store.get('test');
  assert.equal(attempt.state, 'not_charged');
  assert.deepEqual(refreshed, ['test']);
});
