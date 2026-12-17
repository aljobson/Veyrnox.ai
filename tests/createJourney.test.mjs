import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createJourneyStages } from '../app/veyrnox/_lib/createJourney.js';

const current = (state) => createJourneyStages(state).find((step) => step.status === 'current')?.id;

test('creation journey advances only when the real prerequisite is satisfied', () => {
  const model = { id: 'video', gated: false };
  assert.equal(current({ model, missingPrompt: true }), 'brief');
  // Too long is a text problem: the Inputs step says to add media.
  assert.equal(current({ model, missingPrompt: false, promptTooLong: true, inputBlockers: [{ id: 'prompt-too-long' }] }), 'brief');
  assert.equal(current({ model: { ...model, gated: true }, missingPrompt: false }), 'model');
  assert.equal(current({ model, missingPrompt: false, inputBlockers: [{ id: 'source-image' }] }), 'inputs');
  assert.equal(current({ model, missingPrompt: false }), 'price');
  assert.equal(current({ model, missingPrompt: false, sending: true }), 'create');
});

test('generation failure stays at create and success advances through result to next move', () => {
  const state = { model: { id: 'video', gated: false }, missingPrompt: false };
  assert.equal(current({ ...state, jobs: [{ state: 'running' }] }), 'create');
  assert.equal(current({ ...state, jobs: [{ state: 'failed' }] }), 'create');
  const stages = createJourneyStages({ ...state, jobs: [{ state: 'succeeded' }] });
  assert.equal(stages.find((step) => step.status === 'current')?.id, 'reuse');
  assert.equal(stages.find((step) => step.id === 'result')?.status, 'complete');
});

test('Create renders the seven-stage narrative as an accessible progress rail', () => {
  const page = readFileSync(new URL('../app/veyrnox/app/create/page.js', import.meta.url), 'utf8');
  const rail = readFileSync(new URL('../app/veyrnox/_components/CreateJourneyRail.jsx', import.meta.url), 'utf8');
  assert.match(page, /<CreateJourneyRail stages=\{journeyStages\}/);
  assert.match(rail, /aria-label=\{t\('app\.create\.journey\.aria'\)\}/);
  assert.match(rail, /aria-current=\{currentStep \? 'step'/);
  assert.match(rail, /grid-cols-7/);
});
