// With `firstRun` on, an untouched Create box offers the sample that matches the picture for the chosen kind
// (ADR-0380). What a person typed, restored or was handed is never replaced, and nothing untouched is saved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STARTER_PROMPT, promptText } from '../app/veyrnox/_lib/promptBox.js';
import { CREATE_ARTWORK } from '../app/veyrnox/_lib/createArtwork.mjs';

const LOCALES = ['ar', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];
const t = key => `<${key}>`;
const image = { kind: 'image' }, video = { kind: 'video' };

test('with first run on, the untouched sample follows the kind that has a picture', () => {
  for (const model of [image, video]) assert.equal(promptText(null, model, t), `<app.create.firstGoal.example.${model.kind}>`);
  assert.deepEqual(Object.keys(CREATE_ARTWORK).sort(), ['image', 'video']);
});

test('off is unchanged: the starter shot stays', () => {
  for (const model of [image, video, null]) {
    assert.equal(promptText(null, model), STARTER_PROMPT);
    assert.equal(promptText(null, model, null), STARTER_PROMPT);
  }
});

test('typed, restored or handed-over words are never replaced, including an emptied box', () => {
  for (const typed of ['A lighthouse at dusk', '', STARTER_PROMPT]) assert.equal(promptText(typed, image, t), typed);
});

test('models that use the box as it stands stay empty, and an unknown model keeps the starter', () => {
  for (const model of [{ kind: 'audio' }, { kind: 'audio', isSpeech: true }, { kind: 'video', takesTopic: true }]) {
    assert.equal(promptText(null, model, t), '');
  }
  assert.equal(promptText(null, null, t), STARTER_PROMPT);
  assert.equal(promptText(null, { kind: 'toString' }, t), STARTER_PROMPT);
});

test('every language has the sample for each picture', async () => {
  for (const locale of LOCALES) {
    const create = (await import(`../lib/i18n/messages/app/${locale}/create.mjs`)).default;
    for (const kind of Object.keys(CREATE_ARTWORK)) assert.ok(create[`app.create.firstGoal.example.${kind}`], `${locale} ${kind}`);
  }
});

test('the studio offers it only on a first-run form nothing was handed to, and still saves only typed words', () => {
  const page = readFileSync(new URL('../app/veyrnox/app/create/page.js', import.meta.url), 'utf8');
  assert.match(page, /const prompt = promptText\(typed, model, receiptLayout && !presetParam && swapId === null && !oddlingTransfer \? t : null\);/);
  assert.match(page, /draft: \{ modelId, goal, prompt: typed,/, 'the draft holds typed words, never the sample');
});
