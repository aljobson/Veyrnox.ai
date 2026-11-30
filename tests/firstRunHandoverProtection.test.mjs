import test from 'node:test';
import assert from 'node:assert/strict';
import * as recovery from '../lib/createDraftRecovery.js';
import * as handovers from '../lib/firstRunHandover.js';
import { setup, flush, words, old, APPLIED_STORAGE, NOW } from './helpers/firstRunRecoveryHarness.mjs';
const key = `${recovery.CREATE_DRAFT_STORAGE}:alice`;
const writes = s => s.events.filter(e => e === 'DELETE' || (Array.isArray(e) && e[0] === 'PUT'));
const account = draft => ({ kind: 'ok', draft: recovery.toSharedDraft(draft) });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

for (const answer of ['keep', 'useNew']) test(`conflict waits without writes, then ${answer}`, async t => {
  const s = setup(t);
  const before = s.tab.getItem(key), handover = s.device.getItem(handovers.FIRST_RUN_HANDOVER_STORAGE);
  s.render(); await flush();
  const result = s.render();
  assert.equal(result.restoring, true);
  assert.equal(result.choice.tab.prompt, old.prompt);
  assert.equal(result.choice.account.prompt, 'Account words');
  t.mock.timers.tick(2000);
  assert.deepEqual(writes(s), []);
  assert.equal(s.tab.getItem(key), before);
  assert.equal(s.device.getItem(handovers.FIRST_RUN_HANDOVER_STORAGE), handover);
  assert.equal(s.device.getItem(APPLIED_STORAGE), null);
  result.choice[answer](); await flush(); s.render(); t.mock.timers.tick(1500);
  assert.equal(s.currentDraft().prompt, answer === 'keep' ? old.prompt : words.prompt);
  assert.equal(handovers.readFirstRunHandover(s.device, 'alice'), null);
  assert.equal(JSON.parse(s.device.getItem(APPLIED_STORAGE)).resolution, answer === 'keep' ? 'kept' : 'replaced');
});

for (const kind of ['unavailable', 'unread']) test(`unread account ${kind} leaves handover waiting and cannot write remotely`, async t => {
  const s = setup(t); s.remote({ kind });
  s.render(); await flush();
  assert.equal(s.render().choice, null);
  assert.equal(s.currentDraft().prompt, old.prompt);
  assert.equal(s.render().status, 'app.create.draftChoice.waiting');
  s.draft({ ...old, prompt: 'edited while unread' }); s.render(); t.mock.timers.tick(2000);
  assert.deepEqual(writes(s), []);
  assert.deepEqual(handovers.readFirstRunHandover(s.device, 'alice'), words);
});

for (const kind of ['ok', 'off']) test(`no meaningful draft with ${kind} applies without asking`, async t => {
  const s = setup(t); recovery.writeCreateDraft(s.tab, 'alice', { ...old, prompt: null });
  s.remote({ kind, draft: null });
  s.render(); await flush(); s.render();
  assert.equal(s.currentDraft().prompt, words.prompt);
  assert.equal(s.render().choice, null);
});

for (const other of ['same', 'different', 'different model']) test(`every raw copy must match: ${other}`, async t => {
  const s = setup(t); recovery.writeCreateDraft(s.tab, 'alice', words);
  s.remote(account({ ...words, ...(other === 'different' ? { prompt: 'other' } : other === 'different model' ? { modelId: 'other' } : {}), seed: '42' }));
  location.search = '?model=unrelated';
  s.render(); await flush();
  if (other === 'same') {
    assert.equal(s.render().choice, null); assert.equal(s.currentDraft().prompt, words.prompt);
    assert.equal(JSON.parse(s.device.getItem(APPLIED_STORAGE)).resolution, 'kept');
  } else assert.ok(s.render().choice);
});

for (const source of [{ needsUpload: true, label: 'upload' }, { assetId: 'failed-source', label: 'library' }]) {
  test(`explicit keep ignores model filter and preserves sources across reload: ${source.label}`, async t => {
    const s = setup(t);
    const saved = { ...old, prompt: null, sources: { image: source } };
    recovery.writeCreateDraft(s.tab, 'alice', saved);
    const before = s.tab.getItem(key);
    location.search = '?model=other';
    s.render(); await flush(); assert.ok(s.render().choice);
    t.mock.timers.tick(1); s.render().choice.keep(); await flush(); s.render();
    assert.equal(s.currentDraft().modelId, old.modelId);
    assert.equal(s.render().blocked, true);
    assert.equal(s.tab.getItem(key), before);
    s.freshDocument(); s.draft({ modelId: 'other', prompt: null }); s.render(); await flush(); s.render();
    assert.equal(s.currentDraft().modelId, old.modelId);
    assert.equal(s.tab.getItem(key), before);
    assert.equal(handovers.wasFirstRunHandoverAppliedAfter(s.device, 'alice', NOW), false);
  });
}

