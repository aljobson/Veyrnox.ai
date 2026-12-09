import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchLibrarySync, pushFavourite, pushDraft, clearRemoteDraft, createDraftFollower, eraseDraft, resetLibrarySyncOff } from '../app/veyrnox/_lib/librarySync.js';

test.beforeEach(resetLibrarySyncOff);
const signedIn = () => ({ user: { id: 'u1' } });
const signedOut = () => null;
const J = '22222222-2222-4222-8222-222222222222';

test('signed out: nothing is asked and nothing is sent', async () => {
  let calls = 0; const fetcher = async () => { calls++; return {}; };
  assert.deepEqual(await fetchLibrarySync(fetcher, signedOut), { kind: 'unavailable' });
  assert.equal(await pushFavourite(J, true, fetcher, signedOut), false);
  assert.equal(await pushDraft({ v: 1 }, fetcher, signedOut), false);
  assert.equal(await clearRemoteDraft(fetcher, signedOut), false);
  assert.equal(calls, 0);
});

test('a refused or failing server (flag off is a 404) is "unavailable", never an error to the page', async () => {
  const boom = async () => { throw Object.assign(new Error('not_found'), { status: 404 }); };
  assert.deepEqual(await fetchLibrarySync(boom, signedIn), { kind: 'unavailable' });
  assert.equal(await pushFavourite(J, true, boom, signedIn), false);
  assert.equal(await pushDraft({ v: 1 }, boom, signedIn), false);
  assert.equal(await clearRemoteDraft(boom, signedIn), false);
});

test('the read is checked, so a bad server shape cannot reach the page', async () => {
  const out = await fetchLibrarySync(async () => ({ favourites: [J, 'x'], draft: { v: 1, modelId: 'veo-3', prompt: 'hi', evil: 1 } }), signedIn);
  assert.equal(out.kind, 'ok');
  assert.deepEqual(out.favourites, [J]);
  assert.equal(out.draft.evil, undefined);
});

test('requests go to the library-sync routes with ids and words in the body, never in the address', async () => {
  const seen = [];
  const fetcher = async (path, init) => { seen.push({ path, init }); return {}; };
  await pushFavourite(J, false, fetcher, signedIn);
  await pushDraft({ v: 1, modelId: 'veo-3', prompt: 'secret words' }, fetcher, signedIn);
  await clearRemoteDraft(fetcher, signedIn);
  assert.deepEqual(seen.map((s) => [s.path, s.init.method]), [['/library-sync/favourites', 'PUT'], ['/library-sync/draft', 'PUT'], ['/library-sync/draft', 'DELETE']]);
  assert.deepEqual(JSON.parse(seen[0].init.body), { job_id: J, starred: false });
  for (const s of seen) assert.equal(/secret|veo|22222222/.test(s.path), false);
});

for (const [status, code, kind] of [[404, 'not_found', 'off'], [404, 'account_not_found', 'unread'], [500, 'not_found', 'unread'], [401, 'unauthenticated', 'unread'], [404, undefined, 'unread']]) {
  test(`handover account read: ${status} ${code} is ${kind}, an ordinary read stays unavailable and says only when sync is off`, async () => {
    const { fetchLibrarySyncForHandover } = await import('../app/veyrnox/_lib/librarySync.js');
    const fail = async () => { throw Object.assign(Error(), { status, code }); };
    assert.deepEqual(await fetchLibrarySyncForHandover(fail, signedIn), { kind });
    assert.deepEqual(await fetchLibrarySync(fail, signedIn), { kind: 'unavailable', ...(kind === 'off' ? { off: true } : {}) });
  });
}

test('an ordinary read says when the account holds a draft it cannot show', async () => {
  assert.equal((await fetchLibrarySync(async () => ({ favourites: [], draft: { v: 99 } }), signedIn)).draftUnreadable, true);
  assert.equal('draftUnreadable' in await fetchLibrarySync(async () => ({ favourites: [], draft: null }), signedIn), false);
});

test('handover read refuses malformed successful responses instead of treating them as empty', async () => {
  const { fetchLibrarySyncForHandover } = await import('../app/veyrnox/_lib/librarySync.js');
  for (const body of [null, {}, { draft: {} }, { draft: false }]) {
    assert.deepEqual(await fetchLibrarySyncForHandover(async () => body, signedIn), { kind: 'unread' });
  }
  assert.equal((await fetchLibrarySyncForHandover(async () => ({ draft: null }), signedIn)).kind, 'ok');
});

const draftA = { v: 1, modelId: 'veo-3', prompt: 'words A', duration: 5, aspect: '16:9', count: 1, seed: '', negative: '', voice: '' };
const draftB = { ...draftA, modelId: 'other', prompt: 'words B' };
const account = (held) => {
  const sent = [];
  return { sent, fetcher: async (_path, init) => {
    if (!init?.method) return { favourites: [], draft: held, draft_updated_at: '2026-11-30T00:00:00+00:00' };
    sent.push(init.method); return { draft_updated_at: '2026-11-30T00:00:01+00:00' };
  } };
};
const formOn = (server) => createDraftFollower(
  (d) => pushDraft(d, server.fetcher, signedIn), (mine) => eraseDraft(mine, server.fetcher, signedIn));

test('an empty form that never held words sends nothing', async () => {
  const server = account(draftA);
  assert.equal(await formOn(server).follow(null), false);
  assert.deepEqual(server.sent, []);
});

test('emptying erases the account draft this form restored, whatever the settings were normalised to', async () => {
  const server = account({ ...draftA, duration: null });
  const form = formOn(server);
  form.restored(draftA);
  await form.follow(null);
  assert.deepEqual(server.sent, ['DELETE']);
});

test('emptying keeps a different draft that is on the account', async () => {
  const server = account(draftB);
  const form = formOn(server);
  form.restored(draftA);
  await form.follow(null);
  assert.deepEqual(server.sent, []);
});

test('a save whose answer was lost is still erased once the account holds it', async () => {
  const server = account(draftA);
  const lose = async (path, init) => { if (init?.method === 'PUT') throw new Error('network'); return server.fetcher(path, init); };
  const form = createDraftFollower((d) => pushDraft(d, lose, signedIn), (mine) => eraseDraft(mine, lose, signedIn));
  await form.follow(draftA);
  await form.follow(null);
  assert.deepEqual(server.sent, ['DELETE']);
});
