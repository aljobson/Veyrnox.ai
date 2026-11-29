import type { ApiClient } from './api';
import { firstRunEnabled, pendingSignupDraft, retireSignupDraft } from './signupDraft';
import { appCache, getCacheUser } from './appCache';
import { POLICIES, type Cache } from './cache';
import { SAVED_DRAFT_VERSION, draftIsEmpty, parseDraft, type CreateDraft } from './createOptions';
import { clearRemoteDraft, fetchLibrarySync, fromSharedDraft, pushDraft, toSharedDraft } from './librarySync';

// ADR-0153: one unsent Create draft per account, so a closed app or a call does not lose a prompt. It sits under the
// cache prefix, so sign-out, account deletion and a change of user remove it. Never read for another account.
// Words and settings only: no file, no idempotency key, so restoring never re-sends or re-charges anything.
//
// ADR-0340: with library sync on, the account holds the same words, so a draft started on the web is here (and the
// other way round). The account copy is used only when the screen passes `api`; it wins when it is newer than this
// phone's copy. Once the account has refused or failed to answer, nothing more is sent until the next load.

type Requester = Pick<ApiClient, 'request'>;
let remote: { readonly userId: string; readonly ok: boolean; readonly off: boolean } | null = null;
// For a caller with no session check of its own: the phone's signed-in owner has not changed since the call began.
function sameOwner(): () => boolean {
    const started = getCacheUser();
    return () => getCacheUser() === started;
}
const remoteFor = (userId: string | undefined): boolean => !!userId && remote?.userId === userId && remote.ok;
// Asks the account for its copy, and remembers whether this account can be written to.
async function connect(userId: string, api: Requester) {
    const account = await fetchLibrarySync(api);
    remote = { userId, ok: account.kind === 'ok', off: account.kind === 'unavailable' && account.off === true };
    return account;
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
    if (!userId) return;
    if (draftIsEmpty(draft)) {
        if (arrivalShown) await retireSignupDraft(userId, current);
        return clearStoredDraft(cache, userId, current, api);
    }
    await cache.write(POLICIES.createDraft, draft, userId);
    const behind = await sendToAccount(draft, userId, current, api);
    if (firstRunEnabled()) await retireOnceSafe(draft, cache, userId, current, behind);
}

// True when an account copy exists that did not get these words, so an older one could come back later.
async function sendToAccount(draft: CreateDraft, userId: string, current: () => boolean, api?: Requester): Promise<boolean> {
    const shared = toSharedDraft(draft);
    if (!api || !shared || remote?.userId !== userId) return false;
    if (!remote.ok) return !remote.off;
    // The request is signed by whoever is signed in when it starts: never send after the session has changed.
    return current() ? !(await pushDraft(api, shared)) : false;
}

// The kept sign-up words are let go once these are safely stored. While the account copy is behind, the unchanged
// words stay kept, so a restart cannot lose them to an older account draft. Changed words are newer intent.
async function retireOnceSafe(draft: CreateDraft, cache: Cache, userId: string, current: () => boolean, behind: boolean): Promise<void> {
    const saved = await cache.read<CreateDraft>(POLICIES.createDraft, userId).catch(() => null);
    if (!saved || JSON.stringify(saved.value) !== JSON.stringify(draft) || !current()) return;
    if (behind && (await pendingSignupDraft(userId, draft.modelId, current))?.prompt === draft.prompt) return;
    await retireSignupDraft(userId, current);
}

export async function clearDraft(cache: Cache = appCache, userId: string | undefined = getCacheUser(), api?: Requester, current: () => boolean = sameOwner()): Promise<void> {
    if (!userId) return;
    await retireSignupDraft(userId, current);
    await clearStoredDraft(cache, userId, current, api);
}

async function clearStoredDraft(cache: Cache, userId: string, current: () => boolean, api?: Requester): Promise<void> {
    // The cache has no single-key delete; an empty value is read back as no draft.
    await cache.write(POLICIES.createDraft, null, userId);
    if (api && remoteFor(userId) && current()) await clearRemoteDraft(api);
}