test('raw stale tab participates in choice', async t => {
  const s = setup(t, { handover: false }); s.consume(); t.mock.timers.tick(1);
  handovers.writeFirstRunHandover(s.device, words); s.remote(account(words));
  s.render(); await flush(); assert.equal(s.render().choice.tab.prompt, old.prompt);
});

for (const transition of ['bob', '', 'unmount']) test(`open choice cancelled on ${transition} writes nothing`, async t => {
  const s = setup(t); s.render(); await flush(); const choice = s.render().choice;
  const before = s.tab.getItem(key);
  if (transition === 'unmount') s.h.dispose(); else { s.actor(transition); s.render(); }
  choice.useNew(); await flush();
  assert.equal(s.tab.getItem(key), before);
  assert.deepEqual(writes(s), []);
  assert.equal(s.device.getItem(APPLIED_STORAGE), null);
  assert.deepEqual(handovers.readFirstRunHandover(s.device, 'alice'), words);
});

for (const wait of ['choice', 'hidden', 'sources']) test(`another window keeps during ${wait}: own draft and hold survive reload and account switches`, async t => {
  const s = setup(t, { hidden: wait === 'hidden' });
  let finish;
  if (wait === 'sources') s.reopen(() => new Promise(resolve => { finish = resolve; }));
  s.render(); await flush();
  const choice = wait === 'hidden' ? null : s.render().choice;
  if (wait === 'sources') { choice.useNew(); await flush(); }
  s.consume('kept');
  const marker = s.device.getItem(APPLIED_STORAGE);
  if (wait === 'hidden') s.visible();
  else if (wait === 'choice') choice.useNew();
  else { s.reopen(recovery.reopenDraftSources); finish({ restored: {}, failed: [] }); }
  await flush(); s.render(); t.mock.timers.tick(1500);
  assert.equal(s.currentDraft().prompt, old.prompt);
  assert.deepEqual(writes(s), []);
  assert.equal(s.device.getItem(APPLIED_STORAGE), marker);
  for (const next of ['bob', '', 'alice']) {
    s.actor(next); s.render(); await flush();
  }
  s.render(); t.mock.timers.tick(1500); assert.deepEqual(writes(s), []);
  // A real sign-out clears the device marker, but must not clear the tab's hold.
  handovers.clearFirstRunHandover(s.device);
  s.actor(''); s.render(); await flush(); s.actor('alice'); s.render(); await flush();
  s.freshDocument(); s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
  assert.equal(s.currentDraft().prompt, old.prompt); assert.deepEqual(writes(s), []);
  s.draft({ ...old, duration: '10s' }); s.render(); t.mock.timers.tick(1500); assert.deepEqual(writes(s), []);
  s.draft({ ...old, prompt: 'Alice edited' }); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s), [['PUT', 'Alice edited']]);
});

for (const removal of ['missing', 'expired']) test(`account hold removed when tab draft is ${removal}`, t => {
  const s = setup(t, { handover: false });
  recovery.writeDraftAccountHold(s.tab, 'alice', old.prompt);
  if (removal === 'missing') s.tab.removeItem(key); else t.mock.timers.tick(86400000);
  assert.equal(recovery.readDraftAccountHold(s.tab, 'alice'), null);
  recovery.writeCreateDraft(s.tab, 'alice', old);
  assert.equal(recovery.readDraftAccountHold(s.tab, 'alice'), null);
});

test('account-only keep restores settings and ignores the model in the link', async t => {
  const s = setup(t); s.tab.removeItem(key);
  s.remote(account({ ...old, prompt: 'Account only', seed: '42', duration: '10s' }));
  location.search = '?model=other'; s.render(); await flush();
  assert.equal(s.render().choice.tab, null);
  s.render().choice.keep(); await flush(); s.render();
  assert.equal(s.currentDraft().prompt, 'Account only');
  assert.equal(s.currentDraft().seed, '42');
  assert.equal(s.currentDraft().duration, '10s');
});

test('both accounts retain independent Keep holds through switching and fresh documents', async t => {
  const s = setup(t); s.render(); await flush(); const a = s.render().choice;
  s.consume('kept'); a.keep(); await flush(); s.render();
  s.actor('bob'); recovery.writeCreateDraft(s.tab, 'bob', { ...old, prompt: 'Bob draft' });
  handovers.writeFirstRunHandover(s.device, words); s.render(); await flush();
  const b = s.render().choice; s.consume('kept'); b.useNew(); await flush(); s.render();
  handovers.clearFirstRunHandover(s.device);
  for (const owner of ['alice', 'bob', 'alice']) {
    s.actor(owner); s.freshDocument(); s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
    assert.deepEqual(writes(s), []);
    assert.equal(s.currentDraft().prompt, owner === 'alice' ? old.prompt : 'Bob draft');
  }
  s.draft({ ...old, prompt: 'Alice edit' }); s.render(); t.mock.timers.tick(1500);
  s.actor('bob'); s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s), [['PUT', 'Alice edit']]);
});

