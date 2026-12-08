import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import * as offers from '../app/veyrnox/_lib/templateCardOffer.js';
import { MODELS, templateModelId } from '../app/veyrnox/_lib/tokens.js';
import { templateDetail } from '../lib/clientTemplates.js';
import { templateCatalogCredits } from '../app/veyrnox/_lib/templateCatalogPrice.js';
import { loadTemplateSwapRow } from '../lib/templateSwapClipGate.js';
import { catalog, manifest, registry } from './fixtures/templateSwapClips.mjs';
const preset = { id: 'community-midnight-sports-drive', name: 'Midnight Sports Drive', kind: 'video', modelId: 'kling-3.0-i2v', model: 'stale label', durationSeconds: 10, credits: 270 };
const swaps = new Map([[preset.id, { credits: 203, model: 'kling-o1-reference' }]]);
const source = path => readFileSync(path, 'utf8');

test('all card helpers use swap offers, omit base duration, and wait on unknown or unavailable swaps', () => {
  for (const offer of [s => offers.templateCardOffer(preset, MODELS, s), s => offers.templateReadyCardOffer(preset, {}, s, MODELS)]) {
    assert.deepEqual(offer(swaps), { credits: 203, model: 'Kling O1 · Reference', showDuration: false });
    for (const unknown of [null, 'unavailable']) assert.deepEqual(offer(unknown), { credits: null, model: null, pending: true, showDuration: false });
    assert.equal(offer(new Map()).showDuration, true);
    assert.ok(offer(new Map()).credits > 0);
  }
});

test('ready cards use catalog-derived prices and model ids, including Trick Or Skin', () => {
  const detail = templateDetail('trick-or-skin');
  const item = { ...detail, modelId: templateModelId(detail), model: 'stale label' };
  const prices = { [item.modelId]: 57 };
  const offer = offers.templateReadyCardOffer(item, prices, new Map(), MODELS);
  assert.equal(offer.credits, templateCatalogCredits(item, prices));
  assert.equal(offer.model, 'Seedance 2.0 · Photo');
  assert.equal(offers.templateCardOffer(detail, MODELS, new Map()).model, offer.model);
  assert.equal(offers.templateReadyCardOffer({ id: 'unknown', modelId: 'unknown', model: 'Fallback', credits: 42 }, {}, null).model, 'Fallback');
});

