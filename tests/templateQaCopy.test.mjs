import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const LOCALES = ['en', 'ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];

// QA 2026-12-06: "Add 1 photos", "Fill all 1 photo slots", and a template search with no match showed a blank grid.
test('one photo slot reads in the singular and an empty search says so, in every language', async () => {
  for (const locale of LOCALES) {
    const mod = await import(`../lib/i18n/messages/${locale}.mjs`);
    const messages = mod.default || Object.values(mod)[0];
    for (const key of ['presets.fidelity.orderedPhotoOne', 'presets.fidelity.photoRequiredOne', 'presets.search.empty']) {
      assert.equal(typeof messages[key], 'string', `${locale} ${key}`);
      assert.doesNotMatch(messages[key], /\{count\}/, `${locale} ${key}`);
    }
  }
  const slots = readFileSync(new URL('../app/veyrnox/_components/TemplatePhotoSlots.js', import.meta.url), 'utf8');
  assert.match(slots, /count === 1 \? t\('presets\.fidelity\.orderedPhotoOne'\)/);
  assert.match(slots, /count === 1 \? t\('presets\.fidelity\.photoRequiredOne'\)/);
  const gallery = readFileSync(new URL('../app/veyrnox/_components/PresetGallery.js', import.meta.url), 'utf8');
  assert.match(gallery, /ordered\.length === 0 && <p role="status"[^>]*>\{t\('presets\.search\.empty'\)\}/);
});

test('the template catalog title is branded once: the app layout adds " — Veyrnox.ai"', async () => {
  const { default: en } = await import('../lib/i18n/messages/app/en/template-catalog.mjs').catch(() => ({ default: null }));
  const text = readFileSync(new URL('../lib/i18n/messages/app/en/template-catalog.mjs', import.meta.url), 'utf8');
  assert.match(text, /'app\.templates\.metaTitle': 'Template catalog',/);
  assert.ok(en === null || !/Veyrnox/.test(en['app.templates.metaTitle'] ?? ''));
});
