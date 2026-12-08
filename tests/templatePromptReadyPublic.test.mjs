import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { translator } from '../lib/i18n/translate.mjs';
const locales = ['en', 'ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];
for (const locale of locales) test(`${locale}: prompt-ready and ordered-photo guidance live in the public catalog`, async () => {
  const { default: messages } = await import(`../lib/i18n/messages/${locale}.mjs`);
  for (const suffix of ['ready', 'help', 'edit', 'error']) assert.ok(messages[`presets.promptReady.${suffix}`]?.trim());
  assert.ok(messages['presets.fidelity.photoSlotGuidance']?.includes('{number}'));
  for (const format of ['JPEG', 'PNG', 'WebP', 'HEIC', 'AVIF', 'GIF']) assert.ok(messages['presets.photoExample.limits'].includes(format), format);
});
test('public English renders real prompt-ready text and no app keys', () => {
  const t = translator('en');
  assert.equal(t('presets.promptReady.ready'), 'Template prompt ready');
  assert.equal(t('presets.promptReady.help'), 'This template’s prompt will be used as written.');
  assert.equal(t('presets.promptReady.edit'), 'Edit prompt');
  const f = fixture('en', '/presets/example');
  const html = f.render(React.createElement(f.load('app/veyrnox/_components/TemplatePromptReady.js').TemplatePromptReady, { onEdit() {} }));
  for (const phrase of ['Template prompt ready', 'This template’s prompt will be used as written.', 'Edit prompt']) assert.ok(html.includes(phrase));
  assert.doesNotMatch(readFileSync('app/veyrnox/_components/TemplatePromptReady.js', 'utf8'), /app\.create\./);
});
