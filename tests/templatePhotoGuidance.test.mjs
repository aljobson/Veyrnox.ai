import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { readFileSync } from 'node:fs';
import { fixture } from './helpers/publicSiteRender.mjs';
import * as tokens from '../app/veyrnox/_lib/tokens.js';
import { publicTemplateClip } from '../app/veyrnox/_lib/templateClips.js';
import { templateContract } from '../lib/templateContract.js';
import { templatePhotoHints } from '../lib/templateFidelityRuntime.js';

test('slots never render source excerpts and only multiple slots get ordered guidance', () => {
  const f = fixture('en', '/presets/example');
  const Slots = f.load('app/veyrnox/_components/TemplatePhotoSlots.js').TemplatePhotoSlots;
  const contract = templateContract('dreamworks-castle');
  assert.equal(contract.class, 'bound');
  for (const count of [1, 2]) {
    const html = f.render(React.createElement(Slots, { count, hints: templatePhotoHints(contract), files: [], onChange() {}, onBusy() {} }));
    assert.doesNotMatch(html, /REFERENCE@image1|DreamWorks|head to feet/);
    for (const hint of templatePhotoHints(contract).filter(Boolean)) assert.equal(html.includes(hint), false, 'no source excerpt reaches the slot');
    assert.equal(html.includes('a different person or reference'), count > 1);
    assert.match(html, /close up/);
  }
  const full = f.render(React.createElement(Slots, { count: 1, exampleKind: 'fullBody', files: [], onChange() {}, onBusy() {} }));
  assert.match(full, /head to feet/);
  assert.doesNotMatch(readFileSync('app/veyrnox/_components/TemplatePhotoSlots.js', 'utf8'), /hints\[|hints =/);
  for (const path of ['app/veyrnox/_components/UseTemplate.js', 'app/veyrnox/app/create/CreateSources.js']) {
    const source = readFileSync(path, 'utf8');
    assert.doesNotMatch(source, /hints=\{templatePhotoHints/);
    assert.match(source, /exampleKind=/);
  }
});

test('steps describe offered durations and narrow-screen controls have room', async () => {
  const { presetStep } = await import('../lib/i18n/presetSteps.mjs');
  const { translator } = await import('../lib/i18n/translate.mjs');
  const step = 'Generate a 5s or 10s shot, or continue in Film Studio for a longer multi-shot film.';
  const t = translator('en');
  assert.doesNotMatch(presetStep(t, step, [5]), /10s/);
  assert.match(presetStep(t, step, [5]), /5/);
  assert.doesNotMatch(presetStep(t, step, [4, 8]), /10s/);
  assert.match(presetStep(t, step, [5, 10]), /10s/);
  const use = readFileSync('app/veyrnox/_components/UseTemplate.js', 'utf8');
  assert.match(use, /templateOfferedDurations\(model, templateClip\)/);
  assert.doesNotMatch(use, /preset\.steps/);
  assert.match(readFileSync('app/veyrnox/_components/TemplateRecipe.js', 'utf8'), /presetStep\(t, step, stepDurations, showFilmStudio\)/);
  assert.match(use, /isVideo && <div className="col-span-2 min-w-0"/);
});

test('offered durations prefer template clips, then catalog durations, then the default', async () => {
  const { templateOfferedDurations } = await import('../app/veyrnox/_lib/templateOfferedDurations.js');
  assert.deepEqual(templateOfferedDurations({ durations: [5, 10] }, { id: 'clip' }), [5]);
  assert.deepEqual(templateOfferedDurations({ durations: [4, 8] }, null), [4, 8]);
  for (const model of [null, {}, { durations: [] }]) assert.deepEqual(templateOfferedDurations(model, null), [5, 10]);
});

test('recipe SSR renders translated steps exactly once with loading, available and absent swaps', async () => {
  const { templateById } = await import('../app/veyrnox/_lib/templates.js');
  const { translator } = await import('../lib/i18n/translate.mjs');
  const { messagesFor } = await import('../lib/i18n/catalogs.mjs');
  const { presetStep } = await import('../lib/i18n/presetSteps.mjs');
  const preset = templateById('community-parking-lot-recast');
  for (const locale of ['en', 'de']) {
    const t = translator(locale, messagesFor(locale));
    for (const swap of [{ loading: true, offer: null }, { loading: false, offer: { id: preset.id } }, { loading: false, offer: null }]) {
      const f = fixture(locale, `/presets/${preset.id}`, { moduleMocks: {
        './TemplateSwapBoundary.js': { useResolvedSwap: () => swap },
        './UseTemplate': { UseTemplate: () => null },
      } });
      const Recipe = f.load('app/veyrnox/_components/TemplateRecipe.js').TemplateRecipe;
      for (const offeredDurations of [[5], [5, 10]]) {
        const html = f.render(React.createElement(Recipe, { preset, offeredDurations }));
        assert.equal((html.match(/<ol\b/g) || []).length, 1);
        assert.equal((html.match(/<li\b/g) || []).length, preset.steps.length);
        for (const step of preset.steps) assert.ok(html.includes(presetStep(t, step, offeredDurations)));
      }
    }
  }
});

test('detail page passes only catalog durations to the recipe even for registered clips', async () => {
  const { templateById } = await import('../app/veyrnox/_lib/templates.js');
  const cases = [
    [templateById('trick-or-skin'), [5, 10]],
    [{ ...templateById('community-parking-lot-recast'), id: 'catalog-duration-test' }, [4, 8]],
  ];
  for (const [preset, expected] of cases) {
    const { id } = preset;
    let seen;
    const f = fixture('en', `/presets/${id}`, { moduleMocks: {
      '../../_lib/templates': { ALL_TEMPLATES: [preset], templateById: () => preset },
      '../../_lib/tokens': { ...tokens, MODELS: tokens.MODELS.map(model => model.id === tokens.templateModelId(preset) ? { ...model, durations: expected } : model) },
      '../../_components/TemplateRecipe': { TemplateRecipe: props => { seen = props.offeredDurations; return null; } },
    } });
    f.render(await f.load('app/veyrnox/presets/[id]/page.js').default({ params: Promise.resolve({ id }) }));
    assert.deepEqual(seen, expected);
  }
});

test('recipe steps and controls follow runtime clip availability and preserve offered Film Studio', async () => {
  const { templateById } = await import('../app/veyrnox/_lib/templates.js');
  const { translator } = await import('../lib/i18n/translate.mjs');
  const { PRESET_STEP_KEYS } = await import('../lib/i18n/presetSteps.mjs');
  const { messagesFor } = await import('../lib/i18n/catalogs.mjs');
  const original = templateById('community-parking-lot-recast');
  assert.ok(publicTemplateClip(original.id), 'registered clip is not proof of runtime availability');
  const steps = Object.keys(PRESET_STEP_KEYS).filter(step => ['generate-or-film', 'generate-birthday'].includes(PRESET_STEP_KEYS[step]));
  const activeClip = { id: original.id, model: 'seedance-2.0-reference', credits: 100, durationSeconds: 5 };
  for (const locale of ['en', 'de']) {
    const t = translator(locale, messagesFor(locale));
    for (const nonClip of [false, true]) {
      const preset = { ...original, steps, ...(nonClip ? { id: 'catalog-duration-test' } : {}) };
      if (nonClip) assert.equal(publicTemplateClip(preset.id), null);
      const durations = nonClip ? [4, 8] : [5, 10];
      const models = tokens.MODELS.map(model => model.id === tokens.templateModelId(preset) ? { ...model, durations } : model);
      let runtimeClip = null;
      const f = fixture(locale, `/presets/${preset.id}`, { moduleMocks: {
        '../_lib/filmStudioSwitch': { FILM_STUDIO_ENABLED: true },
        '../_lib/useCatalog': { useCatalog: () => ({ models, live: false, loading: false }) },
        '../_lib/useTemplateClipAvailable': { useTemplateClipAvailable: () => runtimeClip },
        './TemplateSwapBoundary.js': { useResolvedSwap: () => ({ offer: null, loading: false }) },
      } });
      const Recipe = f.load('app/veyrnox/_components/TemplateRecipe.js').TemplateRecipe;
      const render = () => f.render(React.createElement(Recipe, { preset, offeredDurations: durations }));
      // Initial/unavailable runtime response retains the original steps and Film Studio control.
      let html = render();
      for (const step of steps) assert.ok(html.includes(t(`presets.steps.${PRESET_STEP_KEYS[step]}`)));
      assert.ok(html.includes(t('presets.use.build')));
      const options = markup => [...markup.match(/<select aria-label="[^"]*"[^>]*>[\s\S]*?<\/select>/g)]
        .find(select => select.includes(`aria-label="${t('presets.use.clipLength')}"`));
      assert.deepEqual([...options(html).matchAll(/<option value="(\d+)"/g)].map(match => Number(match[1])), durations);
      if (!nonClip) {
        runtimeClip = activeClip;
        html = render();
        const clipStep = t('presets.steps.generate-available', { durations: t('presets.use.seconds', { count: 5 }) });
        assert.equal((html.match(/<li>/g) || []).length, steps.length);
        assert.equal(html.split(`<li>${clipStep}</li>`).length - 1, steps.length);
        assert.ok(!html.includes(t('presets.use.build')));
        assert.deepEqual([...options(html).matchAll(/<option value="(\d+)"/g)].map(match => Number(match[1])), [5]);
      }
    }
  }
});

test('empty searches suppress the global count line', () => {
  const f = fixture('en', '/presets', { states: { 'app/veyrnox/_components/PresetGallery.js': ['ALL', 'no-match', false, 50, 1088] },
    moduleMocks: { './TemplateRoller.module.css': { __esModule: true, default: {} }, '../_lib/useTemplates': { useTemplateCards: () => ({ ready: true, templates: [], categories: ['ALL', 'NEW'] }), cardsIn: cards => cards, useTemplateSearch: () => [] } } });
  const html = f.render(React.createElement(f.load('app/veyrnox/_components/PresetGallery.js').PresetGallery));
  assert.doesNotMatch(html, /1,088/);
  assert.match(html, /role="status"/);
});

test('example framing follows upload needs, with face as the default', async () => {
  const { templatePhotoExampleKind } = await import('../lib/templatePhotoGuidance.mjs');
  for (const needs of ['full-body photo', 'full body', 'head to toe', 'head to feet', ['a well-lit photo', 'whole body']]) assert.equal(templatePhotoExampleKind({ needs }), 'fullBody');
  for (const template of [undefined, {}, { needs: 'A well-lit close portrait with the face unobstructed' }]) assert.equal(templatePhotoExampleKind(template), 'face');
});
