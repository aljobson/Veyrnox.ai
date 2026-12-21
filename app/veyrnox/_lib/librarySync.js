'use client';

// Library favourites and the unsent Create draft on the server (ADR-0340, routes /api/v1/library-sync). The server
// answers 404 while its own LIBRARY_SYNC_ENABLED is off, and a signed-out or offline browser has no account to ask, so
// every failure means "unavailable" and the page keeps working from this browser's own copy. Nothing here ever blocks the
// page or throws. Nothing is logged: a draft holds the person's prompt.
import { getSession } from '../../lib/authClient.js';
import { gatewayFetch } from './gateway.js';
import { cleanDraftBody, readSyncBody } from '../../../lib/librarySync.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

// The account draft this tab last saw (ADR-0340 amendment). Every save and delete states it, and the server refuses
// the write when another device has saved since, so the newer account draft is kept. A refused write leaves the
// revision as it is: later writes are refused too, until the draft is read again.
let seen = null; // { owner, revision: string | null } | { owner, unread: true }
let lost = []; // saves (words) and deletes (null) whose answer never arrived: the account may hold them
let writes = Promise.resolve(); // one write at a time, so each states the revision the one before it returned
const owner = session => session()?.user?.id ?? null;
// Who is told how a draft write ended: listener(accountId, accepted). A write the server refuses as stale and that is not
// retried (draft_conflict) says accepted = false. The Create page uses it to read the account draft again and ask, instead
// of leaving the two copies apart with no sign.
const resultListeners = new Set();
export const onDraftWriteResult = listener => { resultListeners.add(listener); return () => { resultListeners.delete(listener); }; };
const told = (id, accepted) => { for (const listener of [...resultListeners]) { try { listener(id, accepted); } catch { /* A listener never breaks a write. */ } } return accepted; };
const refused = id => told(id, false);
// A hung write would otherwise hold back every later write and the next read.
const WRITE_TIMEOUT_MS = 10000;

// The only call to GET /library-sync. Only the Create draft (readAccount) moves the revision: the Library page's
// favourites read must not, or a draft restored from this tab would be saved as if made from the newer one.
// The server answers 404 not_found while its switch is off. The browser cannot know that beforehand, so it asks once and
// then remembers for the rest of this page load, instead of failing the same request on every Library and Create visit.
// The app template also says so up front (data-library-sync="off", UAT G-4), so a page load with the switch off asks nothing.
let serverOff = false;
export const resetLibrarySyncOff = () => { serverOff = false; };
const pageSaysOff = () => typeof document !== 'undefined' && !!document.querySelector?.('[data-library-sync="off"]');
const switchedOff = () => serverOff || pageSaysOff();
const isOff = error => error?.status === 404 && error?.code === 'not_found';
const offError = () => Object.assign(new Error('not_found'), { status: 404, code: 'not_found' });
async function getAccount(fetcher, init) {
  if (switchedOff()) throw offError();
  try {
    return await fetcher('/library-sync', init);
  } catch (error) {
    if (isOff(error)) serverOff = true;
    throw error;
  }
}
async function readAccount(fetcher, session, handover = false) {
  await writes;
  const id = owner(session);
  let body;
  try {
    body = await getAccount(fetcher);
    if (handover && (!body || !Object.hasOwn(body, 'draft') ||
        (body.draft !== null && !cleanDraftBody({ draft: body.draft }).ok))) throw new Error('unread');
  } catch (error) {
    if (handover && !(error?.status === 404 && error?.code === 'not_found')) {
      // An unread copy grants no authority, including from an earlier read in this load.
      seen = { owner: id, unread: true };
      lost = [];
    }
    throw error;
  }
  const at = body?.draft_updated_at;
  seen = typeof at === 'string' || at === null ? { owner: id, revision: at } : null;
  lost = [];
  return body;
}

const sameWords = (a, b) => JSON.stringify(a) === JSON.stringify(cleanDraftBody({ draft: b }).draft);

// `id` is the account that asked: a queued write never runs for the one signed in after it.
async function writeDraft(method, draft, fetcher, session, id, retried = false) {
  if (!session() || owner(session) !== id) return false;
  const known = seen && seen.owner === id ? seen : null;
  if (known?.unread) return false;
  const body = { ...(draft ? { draft } : {}), ...(known ? { base: known.revision } : {}) };
  if (switchedOff()) return false;
  try {
    const reply = await fetcher('/library-sync/draft', { method, signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      ...(Object.keys(body).length ? { headers: JSON_HEADERS, body: JSON.stringify(body) } : {}) });
    if (known && seen === known) {
      const at = draft ? reply?.draft_updated_at : reply?.draft_updated_at ?? null;
      seen = typeof at === 'string' || at === null ? { owner: id, revision: at } : null;
    }
    lost = [];
    return told(id, true);
  } catch (error) {
    if (isOff(error)) serverOff = true;
    if (error?.status !== 409 || error?.code !== 'draft_conflict') {
      lost.push(draft);
      return false;
    }
    if (retried || !known || !lost.length) return refused(id);
    // Refused, but an earlier save of ours may be what the account holds. Adopt its revision only if so.
    try {
      const account = await getAccount(fetcher, { signal: AbortSignal.timeout(WRITE_TIMEOUT_MS) });
      const held = readSyncBody(account).draft;
      if (!lost.some(sent => (sent ? !!held && sameWords(held, sent) : !held))) return refused(id);
      seen = { owner: id, revision: account.draft_updated_at };
    } catch { return refused(id); }
    return writeDraft(method, draft, fetcher, session, id, true);
  }
}

