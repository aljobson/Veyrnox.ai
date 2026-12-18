// KLING-V4-DEFAULT-01 (C6, website): the swap offer carries the server's option list; the name and price shown and sent are the selected option's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchSwapAvailability, swapRequest } from '../app/veyrnox/_lib/templateSwapClient.mjs';
import { parseTemplateSwapPrices } from '../app/veyrnox/_lib/templateSwapOffer.js';
import { swapModelNameFor } from '../lib/templateSwapOptions.js';

const base = { id: 'tpl-1', model: 'kling-o1-reference', credits: 203, durationSeconds: 5, role: 'bride', images: 2 };
const v4First = [{ key: 'v4', name: 'Kling 4.0', credits: 255, default: true }, { key: 'o1', name: 'Kling O1 · Reference', credits: 203, default: false }];
const o1Only = [{ key: 'o1', name: 'Kling O1 · Reference', credits: 203, default: true }];
const refs = [{ slot: 'image', origin: 'upload', key: 'a' }, { slot: 'image', origin: 'upload', key: 'b' }];
const fetcher = body => async () => ({ status: 200, json: async () => body });

test('switch off: the offer and the request are unchanged (no option fields)', async () => {
  const offer = await fetchSwapAvailability('tpl-1', fetcher(base));
  assert.deepEqual(offer, base);
  const req = swapRequest(offer, 'key-aaaaaaaa', refs);
  assert.equal('swap_option' in req, false);
  assert.equal('confirmed_credits' in req, false);
  assert.equal(req.max_charge_credits, 203);
});

test('switch on: Kling 4.0 is the default name, price and key; the request names them', async () => {
  const offer = await fetchSwapAvailability('tpl-1', fetcher({ ...base, credits: 203, options: v4First }));
  assert.equal(offer.name, 'Kling 4.0');
  assert.equal(offer.credits, 255);
  assert.equal(offer.swapOption, 'v4');
  const req = swapRequest(offer, 'key-aaaaaaaa', refs);
  assert.equal(req.swap_option, 'v4');
  assert.equal(req.confirmed_credits, 255);
  assert.equal(req.max_charge_credits, 255);
});

test('O1-only clip: the offer is O1 at 203 and the request names O1', async () => {
  const offer = await fetchSwapAvailability('tpl-1', fetcher({ ...base, options: o1Only }));
  assert.equal(offer.name, 'Kling O1 · Reference');
  assert.equal(offer.credits, 203);
  assert.equal(swapRequest(offer, 'key-aaaaaaaa', refs).swap_option, 'o1');
});

test('malformed option list fails closed (no offer)', async () => {
  assert.equal(await fetchSwapAvailability('tpl-1', fetcher({ ...base, options: [{ key: 'v3', name: 'x', credits: 1, default: true }] })), null);
  assert.equal(await fetchSwapAvailability('tpl-1', fetcher({ ...base, options: v4First.map(o => ({ ...o, default: true })) })), null);
  assert.equal(await fetchSwapAvailability('tpl-1', fetcher({ ...base, options: [] })), null);
});

test('a request whose option or price does not match the offer is refused before sending', async () => {
  const offer = await fetchSwapAvailability('tpl-1', fetcher({ ...base, options: v4First }));
  assert.throws(() => swapRequest({ ...offer, credits: 203 }, 'key-aaaaaaaa', refs), /invalid_swap_request/);
  assert.throws(() => swapRequest({ ...offer, swapOption: 'x' }, 'key-aaaaaaaa', refs), /invalid_swap_request/);
});

test('the card price list uses the selected option name and price', () => {
  const prices = parseTemplateSwapPrices({ items: [{ id: 'tpl-1', credits: 203, model: 'kling-o1-reference', options: v4First }, { id: 'tpl-2', credits: 203, model: 'kling-o1-reference', options: [{ key: 'v3', name: 'x', credits: 1, default: true }] }] });
  assert.deepEqual(prices.get('tpl-1'), { credits: 255, model: 'kling-o1-reference', name: 'Kling 4.0' });
  assert.equal(prices.has('tpl-2'), false);
});

test('a job that ran on the Kling 4.0 row is named for the server row; other jobs are not', () => {
  assert.equal(swapModelNameFor('kling-v4-swap-crun'), 'Kling 4.0');
  assert.equal(swapModelNameFor('kling-o1-swap-crun'), null);
});