test('ReadyCard and Home showcase wire the shared offers and keep pending cards openable', () => {
  const ready = source('app/veyrnox/_components/TemplateCatalog.js');
  assert.match(ready, /templateReadyCardOffer\(/);
  assert.match(ready, /useTemplateSwapPrices\(/);
  const card = ready.slice(ready.indexOf('function ReadyCard'), ready.indexOf('function ProviderCard'));
  assert.doesNotMatch(card, /\{item\.model\}/);
  assert.match(card, /offer\.pending/);
  assert.match(source('app/veyrnox/_sections/showcase.js'), /ShowcaseTemplateCard/);
  const home = source('app/veyrnox/_components/ShowcaseTemplateCard.js');
  assert.match(home, /templateCardOffer\(/);
  assert.match(home, /useTemplateSwapPrices\(/);
  assert.doesNotMatch(home, /\{preset\.model\}/);
});

test('standard and roller rendered cards name the swap instead of the base duration', () => {
  const f = fixture('en', '/presets', { moduleMocks: { '../_lib/useTemplateSwapPrices.js': { useTemplateSwapPrices: () => swaps } } });
  const Card = f.load('app/veyrnox/_components/PresetCard.js').PresetCard;
  for (const variant of ['standard', 'roller']) {
    const html = f.render(React.createElement(Card, { preset, catalog: MODELS, variant }));
    assert.match(html, /Kling O1 · Reference/);
    assert.match(html, /203/);
    assert.doesNotMatch(html, /10s|stale label/);
  }
});

for (const failure of ['missing-manifest', 'database', 'malformed-catalog']) test(`swap projection: ${failure} is 503 no-store; curated row stays 200 empty`, async () => {
  const deps = { env: { MULTI_REFERENCE_ENABLED: 'true', TEMPLATE_SWAP_CLIP_ENABLED: 'true' }, registry,
    readManifest: async () => failure === 'missing-manifest' ? null : manifest,
    read: async () => { if (failure === 'database') throw Error('vendor secret'); return failure === 'malformed-catalog' ? null : catalog; } };
  const f = fixture('en', '/', { moduleMocks: {
    'next/server': { NextResponse: { json: Response.json } },
    '../../../lib/templateSwapClipGate.js': { loadTemplateSwapRow: (_ids, cfg, opts) => loadTemplateSwapRow(registry, cfg, { ...opts, ...deps }) },
  } });
  const { GET } = f.load('app/api/catalog/route.js');
  const response = await GET({ url: 'https://test/api/catalog?template_swaps=1' });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { error: 'template_swaps_unavailable' });
  const row = await GET({ url: 'https://test/api/catalog?template_swap_row=1' });
  assert.equal(row.status, 200);
  assert.deepEqual(await row.json(), { items: [] });
});

test('swap cache dedupes, expires after 60s, broadcasts refreshes and never caches errors', async () => {
  const { createTemplateSwapPriceStore } = await import('../app/veyrnox/_lib/templateSwapPriceStore.js');
  let now = 0, calls = 0, fail = false;
  const store = createTemplateSwapPriceStore({ now: () => now, fetcher: async () => {
    calls++;
    return fail ? new Response('', { status: 503 }) : Response.json({ items: [{ id: preset.id, credits: calls, model: 'kling-o1-reference' }] });
  } });
  const seen = [];
  const unsubscribe = store.subscribe(value => seen.push(value));
  const first = store.load();
  assert.equal(store.load(), first);
  await first;
  now = 59999; await store.load(); assert.equal(calls, 1);
  now = 60000; await store.load(); assert.equal(calls, 2);
  assert.equal(seen.at(-1).get(preset.id).credits, 2);
  now = 120000; fail = true; assert.equal(await store.load(), 'unavailable');
  assert.equal(store.snapshot(), 'unavailable');
  fail = false; await store.load(); assert.equal(calls, 4);
  unsubscribe();
  assert.match(source('app/veyrnox/_lib/useTemplateSwapPrices.js'), /addEventListener\('focus'/);
});

test('swap cache keeps publishing its previous map throughout an expiry refetch', async () => {
  const { createTemplateSwapPriceStore } = await import('../app/veyrnox/_lib/templateSwapPriceStore.js');
  let now = 0, finish;
  const store = createTemplateSwapPriceStore({ now: () => now, fetcher: () => new Promise(resolve => { finish = resolve; }) });
  const seen = [];
  store.subscribe(value => seen.push(value));
  const first = store.load();
  assert.equal(store.snapshot(), null);
  await Promise.resolve();
  finish(Response.json({ items: [{ id: preset.id, credits: 203, model: 'kling-o1-reference' }] }));
  const previous = await first;
  now = 60000;
  seen.length = 0;
  const refresh = store.load();
  assert.equal(store.snapshot(), previous);
  assert.equal(store.load(), refresh, 'focus while refetching reuses the request');
  await Promise.resolve();
  assert.equal(store.snapshot(), previous);
  assert.deepEqual(seen, [previous]);
  finish(new Response('', { status: 503 }));
  assert.equal(await refresh, 'unavailable', 'an expired value cannot conceal a failed refetch');
  const retry = store.load();
  assert.equal(store.snapshot(), previous, 'retry retains the last success rather than publishing null');
  await Promise.resolve();
  finish(Response.json({ items: [] }));
  assert.equal((await retry).size, 0, 'a successful empty map replaces the stale offer');
});

for (const failure of ['network', 'timeout', 'invalid-json']) test(`swap cache ${failure} is unavailable and retries`, async () => {
  const { createTemplateSwapPriceStore } = await import('../app/veyrnox/_lib/templateSwapPriceStore.js');
  let calls = 0;
  const store = createTemplateSwapPriceStore({ fetcher: async (_url, { signal }) => {
    assert.ok(signal instanceof AbortSignal);
    if (++calls > 1) return Response.json({ items: [] });
    if (failure === 'invalid-json') return new Response('invalid');
    throw new DOMException('failed', failure === 'timeout' ? 'TimeoutError' : 'NetworkError');
  } });
  assert.equal(await store.load(), 'unavailable');
  assert.equal((await store.load()).size, 0, 'a successful empty answer means switch off');
});

test('ReadyCard and Home render resolved models and prices, and pending ready cards keep their link', async () => {
  const { translator } = await import('../lib/i18n/translate.mjs');
  const { default: messages } = await import('../lib/i18n/messages/app/en/template-catalog.mjs');
  const f = fixture('en', '/app/templates', { expose: { 'app/veyrnox/_components/TemplateCatalog.js': ['ReadyCard'] },
    moduleMocks: { '../_lib/useTemplateSwapPrices.js': { useTemplateSwapPrices: () => swaps } } });
  const Ready = f.load('app/veyrnox/_components/TemplateCatalog.js').ReadyCard;
  const Home = f.load('app/veyrnox/_components/ShowcaseTemplateCard.js').ShowcaseTemplateCard;
  const t = translator('en', messages);
  for (const template of [preset, templateDetail('trick-or-skin')]) {
    const item = { ...template, modelId: templateModelId(template) };
    const offer = offers.templateReadyCardOffer(item, Object.fromEntries(MODELS.map(model => [model.id, model.credits])), swaps, MODELS);
    const html = f.render(React.createElement(Ready, { item, offer, t, badge: 'Ready' }));
    const home = f.render(React.createElement(Home, { preset: template, catalog: MODELS }));
    assert.ok(html.includes(offer.model));
    assert.ok(home.includes(offer.model));
    assert.ok(home.includes(String(offer.credits)));
    if (template.id === preset.id) {
      assert.doesNotMatch(html, /10s|stale label/);
      assert.match(home, /class="sr-only">Open Midnight Sports Drive template · 203 credits/);
    }
  }
  const pending = f.render(React.createElement(Ready, { item: preset, offer: offers.templateReadyCardOffer(preset, {}, null), t }));
  assert.match(pending, /href="\/presets\/community-midnight-sports-drive"/);
  assert.match(pending, /—/);
  assert.doesNotMatch(pending, /270|disabled/);
});
