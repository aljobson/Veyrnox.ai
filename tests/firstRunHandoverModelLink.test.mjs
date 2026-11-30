import test from 'node:test';
import assert from 'node:assert/strict';
import * as recovery from '../lib/createDraftRecovery.js';
import { setup, flush, old } from './helpers/firstRunRecoveryHarness.mjs';

const linked = { modelId: 'other', prompt: null };
const key = `${recovery.CREATE_DRAFT_STORAGE}:alice`;
const writes = s => s.events.filter(e => e === 'DELETE' || (Array.isArray(e) && e[0] === 'PUT'));
async function settle(s, t) {
  s.render(); await flush(); s.render(); t.mock.timers.tick(1500);
}
function assertPreserved(s, expected) {
  assert.deepEqual(s.currentDraft(), expected);
  assert.deepEqual(recovery.readCreateDraft(s.tab, 'alice'), expected);
  assert.deepEqual(recovery.readDraftAccountHold(s.tab, 'alice'), { owner: 'alice', prompt: expected.prompt });
  assert.deepEqual(writes(s), [], 'neither account PUT nor DELETE is allowed');
}

function assertLinked(s) {
  assert.equal(s.render().restoring, false);
  assert.deepEqual(recovery.cleanCreateDraft(s.currentDraft()), recovery.cleanCreateDraft(linked));
  assert.deepEqual(recovery.readCreateDraft(s.tab, 'alice'), recovery.cleanCreateDraft(linked));
  assert.ok(s.events.filter(e => Array.isArray(e) && e[0] === 'apply').every(e => e[1] === linked.prompt),
    'a superseded draft must not be applied');
  assert.deepEqual(writes(s), [], 'a superseded tab must not write to the account');
}

for (const start of ['first recovery', 'fresh document']) {
  test(`an exact-revision replacement overrides a stored hold on ${start} and subsequent reloads`, async t => {
    const s = setup(t, { handover: false });
    recovery.writeDraftAccountHold(s.tab, 'alice', old.prompt);
    s.consume('replaced');
    if (start === 'fresh document') s.freshDocument();
    location.search = '?model=other'; s.draft(linked);
    await settle(s, t);
    assertLinked(s);
    for (let reload = 0; reload < 2; reload++) {
      s.freshDocument(); s.draft(linked);
      await settle(s, t);
      assertLinked(s);
    }
  });
}

for (const wait of ['hidden', 'account data', 'choice', 'source reopening']) {
  test(`an exact-revision replacement during ${wait} overrides a stored hold and the model-link recovery`, async t => {
    const s = setup(t, { hidden: wait === 'hidden' });
    recovery.writeDraftAccountHold(s.tab, 'alice', old.prompt);
    location.search = '?model=other'; s.draft(linked);
    let finish;
    if (wait === 'account data') s.remote(() => new Promise(resolve => { finish = resolve; }));
    if (wait === 'source reopening') s.reopen(() => new Promise(resolve => { finish = resolve; }));
    s.render(); await flush();
    if (wait === 'source reopening') { s.render().choice.keep(); await flush(); }
    s.consume('replaced');
    const remote = { kind: 'ok', draft: recovery.toSharedDraft({ ...old, prompt: 'Winning account words' }) };
    s.remote(remote);
    if (wait === 'hidden') s.visible();
    else if (wait === 'account data') finish(remote);
    else if (wait === 'choice') s.render().choice.keep();
    else finish({ restored: {}, failed: [] });
    await flush(); s.render(); t.mock.timers.tick(1500);
    assertLinked(s);
    s.reopen(recovery.reopenDraftSources);
    s.freshDocument(); s.draft(linked);
    await settle(s, t);
    assertLinked(s);
  });
}

test('a preserved private draft survives two model-link reloads without any default-form write', async t => {
  const s = setup(t, { handover: false });
  const expected = recovery.cleanCreateDraft({ ...old, duration: '10s', seed: '42', cinemaOn: true, cinema: { lens: '35mm' } });
  recovery.writeCreateDraft(s.tab, 'alice', expected);
  s.consume('replaced', 'other-tab-revision');
  location.search = '?model=other'; s.draft(linked);
  await settle(s, t);
  assertPreserved(s, expected);
  const stored = [];
  const setItem = s.tab.setItem;
  s.tab.setItem = (name, value) => { if (name === key) stored.push(JSON.parse(value)); setItem(name, value); };
  for (let reload = 0; reload < 2; reload++) {
    s.freshDocument(); s.draft(linked);
    await settle(s, t);
    assertPreserved(s, expected);
  }
  assert.ok(stored.length > 0, 'exercise persistence after recovery');
  assert.ok(stored.every(value => value.prompt === old.prompt && value.modelId === old.modelId));
});

for (const transition of ['retry', 'remount', 'account switch and back']) {
  test(`a stored hold restores the tab draft through ${transition} with a model link`, async t => {
    const s = setup(t, { handover: false });
    recovery.writeDraftAccountHold(s.tab, 'alice', old.prompt);
    await settle(s, t);
    location.search = '?model=other';
    if (transition === 'retry') s.render().retry();
    else if (transition === 'remount') { s.freshDocument(); s.draft(linked); }
    else {
      s.actor('bob'); s.draft(linked); await settle(s, t);
      assert.equal(recovery.readDraftAccountHold(s.tab, 'bob'), null);
      s.actor('alice'); s.draft(linked);
    }
    await settle(s, t);
    assertPreserved(s, recovery.cleanCreateDraft(old));
  });
}

test('editing the prompt releases the hold and restores ordinary model-link behavior on reload', async t => {
  const s = setup(t, { handover: false });
  recovery.writeDraftAccountHold(s.tab, 'alice', old.prompt);
  location.search = '?model=other'; s.draft(linked);
  await settle(s, t);
  assertPreserved(s, recovery.cleanCreateDraft(old));
  s.draft({ ...s.currentDraft(), prompt: 'Edited here' }); s.render(); t.mock.timers.tick(1500);
  assert.equal(recovery.readDraftAccountHold(s.tab, 'alice'), null);
  assert.deepEqual(writes(s), [['PUT', 'Edited here']]);
  s.freshDocument(); s.draft(linked); await settle(s, t);
  assert.deepEqual(s.currentDraft(), linked);
  assert.deepEqual(recovery.readCreateDraft(s.tab, 'alice'), recovery.cleanCreateDraft(linked));
});

for (const mode of ['no hold', 'firstRun off', 'missing draft', 'expired draft']) {
  test(`ordinary model-link recovery is unchanged with ${mode}`, async t => {
    const s = setup(t, { handover: false, enabled: mode !== 'firstRun off' });
    if (mode !== 'no hold') recovery.writeDraftAccountHold(s.tab, 'alice', old.prompt);
    if (mode === 'missing draft') s.tab.removeItem(key);
    if (mode === 'expired draft') t.mock.timers.tick(86400000);
    location.search = '?model=other'; s.draft(linked);
    await settle(s, t);
    assert.deepEqual(s.currentDraft(), linked);
    assert.deepEqual(recovery.readCreateDraft(s.tab, 'alice'), recovery.cleanCreateDraft(linked));
    assert.equal(s.events.some(e => Array.isArray(e) && e[0] === 'apply'), false);
    assert.deepEqual(writes(s), []);
  });
}
