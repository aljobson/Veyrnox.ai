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
  assert.deepEqual(createInputBlockers({ model: { kind: 'video' } }), []);
});

test('Create explains why the priced action is waiting in the modular form', () => {
  assert.match(form, /createInputBlockers\(state\)/);
  assert.match(form, /app\.create\.readiness\.pending/);
  assert.match(form, /app\.create\.readiness\.ready/);
  assert.match(form, /inputBlockers\.map/);
  assert.match(voice, /\{value\.length\} \/ \{VOICE_MAX\}/);
});
