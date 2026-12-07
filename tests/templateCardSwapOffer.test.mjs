import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { loadTemplateSwapClip, loadTemplateSwapRow } from '../lib/templateSwapClipGate.js';
import { catalog, manifest, id as fixtureId, registry as fixtureRegistry } from './fixtures/templateSwapClips.mjs';
import { templateCardOffer, swapOfferName, parseTemplateSwapPrices } from '../app/veyrnox/_lib/templateCardOffer.js';
import { MODELS } from '../app/veyrnox/_lib/tokens.js';
import { SWAP_MODEL_NAMES } from '../app/veyrnox/_lib/templateSwapOffer.js';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) { return next(s === 'next/server' ? 'next/server.js' : s,c); }`));
const { GET } = await import('../app/api/catalog/route.js');

// QA 2026-12-06: Midnight Sports Drive's card said "Kling 3.0 (image-to-video) · 270 credits" while its page said
// "Kling O1 · Reference", "Cost: 203 credits". A live swap template is charged the swap offer, so the card must show it.
const swapPreset = { id: fixtureId, kind: 'video', model: 'Kling 3.0 (image-to-video)', modelId: 'kling-3.0-i2v', durationSeconds: 5, credits: 270 };

test('a live swap template: the card shows the same price and model name as the template page', async () => {
  const on = { MULTI_REFERENCE_ENABLED: 'true', TEMPLATE_SWAP_CLIP_ENABLED: 'true' };
  const deps = { env: on, registry: fixtureRegistry, readManifest: async () => manifest, read: async () => catalog };
  const detail = (await loadTemplateSwapClip(fixtureId, {}, deps)).template;
  const swaps = parseTemplateSwapPrices({ items: (await loadTemplateSwapRow(fixtureRegistry, {}, deps)).map(item => ({ ...item, model: detail.model })) });
  const card = templateCardOffer(swapPreset, MODELS, swaps);
  assert.equal(card.credits, detail.credits);
  assert.equal(card.model, swapOfferName(detail.model, MODELS));
  assert.equal(card.model, 'Kling O1 · Reference');
});

test('no live swap: the card keeps the template model and catalog price; unknown swap state shows no price', () => {
  const base = templateCardOffer(swapPreset, MODELS, new Map());
  assert.equal(base.model, 'Kling 3.0 (image-to-video)');
  assert.ok(Number.isInteger(base.credits));
  const pending = templateCardOffer({ ...swapPreset, id: 'community-midnight-sports-drive' }, MODELS, null);
  assert.deepEqual(pending, { credits: null, model: null, pending: true, showDuration: false }, 'a registered swap id waits for the server instead of showing the wrong price');
  const plain = templateCardOffer({ ...swapPreset, id: 'not-a-swap' }, MODELS, null);
  assert.equal(plain.model, 'Kling 3.0 (image-to-video)');
});

test('parseTemplateSwapPrices drops nonsense and keeps only positive whole prices', () => {
  const parsed = parseTemplateSwapPrices({ items: [{ id: 'a', credits: 203, model: 'kling-o1-reference' }, { id: 'b', credits: 0, model: 'x' }, { id: 3, credits: 5 }, null] });
  assert.deepEqual([...parsed], [['a', { credits: 203, model: 'kling-o1-reference' }]]);
  for (const bad of [null, {}, { items: 'x' }]) assert.equal(parseTemplateSwapPrices(bad).size, 0);
});

test('/api/catalog?template_swaps=1 is anonymous and empty with the switch off', async t => {
  for (const key of ['TEMPLATE_SWAP_CLIP_ENABLED', 'MULTI_REFERENCE_ENABLED', 'APP_RUNTIME_FLAGS']) delete process.env[key];
  t.mock.method(globalThis, 'fetch', async () => assert.fail('no network while the switch is off'));
  const response = await GET({ url: 'https://site.test/api/catalog?template_swaps=1', get headers() { assert.fail('identity read'); } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { items: [] });
  assert.equal(response.headers.get('cache-control'), 'public, max-age=30, s-maxage=60');
});

test('the template page names the swap model with the same function the card uses', () => {
  const boundary = readFileSync(new URL('../app/veyrnox/_components/TemplateSwapBoundary.js', import.meta.url), 'utf8');
  const card = readFileSync(new URL('../app/veyrnox/_components/PresetCard.js', import.meta.url), 'utf8');
  assert.match(boundary, /swapOfferName\(/);
  assert.match(card, /templateCardOffer\(/);
});

test('the phone-safe swap model name equals the bundled model list', () => {
  for (const [id, name] of Object.entries(SWAP_MODEL_NAMES)) assert.equal(MODELS.find(model => model.id === id)?.name, name, id);
  assert.equal(swapOfferName('kling-o1-reference', new Map([['kling-o1-reference', { id: 'kling-o1-reference', name: 'Live name' }]])), 'Live name');
});

test('a template card names the model it runs on, the same name its page shows (QA: Trick Or Skin said Kling 3.0 · I2V)', async () => {
  const { templateDetail } = await import('../lib/clientTemplates.js');
  const { templateModelName } = await import('../app/veyrnox/_lib/templateCardOffer.js');
  const preset = templateDetail('trick-or-skin');
  const { templateModelId } = await import('../app/veyrnox/_lib/tokens.js');
  const runsOn = MODELS.find(model => model.id === templateModelId(preset));
  assert.ok(runsOn, 'the template names a bundled model');
  assert.equal(templateModelName(preset), runsOn.name);
  assert.equal(templateCardOffer(preset, MODELS, new Map()).model, runsOn.name);
  const page = readFileSync(new URL('../app/veyrnox/presets/[id]/page.js', import.meta.url), 'utf8');
  assert.match(page, /templateModelName\(template\)/);
});
