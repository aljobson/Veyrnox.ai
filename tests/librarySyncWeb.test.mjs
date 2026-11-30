import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchLibrarySync, pushFavourite, pushDraft, clearRemoteDraft, createDraftFollower } from '../app/veyrnox/_lib/librarySync.js';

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

test('an empty form that never held words leaves the account draft alone', async () => {
  const sent = [];
  const follower = createDraftFollower(async (d) => { sent.push(d.prompt); return true; }, async () => { sent.push('clear'); return true; });
  assert.equal(await follower.follow(null), false);
  assert.deepEqual(sent, []);
});

const spy = (ok = true) => {
  const sent = [];
  return { sent, follower: createDraftFollower(async (d) => { sent.push(d.prompt); return ok; }, async () => { sent.push('clear'); return true; }) };
};
const draftA = { v: 1, modelId: 'a', prompt: 'words A', duration: 5, aspect: '16:9', count: 1, seed: '', negative: '', voice: '' };
const draftB = { ...draftA, modelId: 'b', prompt: 'words B' };

test('a form that saved words, or shows the account draft, clears it when emptied', async () => {
  const typed = spy();
  await typed.follower.follow(draftA); await typed.follower.follow(null); await typed.follower.follow(null);
  assert.deepEqual(typed.sent, ['words A', 'clear', 'clear']);
  const shown = spy();
  shown.follower.restored(draftA, draftA); await shown.follower.follow(null);
  assert.deepEqual(shown.sent, ['clear']);
});

test('a tab draft that differs from the account draft does not let an empty form delete it', async () => {
  const other = spy();
  other.follower.restored(draftB, draftA); await other.follower.follow(null);
  assert.deepEqual(other.sent, []);
  const none = spy();
  none.follower.restored(draftB, null); await none.follower.follow(null);
  assert.deepEqual(none.sent, []);
});

test('a save that did not land does not make the form the owner of the account draft', async () => {
  const lost = spy(false);
  lost.follower.restored(draftB, draftA);
  await lost.follower.follow(draftA); await lost.follower.follow(null);
  assert.deepEqual(lost.sent, ['words A']);
});
