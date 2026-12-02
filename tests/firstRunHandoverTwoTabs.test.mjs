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
  assert.deepEqual(recovery.readDraftAccountHold(s.tab, 'alice'), { owner: 'alice', prompt: s.currentDraft().prompt, waitsForAccount: true, base: recovery.cleanCreateDraft(s.currentDraft()) });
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
  assert.deepEqual(recovery.readDraftAccountHold(s.tab, 'alice'), { owner: 'alice', prompt: s.currentDraft().prompt, waitsForAccount: true, base: recovery.cleanCreateDraft(s.currentDraft()) });
});

// A second tab that waited for the account copy, then had words typed into it, with the account write blocked.
async function typedWhileWaiting(t) {
  const s = newTab(t);
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  for (let i = 0; i < 10; i++) { t.mock.timers.tick(1600); await flush(); }
  // Typing releases only when the fresh account read is empty; here the read is unavailable, so the hold stays.
  s.remote({ kind: 'unavailable' });
  s.draft({ ...s.currentDraft(), prompt: 'Typed too soon' }); s.render(); t.mock.timers.tick(1600); await flush();
  assert.deepEqual(writes(s), []);
  s.remote({ kind: 'ok', draft: recovery.toSharedDraft(accountDraft) });
  return s;
}

test('two tabs: a reload never replaces words typed in the second tab; it asks', async t => {
  const s = await typedWhileWaiting(t);
  s.freshDocument(); s.render(); await flush();
  assert.deepEqual(applies(s), [], 'nothing is replaced before the person answers');
  const view = s.render();
  assert.equal(view.restoring, true);
  assert.equal(view.choice.tab.prompt, 'Typed too soon');
  assert.equal(view.choice.account.prompt, accountDraft.prompt);
  assert.deepEqual(writes(s), []);
  view.choice.useNew(); await flush();
  assert.deepEqual(applies(s).map(e => e[1]), [accountDraft.prompt]);
  assert.equal(recovery.readDraftAccountHold(s.tab, 'alice'), null);
});

test('two tabs: dismissing the choice keeps the words typed in the second tab and holds account writes', async t => {
  const s = await typedWhileWaiting(t);
  s.freshDocument(); s.render(); await flush();
  s.render().choice.keep(); await flush();
  assert.deepEqual(applies(s).map(e => e[1]), ['Typed too soon']);
  assert.deepEqual(recovery.readDraftAccountHold(s.tab, 'alice'), { owner: 'alice', prompt: 'Typed too soon' });
  s.render(); t.mock.timers.tick(3000); await flush();
  assert.deepEqual(writes(s), [], 'keeping does not write over the account copy');
});

test('two tabs: a retry asks too, and choosing the account copy is not overlaid by the typed words', async t => {
  const s = await typedWhileWaiting(t);
  s.render().retry(); s.render(); await flush();
  assert.deepEqual(applies(s), []);
  s.render().choice.useNew(); await flush();
  assert.deepEqual(applies(s).map(e => e[1]), [accountDraft.prompt]);
});

test('two tabs: an untouched form still takes the arriving account copy without asking', async t => {
  const s = newTab(t);
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  for (let i = 0; i < 10; i++) { t.mock.timers.tick(1600); await flush(); }
  s.remote({ kind: 'ok', draft: recovery.toSharedDraft(accountDraft) });
  s.freshDocument(); s.render(); await flush();
  assert.equal(s.render().choice, null);
  assert.deepEqual(applies(s).map(e => e[1]), [accountDraft.prompt]);
  assert.equal(recovery.readDraftAccountHold(s.tab, 'alice'), null);
});

test('two tabs: editing while the account copy is still empty releases the wait, so syncing is never stuck', async t => {
  const s = newTab(t);
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  for (let i = 0; i < 10; i++) { t.mock.timers.tick(1600); await flush(); }
  s.draft({ ...s.currentDraft(), prompt: 'Typed too soon' }); s.render();
  t.mock.timers.tick(1000); await flush(); s.render(); t.mock.timers.tick(1600); await flush();
  assert.equal(recovery.readDraftAccountHold(s.tab, 'alice'), null);
  assert.deepEqual(writes(s), [['PUT', 'Typed too soon']]);
});

test('two tabs: an account copy that appeared before the edit is never overwritten; the person is asked', async t => {
  const s = newTab(t);
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  for (let i = 0; i < 10; i++) { t.mock.timers.tick(1600); await flush(); }
  s.remote({ kind: 'ok', draft: recovery.toSharedDraft(accountDraft) });
  s.draft({ ...s.currentDraft(), prompt: 'Typed too soon' }); s.render();
  t.mock.timers.tick(1000); await flush(); s.render(); await flush();
  t.mock.timers.tick(3000); await flush();
  assert.deepEqual(writes(s), []);
  assert.equal(s.render().choice.account.prompt, accountDraft.prompt);
  assert.deepEqual(applies(s), []);
});

