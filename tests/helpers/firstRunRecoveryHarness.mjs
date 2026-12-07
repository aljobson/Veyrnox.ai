import assert from 'node:assert/strict';
import * as recovery from '../../lib/createDraftRecovery.js';
import * as handovers from '../../lib/firstRunHandover.js';
import { hookHarness } from './editorRoundHarness.mjs';
import { createDraftFollower } from '../../app/veyrnox/_lib/librarySync.js';

export const flush = () => new Promise(setImmediate);
export const words = { kind: 'image', modelId: 'flux-schnell', prompt: 'New handover words' };
export const old = { modelId: 'flux-schnell', prompt: 'Old tab words' };
export const APPLIED_STORAGE = 'veyrnox_first_run_handover_applied_v1';
export const NOW = 1700000000000;
// The real follower over the stand-in writes; whether the account holds the words has its own tests.
const conflictListeners = new Set();
const withFollower = sync => ({ createDraftFollower: () => createDraftFollower(sync.pushDraft, () => sync.clearRemoteDraft()),
  onDraftWriteResult: listener => { conflictListeners.add(listener); return () => conflictListeners.delete(listener); }, ...sync });
export function setup(t, { hidden = false, handover = true, enabled = true, incoming = false, librarySync } = {}) {
  let h = hookHarness();
  t.after(() => h.dispose());
  const events = [], listeners = new Set(), values = new Map(), local = new Map();
  const storage = data => ({ getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) });
  const tab = storage(values), device = storage(local);
  const doc = { visibilityState: hidden ? 'hidden' : 'visible',
    addEventListener(type, fn) { assert.equal(type, 'visibilitychange'); listeners.add(fn); },
    removeEventListener(type, fn) { listeners.delete(fn); } };
  for (const [key, value] of Object.entries({ document: doc, sessionStorage: tab, localStorage: device, location: { search: '' } })) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => { if (before) Object.defineProperty(globalThis, key, before); else delete globalThis[key]; });
  }
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW });
  let actor = 'alice', draft = old, token = async () => 'fresh', reopen = recovery.reopenDraftSources;
  let remote = { kind: 'ok', draft: recovery.toSharedDraft({ ...old, prompt: 'Account words' }) };
  if (handover) handovers.writeFirstRunHandover(device, words);
  recovery.writeCreateDraft(tab, actor, old);
  const load = () => h.load('app/veyrnox/_lib/useCreateDraftRecovery.js', {
    '../../lib/authClient': { getStoredUserId: () => actor, onSessionChange() {}, getFreshAccessToken: () => { events.push('token'); return token(); } },
    '../../../lib/createDraftRecovery': { ...recovery, readCreateDraft: (...args) => { events.push('tab'); return recovery.readCreateDraft(...args); },
      reopenDraftSources: (...args) => reopen(...args) },
    '../../../lib/firstRunHandover.js': { ...handovers, readFirstRunHandover: (...args) => { events.push('handover'); return handovers.readFirstRunHandover(...args); } },
    '../../../components/I18nProvider': { useI18n: () => ({ t: key => key }) },
    './librarySync': withFollower(librarySync || { fetchLibrarySyncForHandover: async () => { events.push('fetch'); return typeof remote === 'function' ? remote() : remote; }, fetchLibrarySync: async () => { events.push('fetch'); return typeof remote === 'function' ? remote() : remote; },
      pushDraft: async value => { events.push(['PUT', value.prompt]); return true; }, clearRemoteDraft: async () => { events.push('DELETE'); } }),
    './gateway': { gatewayFetch() { throw Error('no sources expected'); } },
    '../../../lib/publicModelIds.js': { internalModelId: x => x },
    '../_components/FirstRunFlag': { useFirstRunEnabled: () => enabled },
  });
  let { default: useRecovery } = load();
  const props = { incoming: { current: incoming }, apply: (value, reopened) => { events.push(['apply', value.prompt]); draft = reopened ? { ...value, sources: reopened } : value; }, reset() {} };
  const render = () => h.render(useRecovery, { ...props, draft });
  // The account server refused a write of this tab as stale (draft_conflict), as librarySync reports it.
  const emitConflict = id => { for (const fn of [...conflictListeners]) fn(id ?? actor, false); };
  const emitSaved = id => { for (const fn of [...conflictListeners]) fn(id ?? actor, true); };
  return { emitConflict, emitSaved, get h() { return h; }, useRecovery: () => useRecovery({ ...props, draft }), events, listeners, device, tab, render, actor: value => { actor = value; }, draft: value => { draft = value; },
    freshDocument() { h.dispose(); h = hookHarness(); useRecovery = load().default; draft = old; },
    currentDraft: () => draft, reopen: value => { reopen = value; },
    consume(resolution = 'replaced', revision = recovery.readCreateDraftRevision(tab, actor)) { t.mock.timers.tick(1); handovers.markFirstRunHandoverApplied(device, actor, Date.now(), resolution, revision); },
    token: value => { token = value; }, remote: value => { remote = value; }, hidden() { doc.visibilityState = 'hidden'; },
    visible() { doc.visibilityState = 'visible'; for (const fn of [...listeners]) fn(); } };
}

