import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchSwapOffer } from '../app/veyrnox/_lib/templateSwapOwnOffer.mjs';

const offer = { id: 'clip', model: 'kling-o1-reference', credits: 203, images: 2, durationSeconds: 5, role: 'the lead' };
const own = { ...offer, credits: 255 };
const ask = (answer, { token = async () => 'tok', calls = [] } = {}) => fetchSwapOffer('clip', { token, fetcher: async (url, init) => {
  calls.push([url, init]);
  if (url.startsWith('/api/catalog')) return { status: 200, json: async () => offer };
  if (answer instanceof Error) throw answer;
  return answer;
} });
const reply = (status, body) => ({ status, json: async () => body });

test('signed out: only the public offer is read, exactly as before', async () => {
  for (const token of [undefined, async () => null, async () => { throw Error('expired'); }]) {
    const calls = [];
    const got = await fetchSwapOffer('clip', { token, fetcher: async (url, init) => { calls.push([url, init]); return reply(200, offer); } });
    assert.deepEqual(got, offer);
    assert.deepEqual(calls.map(([url]) => url), ['/api/catalog?template_swap=clip']);
  }
});

test('signed in: the account price replaces the public one, and no own price keeps the public one', async () => {
  const calls = [];
  assert.equal((await ask(reply(200, { offer: own }), { calls })).credits, 255);
  const mine = calls.find(([url]) => url.startsWith('/api/v1/'));
  assert.equal(mine[0], '/api/v1/template-swaps/clip/offer');
  assert.equal(mine[1].headers.Authorization, 'Bearer tok');
  assert.equal(mine[1].cache, 'no-store');
  assert.deepEqual(await ask(reply(200, { offer: null })), offer);
});

test('a refused template is not offered; any other failure shows the public price, which the server still checks', async () => {
  assert.equal(await ask(reply(404, { error: 'template_swap_not_found' })), null);
  for (const answer of [reply(401, {}), reply(403, {}), reply(500, {}), reply(503, {}), reply(200, {}), reply(200, null), reply(200, { offer: { ...own, credits: 'x' } }), reply(200, { offer: { ...own, id: 'other' } }), Error('offline')]) {
    assert.deepEqual(await ask(answer), offer);
  }
});

test('the template page asks with the session it already holds', () => {
  const hook = readFileSync(new URL('../app/veyrnox/_lib/useTemplateSwapAvailable.js', import.meta.url), 'utf8');
  assert.match(hook, /fetchSwapOffer\(id, \{ token: .*getStoredSession\(\).*getFreshAccessToken\(\)/);
  assert.match(hook, /onSessionChange/);
});
