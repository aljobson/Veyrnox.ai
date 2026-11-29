import test from 'node:test';
import assert from 'node:assert/strict';
import * as recovery from '../lib/createDraftRecovery.js';
import * as handovers from '../lib/firstRunHandover.js';
import { hookHarness } from './helpers/editorRoundHarness.mjs';

const flush = () => new Promise(setImmediate);
const words = { kind: 'image', modelId: 'flux-schnell', prompt: 'New handover words' };
const old = { modelId: 'flux-schnell', prompt: 'Old tab words' };
const APPLIED_STORAGE = 'veyrnox_first_run_handover_applied_v1';
const NOW = 1700000000000;
function setup(t, { hidden = false, handover = true, enabled = true, incoming = false } = {}) {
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
    './librarySync': { fetchLibrarySync: async () => { events.push('fetch'); return typeof remote === 'function' ? remote() : remote; },
      pushDraft: async value => { events.push(['PUT', value.prompt]); }, clearRemoteDraft: async () => { events.push('DELETE'); } },
    './gateway': { gatewayFetch() { throw Error('no sources expected'); } },
    '../../../lib/publicModelIds.js': { internalModelId: x => x },
    '../_components/FirstRunFlag': { useFirstRunEnabled: () => enabled },
  });
  let { default: useRecovery } = load();
  const props = { incoming: { current: incoming }, apply: value => { events.push(['apply', value.prompt]); draft = value; }, reset() {} };
  const render = () => h.render(useRecovery, { ...props, draft });
  return { get h() { return h; }, events, listeners, device, tab, render, actor: value => { actor = value; }, draft: value => { draft = value; },
    freshDocument() { h.dispose(); h = hookHarness(); useRecovery = load().default; draft = old; },
    currentDraft: () => draft, reopen: value => { reopen = value; },
    consume() { t.mock.timers.tick(1); handovers.markFirstRunHandoverApplied(device, actor); },
    token: value => { token = value; }, remote: value => { remote = value; }, hidden() { doc.visibilityState = 'hidden'; },
    visible() { doc.visibilityState = 'visible'; for (const fn of [...listeners]) fn(); } };
}

test('B1: hidden tab waits before reading either draft and remains restoring without saving', async t => {
  const s = setup(t, { hidden: true });
  assert.equal(s.render().restoring, true);
  await flush();
  assert.deepEqual(s.events, ['handover']);
  assert.equal(s.listeners.size, 1);
  assert.equal(s.render().restoring, true);
  t.mock.timers.tick(2000);
  assert.deepEqual(s.events, ['handover']);
  s.visible();
  await flush();
  assert.equal(s.listeners.size, 0);
  assert.ok(s.events.some(e => Array.isArray(e) && e[1] === words.prompt));
  assert.equal(s.render().restoring, false);
  assert.equal(handovers.readFirstRunHandover(s.device, 'alice'), null);
});

const writes = s => s.events.filter(e => e === 'DELETE' || (Array.isArray(e) && e[0] === 'PUT'));

for (const outcome of ['unavailable', 'named model']) {
  for (const prompt of [old.prompt, '']) {
    test(`F1: unchanged stale words stay blocked across a fresh document (${outcome}, ${JSON.stringify(prompt)})`, async t => {
      const s = setup(t, { handover: false });
      recovery.writeCreateDraft(s.tab, 'alice', { ...old, prompt });
      s.consume();
      if (outcome === 'unavailable') s.remote({ kind: 'unavailable' });
      else location.search = `?model=${old.modelId}`;
      s.render(); await flush();
      assert.equal(s.currentDraft().prompt, prompt);
      s.render(); // Run the persistence effect after recovery has loaded.
      s.draft({ ...s.currentDraft(), duration: '10s' }); s.render();
      t.mock.timers.tick(1500);
      assert.deepEqual(writes(s), []);

      s.freshDocument(); // New hooks AND new module state; retain the same browser storage.
      s.remote(account({ ...old, prompt: 'Account words' }));
      s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
      assert.deepEqual(writes(s), [], 'a reload must not enable PUT or DELETE for unchanged stale words');
      assert.equal(recovery.readCreateDraftAt(s.tab, 'alice'), NOW, 'preserve the original staleness');
      s.draft({ ...s.currentDraft(), prompt: 'Edited after reload' }); s.render(); t.mock.timers.tick(1500);
      assert.deepEqual(writes(s), [['PUT', 'Edited after reload']]);
      assert.ok(recovery.readCreateDraftAt(s.tab, 'alice') > NOW + 1, 'an edit saves with a fresh timestamp');
    });
  }
}

