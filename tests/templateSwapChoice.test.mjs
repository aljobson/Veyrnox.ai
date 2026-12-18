import test from 'node:test';
import assert from 'node:assert/strict';
import { swapChoiceFor } from '../app/veyrnox/_lib/templateSwapOffer.js';

// KLING-V4-DEFAULT-01 (D11): the template page's choice. Default is Kling 4.0; a pick moves the name, credits and option key together;
// a pick belongs to the template it was made on, so another template (or the same one again after a visit elsewhere) starts on its default.
const OPTIONS = [
  { key: 'v4', name: 'Kling 4.0', credits: 255, default: true },
  { key: 'o1', name: 'Kling O1 · Reference', credits: 203, default: false },
];
const base = (id, options = OPTIONS) => ({ id, model: 'kling-o1-reference', credits: 203, durationSeconds: 5, images: 2, options });
const FALLBACK = 'Kling O1 · Reference';

test('D11: the default is Kling 4.0 with its price and option key', () => {
  const { offer, choice } = swapChoiceFor({ id: 'A', base: base('A'), picked: null, fallbackName: FALLBACK });
  assert.deepEqual({ name: offer.name, credits: offer.credits, swapOption: offer.swapOption }, { name: 'Kling 4.0', credits: 255, swapOption: 'v4' });
  assert.equal(choice.value, 'v4');
  assert.equal(choice.options.length, 2);
});

test('D11: picking Kling O1 moves the name, the credits and the option key together', () => {
  const { offer, choice } = swapChoiceFor({ id: 'A', base: base('A'), picked: { id: 'A', key: 'o1' }, fallbackName: FALLBACK });
  assert.deepEqual({ name: offer.name, credits: offer.credits, swapOption: offer.swapOption }, { name: 'Kling O1 · Reference', credits: 203, swapOption: 'o1' });
  assert.equal(choice.value, 'o1');
});

test('D11: a new template starts on Kling 4.0, even when the last template was set to O1', () => {
  const { offer, choice } = swapChoiceFor({ id: 'B', base: base('B'), picked: { id: 'A', key: 'o1' }, fallbackName: FALLBACK });
  assert.deepEqual({ name: offer.name, credits: offer.credits, swapOption: offer.swapOption, value: choice.value }, { name: 'Kling 4.0', credits: 255, swapOption: 'v4', value: 'v4' });
});

test('D11: coming back to a template after a visit elsewhere also starts on its default', () => {
  const { offer } = swapChoiceFor({ id: 'A', base: base('A'), picked: { id: 'B', key: 'o1' }, fallbackName: FALLBACK });
  assert.equal(offer.swapOption, 'v4');
});

test('D11: a template with one option has no choice and keeps its own name and price', () => {
  const only = [{ key: 'o1', name: 'Kling O1 · Reference', credits: 203, default: true }];
  const { offer, choice } = swapChoiceFor({ id: 'A', base: base('A', only), picked: null, fallbackName: FALLBACK });
  assert.equal(choice, null);
  assert.deepEqual({ name: offer.name, credits: offer.credits, swapOption: offer.swapOption }, { name: 'Kling O1 · Reference', credits: 203, swapOption: 'o1' });
});

test('D11: no offer yet means no offer and no choice', () => {
  assert.deepEqual(swapChoiceFor({ id: 'A', base: null, picked: null, fallbackName: FALLBACK }), { offer: null, choice: null });
});

test('D11: without options the offer keeps the fallback name and the base price', () => {
  const { offer, choice } = swapChoiceFor({ id: 'A', base: { id: 'A', model: 'kling-o1-reference', credits: 203 }, picked: null, fallbackName: FALLBACK });
  assert.deepEqual({ name: offer.name, credits: offer.credits, swapOption: offer.swapOption, choice }, { name: FALLBACK, credits: 203, swapOption: undefined, choice: null });
});
