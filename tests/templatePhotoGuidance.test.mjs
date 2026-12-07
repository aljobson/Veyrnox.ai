import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { readFileSync } from 'node:fs';
import { fixture } from './helpers/publicSiteRender.mjs';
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
  for (const path of ['app/veyrnox/_components/UseTemplate.js', 'app/veyrnox/app/create/page.js']) {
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
  assert.match(use, /presetStep\(t, step, durationOptions\)/);
  assert.match(use, /isVideo && <div className="col-span-2 min-w-0"/);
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
