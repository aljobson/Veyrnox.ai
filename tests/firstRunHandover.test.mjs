import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FIRST_RUN_HANDOVER_STORAGE, claimFirstRunHandover, clearFirstRunHandover, deviceStorage, readFirstRunHandover, writeFirstRunHandover,
} from '../lib/firstRunHandover.js';
import { GENERATION_PROMPT_MAX } from '../lib/generationPromptLimits.js';
import * as handovers from '../lib/firstRunHandover.js';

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

test('the first account to sign in owns it; a second account gets nothing and preserves it', () => {
  fresh();
  claimFirstRunHandover(storage, 'alice', NOW);
  claimFirstRunHandover(storage, 'bob', NOW + 1);
  assert.equal(readFirstRunHandover(storage, 'bob', NOW + 2), null);
  assert.deepEqual(readFirstRunHandover(storage, 'alice', NOW + 3), draft, 'the owner can still restore after another account reads');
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

test('application evidence must be for this account and strictly after the wait', () => {
  fresh();
  handovers.markFirstRunHandoverApplied(storage, 'alice', NOW + 2);
  assert.equal(readFirstRunHandover(storage, 'alice', NOW + 3), null);
  assert.equal(handovers.wasFirstRunHandoverAppliedAfter(storage, 'alice', NOW + 1, NOW + 3), true);
  for (const [owner, since, now] of [['bob', NOW, NOW + 3], ['alice', NOW + 2, NOW + 3],
    ['alice', NOW + 3, NOW + 3], ['alice', NOW, NOW + 1], ['signed-out', NOW, NOW + 3]]) {
    assert.equal(handovers.wasFirstRunHandoverAppliedAfter(storage, owner, since, now), false);
  }
  clearFirstRunHandover(storage);
  assert.equal(values.size, 0);
});
test('replacement evidence supersedes only the exact tab draft revision the winning tab reviewed', () => {
  fresh();
  handovers.markFirstRunHandoverApplied(storage, 'alice', NOW + 2, 'replaced', 'winning-tab-revision');
  assert.equal(handovers.wasFirstRunHandoverAppliedAfter(storage, 'alice', NOW + 1, NOW + 3, 'winning-tab-revision'), true);
  assert.equal(handovers.wasFirstRunHandoverAppliedAfter(storage, 'alice', NOW + 1, NOW + 3, 'different-tab-revision'), false);
  assert.equal(handovers.wasFirstRunHandoverAppliedAfter(storage, 'alice', NOW + 1, NOW + 3, null), false);
});

test('unreadable or malformed application evidence never supersedes a draft', () => {
  fresh();
  handovers.markFirstRunHandoverApplied(storage, 'alice', NOW + 1);
  const key = [...values.keys()][0];
  for (const raw of ['{bad', 'null', '{}', JSON.stringify({ owner: 'alice', at: '1700000000001' })]) {
    storage.setItem(key, raw);
    assert.equal(handovers.wasFirstRunHandoverAppliedAfter(storage, 'alice', NOW, NOW + 2), false);
  }
  const blocked = { getItem() { throw Error(); }, setItem() { throw Error(); }, removeItem() { throw Error(); } };
  for (const unavailable of [blocked, null, undefined]) {
    assert.equal(handovers.wasFirstRunHandoverAppliedAfter(unavailable, 'alice', NOW, NOW + 2), false);
    assert.doesNotThrow(() => handovers.markFirstRunHandoverApplied(unavailable, 'alice', NOW + 1));
    assert.doesNotThrow(() => clearFirstRunHandover(unavailable));
  }
});

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('recovery gates handover, checks the choice and records resolution after applying', () => {
  const hook = source('app/veyrnox/_lib/useCreateDraftRecovery.js');
  assert.match(hook, /firstRun && !incoming\.current \? readFirstRunHandover\(deviceStorage\(\), actor\)/);
  assert.match(hook, /if \(handover && resolution === 'replaced'\) saved = cleanCreateDraft/);
  assert.match(hook, /latest\.current\.apply\([\s\S]*?markFirstRunHandoverApplied\(deviceStorage\(\), actor, Date\.now\(\), resolution, tabRevision\)/);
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
