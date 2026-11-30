import type { ApiClient } from './api';
import { firstRunEnabled, pendingSignupDraft, retireSignupDraft, signupDraftHeld, boundedSignupRead } from './signupDraft';
import { appCache, getCacheUser } from './appCache';
import { POLICIES, type Cache } from './cache';
import { SAVED_DRAFT_VERSION, draftIsEmpty, parseDraft, type CreateDraft } from './createOptions';
import { clearRemoteDraft, fetchLibrarySync, fromSharedDraft, pushDraft, sameShared, toSharedDraft, type SharedDraft } from './librarySync';

// ADR-0153: one unsent Create draft per account, so a closed app or a call does not lose a prompt. It sits under the
// cache prefix, so sign-out, account deletion and a change of user remove it. Never read for another account.
// Words and settings only: no file, no idempotency key, so restoring never re-sends or re-charges anything.
//
// ADR-0340: with library sync on, the account holds the same words, so a draft started on the web is here (and the
// other way round). The account copy is used only when the screen passes `api`; it wins when it is newer than this
// phone's copy. Once the account has refused or failed to answer, nothing more is sent until the next load.
//
// ADR-0340 amendment: every save and delete states the account draft last loaded here, so one saved elsewhere since is
// never overwritten. Only loadDraft moves that revision: reading favourites does not.

type Requester = Pick<ApiClient, 'request'>;
// revision: the server's draft_updated_at. lost: saves and deletes (null) whose answer never arrived.
// off: the server has sync switched off, so no account copy can come back.
interface Remote { readonly userId: string; readonly ok: boolean; readonly off: boolean; revision?: string | null; lost: (SharedDraft | null)[] }
let remote: Remote | null = null;
let writes: Promise<unknown> = Promise.resolve(); // one at a time, so each states the revision the one before returned
const WRITE_TIMEOUT_MS = 10_000;
// For a caller with no session check of its own: the phone's signed-in owner has not changed since the call began.
function sameOwner(): () => boolean {
    const started = getCacheUser();
    return () => getCacheUser() === started;
}

// Asks the account for its copy, and remembers whether this account can be written to.
async function connect(userId: string, api: Requester) {
    await writes;
    const account = await fetchLibrarySync(api);
    const off = account.kind === 'unavailable' && account.off === true;
    remote = { userId, ok: account.kind === 'ok', off, revision: account.kind === 'ok' ? account.draftRevision : undefined, lost: [] };
    return account;
}

// True when an account copy exists that did not get these words, so an older one could come back later.
async function send(api: Requester, userId: string, draft: SharedDraft | null, current: () => boolean, retried = false): Promise<boolean> {
    const state = remote;
    if (!state || state.userId !== userId) return false;
    if (!state.ok) return !state.off;
    // The request is signed by whoever is signed in when it starts: never send after the session has changed.
    if (!current() || await signupDraftHeld(userId) || !current()) return false;
    // owner: a write queued by one account is never sent with the token of the next.
    const options = { owner: userId, timeoutMs: WRITE_TIMEOUT_MS };
    const result = draft ? await pushDraft(api, draft, state.revision, options) : await clearRemoteDraft(api, state.revision, options);
    if (result.kind === 'stored') {
        state.revision = result.revision;
        state.lost = [];
        return false;
    }
    if (result.kind === 'failed') {
        state.lost.push(draft);
    } else if (!retried && state.lost.length) {
        // Refused, but an earlier save of ours may be what the account holds. Adopt its revision only if so.
        const account = await fetchLibrarySync(api, options);
        if (account.kind !== 'ok' || !state.lost.some((sent) => (sent ? sameShared(account.draft, sent) : account.draft === null))) return true;
        state.revision = account.draftRevision;
        return send(api, userId, draft, current, true);
    }
    return true;
}

function sync(api: Requester | undefined, userId: string, draft: SharedDraft | null, current: () => boolean): Promise<boolean> {
    if (!api) return Promise.resolve(false);
    const run = writes.then(() => send(api, userId, draft, current)).catch(() => true);
    writes = run;
    return run;
}

