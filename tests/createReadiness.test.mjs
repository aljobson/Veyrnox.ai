import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInputBlockers } from '../app/veyrnox/_lib/createReadiness.js';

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
    { id: 'prompt', label: 'Add a topic' },
    { id: 'voice', label: 'Describe the voice' },
    { id: 'source-image', label: 'Add the required image' },
    { id: 'source-audio', label: 'Add the required audio' },
    { id: 'consent', label: 'Confirm you have permission to use the source file' },
  ]);
});

test('readiness supports the current Create state generic source blocker', () => {
  assert.deepEqual(createInputBlockers({ model: { kind: 'video' }, missingSource: true }), [
    { id: 'source', label: 'Add the required source file' },
  ]);
  assert.deepEqual(createInputBlockers({ model: { kind: 'video' } }), []);
});

test('Create explains why the priced action is waiting in the modular form', () => {
  assert.match(form, /createInputBlockers\(state\)/);
  assert.match(form, /'STEP' : 'STEPS'/);
  assert.match(form, /INPUTS READY/);
  assert.match(form, /inputBlockers\.map/);
  assert.match(voice, /\{value\.length\} \/ \{VOICE_MAX\}/);
});