for (const answer of ['keep', 'useNew']) test(`another window replaces before choice answer ${answer}`, async t => {
  const s = setup(t); s.render(); await flush(); const choice = s.render().choice;
  s.consume(); const marker = s.device.getItem(APPLIED_STORAGE);
  s.remote(account({ ...old, prompt: 'Winning window' }));
  choice[answer](); await flush();
  assert.equal(s.tab.getItem(key), null);
  assert.equal(s.currentDraft().prompt, 'Winning window');
  assert.equal(s.device.getItem(APPLIED_STORAGE), marker);
  s.render(); t.mock.timers.tick(1500); assert.deepEqual(writes(s), []);
});

for (const wait of ['choice', 'hidden']) test(`another tab cannot delete an unseen private draft while this tab waits at ${wait}`, async t => {
  const s = setup(t, { hidden: wait === 'hidden' });
  const beforeRevision = recovery.readCreateDraftRevision(s.tab, 'alice');
  s.render(); await flush();
  const choice = wait === 'choice' ? s.render().choice : null;
  s.consume('replaced', 'other-tab-revision');
  if (wait === 'hidden') s.visible(); else choice.useNew();
  await flush(); s.render(); t.mock.timers.tick(1500);
  assert.equal(recovery.readCreateDraft(s.tab, 'alice').prompt, old.prompt, 'the losing tab keeps its own saved draft');
  assert.equal(recovery.readCreateDraftRevision(s.tab, 'alice'), beforeRevision, 'an unchanged private draft keeps its identity');
  assert.equal(s.currentDraft().prompt, old.prompt);
  assert.deepEqual(writes(s), [], 'preserved words cannot overwrite the winning account draft');
});

for (const wait of ['account data', 'source reopening']) test(`another tab cannot delete an unseen private draft while this tab waits for ${wait}`, async t => {
  const s = setup(t), pending = deferred();
  const beforeRevision = recovery.readCreateDraftRevision(s.tab, 'alice');
  if (wait === 'account data') s.remote(() => pending.promise);
  else s.reopen(() => pending.promise);
  s.render(); await flush();
  if (wait === 'source reopening') { s.render().choice.useNew(); await flush(); }
  s.consume('replaced', 'other-tab-revision');
  pending.resolve(wait === 'account data' ? account({ ...old, prompt: 'Winning account draft' }) : { restored: {}, failed: [] });
  await flush(); s.render(); t.mock.timers.tick(1500);
  assert.equal(recovery.readCreateDraft(s.tab, 'alice').prompt, old.prompt);
  assert.equal(recovery.readCreateDraftRevision(s.tab, 'alice'), beforeRevision);
  assert.deepEqual(recovery.readDraftAccountHold(s.tab, 'alice'), { owner: 'alice', prompt: old.prompt });
  assert.deepEqual(writes(s), [], 'the losing tab remains unable to overwrite the account');
  s.draft({ ...s.currentDraft(), prompt: 'Edited after preservation' }); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s), [['PUT', 'Edited after preservation']], 'editing the prompt releases the hold');
});

for (const link of ['', '?model=other-model']) test(`a tab opened after another tab replaced preserves its distinct draft ${link || 'without a model link'}`, async t => {
  const s = setup(t, { handover: false });
  const beforeRevision = recovery.readCreateDraftRevision(s.tab, 'alice');
  s.consume('replaced', 'other-tab-revision');
  location.search = link;
  s.remote(account({ ...old, prompt: 'Winning account draft' }));
  s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
  assert.equal(s.currentDraft().prompt, old.prompt);
  assert.equal(recovery.readCreateDraft(s.tab, 'alice').prompt, old.prompt);
  assert.equal(recovery.readCreateDraftRevision(s.tab, 'alice'), beforeRevision);
  assert.deepEqual(recovery.readDraftAccountHold(s.tab, 'alice'), { owner: 'alice', prompt: old.prompt });
  assert.deepEqual(writes(s), []);
  s.draft({ ...s.currentDraft(), prompt: 'Late tab edit' }); s.render(); t.mock.timers.tick(1500);
  assert.deepEqual(writes(s), [['PUT', 'Late tab edit']]);
});

test('an account-only choice does not even clean up tab storage while waiting', async t => {
  const s = setup(t); s.tab.removeItem(key);
  recovery.writeDraftAccountHold(s.tab, 'alice', old.prompt);
  const mutations = [];
  for (const name of ['setItem', 'removeItem']) {
    const original = s.tab[name]; s.tab[name] = (...args) => { mutations.push(name); return original(...args); };
  }
  s.render(); await flush(); assert.ok(s.render().choice);
  s.render(); t.mock.timers.tick(2000);
  assert.deepEqual(mutations, []);
});
