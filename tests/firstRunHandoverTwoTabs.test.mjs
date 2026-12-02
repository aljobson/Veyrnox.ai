// Walk failure 2 (ADR-0380): the emailed link opens a NEW tab while the sign-up tab is still open. The tab
// that was already open claimed the handover, so the new tab met an empty form and no word about where the
// words went. The new tab has no draft of its own, so reading the account copy the other tab saves replaces nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as recovery from '../lib/createDraftRecovery.js';
import * as handovers from '../lib/firstRunHandover.js';
import { setup, flush, words, NOW } from './helpers/firstRunRecoveryHarness.mjs';

const applies = s => s.events.filter(e => Array.isArray(e) && e[0] === 'apply');
const writes = s => s.events.filter(e => e === 'DELETE' || (Array.isArray(e) && e[0] === 'PUT'));
const fetches = s => s.events.filter(e => e === 'fetch').length;
// The new tab: shared device storage already carries the other tab's "applied" marker, its own sessionStorage is empty.
function newTab(t, { marker = true, options = {} } = {}) {
  const s = setup(t, { handover: false, ...options });
  s.tab.removeItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`);
  if (marker) handovers.markFirstRunHandoverApplied(s.device, 'alice', NOW - 1000, 'replaced', 'abcdefgh1234');
  return s;
}
const accountDraft = { ...words, goal: 'image', modelId: words.modelId };

test('two tabs: the new tab shows the words the other tab saved to the account', async t => {
  const s = newTab(t);
  let saved = false;
  s.remote(() => ({ kind: 'ok', draft: saved ? recovery.toSharedDraft(accountDraft) : null }));
  s.render(); await flush();
  assert.deepEqual(applies(s), []);
  saved = true; t.mock.timers.tick(1600); await flush();
  assert.deepEqual(applies(s).map(e => e[1]), [words.prompt]);
  assert.equal(s.render().restoring, false);
});

test('two tabs: when the account copy never arrives the new tab says where the words are', async t => {
  const s = newTab(t);
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  for (let i = 0; i < 10; i++) { t.mock.timers.tick(1600); await flush(); }
  assert.deepEqual(applies(s), []);
  const view = s.render();
  assert.equal(view.restoring, false);
  assert.match(view.status, /other tab/i);
  assert.deepEqual(recovery.readDraftAccountHold(s.tab, 'alice'), { owner: 'alice', prompt: s.currentDraft().prompt, waitsForAccount: true });
  s.draft({ ...s.currentDraft(), prompt: 'Typed too soon' }); s.render(); t.mock.timers.tick(1600); await flush();
  assert.deepEqual(writes(s), [], 'editing this tab cannot overwrite the account while the handover copy is still missing');
});

test('two tabs: a failed account poll keeps writes blocked and still says where the words are', async t => {
  const s = newTab(t);
  let reads = 0;
  s.remote(() => ++reads === 1 ? { kind: 'ok', draft: null } : { kind: 'unavailable' });
  s.render(); await flush();
  t.mock.timers.tick(1600); await flush();
  const view = s.render();
  assert.equal(fetches(s), 2);
  assert.equal(view.restoring, false);
  assert.equal(view.keepsDraft, true);
  assert.match(view.status, /other tab/i);
  assert.deepEqual(recovery.readDraftAccountHold(s.tab, 'alice'), { owner: 'alice', prompt: s.currentDraft().prompt, waitsForAccount: true });
});

test('two tabs: a persisted wait accepts the account copy after reload and releases the hold', async t => {
  const s = newTab(t);
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  for (let i = 0; i < 10; i++) { t.mock.timers.tick(1600); await flush(); }
  s.draft({ ...s.currentDraft(), prompt: 'Typed too soon' }); s.render(); t.mock.timers.tick(1600); await flush();
  s.remote({ kind: 'ok', draft: recovery.toSharedDraft(accountDraft) });
  s.freshDocument(); s.render(); await flush();
  assert.deepEqual(applies(s).map(e => e[1]), [accountDraft.prompt]);
  assert.equal(recovery.readDraftAccountHold(s.tab, 'alice'), null);
});

for (const kind of ['off', 'unavailable']) test(`two tabs: ${kind} account sync still shows the other-tab notice`, async t => {
  const s = newTab(t);
  s.remote({ kind });
  s.render(); await flush();
  const view = s.render();
  assert.equal(fetches(s), 1);
  assert.equal(view.restoring, false);
  assert.equal(view.keepsDraft, true);
  assert.match(view.status, /other tab/i);
});

test('two tabs: no recent marker means no waiting and no notice', async t => {
  const s = newTab(t, { marker: false });
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  assert.equal(fetches(s), 1);
  assert.equal(s.render().restoring, false);
  assert.equal(s.render().status, '');
});

test('two tabs: a stale marker is not waited for', async t => {
  const s = setup(t, { handover: false });
  s.tab.removeItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`);
  handovers.markFirstRunHandoverApplied(s.device, 'alice', NOW - 3600000, 'replaced');
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  assert.equal(fetches(s), 1);
  assert.equal(s.render().restoring, false);
});

test('two tabs: a tab that already holds its own draft never waits and is never replaced', async t => {
  const s = setup(t, { handover: false });
  handovers.markFirstRunHandoverApplied(s.device, 'alice', NOW - 1000, 'replaced', 'abcdefgh1234');
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  assert.equal(fetches(s), 1);
  assert.deepEqual(applies(s).map(e => e[1]), ['Old tab words']);
});

test('two tabs: the new tab read the handover first, lost to the other tab, and still gets the saved words', async t => {
  const s = setup(t, { hidden: true });
  s.tab.removeItem(`${recovery.CREATE_DRAFT_STORAGE}:alice`);
  let saved = false;
  s.remote(() => ({ kind: 'ok', draft: saved ? recovery.toSharedDraft(accountDraft) : null }));
  s.render(); await flush();
  s.consume();
  s.visible(); await flush();
  assert.deepEqual(applies(s), []);
  saved = true; t.mock.timers.tick(1600); await flush();
  assert.deepEqual(applies(s).map(e => e[1]), [words.prompt]);
  assert.equal(s.render().restoring, false);
});

test('two tabs: draft sync that is off is not waited for', async t => {
  const off = newTab(t);
  off.remote({ kind: 'unavailable', off: true });
  off.render(); await flush();
  assert.equal(fetches(off), 1);
  assert.equal(off.render().restoring, false);
});

test('two tabs: with the switch off nothing waits and no notice appears', async t => {
  const s = newTab(t, { options: { enabled: false } });
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  assert.equal(fetches(s), 1);
  assert.equal(s.render().restoring, false);
  assert.equal(s.render().status, '');
});