test('F2: a present handover overrides stale-tab blocking and saves its newer intent', async t => {
  const s = setup(t, { handover: false });
  s.consume();
  t.mock.timers.tick(1);
  handovers.writeFirstRunHandover(s.device, words);
  s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
  assert.equal(s.currentDraft().prompt, words.prompt);
  assert.deepEqual(writes(s), [['PUT', words.prompt]]);
  assert.equal(recovery.readCreateDraft(s.tab, 'alice').prompt, words.prompt);
  assert.equal(handovers.readFirstRunHandover(s.device, 'alice'), null);
});

for (const outcome of ['account', 'empty account', 'unavailable', 'invalid account', 'named model']) {
  test(`recovery started after application keeps a stale tab safe: ${outcome}`, async t => {
    const s = setup(t, { handover: false });
    s.consume(); // The other window finished before this hook even mounted.
    if (outcome === 'empty account') s.remote(account({ ...old, prompt: '', seed: '42' }));
    if (outcome === 'unavailable') s.remote({ kind: 'unavailable' });
    if (outcome === 'invalid account') s.remote({ kind: 'ok', draft: null });
    if (outcome === 'named model') location.search = `?model=${old.modelId}`;
    const original = s.tab.getItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`);
    s.render(); await flush();
    assert.equal(s.tab.getItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`), original, 'do not delete the fallback up front');
    const prompt = outcome === 'account' ? 'Account words' : outcome === 'empty account' ? '' : old.prompt;
    assert.equal(s.currentDraft().prompt, prompt);
    s.render(); t.mock.timers.tick(1500);
    assert.deepEqual(writes(s), [], 'restoration must not PUT or DELETE');
    for (const settings of [{ duration: '10s' }, { modelId: 'other-model' }, { seed: '' }]) {
      s.draft({ ...s.currentDraft(), ...settings }); s.render(); t.mock.timers.tick(1500);
      assert.deepEqual(writes(s), [], 'settings must not release either write');
    }
    if (outcome !== 'unavailable') {
      s.draft({ ...s.currentDraft(), prompt: 'Edited now' }); s.render(); t.mock.timers.tick(1500);
      assert.deepEqual(writes(s), [['PUT', 'Edited now']]);
      s.draft({ ...old, prompt: '' }); s.render(); t.mock.timers.tick(1500);
      assert.equal(writes(s).at(-1), 'DELETE');
    }
  });
}

for (const reason of ['no marker', 'other account', 'blocked storage', 'flag off', 'newer tab', 'same time']) {
  test(`recovery after application leaves ordinary drafts writable: ${reason}`, async t => {
    const s = setup(t, { handover: false, enabled: reason !== 'flag off' });
    if (reason !== 'no marker') s.consume();
    if (reason === 'other account') handovers.markFirstRunHandoverApplied(s.device, 'bob');
    if (reason === 'blocked storage') s.device.getItem = () => { throw Error('SecurityError'); };
    if (reason === 'newer tab') t.mock.timers.tick(1);
    if (reason === 'newer tab' || reason === 'same time') recovery.writeCreateDraft(s.tab, 'alice', old);
    s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
    assert.equal(s.currentDraft().prompt, old.prompt);
    assert.deepEqual(writes(s), [['PUT', old.prompt]]);
  });
}

for (const reason of ['expired', 'never applied', 'sign-out', 'stale marker', 'same-time marker', 'other account marker', 'other account handover', 'blocked storage']) {
  test(`missing handover (${reason}) preserves the tab draft and permits account writes`, async t => {
    const s = setup(t, { hidden: true });
    // Only the handover is about to expire; the tab draft is still fresh.
    if (reason === 'expired') handovers.writeFirstRunHandover(s.device, words, NOW - 86400000 + 1);
    if (reason === 'stale marker' || reason === 'same-time marker') {
      s.device.setItem(APPLIED_STORAGE, JSON.stringify({ owner: 'alice', at: NOW - (reason === 'stale marker' ? 1 : 0) }));
    }
    s.render(); await flush();
    assert.equal(s.listeners.size, 1);
    t.mock.timers.tick(2);
    if (reason === 'other account handover') handovers.claimFirstRunHandover(s.device, 'bob');
    else if (reason === 'sign-out') handovers.clearFirstRunHandover(s.device);
    else if (reason !== 'expired') s.device.removeItem(handovers.FIRST_RUN_HANDOVER_STORAGE);
    if (reason === 'other account marker') s.device.setItem(APPLIED_STORAGE, JSON.stringify({ owner: 'bob', at: Date.now() }));
    if (reason === 'blocked storage') {
      s.device.setItem(APPLIED_STORAGE, JSON.stringify({ owner: 'alice', at: Date.now() }));
      s.device.getItem = () => { throw Error('SecurityError'); };
      s.device.removeItem = () => { throw Error('SecurityError'); };
    }
    s.visible(); await flush();
    assert.equal(recovery.readCreateDraft(s.tab, 'alice')?.prompt, old.prompt, 'the tab draft must survive');
    assert.ok(s.events.includes('tab'), 'normal recovery reads the tab draft');
    assert.deepEqual(s.events.filter(e => Array.isArray(e) && e[0] === 'apply'), [['apply', old.prompt]]);
    s.render(); t.mock.timers.tick(1500);
    assert.deepEqual(writes(s), [['PUT', old.prompt]], 'no supersession block without positive evidence');
  });
}