test('two tabs: an unreadable account keeps the hold when the person edits', async t => {
  const s = newTab(t);
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  for (let i = 0; i < 10; i++) { t.mock.timers.tick(1600); await flush(); }
  s.remote({ kind: 'unavailable' });
  s.draft({ ...s.currentDraft(), prompt: 'Typed too soon' }); s.render();
  t.mock.timers.tick(1000); await flush(); s.render(); t.mock.timers.tick(3000); await flush();
  assert.equal(recovery.readDraftAccountHold(s.tab, 'alice').waitsForAccount, true);
  assert.deepEqual(writes(s), []);
});

// Gate finding (HIGH, PR 2891): the other tab's claim could let this tab write its words over the claiming tab's
// handover words. It cannot: until the account copy arrives or the person edits against an empty account read,
// this tab writes nothing, and a non-empty account read always asks. Kept so nobody "fixes" it into a loop.
test('two tabs: the gate HIGH scenario cannot happen; no write before the account read, none over a copy that exists', async t => {
  const s = newTab(t);
  s.remote({ kind: 'ok', draft: recovery.toSharedDraft(accountDraft) });
  s.render(); await flush();
  t.mock.timers.tick(1600); await flush();
  assert.deepEqual(writes(s), []);
  assert.deepEqual(applies(s).map(e => e[1]), [accountDraft.prompt]);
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

test('two tabs: matching words but an attached source in the tab still asks, so the source is never dropped', async t => {
  const s = newTab(t);
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  for (let i = 0; i < 10; i++) { t.mock.timers.tick(1600); await flush(); }
  s.remote({ kind: 'unavailable' });
  s.draft({ ...accountDraft, sources: { image: { needsUpload: true, label: 'mine.png' } } }); s.render(); t.mock.timers.tick(1600); await flush();
  s.remote({ kind: 'ok', draft: recovery.toSharedDraft(accountDraft) });
  s.freshDocument(); s.render(); await flush();
  assert.deepEqual(applies(s), []);
  assert.ok(s.render().choice);
});

test('two tabs: a retry asks about the live form, not the older stored snapshot', async t => {
  const s = await typedWhileWaiting(t);
  s.draft({ ...s.currentDraft(), prompt: 'Typed after the snapshot' }); // live edit not yet saved to the tab
  const view = s.render();
  view.retry(); s.render(); await flush();
  assert.equal(s.render().choice.tab.prompt, 'Typed after the snapshot');
});

test('two tabs: release needs the strict account read; a lenient ok/empty is not enough', async t => {
  const calls = [];
  const s = newTab(t, { options: { librarySync: {
    fetchLibrarySync: async () => ({ kind: 'ok', draft: null }),
    fetchLibrarySyncForHandover: async () => { calls.push('strict'); return { kind: 'unavailable' }; },
    pushDraft: async value => { calls.push(['PUT', value.prompt]); return true; }, clearRemoteDraft: async () => {} } } });
  s.render(); await flush();
  for (let i = 0; i < 10; i++) { t.mock.timers.tick(1600); await flush(); }
  s.draft({ ...s.currentDraft(), prompt: 'Typed too soon' }); s.render();
  t.mock.timers.tick(1000); await flush(); s.render(); t.mock.timers.tick(3000); await flush();
  assert.ok(calls.includes('strict'));
  assert.equal(calls.some(c => Array.isArray(c)), false);
  assert.equal(recovery.readDraftAccountHold(s.tab, 'alice').waitsForAccount, true);
});

async function waiting(t) {
  const s = newTab(t);
  s.remote({ kind: 'ok', draft: null });
  s.render(); await flush();
  for (let i = 0; i < 10; i++) { t.mock.timers.tick(1600); await flush(); }
  return s;
}

test('two tabs: a settings-only change in a waiting tab is the person\'s too; the arriving copy asks', async t => {
  const s = await waiting(t);
  s.remote({ kind: 'unavailable' });
  s.draft({ ...s.currentDraft(), seed: '4242' }); s.render(); t.mock.timers.tick(1600); await flush();
  s.remote({ kind: 'ok', draft: recovery.toSharedDraft({ ...old(s), prompt: 'Account words' }) });
  s.freshDocument(); s.render(); await flush();
  assert.deepEqual(applies(s), []);
  assert.equal(s.render().choice.tab.seed, '4242');
});

test('two tabs: adding a source without touching the prompt still releases the wait when the account is empty', async t => {
  const s = await waiting(t);
  s.draft({ ...s.currentDraft(), sources: { image: { needsUpload: true, label: 'mine.png' } } }); s.render();
  t.mock.timers.tick(1000); await flush(); s.render(); t.mock.timers.tick(1600); await flush();
  assert.equal(recovery.readDraftAccountHold(s.tab, 'alice'), null);
});
function old(s) { return s.currentDraft(); }

// One change at a time, in every field the draft holds: the person's change in a waiting tab is never replaced unasked.
const FIELD_CHANGES = {
  prompt: { prompt: 'Different words' }, modelId: { modelId: 'other-model' }, goal: { goal: 'video' }, duration: { duration: '10s' },
  aspect: { aspect: '9:16' }, count: { count: 3 }, seed: { seed: '4242' }, negative: { negative: 'no blur' }, voice: { voice: 'calm' },
  audioDurations: { audioDurations: { speech: '12s' } }, cinema: { cinemaOn: true, cinema: { lens: '35mm' } },
  character: { characterOn: true, character: { name: 'Mia' } }, sources: { sources: { image: { needsUpload: true, label: 'mine.png' } } },
};
// The account copy EQUALS the tab's shared fields (words, model, duration, aspect, count, seed, negative, voice), so only
// a field the account copy cannot carry can make the difference. Holds with and without the recorded base.
// A shared field the account copy already equals loses nothing, so only fields it cannot carry must ask when it matches.
const NOT_SHARED = new Set(['goal', 'audioDurations', 'cinema', 'character', 'sources']);
for (const withBase of [true, false]) for (const [field, change] of Object.entries(FIELD_CHANGES)) if (NOT_SHARED.has(field)) {
  test(`two tabs: changing only ${field} in a waiting tab asks instead of being replaced (${withBase ? 'with' : 'without'} recorded base)`, async t => {
    const s = await waiting(t);
    if (!withBase) recovery.writeDraftAccountHold(s.tab, 'alice', s.currentDraft().prompt, { waitsForAccount: true });
    s.remote({ kind: 'unavailable' });
    const edited = { ...s.currentDraft(), ...change };
    s.draft(edited); s.render(); t.mock.timers.tick(1600); await flush();
    s.remote({ kind: 'ok', draft: recovery.toSharedDraft(edited) });
    s.freshDocument(); s.render(); await flush();
    assert.deepEqual(applies(s), []);
    assert.ok(s.render().choice, `${field} change was not offered a choice`);
  });
}
// The account copy differs in words: every field alone, with and without the recorded base.
for (const withBase of [true, false]) for (const [field, change] of Object.entries(FIELD_CHANGES)) if (field !== 'modelId') {
  test(`two tabs: changing only ${field} while the account words differ asks (${withBase ? 'with' : 'without'} recorded base)`, async t => {
    const s = await waiting(t);
    if (!withBase) recovery.writeDraftAccountHold(s.tab, 'alice', s.currentDraft().prompt, { waitsForAccount: true });
    s.remote({ kind: 'unavailable' });
    s.draft({ ...s.currentDraft(), ...change }); s.render(); t.mock.timers.tick(1600); await flush();
    s.remote({ kind: 'ok', draft: recovery.toSharedDraft({ ...words, prompt: 'Account words', modelId: words.modelId }) });
    s.freshDocument(); s.render(); await flush();
    assert.deepEqual(applies(s), []);
    assert.ok(s.render().choice, `${field} change was not offered a choice`);
  });
}
test('two tabs: a waiting tab with nothing changed still takes the account copy without asking', async t => {
  const s = await waiting(t);
  s.remote({ kind: 'ok', draft: recovery.toSharedDraft({ ...words, prompt: 'Account words' }) });
  s.freshDocument(); s.render(); await flush();
  assert.equal(s.render().choice, null);
  assert.deepEqual(applies(s).map(e => e[1]), ['Account words']);
});

// Found in the browser check: the page swaps its default model while the catalog loads, after the wait began. That is not
// the person's edit; it must neither release the wait nor write to the account.
test('two tabs: the default model changing after the wait began neither releases the hold nor writes', async t => {
  const s = await waiting(t);
  s.draft({ ...s.currentDraft(), modelId: 'catalog-default-model' }); s.render();
  t.mock.timers.tick(1000); await flush(); s.render(); t.mock.timers.tick(3000); await flush();
  assert.equal(recovery.readDraftAccountHold(s.tab, 'alice').waitsForAccount, true);
  assert.deepEqual(writes(s), []);
});
