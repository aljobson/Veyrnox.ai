import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { harness, generate, prompt, sourcePickers, original } from './helpers/createArrivalHarness.mjs';
import * as readiness from '../app/veyrnox/_lib/createReadiness.js';
import { createJourneyStages } from '../app/veyrnox/_lib/createJourney.js';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const picture = { ...original, id: 'picture-edit', name: 'Picture edit', kind: 'image', modality: 'image-to-image', durations: [], media: { image: { required: true } } };
const second = { ...picture, id: 'picture-edit-two', name: 'Picture edit two' };
const asset = id => ({ id, url: `https://example.test/${id}.png`, label: id });

async function submitted(refuse) {
  const h = harness({ preset: '', model: picture.id }, { fetchedPreset: null, models: [picture, second], upload: async () => 'key', refuse });
  let tree = await h.settle();
  prompt(tree).props.onChange({ target: { value: 'A blue bird' } });
  sourcePickers(tree).props.onPick('image', null, asset('library-one'));
  tree = await h.settle();
  assert.equal(Boolean(sourcePickers(tree).props.refused), false, 'a fresh picture is not refused');
  generate(tree).props.onClick();
  tree = await h.settle();
  assert.equal(h.requests.length, 1);
  return { h, tree };
}

test('a picture that the server refused is not ready until another picture is chosen', async () => {
  const { h, tree } = await submitted('source_resolution_out_of_range');
  try {
    assert.equal(sourcePickers(tree).props.refused, true);
    assert.ok(JSON.stringify(tree).includes('app.create.sources.refused'), 'the checklist names the step');
    assert.ok(!JSON.stringify(tree).includes('app.create.readiness.readyHelp'));
    sourcePickers(tree).props.onPick('image', null, asset('library-two'));
    const after = await h.settle();
    assert.equal(sourcePickers(after).props.refused, false);
    assert.ok(JSON.stringify(after).includes('app.create.readiness.readyHelp'));
  } finally { h.close(); }
});

test('a refusal that is not about the file leaves the inputs ready', async () => {
  for (const code of ['rate_limited', 'insufficient_balance', 'provider_admission_paused']) {
    const { h, tree } = await submitted(code);
    try { assert.equal(sourcePickers(tree).props.refused, false, code); } finally { h.close(); }
  }
});

test('the refusal belongs to the exact files, model and frame that were sent', () => {
  const sources = { image: { assetId: 'one' } };
  const sent = { sources, modelId: 'a', frame: '' };
  const error = { code: 'source_aspect_out_of_range', sent };
  assert.equal(readiness.refusedSources(error, sent), true);
  for (const change of [{ sources: { image: { assetId: 'one' } } }, { modelId: 'b' }, { frame: '1:1' }]) assert.equal(readiness.refusedSources(error, { ...sent, ...change }), false);
  assert.equal(readiness.refusedSources({ code: 'source_aspect_out_of_range' }, sent), false, 'an error from before the request');
  assert.equal(readiness.refusedSources(null, sent), false);
  const state = readFileSync(new URL('../app/veyrnox/app/create/useCreateState.js', import.meta.url), 'utf8');
  const stamp = new Function('setError', 'sources', 'modelId', 'frame', `return ${state.match(/const setSubmitError = (.+);/)[1]}`);
  const shown = [];
  const keep = stamp((next) => shown.push(next), sources, 'a', '');
  keep({ code: 'source_aspect_out_of_range' }); keep(null);
  assert.equal(readiness.refusedSources(shown[0], sent), true, 'a refused press records what it sent');
  assert.equal(shown[1], null, 'a new press still clears the last refusal');
  assert.match(state, /useCreateSubmit\(\{[^}]*setError: setSubmitError/);
});

test('a refused file keeps the journey on Inputs, and an empty slot is asked for first', () => {
  const model = { id: 'picture', gated: false };
  const blockers = readiness.createInputBlockers({ model, sourceRefused: true });
  assert.deepEqual(blockers, [{ id: 'source-refused', key: 'app.create.sources.refused' }]);
  assert.equal(createJourneyStages({ model, inputBlockers: blockers }).find(stage => stage.id === 'inputs').status, 'current');
  assert.deepEqual(readiness.createInputBlockers({ model, sourceRefused: true, missingSource: true }).map(row => row.id), ['source']);
});

test('every refused-file code has copy, and the text exists in all eleven languages', async () => {
  const copy = readFileSync(new URL('../app/veyrnox/_lib/createErrors.js', import.meta.url), 'utf8');
  for (const code of readiness.REFUSED_FILE) assert.match(copy, new RegExp(`^  ${code}: *\\S`, 'm'), code);
  const seen = new Set();
  for (const { code } of LOCALES) { const value = (await appMessagesFor(code))['app.create.sources.refused']; assert.ok(value, code); seen.add(value); }
  assert.equal(seen.size, 11);
});
