import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInputBlockers, inputsRefused } from '../app/veyrnox/_lib/createReadiness.js';
import { createJourneyStages } from '../app/veyrnox/_lib/createJourney.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const form = read('app/veyrnox/app/create/CreateForm.js');
const voice = read('app/veyrnox/_components/VoiceDescription.js');

test('readiness lists each missing input in the order the form presents it', () => {
  assert.deepEqual(createInputBlockers({
    model: { takesTopic: true },
    missingPrompt: true,
    missingVoice: true,
    missingSourceSlots: ['image', 'audio'],
    missingConsent: true,
  }), [
    { id: 'prompt', key: 'app.create.readiness.prompt', vars: { inputKey: 'app.create.readiness.topic' } },
    { id: 'voice', key: 'app.create.readiness.voice' },
    { id: 'source-image', key: 'app.create.readiness.sourceSlot', vars: { slot: 'image' } },
    { id: 'source-audio', key: 'app.create.readiness.sourceSlot', vars: { slot: 'audio' } },
    { id: 'consent', key: 'app.create.readiness.consent' },
  ]);
});

test('readiness supports the current Create state generic source blocker', () => {
  assert.deepEqual(createInputBlockers({ model: { kind: 'video' }, missingSource: true }), [
    { id: 'source', key: 'app.create.readiness.source' },
  ]);
  assert.deepEqual(createInputBlockers({ model: { kind: 'video' }, missingSource: true, filesLeftOut: true }), [
    { id: 'source-left-out', key: 'app.create.attach.leftOut' },
  ]);
  assert.deepEqual(createInputBlockers({ model: { kind: 'video' } }), []);
});

test('a prompt over the model limit is not ready, and the reason does not change with each character', () => {
  const at = (extra) => createInputBlockers({ model: { kind: 'video' }, promptTooLong: true, promptLimit: 3500, ...extra });
  assert.deepEqual(at({ preparedPromptLength: 3501, locale: 'en' }), [
    { id: 'prompt-too-long', key: 'public.PromptCount.crossed', vars: { max: '3,500' } },
  ]);
  assert.deepEqual(at({ preparedPromptLength: 4000, locale: 'en' }), at({ preparedPromptLength: 3501, locale: 'en' }));
  assert.equal(at({ locale: 'de' })[0].vars.max, '3.500');
  assert.deepEqual(createInputBlockers({ model: { kind: 'video' }, promptTooLong: false, promptLimit: 3500 }), []);
});

test('Create explains why the priced action is waiting in the modular form', () => {
  assert.match(form, /createInputBlockers\(state\)/);
  assert.match(form, /app\.create\.readiness\.pending/);
  assert.match(form, /app\.create\.readiness\.ready/);
  assert.match(form, /listed = inputBlockers\.filter\(blocker => blocker\.id !== 'source-left-out'\)/, 'the file notice explains that one');
  assert.match(form, /listed\.map/);
  assert.match(voice, /\{value\.length\} \/ \{VOICE_MAX\}/);
});

test('inputs the model cannot run are never called ready, on the form or in the progress steps', () => {
  const model = { id: 'veo', kind: 'video' };
  for (const refused of [{ templateBlocked: true }, { sourceBlocked: true }, { unsupportedSource: true }, { animationMismatch: true }, { sourceFit: { blocked: true } }]) {
    assert.equal(inputsRefused(refused), true, JSON.stringify(refused));
    const step = createJourneyStages({ model, ...refused }).find(stage => stage.status === 'current').id;
    assert.equal(step, refused.sourceFit ? 'inputs' : 'model');
  }
  const fine = { templateBlocked: false, sourceBlocked: false, sourceFit: { blocked: false } };
  assert.equal(inputsRefused(fine), false);
  assert.equal(inputsRefused({}), false);
  assert.equal(createJourneyStages({ model, ...fine }).find(stage => stage.id === 'inputs').status, 'complete');
  assert.match(form, /readiness = !inputsRefused\(state\) && <section aria-label=\{t\('app\.create\.readiness\.aria'\)\}/);
});
