import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as recovery from '../lib/createDraftRecovery.js';
import * as handover from '../lib/firstRunHandover.js';
import { internalModelId } from '../lib/publicModelIds.js';
import { readSyncBody } from '../lib/librarySync.js';
import { createDraftFollower } from '../app/veyrnox/_lib/librarySync.js';

const NOW = 1700000000000;
const guest = { modelId: 'flux-schnell', kind: 'image', prompt: 'A lighthouse at dusk.' };
const tabDraft = { modelId: 'veo-3', prompt: 'Keep this tab.', sources: { image: { assetId: 'saved-image', label: 'Original' } } };
const accountDraft = recovery.toSharedDraft({ modelId: 'veo-3', prompt: 'Keep this account.' });
const source = readFileSync(new URL('../app/veyrnox/_lib/useCreateDraftRecovery.js', import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '').replace('export default function', 'function');
const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
};

// Run the production hook with deterministic effects and timers, including the save effect after restoration.
async function restore({ tab = null, remote = { kind: 'ok', draft: null }, search = '', firstRun = true, incoming = false, withHandover = true } = {}) {
  const sessionStorage = storage(), device = storage();
  if (tab) recovery.writeCreateDraft(sessionStorage, 'alice', tab, NOW);
  if (withHandover) handover.writeFirstRunHandover(device, guest, NOW);
  const originalHandover = device.getItem(handover.FIRST_RUN_HANDOVER_STORAGE);
  const slots = [], effects = [], timers = new Map(), applied = [], accountWrites = [], assetCalls = [];
  let cursor = 0, dirty = true, output, timerId = 0, handoverReads = 0;
  let draft = recovery.cleanCreateDraft({ modelId: 'flux-schnell', prompt: '' });
  const deps = {
    ...recovery, ...handover, internalModelId, sessionStorage, location: { search },
    useFirstRunEnabled: () => firstRun,
    getStoredUserId: () => 'alice', onSessionChange() {},
    useSyncExternalStore: (_, snapshot) => snapshot(),
    useRef(value) { return slots[cursor++] ||= { current: value }; },
    useState(value) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = value;
      return [slots[index], next => {
        const value = typeof next === 'function' ? next(slots[index]) : next;
        if (!Object.is(value, slots[index])) { slots[index] = value; dirty = true; }
      }];
    },
    useEffect(effect, dependencies) {
      const index = cursor++, old = slots[index];
      if (!old || !dependencies || dependencies.some((value, i) => !Object.is(value, old.dependencies?.[i]))) {
        effects.push(() => { old?.cleanup?.(); slots[index] = { dependencies, cleanup: effect() }; });
      }
    },
    readCreateDraft: (store, actor) => recovery.readCreateDraft(store, actor, NOW),
    writeCreateDraft: (store, actor, value) => recovery.writeCreateDraft(store, actor, value, NOW),
    deviceStorage: () => device,
    readFirstRunHandover: (store, actor) => { handoverReads++; return handover.readFirstRunHandover(store, actor, NOW); },
    clearFirstRunHandover: store => {
      assert.equal(applied.length, 1, 'clear only after applying the handover');
      handover.clearFirstRunHandover(store);
    },
    fetchLibrarySync: async () => remote,
    gatewayFetch: async path => { assetCalls.push(path); return { url: 'https://media.invalid/source', mime_type: 'image/png' }; },
    pushDraft: async value => accountWrites.push(['push', value]),
    clearRemoteDraft: async () => accountWrites.push(['clear']),
    // The real follower, writing to the same fakes.
    createDraftFollower: () => createDraftFollower(async value => accountWrites.push(['push', value]), async () => accountWrites.push(['clear'])),
    setTimeout: (fn, delay) => { assert.equal(delay, 1500); timers.set(++timerId, fn); return timerId; },
    clearTimeout: id => timers.delete(id),
  };
  const hook = new Function(...Object.keys(deps), source + '\nreturn useCreateDraftRecovery;')(...Object.values(deps));
  const props = { incoming: { current: incoming }, apply: (value, sources) => { applied.push({ value, sources }); draft = value; dirty = true; }, reset() {} };
  for (let i = 0; i < 10; i++) {
    if (dirty) {
      cursor = 0; dirty = false;
      output = hook({ ...props, draft });
      for (const effect of effects.splice(0)) effect();
    }
    await new Promise(resolve => setImmediate(resolve));
    if (!dirty) break;
  }
  assert.equal(dirty, false, 'recovery settles');
  assert.equal(output.restoring, false);
  for (const fn of timers.values()) fn();
  for (const slot of slots) slot?.cleanup?.();
  const { retry, sourceEdited, ...state } = output;
  return {
    recovery: { applied, accountWrites, assetCalls, state, saved: sessionStorage.getItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`) },
    remaining: device.getItem(handover.FIRST_RUN_HANDOVER_STORAGE), originalHandover, handoverReads,
  };
}

for (const [name, options] of [
  ['a tab draft', { tab: tabDraft }],
  ['a tab draft hidden by the model filter', { tab: tabDraft, search: '?model=flux-schnell' }],
  ['an account draft', { remote: { kind: 'ok', draft: accountDraft } }],
  ['an account draft hidden by the model filter', { remote: { kind: 'ok', draft: accountDraft }, search: '?model=flux-schnell' }],
  ['both drafts', { tab: tabDraft, remote: { kind: 'ok', draft: accountDraft } }],
  ['an account draft that cannot be restored', { remote: { kind: 'ok', draft: { v: 2 } } }],
  ['an account draft matching the handover', { remote: { kind: 'ok', draft: recovery.toSharedDraft(guest) } }],
  ['an unavailable account read', { remote: { kind: 'unavailable' } }],
  ['a failed account read', { remote: { kind: 'error' } }],
  ['a tab draft and an unavailable account read', { tab: tabDraft, remote: { kind: 'unavailable' } }],
  ['the feature switched off', { firstRun: false }],
  ['an incoming draft', { incoming: true }],
]) {
  test(`handover waits with ${name}; recovery and account writes match no handover`, async () => {
    const baseline = await restore({ ...options, withHandover: false });
    const result = await restore(options);
    assert.deepEqual(result.recovery, baseline.recovery);
    assert.equal(result.remaining, result.originalHandover, 'handover remains byte-for-byte intact');
    assert.equal(result.handoverReads, 0, 'do not read or clear a waiting handover');
  });
}

test('an invalid stored account draft parsed by readSyncBody keeps the handover waiting without a PUT', async () => {
  const remote = { kind: 'ok', ...readSyncBody({
    draft: { ...accountDraft, modelId: 'invalid model id' },
    draft_updated_at: '2026-11-29T10:00:00Z',
  }) };
  assert.equal(remote.draft, null);
  assert.equal(remote.draftUpdatedAt, '2026-11-29T10:00:00Z');
  const baseline = await restore({ remote, withHandover: false });
  const result = await restore({ remote });
  assert.equal(result.recovery.accountWrites.some(([action]) => action === 'push'), false);
  assert.deepEqual(result.recovery, baseline.recovery);
  assert.deepEqual(result.recovery.applied, []);
  assert.equal(result.remaining, result.originalHandover);
  assert.equal(result.handoverReads, 0);
});

test('an empty tab and a successful empty account read apply, save and then clear the handover', async () => {
  const result = await restore();
  assert.equal(result.recovery.applied.length, 1);
  assert.equal(result.recovery.applied[0].value.prompt, guest.prompt);
  assert.equal(result.recovery.applied[0].value.modelId, guest.modelId);
  assert.equal(result.recovery.applied[0].value.goal, guest.kind);
  assert.deepEqual(result.recovery.accountWrites, [['push', recovery.toSharedDraft(guest)]]);
  assert.equal(JSON.parse(result.recovery.saved).prompt, guest.prompt);
  assert.equal(result.remaining, null);
});
