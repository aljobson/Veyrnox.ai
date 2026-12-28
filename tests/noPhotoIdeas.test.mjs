// The "No photo needed" row on /app/templates: our own Veo 3.1 Lite and Muse clips, each with the prompt that made it.
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { existsSync, readFileSync } from 'node:fs';
import { NO_PHOTO_IDEAS, ideaDraft, ideaHref } from '../app/veyrnox/_lib/noPhotoIdeas.js';
import { MODELS } from '../app/veyrnox/_lib/tokens.js';
import { fromFallback } from '../app/veyrnox/_lib/useCatalog.js';
import { takeStudioDraft, writeStudioDraft } from '../app/veyrnox/_lib/landingDraft.js';
import { templateById } from '../app/veyrnox/_lib/templates.js';
import { internalModelId } from '../lib/publicModelIds.js';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { fixture } from './helpers/publicSiteRender.mjs';
import { visibleText } from './helpers/visibleText.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const COMPONENT = 'app/veyrnox/_components/NoPhotoIdeas.js';
const COPY = ['title', 'lead', ...NO_PHOTO_IDEAS.map((idea) => `idea.${idea.id}`)].map((key) => `app.noPhoto.${key}`);

function render(catalog, locale = 'en') {
  const page = fixture(locale, '/app/templates', { moduleMocks: { '../_lib/useCatalog': { useCatalog: () => catalog } } });
  return page.render(React.createElement(page.load(COMPONENT).NoPhotoIdeas));
}
const live = (change = (model) => model) => ({ models: fromFallback().map(change).filter(Boolean), live: true, loading: false });
const cardsIn = (html) => html.match(/data-testid="no-photo-idea"/g)?.length ?? 0;

test('every idea runs on Veo Lite or Muse, which need no photo and are the cheapest video models', () => {
  const cheapest = Math.min(...MODELS.filter((m) => m.kind === 'video' && !m.staged && !m.media).map((m) => m.credits));
  assert.deepEqual([...new Set(NO_PHOTO_IDEAS.map((idea) => idea.model))].sort(), ['muse-video-2', 'veo-3.1-lite-kie']);
  for (const { id, model } of NO_PHOTO_IDEAS) {
    const row = fromFallback().find((m) => m.id === model);
    assert.equal(row.credits, cheapest, id);
    assert.ok(!row.media?.image && !row.media?.video, `${id} would ask for a file`);
  }
});

test('each idea shows a clip we made, with the exact prompt on record', () => {
  const record = read('docs/product/example-media-provenance.md');
  for (const { id, model, prompt, video, poster } of NO_PHOTO_IDEAS) {
    for (const file of [video, poster]) assert.ok(existsSync(new URL(`../public${file}`, import.meta.url)), file);
    const row = record.split('\n').find((line) => line.startsWith('|') && line.includes(`public${video}`) && line.includes(prompt));
    assert.ok(row, `${id} has no record joining its clip to its prompt`);
    assert.ok(row.includes(MODELS.find((m) => m.id === model).name), id);
    assert.match(row, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/, `${id} has no job`);
  }
});

test('the studio opens on the idea\'s model with its words filled in', () => {
  for (const idea of NO_PHOTO_IDEAS) {
    const box = new Map();
    const storage = { getItem: (key) => box.get(key) ?? null, setItem: (key, value) => box.set(key, value), removeItem: (key) => box.delete(key) };
    assert.equal(writeStudioDraft(storage, ideaDraft(idea)), true, idea.id);
    const params = new URL(ideaHref(idea), 'https://veyrnox.ai').searchParams;
    assert.doesNotMatch(params.get('model'), /kie|crun|fal/, 'no supplier name in a link');
    const draft = takeStudioDraft(storage, internalModelId(params.get('model')));
    assert.equal(draft?.prompt, idea.prompt, idea.id);
    assert.ok(fromFallback().find((m) => m.id === idea.model).aspects.includes(params.get('aspect')), idea.id);
  }
});

test('a card opens the studio in this tab, because its words are handed over in this tab', () => {
  const html = render(live());
  assert.doesNotMatch(html, /<a\b[^>]*\/app\/create/, 'a link opened in a new tab would lose the words');
  assert.equal(html.match(/<button[^>]*aria-label="Use this template: [^"]+"/g)?.length, NO_PHOTO_IDEAS.length);
});

test('the row stays apart from the template gallery', () => {
  for (const { id } of NO_PHOTO_IDEAS) assert.equal(templateById(id), null, id);
});

test('the row shows every idea with its live price', () => {
  const html = render(live((model) => (model.id === 'muse-video-2' ? { ...model, credits: 31 } : model)));
  assert.equal(cardsIn(html), NO_PHOTO_IDEAS.length);
  const text = visibleText(html);
  assert.match(text, /No photo needed/);
  assert.match(text, /31 credits/);
  assert.match(text, /23 credits/);
});

test('no price shows until the live one is known, and a model that is off takes its ideas with it', () => {
  assert.doesNotMatch(visibleText(render({ models: fromFallback(), live: false, loading: true })), /\d+ credits/);
  const muse = NO_PHOTO_IDEAS.filter((idea) => idea.model === 'muse-video-2').length;
  assert.equal(cardsIn(render(live((m) => (m.id === 'veo-3.1-lite-kie' ? null : m)))), muse);
  assert.equal(cardsIn(render(live((m) => ({ ...m, gated: true })))), 0);
  assert.equal(visibleText(render(live((m) => ({ ...m, gated: true })))).trim(), '');
});

test('the French row says vous, like the rest of the French site', () => {
  assert.match(read('lib/i18n/messages/fr.mjs').split('\n').find((line) => line.includes('"app.noPhoto.lead"')), /Utilisez .*modifiez-le .*le vôtre/);
});

test('every language has its own words for the row', async () => {
  const english = (await import('../lib/i18n/messages/en.mjs')).default;
  for (const { code } of LOCALES) {
    const { default: messages } = await import(`../lib/i18n/messages/${code}.mjs`);
    for (const key of COPY) {
      assert.ok(messages[key]?.trim(), `${code} has no ${key}`);
      if (code !== 'en' && /\.(?:title|lead)$/.test(key)) assert.notEqual(messages[key], english[key], `${code} ${key} is still English`);
    }
  }
});
