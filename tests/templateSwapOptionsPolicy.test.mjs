import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { loadTemplateSwapDispatch, loadSwapOptionList } from '../lib/templateSwapClipGate.js';
import { swapOptionList, SWAP_OPTION_NAMES, templateSwapOptionsOn } from '../lib/templateSwapOptions.js';
import { TEMPLATE_SWAP_CRUN_MODEL as SD, TEMPLATE_SWAP_CRUN_V4_MODEL as V4, TEMPLATE_SWAP_CRUN_V4_CREDITS as CREDITS, TEMPLATE_SWAP_CRUN_V4_ENDPOINT as V4_ENDPOINT } from '../lib/privateModelIds.js';
import { PROVIDER_COST_PER_CREDIT } from '../lib/creditUnit.js';
import { fetchSwapOffer } from '../app/veyrnox/_lib/templateSwapOwnOffer.mjs';
import { source as clipSource, registry } from './fixtures/templateSwapClips.mjs';

const ON = { APP_RUNTIME_FLAGS: JSON.stringify({ templateSwapOptions: true }) };
const pub = { id: 'kling-o1-reference', provider: 'fal', modality: 'video-to-video', credits_5s: 203 };
const row = (id, endpoint, credits_5s, over = {}) => ({ id, provider: 'crun', provider_endpoint: endpoint, modality: 'video-to-video', credits_5s, gated_flag: false, active: true, ...over });
const sd = row(SD, 'crun:kling/o1-r2v', 203), v4 = row(V4, V4_ENDPOINT, 255);
const clip = { template: { id: registry[0] }, source: clipSource, modelRow: pub };
const reading = rows => async () => rows;
const root = new URL('..', import.meta.url).pathname;
const walk = dir => readdirSync(dir).flatMap(name => {
  const path = join(dir, name);
  if (statSync(path).isDirectory()) return name === 'node_modules' || name.startsWith('.') ? [] : walk(path);
  return /\.(m?js|jsx?|ts|tsx|json|jsonc)$/.test(name) ? [path] : [];
});

test('S7 the v4 price in code equals the v4 row in migration 0700, which is 255 and has no free allowance', () => {
  assert.equal(CREDITS, 255);
  const sql = readFileSync(join(root, 'packages/db/schema/supabase/0700_kling_fast_swap_rows.sql'), 'utf8');
  assert.match(sql, /\('kling-v4-swap-crun', 'Kling 4\.0 · Reference', 'crun', 'crun:kling\/v4-r2v', 'video-to-video', 255,/);
  assert.match(sql, /credits_5s = 255 AND provider_cost_per_unit = 0\.8252/);
  assert.doesNotMatch(sql, /kling-v4-swap-crun'[^;]*free_allowance_per_day\s*=\s*[1-9]/);
});

test('S7 the v4 and O1 private ids are distinct, so each job records the row it was admitted on', () => {
  assert.notEqual(V4, SD);
});

test('S8 the option list has only public fields, names from the server map, and no provider, endpoint or private id', () => {
  const list = swapOptionList({ v4Offered: true, v4Credits: 255, o1Credits: 203 });
  assert.deepEqual(list, [
    { key: 'v4', name: 'Kling 4.0', credits: 255, default: true },
    { key: 'o1', name: 'Kling O1 · Reference', credits: 203, default: false },
  ]);
  assert.deepEqual(SWAP_OPTION_NAMES, { v4: 'Kling 4.0', o1: 'Kling O1 · Reference' });
  const text = JSON.stringify(list);
  for (const leak of ['crun', 'kling/', 'kling-v4-swap', 'kling-o1-swap', '"provider', 'endpoint', '"fal"']) assert.equal(text.includes(leak), false, leak);
});

test('C1/C2 with the switch on, v4 is listed first and is the default; a clip v4 refuses lists O1 only at 203', async () => {
  assert.equal(templateSwapOptionsOn(ON), true);
  const list = await loadSwapOptionList(clip, {}, { env: ON, read: reading([sd, v4]) });
  assert.deepEqual(list.map(o => [o.key, o.credits, o.default]), [['v4', 255, true], ['o1', 203, false]]);
  const refused = await loadSwapOptionList({ ...clip, source: { ...clipSource, seconds: 5.01, videoSeconds: 5.01 } }, {}, { env: ON, read: reading([sd, v4]) });
  assert.deepEqual(refused, [{ key: 'o1', name: 'Kling O1 · Reference', credits: 203, default: true }]);
  const dark = await loadSwapOptionList(clip, {}, { env: ON, read: reading([sd, { ...v4, active: false }]) });
  assert.deepEqual(dark.map(o => o.key), ['o1']);
});

test('C5 with the switch off, no option list is sent and the key is ignored: every answer is as before', async () => {
  assert.equal(templateSwapOptionsOn({}), false);
  assert.equal(await loadSwapOptionList(clip, {}, { env: {}, read: reading([sd, v4]) }), null);
  assert.equal((await loadTemplateSwapDispatch(pub, {}, { env: {}, option: 'v4', read: reading([sd, v4]) })).row.id, SD);
});

test('S9 the account setting, its hashes and the pilot module are gone from the code', () => {
  assert.equal(existsSync(join(root, 'lib/templateSwapPilot.js')), false);
  const hits = walk(join(root, 'lib')).concat(walk(join(root, 'app')))
    .filter(file => /templateSwapRoute|templateSwapPilot|TEMPLATE_SWAP_PILOT/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(hits, []);
});

test('S9 a signed-in account gets the public offer only; the server never reads a per-account setting', async () => {
  const seen = [];
  const offer = await fetchSwapOffer('clip', { token: async () => 'token', fetcher: async url => { seen.push(url); return { status: 200, json: async () => ({ id: 'clip' }) }; } });
  assert.ok(seen.every(url => !url.includes('/offer')), 'no /offer call');
  assert.ok(seen.length >= 1);
  assert.equal(offer === undefined, false);
});

test('S10 the /offer route is removed: its file is gone and no client still calls it', () => {
  assert.equal(existsSync(join(root, 'app/api/v1/template-swaps')), false);
  const callers = walk(join(root, 'app')).filter(file => readFileSync(file, 'utf8').includes('/offer`'));
  assert.deepEqual(callers, []);
});

test('C9 the v4 price covers the supplier cost with headroom at 255 and fails at 254', () => {
  const cost = 0.8252;
  assert.equal(PROVIDER_COST_PER_CREDIT, 0.003245);
  assert.ok(255 * PROVIDER_COST_PER_CREDIT >= cost, '255 covers $0.8252');
  assert.ok(254 * PROVIDER_COST_PER_CREDIT < cost, '254 does not');
  const headroom = (255 * PROVIDER_COST_PER_CREDIT - cost) / cost;
  assert.ok(headroom > 0.0025 && headroom < 0.003, `headroom ${(headroom * 100).toFixed(2)}%`);
});