function inOrder(write) {
  const result = writes.then(write);
  writes = result.then(() => {});
  return result;
}

/** { kind: 'ok', favourites, draft, draftUpdatedAt } | { kind: 'unavailable', off? } (off: the server has sync switched off). Signed out: unavailable, without opening the sign-in dialog. */
export async function fetchLibrarySync(fetcher = gatewayFetch, session = getSession) {
  if (!session()) return { kind: 'unavailable' };
  try {
    const body = await readAccount(fetcher, session);
    const read = readSyncBody(body);
    // Present but not one this page can show: still somebody's words.
    return { kind: 'ok', ...read, ...(body?.draft && !read.draft ? { draftUnreadable: true } : {}) };
  } catch (error) {
    return error?.status === 404 && error?.code === 'not_found' ? { kind: 'unavailable', off: true } : { kind: 'unavailable' };
  }
}

/** The Library page's read: favourites only, and the draft revision stays where Create left it. */
export async function fetchLibraryFavourites(fetcher = gatewayFetch, session = getSession) {
  if (!session()) return { kind: 'unavailable' };
  try {
    return { kind: 'ok', favourites: readSyncBody(await getAccount(fetcher)).favourites };
  } catch {
    return { kind: 'unavailable' };
  }
}

/** A handover must distinguish a disabled route from an account copy we could not read. */
export async function fetchLibrarySyncForHandover(fetcher = gatewayFetch, session = getSession) {
  if (!session()) return { kind: 'unread' };
  try {
    const body = await readAccount(fetcher, session, true);
    return { kind: 'ok', ...readSyncBody(body) };
  } catch (error) {
    return { kind: error?.status === 404 && error?.code === 'not_found' ? 'off' : 'unread' };
  }
}

/** Best effort and safe to repeat. Resolves true when the server holds the change. */
export async function pushFavourite(jobId, starred, fetcher = gatewayFetch, session = getSession) {
  if (!session() || switchedOff()) return false;
  try {
    await fetcher('/library-sync/favourites', { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ job_id: jobId, starred }) });
    return true;
  } catch {
    return false;
  }
}

/** Replace the account's draft with the shared words and settings (toSharedDraft). False when it was not stored. */
export async function pushDraft(draft, fetcher = gatewayFetch, session = getSession) {
  if (!session()) return false;
  const id = owner(session);
  return inOrder(() => writeDraft('PUT', draft, fetcher, session, id));
}

export async function clearRemoteDraft(fetcher = gatewayFetch, session = getSession) {
  if (!session()) return false;
  const id = owner(session);
  return inOrder(() => writeDraft('DELETE', null, fetcher, session, id));
}

const wordsKey = d => JSON.stringify([d.modelId, d.prompt, d.seed ?? '', d.negative ?? '', d.voice ?? '']);

/** Deletes the account draft only if it holds words in `mine`. Read in write order, so a save still on its way (or one
 *  whose answer was lost) is seen first. */
export async function eraseDraft(mine, fetcher = gatewayFetch, session = getSession) {
  if (!session()) return false;
  const id = owner(session);
  return inOrder(async () => {
    try {
      const account = await getAccount(fetcher, { signal: AbortSignal.timeout(WRITE_TIMEOUT_MS) });
      const held = readSyncBody(account).draft;
      if (!held || owner(session) !== id || !mine.has(wordsKey(held))) return false;
      const at = account.draft_updated_at;
      if (typeof at !== 'string') return false;
      seen = { owner: id, revision: at };
      return writeDraft('DELETE', null, fetcher, session, id);
    } catch { return false; }
  });
}

/** Follows one account's Create form. Emptying it erases only words it showed or saved: a form opened for another model,
 *  or restored from this tab, must not remove a different draft. */
export function createDraftFollower(push = pushDraft, erase = eraseDraft) {
  const mine = new Set();
  const keep = shared => { if (shared) mine.add(wordsKey(shared)); };
  return {
    restored: keep,
    async follow(shared) {
      keep(shared);
      if (shared) return push(shared);
      return mine.size ? erase(mine) : false;
    },
  };
}
