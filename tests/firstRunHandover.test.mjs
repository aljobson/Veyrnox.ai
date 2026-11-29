import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FIRST_RUN_HANDOVER_STORAGE, claimFirstRunHandover, clearFirstRunHandover, deviceStorage, readFirstRunHandover, writeFirstRunHandover,
} from '../lib/firstRunHandover.js';
import { GENERATION_PROMPT_MAX } from '../lib/generationPromptLimits.js';

// ADR-0380 "Draft handover".
const NOW = 1700000000000;
const DAY = 86400000;
const values = new Map();
const storage = {
  getItem: key => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: key => values.delete(key),
};
const draft = { kind: 'video', modelId: 'wan-2.5-kie', prompt: 'A paper boat on a rainy street.' };
const fresh = (over = {}) => { values.clear(); return writeFirstRunHandover(storage, { ...draft, ...over }, NOW); };

test('only kind, model id, prompt and the time are stored', () => {
  assert.equal(fresh({ sources: { image: 'x' }, seed: '4', sourceKey: 'k', access_token: 't' }), true);
  assert.deepEqual(Object.keys(JSON.parse(values.get(FIRST_RUN_HANDOVER_STORAGE))).sort(), ['at', 'kind', 'modelId', 'prompt', 'version']);
  assert.deepEqual(readFirstRunHandover(storage, 'alice', NOW + 1), draft);
});

test('it expires after 24 hours and rejects a future stamp', () => {
  fresh();
  assert.deepEqual(readFirstRunHandover(storage, 'alice', NOW + DAY - 1), draft);
  assert.equal(readFirstRunHandover(storage, 'alice', NOW + DAY), null);
  assert.equal(values.size, 0, 'an expired handover is deleted');
  fresh();
  assert.equal(readFirstRunHandover(storage, 'alice', NOW - 120000), null);
});

test('the first account to sign in owns it; a second account gets nothing and removes it', () => {
  fresh();
  claimFirstRunHandover(storage, 'alice', NOW);
  claimFirstRunHandover(storage, 'bob', NOW + 1);
  assert.equal(readFirstRunHandover(storage, 'bob', NOW + 2), null);
  assert.equal(readFirstRunHandover(storage, 'alice', NOW + 3), null, 'a second account ends the handover');
  fresh();
  claimFirstRunHandover(storage, 'alice', NOW);
  assert.deepEqual(readFirstRunHandover(storage, 'alice', NOW + 1), draft);
});

test('it is never read without an account', () => {
  fresh();
  for (const owner of [null, '', undefined, 'signed-out']) assert.equal(readFirstRunHandover(storage, owner, NOW), null);
  claimFirstRunHandover(storage, 'signed-out', NOW);
  assert.deepEqual(readFirstRunHandover(storage, 'alice', NOW), draft);
});

test('bad input is refused on write and on read; the prompt limit is checked', () => {
  for (const over of [{ kind: 'all' }, { kind: 'edit' }, { modelId: 'a b' }, { modelId: '' }, { prompt: '   ' }, { prompt: 4 }, { prompt: 'x'.repeat(GENERATION_PROMPT_MAX + 1) }]) {
    assert.equal(fresh(over), false, JSON.stringify(over).slice(0, 60));
    assert.equal(values.size, 0);
  }
  values.set(FIRST_RUN_HANDOVER_STORAGE, JSON.stringify({ ...draft, version: 1, at: NOW, prompt: 'x'.repeat(GENERATION_PROMPT_MAX + 1) }));
  assert.equal(readFirstRunHandover(storage, 'alice', NOW), null);
  values.set(FIRST_RUN_HANDOVER_STORAGE, '{bad');
  assert.equal(readFirstRunHandover(storage, 'alice', NOW), null);
});

test('clear removes it and blocked storage never throws', () => {
  fresh();
  clearFirstRunHandover(storage);
  assert.equal(values.size, 0);
  const blocked = { getItem() { throw Error(); }, setItem() { throw Error(); }, removeItem() { throw Error(); } };
  assert.equal(writeFirstRunHandover(blocked, draft, NOW), false);
  assert.equal(readFirstRunHandover(blocked, 'alice', NOW), null);
  claimFirstRunHandover(blocked, 'alice', NOW);
  clearFirstRunHandover(blocked);
  clearFirstRunHandover(undefined);
});

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('recovery reads it only with the switch on, clears it after applying, and it beats the saved drafts', () => {
  const hook = source('app/veyrnox/_lib/useCreateDraftRecovery.js');
  assert.match(hook, /firstRun && !incoming\.current \? readFirstRunHandover\(deviceStorage\(\), actor\)/);
  assert.match(hook, /if \(handover\) saved = cleanCreateDraft/);
  assert.match(hook, /latest\.current\.apply\([\s\S]*?if \(handover\) clearFirstRunHandover\(deviceStorage\(\)\)/);
  assert.doesNotMatch(hook, /onSubmit|\/generations/);
  assert.match(hook, /const firstRun = useFirstRunEnabled\(\)/);
});

test('the switch is the firstRun runtime key, provided by the Create layout', () => {
  assert.match(source('app/veyrnox/app/create/layout.js'), /<FirstRunFlagProvider enabled=\{appRuntimeFlag\('firstRun'\)\}>/);
  assert.doesNotMatch(source('wrangler.jsonc'), /firstRun/, 'ships off');
});

test('the handover module never logs and never touches a URL', () => {
  assert.doesNotMatch(source('lib/firstRunHandover.js'), /console\.|location|URL|fetch\(/);
});

test('a browser that refuses even the localStorage property gives no storage instead of throwing', () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
  try {
    assert.equal(deviceStorage(), null);
    assert.equal(readFirstRunHandover(deviceStorage(), 'alice', NOW), null);
    clearFirstRunHandover(deviceStorage());
  } finally {
    if (before) Object.defineProperty(globalThis, 'localStorage', before);
    else delete globalThis.localStorage;
  }
});

test('recovery never reads the localStorage property outside the guard', () => {
  assert.doesNotMatch(source('app/veyrnox/_lib/useCreateDraftRecovery.js'), /\(localStorage\b/);
});

test('B7: a failed replacement cannot leave the earlier words available to restore', () => {
  for (const replacement of [draft, { ...draft, prompt: '' }]) {
    fresh();
    const full = { ...storage, setItem() { throw Error('QuotaExceededError'); } };
    assert.equal(writeFirstRunHandover(full, replacement, NOW), false);
    assert.equal(readFirstRunHandover(storage, 'alice', NOW), null);
  }
});