test('applying a handover records only its account and application time', async t => {
  const s = setup(t);
  let resolve;
  s.token(() => new Promise(done => { resolve = done; }));
  s.render(); await flush();
  assert.equal(s.device.getItem(APPLIED_STORAGE), null, 'not marked before applying');
  t.mock.timers.tick(1);
  resolve('fresh'); await flush();
  assert.deepEqual(JSON.parse(s.device.getItem(APPLIED_STORAGE)), { owner: 'alice', at: NOW + 1 });
  assert.equal(handovers.readFirstRunHandover(s.device, 'alice'), null);
});

async function supersede(s) {
  s.render(); await flush();
  s.consume();
  s.visible(); await flush(); s.render();
}

for (const prompt of ['Account words', '', null]) {
  for (const replay of [false, true]) {
    test(`superseded prompt ${JSON.stringify(prompt)} blocks settings until edited (effect replay: ${replay})`, async t => {
      const s = setup(t, { hidden: true });
      if (prompt === null) {
        s.draft({ ...old, prompt: null });
        s.remote({ kind: 'ok', draft: null });
      } else s.remote({ kind: 'ok', draft: recovery.toSharedDraft({ ...old, prompt, seed: '42' }) });
      s.render();
      if (replay) s.h.replayEffects(); // React's setup / cleanup / setup, with retained state.
      await flush();
      assert.equal(s.listeners.size, 1);
      s.consume();
      s.visible(); await flush();
      assert.equal(s.tab.getItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`), null);
      assert.ok(!s.events.includes('tab'), 'never read the superseded tab draft');
      assert.equal(s.events.some(e => Array.isArray(e) && e[0] === 'apply'), prompt !== null);
      s.render(); t.mock.timers.tick(2000);
      assert.deepEqual(writes(s), [], 'recovery itself must not lift the block');
      if (replay) {
        s.h.replayEffects(); s.render(); await flush(); s.render();
        t.mock.timers.tick(2000);
        assert.deepEqual(writes(s), [], 'repeated recovery must not lift the block');
      }
      for (const settings of [{ modelId: 'other-model' }, { duration: '10s' }, { aspect: '9:16' },
        { count: 2, seed: '42', negative: 'blur', voice: 'voice' }, {}]) {
        s.draft({ ...old, prompt, ...settings }); s.render(); t.mock.timers.tick(2000);
        assert.deepEqual(writes(s), [], 'settings alone must cause neither PUT nor DELETE');
      }
      s.draft({ ...old, prompt: 'Newer intent' }); s.render();
      t.mock.timers.tick(1499); assert.deepEqual(writes(s), []);
      t.mock.timers.tick(1); assert.deepEqual(writes(s), [['PUT', 'Newer intent']]);
      // Returning to the recovery words must not re-arm the block.
      s.draft({ ...old, prompt }); s.render(); t.mock.timers.tick(1500);
      assert.deepEqual(writes(s).at(-1), prompt ? ['PUT', prompt] : 'DELETE');
      s.draft({ ...old, prompt: '' }); s.render(); t.mock.timers.tick(1500);
      assert.equal(writes(s).at(-1), 'DELETE');
      assert.equal(recovery.readCreateDraft(s.tab, 'alice').prompt, '');
    });
  }
}

test('clearing the recovered prompt is itself newer intent', async t => {
  const s = setup(t, { hidden: true });
  await supersede(s);
  s.draft({ ...old, prompt: '' }); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s), ['DELETE']);
});

test('supersession and prompt baselines stay per account through sign-out and recovery', async t => {
  const s = setup(t, { hidden: true });
  await supersede(s);
  s.actor('bob'); s.render(); await flush(); s.render();
  s.draft({ ...old, prompt: 'Bob syncs normally' }); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s), [['PUT', 'Bob syncs normally']]);
  s.draft({ ...old, prompt: '' }); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s), [['PUT', 'Bob syncs normally'], 'DELETE']);

  // Both accounts are blocked; retry recovery preserves Bob's current empty prompt.
  s.remote({ kind: 'ok', draft: recovery.toSharedDraft({ ...old, prompt: 'Bob recovered words' }) });
  handovers.writeFirstRunHandover(s.device, words);
  s.hidden(); s.render().retry();
  await supersede(s);
  assert.deepEqual(s.events.filter(e => Array.isArray(e) && e[0] === 'apply').at(-1), ['apply', '']);
  const before = writes(s);
  for (const [actor, prompt] of [['alice', 'Account words'], ['bob', '']]) {
    s.actor(''); s.render(); await flush();
    s.actor(actor); s.render(); await flush(); s.render();
    s.draft({ ...old, prompt, duration: '10s' }); s.render(); t.mock.timers.tick(1500);
    assert.deepEqual(writes(s), before, `${actor}: settings after returning remain blocked`);
  }
  s.draft({ ...old, prompt: 'Bob newer intent' }); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s), [...before, ['PUT', 'Bob newer intent']]);
  s.actor('alice'); s.render(); await flush(); s.render();
  s.draft({ ...old, prompt: 'Account words', aspect: '1:1' }); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s), [...before, ['PUT', 'Bob newer intent']], 'Bob did not unblock Alice');
  s.draft({ ...old, prompt: 'Alice newer intent' }); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s).at(-1), ['PUT', 'Alice newer intent']);
  s.draft({ ...old, prompt: '' }); s.render(); t.mock.timers.tick(1500);
  assert.equal(writes(s).at(-1), 'DELETE');
});

test('R1: a superseded tab with a named model does not apply the account draft', async t => {
  const s = setup(t, { hidden: true });
  location.search = '?model=other';
  s.render(); await flush();
  assert.equal(s.render().restoring, true);
  s.consume();
  s.visible(); await flush();
  assert.ok(s.events.includes('fetch'), 'the account draft was available');
  assert.equal(s.tab.getItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`), null);
  assert.ok(!s.events.some(e => Array.isArray(e) && e[0] === 'apply'));
  assert.equal(s.render().restoring, false);
});

test('B1: cancelling a hidden restore removes the listener without applying or clearing the handover', async t => {
  const s = setup(t, { hidden: true });
  s.render(); await flush();
  assert.equal(s.listeners.size, 1);
  s.h.dispose();
  assert.equal(s.listeners.size, 0);
  s.visible(); await flush();
  assert.deepEqual(s.events, ['handover']);
  assert.deepEqual(handovers.readFirstRunHandover(s.device, 'alice'), words);
});

test('B1: an actor change while hidden is revalidated before reading or applying', async t => {
  const s = setup(t, { hidden: true });
  s.render(); await flush();
  s.actor('bob'); s.visible(); await flush();
  assert.deepEqual(s.events, ['handover']);
  assert.deepEqual(handovers.readFirstRunHandover(s.device, 'alice'), words);
});

test('B6: visible handover waits for a fresh token before account fetch and replaces both drafts', async t => {
  const s = setup(t);
  let resolve;
  s.token(() => new Promise(done => { resolve = done; }));
  s.render(); await flush();
  assert.equal(s.events[0], 'handover');
  assert.ok(s.events.includes('token'));
  assert.ok(!s.events.includes('fetch'));
  assert.equal(s.render().restoring, true);
  resolve('fresh'); await flush(); s.render(); t.mock.timers.tick(2000);
  assert.ok(s.events.indexOf('token') < s.events.indexOf('fetch'));
  assert.ok(s.events.some(e => Array.isArray(e) && e[0] === 'PUT' && e[1] === words.prompt));
});

test('B6: actor changes during token restoration cannot apply the previous account handover', async t => {
  const s = setup(t);
  let resolve;
  s.token(() => new Promise(done => { resolve = done; }));
  s.render(); await flush();
  assert.equal(typeof resolve, 'function');
  s.actor('bob'); resolve(null); await flush();
  assert.ok(!s.events.includes('fetch'));
  assert.ok(!s.events.some(e => Array.isArray(e) && e[0] === 'apply'));
});

test('without a handover, with flag off, or with an incoming draft, no fresh-token wait is added', async t => {
  for (const options of [{ handover: false }, { enabled: false }, { incoming: true }]) {
    await t.test(JSON.stringify(options), async t => {
      const s = setup(t, { hidden: true, ...options });
      s.render(); await flush();
      assert.equal(s.listeners.size, 0);
      assert.ok(!s.events.includes('token'));
      assert.equal(s.render().restoring, false);
    });
  }
});


function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

const newer = recovery.cleanCreateDraft({ ...old, prompt: 'Window A edited these words', duration: '10s', aspect: '9:16', seed: '42' });
const account = draft => ({ kind: 'ok', draft: recovery.toSharedDraft(draft) });

for (const wait of ['account read', 'token', 'source reopening']) {
  for (const outcome of ['fresh draft', 'unavailable', 'another model', 'retry defaults']) {
    test(`visible window loses during ${wait}: ${outcome}`, async t => {
      const s = setup(t);
      const pending = deferred(), fresh = deferred();
      const defaults = recovery.cleanCreateDraft({ ...old, prompt: null });
      s.draft(defaults);
      if (outcome === 'another model') location.search = '?model=other';
      if (outcome === 'retry defaults') {
        // Start a second recovery while the first is still waiting for its token.
        s.token(() => new Promise(() => {}));
        s.render(); await flush();
        s.render().retry();
      }
      let reads = 0;
      const stale = account({ ...old, prompt: 'Account words before A saved' });
      s.remote(() => ++reads === 1 ? (wait === 'account read' ? pending.promise : stale) : fresh.promise);
      if (wait === 'token') s.token(() => pending.promise);
      else s.token(async () => 'fresh');
      if (wait === 'source reopening') {
        let reopens = 0;
        s.reopen((...args) => ++reopens === 1 ? pending.promise : recovery.reopenDraftSources(...args));
      }
      s.render(); await flush();
      assert.equal(s.render().restoring, true);
      assert.equal(reads, wait === 'token' ? 0 : 1);
      s.consume(); // Window A applied, then saved its newer prompt while B was waiting.
      const marker = s.device.getItem(APPLIED_STORAGE);
      pending.resolve(wait === 'account read' ? stale : wait === 'token' ? 'fresh' : { restored: {}, failed: [] });
      await flush();
      assert.equal(reads, 2, 'must request a fresh account copy after losing the race');
      assert.equal(s.tab.getItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`), null, 'discard B’s session draft');
      assert.deepEqual(s.events.filter(e => Array.isArray(e) && e[0] === 'apply'), [], 'never apply cached handover or stale account words');
      assert.equal(s.render().restoring, true, 'wait for the fresh read');
      t.mock.timers.tick(2000);
      assert.deepEqual(writes(s), []);
      fresh.resolve(outcome === 'unavailable' ? { kind: 'unavailable' } : account(newer));
      await flush();
      const restores = !['unavailable', 'another model'].includes(outcome);
      assert.deepEqual(s.events.filter(e => Array.isArray(e) && e[0] === 'apply'), restores ? [['apply', newer.prompt]] : []);
      assert.deepEqual(s.currentDraft(), restores ? newer : defaults, 'untouched form defaults must not overwrite recovery');
      assert.equal(s.render().restoring, false);
      assert.equal(s.device.getItem(APPLIED_STORAGE), marker, 'B must not mark another application');
      t.mock.timers.tick(2000);
      assert.deepEqual(writes(s), [], 'recovery must neither PUT nor DELETE');
      s.draft({ ...s.currentDraft(), aspect: '1:1', count: 2 });
      s.render(); t.mock.timers.tick(2000);
      assert.deepEqual(writes(s), [], 'settings do not release the write block');
      if (outcome !== 'unavailable') {
        s.draft({ ...s.currentDraft(), prompt: 'B now edits' });
        s.render(); t.mock.timers.tick(1500);
        assert.deepEqual(writes(s), [['PUT', 'B now edits']]);
      }
    });
  }
}

for (const reason of ['expired', 'cleared']) {
  test(`visible cached handover ${reason} without an applied marker retains normal behavior`, async t => {
    const s = setup(t);
    const pending = deferred();
    if (reason === 'expired') handovers.writeFirstRunHandover(s.device, words, NOW - 86400000 + 1);
    s.token(() => pending.promise);
    s.render(); await flush();
    t.mock.timers.tick(2);
    if (reason === 'cleared') handovers.clearFirstRunHandover(s.device);
    assert.equal(handovers.readFirstRunHandover(s.device, 'alice'), null);
    pending.resolve('fresh'); await flush();
    assert.deepEqual(s.events.filter(e => Array.isArray(e) && e[0] === 'apply'), [['apply', words.prompt]]);
    assert.equal(s.render().restoring, false);
    t.mock.timers.tick(1500);
    assert.deepEqual(writes(s), [['PUT', words.prompt]]);
    assert.equal(s.events.filter(e => e === 'fetch').length, 1);
  });
}
