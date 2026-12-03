import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, flush, words, old } from './helpers/firstRunRecoveryHarness.mjs';
import { CREATE_DRAFT_STORAGE, toSharedDraft } from '../lib/createDraftRecovery.js';

const R1 = '2026-11-29T10:00:00.123456+00:00';
const R2 = '2026-11-29T11:00:00.654321+00:00';
const session = () => ({ user: { id: 'alice' } });
let serial = 0;
async function account(draft) {
  // Each case starts a fresh document's real client module state.
  const client = await import(`../app/veyrnox/_lib/librarySync.js?handover=${++serial}`);
  const a = { draft, revision: draft ? R1 : null, sent: [], conflicts: 0 };
  a.fetcher = async (path, init) => {
    if (!init?.method) {
      assert.equal(path, '/library-sync');
      return { favourites: [], draft: a.draft, draft_updated_at: a.revision };
    }
    assert.equal(path, '/library-sync/draft');
    const body = init.body ? JSON.parse(init.body) : {};
    a.sent.push({ method: init.method, ...body });
    const same = JSON.stringify(body.draft ?? null) === JSON.stringify(a.draft);
    if ('base' in body && !same && a.revision !== null && body.base !== a.revision) {
      a.conflicts++;
      throw Object.assign(Error('draft_conflict'), { status: 409, code: 'draft_conflict' });
    }
    a.draft = body.draft ?? null;
    a.revision = R2;
    return { ok: true, draft_updated_at: a.revision };
  };
  a.sync = Object.fromEntries(['fetchLibrarySync', 'fetchLibrarySyncForHandover', 'clearRemoteDraft'].map(name =>
    [name, () => client[name](a.fetcher, session)]));
  a.sync.pushDraft = draft => client.pushDraft(draft, a.fetcher, session);
  a.client = client;
  return a;
}

for (const mode of ['choice', 'plain apply']) {
  test(`${mode}: a device saves after the handover read; initial and later autosaves and delete keep its draft`, async t => {
    const a = await account(mode === 'choice' ? toSharedDraft(old) : null);
    const s = setup(t, { librarySync: a.sync });
    if (mode === 'plain apply') s.tab.removeItem(`${CREATE_DRAFT_STORAGE}:alice`);
    s.render(); await flush();
    const choice = s.render().choice;
    if (mode === 'choice') assert.equal(choice.account.prompt, old.prompt);
    else assert.equal(choice, null);
    assert.deepEqual(a.sent, []);
    const newer = toSharedDraft({ ...old, prompt: 'Saved on another device' });
    a.draft = newer; a.revision = R2;
    if (choice) choice.useNew();
    await flush(); s.render(); t.mock.timers.tick(1500); await flush();
    assert.equal(s.currentDraft().prompt, words.prompt);
    assert.equal(a.sent.length, 1);
    assert.equal(a.sent[0].base, mode === 'choice' ? R1 : null);
    assert.equal(a.conflicts, 1);
    assert.deepEqual(a.draft, newer);
    s.draft({ ...s.currentDraft(), prompt: 'Later typing in this tab' });
    s.render(); t.mock.timers.tick(1500); await flush();
    s.draft({ ...s.currentDraft(), prompt: '' });
    s.render(); t.mock.timers.tick(1500); await flush();
    assert.deepEqual(a.sent.map(x => x.method), ['PUT', 'PUT', 'DELETE']);
    assert.deepEqual(a.sent.map(x => x.base), Array(3).fill(mode === 'choice' ? R1 : null));
    assert.equal(a.conflicts, 3);
    assert.deepEqual(a.draft, newer);
  });
}

for (const failure of ['missing draft', 'malformed draft', 'network']) {
  test(`unread ${failure} cannot authorize a later save or delete in this load`, async () => {
    const held = toSharedDraft(old);
    const a = await account(held);
    // Even after an earlier successful read, an unread response cannot grant write authority.
    await a.sync.fetchLibrarySync();
    const unread = async () => {
      if (failure === 'network') throw Error('offline');
      return { draft_updated_at: R1, ...(failure === 'malformed draft' ? { draft: {} } : {}) };
    };
    assert.deepEqual(await a.client.fetchLibrarySyncForHandover(unread, session), { kind: 'unread' });
    assert.equal(await a.sync.pushDraft(toSharedDraft(words)), false);
    assert.equal(await a.sync.clearRemoteDraft(), false);
    assert.deepEqual(a.sent, []);
    assert.deepEqual(a.draft, held);
    // A successful recovery can permit writes again.
    assert.equal((await a.sync.fetchLibrarySyncForHandover()).kind, 'ok');
    assert.equal(await a.sync.pushDraft(toSharedDraft(words)), true);
    assert.equal(a.sent[0].base, R1);
  });
}