export async function loadDraft(modelId: string, cache: Cache = appCache, userId: string | undefined = getCacheUser(), api?: Requester): Promise<CreateDraft | null> {
    const saved = await cache.read<unknown>(POLICIES.createDraft, userId).catch(() => null);
    const parsed = saved ? parseDraft(saved.value, modelId) : null;
    const draft = parsed && !draftIsEmpty(parsed) ? parsed : null;
    if (!api || !userId) return draft;
    const account = await connect(userId, api);
    if (account.kind !== 'ok') return draft;
    const theirs = fromSharedDraft(account.draft, modelId);
    if (!theirs || draftIsEmpty(theirs)) return draft;
    return !draft || (account.draftUpdatedAt ?? 0) > (saved?.meta.savedAt ?? 0) ? theirs : draft;
}

// The signup arrival is newer intent regardless of the account's timestamp or this phone's clock.
// A failed cache write still displays the words, but leaves the durable arrival available after a restart.
export async function restoreSignupDraft(modelId: string, userId: string | undefined, current: () => boolean, cache: Cache = appCache, api?: Requester): Promise<CreateDraft | null> {
    if (!userId || !current()) return null;
    const arrival = await pendingSignupDraft(userId, modelId, current);
    if (!arrival || !current()) return null;
    const draft: CreateDraft = { v: SAVED_DRAFT_VERSION, modelId, prompt: arrival.prompt, duration: null, aspect: null, count: 1, seed: '', negative: '' };
    // The arrival skips loadDraft, so connect here, before saving: the account copy gets the words too, and a later
    // edit, discard or send reaches it.
    if (api && current()) await connect(userId, api);
    await saveDraft(draft, cache, userId, api, current).catch(() => undefined);
    return current() ? draft : null;
}

// An empty form clears its normal draft. Only a form that displayed the arrival may retire it by emptying it.
export async function saveDraft(draft: CreateDraft, cache: Cache = appCache, userId: string | undefined = getCacheUser(), api?: Requester, current: () => boolean = sameOwner(), arrivalShown = false): Promise<void> {
    if (!userId || !current() || await signupDraftHeld(userId) || !current()) return;
    if (draftIsEmpty(draft)) {
        if (arrivalShown) await retireSignupDraft(userId, current);
        return clearStoredDraft(cache, userId, current, api);
    }
    await cache.write(POLICIES.createDraft, draft, userId);
    const shared = toSharedDraft(draft);
    const behind = shared ? await sync(api, userId, shared, current) : false;
    if (firstRunEnabled()) await retireOnceSafe(draft, cache, userId, current, behind);
}

// The kept sign-up words are let go once these are safely stored. While the account copy is behind, the unchanged
// words stay kept, so a restart cannot lose them to an older account draft. Changed words are newer intent.
async function retireOnceSafe(draft: CreateDraft, cache: Cache, userId: string, current: () => boolean, behind: boolean): Promise<void> {
    const saved = await cache.read<CreateDraft>(POLICIES.createDraft, userId).catch(() => null);
    if (!saved || JSON.stringify(saved.value) !== JSON.stringify(draft) || !current()) return;
    if (behind && (await boundedSignupRead(pendingSignupDraft(userId, draft.modelId, current), null))?.prompt === draft.prompt) return;
    await retireSignupDraft(userId, current);
}

export async function clearDraft(cache: Cache = appCache, userId: string | undefined = getCacheUser(), api?: Requester, current: () => boolean = sameOwner()): Promise<void> {
    if (!userId || !current() || await signupDraftHeld(userId) || !current()) return;
    await retireSignupDraft(userId, current);
    await clearStoredDraft(cache, userId, current, api);
}

async function clearStoredDraft(cache: Cache, userId: string, current: () => boolean, api?: Requester): Promise<void> {
    if (!current() || await signupDraftHeld(userId) || !current()) return;
    // The cache has no single-key delete; an empty value is read back as no draft.
    await cache.write(POLICIES.createDraft, null, userId);
    await sync(api, userId, null, current);
}
