import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPromptModelAvailable } from '../app/veyrnox/_lib/templateDraft.js';
import { MODELS, modelWorkspaceHref } from '../app/veyrnox/_lib/tokens.js';
import { MUSIC_ONLY_MODEL_IDS, musicArrivalHref } from '../lib/musicOnlyModels.js';
import { publicModelId } from '../lib/publicModelIds.js';

// createErrors.js imports './gateway' without an extension, so read its English copy from source.
const errorSource = readFileSync(new URL('../app/veyrnox/_lib/createErrors.js', import.meta.url), 'utf8');
const ERROR_COPY = { music_generation_required: errorSource.match(/^  music_generation_required: '([^']+)',$/m)?.[1] };
const LOCALES = ['ar', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];

test('C-1: Create does not list song-only models', () => {
  for (const id of MUSIC_ONLY_MODEL_IDS) {
    const model = MODELS.find((m) => m.id === id) || { id, kind: 'audio' };
    assert.equal(createPromptModelAvailable(model), false, id);
    assert.equal(createPromptModelAvailable(model, true), false, id);
  }
  assert.equal(createPromptModelAvailable({ id: 'nano-banana', kind: 'image' }), true);
});

test('C-1: a Create link for a song model goes to Music Create', () => {
  for (const id of MUSIC_ONLY_MODEL_IDS) {
    assert.equal(musicArrivalHref(id), '/app/music/create', id);
    assert.equal(musicArrivalHref(publicModelId(id)), '/app/music/create', id);
    assert.equal(musicArrivalHref(id), modelWorkspaceHref({ id, kind: 'audio' }), id);
  }
  for (const id of ['nano-banana', '', null, undefined, 'ace-step-2']) assert.equal(musicArrivalHref(id), null, String(id));
  const arrival = readFileSync(new URL('../app/veyrnox/app/create/useCreateArrival.js', import.meta.url), 'utf8');
  const redirect = arrival.indexOf('window.location.replace(musicHref)');
  assert.ok(redirect > 0 && redirect < arrival.indexOf('arrivalApplied.current = true'), 'redirect runs before the arrival applies the model');
});

test('C-1: the server and Create share one song-only list', () => {
  const route = readFileSync(new URL('../app/api/v1/generations/route.js', import.meta.url), 'utf8');
  assert.match(route, /import \{ MUSIC_ONLY_MODEL_IDS \} from '..\/..\/..\/..\/lib\/musicOnlyModels.js'/);
  assert.doesNotMatch(route, /new Set\(\['ace-step'/);
});

test('C-1: the 409 music_generation_required has copy in every locale', async () => {
  assert.match(ERROR_COPY.music_generation_required, /^Create songs in Music\./);
  assert.match(ERROR_COPY.music_generation_required, /Nothing was charged\.$/);
  for (const locale of LOCALES) {
    const { default: messages } = await import(`../lib/i18n/messages/app/${locale}/data-errors.mjs`);
    const copy = messages['app.create.error.music_generation_required'];
    assert.ok(typeof copy === 'string' && copy.length > 10, locale);
    if (locale !== 'en') assert.notEqual(copy, ERROR_COPY.music_generation_required, locale);
  }
  const { default: en } = await import('../lib/i18n/messages/app/en/data-errors.mjs');
  assert.equal(en['app.create.error.music_generation_required'], ERROR_COPY.music_generation_required);
});
