import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { fromApi } from '../app/veyrnox/_lib/useCatalog.js';
import { shelves } from '../app/veyrnox/_lib/studioShelves.js';
import { portraits, portraitOffer, trendingPortraits } from '../app/veyrnox/_lib/studioPortraits.mjs';
import { jobHistoryLabels } from '../app/veyrnox/_lib/templatePromptVisibility.js';
import { templateInputs, templateRun, submitTemplate } from '../app/veyrnox/_lib/templateGenerate.js';

const [model] = fromApi([{
  id: 'nano-banana-pro-edit-a2', name: 'Photo', credits: 12, modality: 'image-to-image',
  capabilities: {
    inputs: { prompt: { max: 20000 }, aspect_ratio: { values: ['auto', '9:16', '1:1'] } },
    media: { image: { required: true, maxFiles: 8 } },
    resolutionTiers: { base: '1440p', options: [
      { id: '1080p', label: '1K', multiplier: 1 }, { id: '1440p', label: '2K', multiplier: 1 },
      { id: '4k', label: '4K', multiplier: 1.25 },
    ] },
  },
}]);

test('four stills in Trending, with working covers and the old motion links preserved', () => {
  const video = shelves.find(([id]) => id === 'trending')[1];
  const mixed = trendingPortraits(video);
  assert.deepEqual([1, 3, 6, 9].map(index => mixed[index]), portraits);
  assert.equal(new Set(mixed.map(item => item.id)).size, mixed.length);
  assert.ok(video.every(card => card.src && card.href));
  for (const card of portraits) {
    assert.equal(new URL(card.href, 'https://veyrnox.ai').searchParams.get('studioCard'), card.id);
    const bytes = readFileSync(new URL('../public' + card.poster, import.meta.url));
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    assert.ok(bytes.length > 10000);
    assert.deepEqual(portraitOffer(card, [model]).tiers.map(item => item.price), [12, 12, 15]);
    for (const overrides of [{ gated: true }, { media: {} }, { aspects: [] }, { takesPrompt: false }, { credits: 0 }]) {
      assert.equal(portraitOffer(card, [{ ...model, ...overrides }]), null);
    }
  }
  assert.equal(portraitOffer(portraits[0], [{ ...model, media: { image: { required: true, maxFiles: 1 } } }]), null);
});

test('portrait layouts keep the recipe hidden, default to 1K and wait for consent and all required photos', () => {
  const f = fixture('en', '/app/templates', { moduleMocks: {
    './TemplateGenerate': { TemplateGenerate: props => React.createElement('button', {
      disabled: props.preparing, 'data-tier': props.preset.portraitTier, 'data-count': props.requiredCount,
    }, props.unitCost + ' cr') },
  } });
  const { StudioPortrait } = f.load('app/veyrnox/_components/StudioPortrait.js');
  for (const card of portraits) {
    const html = f.render(React.createElement(StudioPortrait, { card, catalog: { models: [model], live: true } }));
    assert.equal((html.match(/type="file"/g) || []).length, card.slots.length);
    assert.ok(card.slots.every(label => html.includes(label)));
    assert.match(html, /disabled="" data-tier="1080p"/);
    assert.match(html, /12 cr/);
    assert.doesNotMatch(html, /low-poly|facial proportions/);
  }
});

test('image generation carries the ordered files, ratio, tier, consent and exact ceiling into the ordinary gateway', async () => {
  for (const card of portraits) {
    const offer = portraitOffer(card, [model]);
    for (const tier of offer.tiers) {
      const preset = { ...card, portraitTier: tier.id };
      const inputs = templateInputs(preset, model, { prompt: card.prompt, aspect: card.aspect, aspectOptions: model.aspects, withPhoto: true });
      const references = card.slots.map((_, i) => ({ slot: 'image', origin: 'upload', key: 'input-' + i }));
      const run = templateRun(null, 'sample', tier.price, () => 'example');
      let body;
      const result = await submitTemplate({ model, run, preset, inputs, quote: { ceilings: [tier.price] }, deps: {
        sources: async () => ({ references }), onJob() {},
        gatewayFetch: async (path, options) => {
          assert.equal(path, '/generations');
          body = JSON.parse(options.body);
          return { job_id: 'sample' };
        },
      } });
      assert.equal(result.error, null);
      assert.deepEqual(body.references, references);
      assert.equal(body.consent, true);
      assert.equal(body.max_charge_credits, tier.price);
      assert.equal(body.inputs.aspect_ratio, card.aspect);
      assert.equal(body.inputs.resolution ?? model.resolutionTiers.base, tier.id);
      assert.equal(body.inputs.prompt, card.prompt);
      assert.equal(jobHistoryLabels(preset, card.prompt).prompt, card.name);
    }
  }
});
