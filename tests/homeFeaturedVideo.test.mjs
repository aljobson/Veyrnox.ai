import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEATURE_CARDS, MODELS, shelfName } from '../app/veyrnox/_lib/tokens.js';
import { SHOWCASE_CLIPS } from '../app/veyrnox/_lib/showcase.js';
import { starterModel, starterVideoModel } from '../app/veyrnox/_lib/starterModels.js';
import { internalModelId } from '../lib/publicModelIds.js';
import { LOCALES } from '../lib/i18n/locales.mjs';

const VALUE_VIDEO_IDS = ['muse-video-2', 'veo-3.1-lite-kie'];
const modelIdOf = (card) => internalModelId(card.modelId || new URL(card.href, 'https://veyrnox.ai').searchParams.get('model'));
const rowOf = (id) => MODELS.find((model) => model.id === id);
const videoCards = FEATURE_CARDS.filter((card) => rowOf(modelIdOf(card))?.kind === 'video');

test('the home page features Muse and Veo Lite as its video models', () => {
  assert.deepEqual(videoCards.map(modelIdOf).sort(), VALUE_VIDEO_IDS);
});

test('each video card quotes the credits its model costs, and no featured video costs more than these two', () => {
  const cheapest = Math.min(...MODELS.filter((m) => m.kind === 'video' && !m.staged && !m.media).map((m) => m.credits));
  for (const card of videoCards) {
    const row = rowOf(modelIdOf(card));
    assert.match(card.body, new RegExp(`\\b${row.credits} credits\\b`), card.key);
    assert.equal(row.credits, cheapest, card.key);
    assert.ok(shelfName(row.name), card.key);
  }
});

test('a visitor who picks video starts on one of the two, on the home page and in the studio', () => {
  const live = MODELS.filter((model) => !model.staged);
  assert.ok(VALUE_VIDEO_IDS.includes(starterVideoModel(live).id));
  assert.ok(VALUE_VIDEO_IDS.includes(starterModel(live, 'video').id));
});

test('each video card shows a clip its own model made here, and says so', () => {
  const record = readFileSync(new URL('../docs/product/example-media-provenance.md', import.meta.url), 'utf8').split('\n');
  for (const card of videoCards) {
    const clip = SHOWCASE_CLIPS[card.key];
    assert.equal(clip?.generatedOnVeyrnox, true, card.key);
    const entry = record.find((line) => line.includes(`public${clip.video}`)) || '';
    assert.ok(entry.includes(rowOf(modelIdOf(card)).name), `${card.key} has no record naming its model`);
  }
});

test('every language has a title for every featured card', async () => {
  for (const { code } of LOCALES) {
    const { default: messages } = await import(`../lib/i18n/messages/${code}.mjs`);
    for (const { key } of FEATURE_CARDS) {
      const title = messages[key === 'presets' ? 'home.cards.presets-title' : `home.cards.${key}`];
      assert.ok(title?.trim(), `${code} has no title for ${key}`);
    }
  }
});

test('Veo 3.1 Lite comes before Muse Video 2.0 at the same price: on Home, in the ideas and as the start model', async () => {
  const { NO_PHOTO_IDEAS } = await import('../app/veyrnox/_lib/noPhotoIdeas.js');
  const home = FEATURE_CARDS.map(({ key }) => key);
  assert.ok(home.indexOf('veo-3.1-lite') < home.indexOf('muse-video-2'));
  assert.ok(home.includes('muse-video-2'));
  assert.equal(NO_PHOTO_IDEAS[0].model, 'veo-3.1-lite-kie');
  const row = (id, name) => ({ id, name, kind: 'video', credits: 23, media: {}, takesPrompt: true });
  const pair = [row('muse-video-2', 'Muse Video 2.0'), row('veo-3.1-lite-kie', 'Veo 3.1 Lite')];
  for (const models of [pair, [...pair].reverse()]) assert.equal(starterVideoModel(models).id, 'veo-3.1-lite-kie');
});
