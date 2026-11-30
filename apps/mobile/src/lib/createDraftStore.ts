import type { ApiClient } from './api';
import { appCache, getCacheUser } from './appCache';
import { POLICIES, type Cache } from './cache';
import { draftIsEmpty, parseDraft, type CreateDraft } from './createOptions';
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
// owns: the account draft is one this phone showed or saved, or there was none. Only then may it be deleted.
interface Remote { readonly userId: string; readonly ok: boolean; revision?: string | null; lost: (SharedDraft | null)[]; owns: boolean }
let remote: Remote | null = null;
let writes: Promise<void> = Promise.resolve(); // one at a time, so each states the revision the one before returned
const WRITE_TIMEOUT_MS = 10_000;

async function send(api: Requester, userId: string, draft: SharedDraft | null, retried = false): Promise<void> {
    const state = remote;
    if (!state?.ok || state.userId !== userId) return;
    if (!draft && !state.owns) return;
    // owner: a write queued by one account is never sent with the token of the next.
    const options = { owner: userId, timeoutMs: WRITE_TIMEOUT_MS };
    const result = draft ? await pushDraft(api, draft, state.revision, options) : await clearRemoteDraft(api, state.revision, options);
    if (result.kind === 'stored') {
        state.revision = result.revision;
        state.lost = [];
        if (draft) state.owns = true;
    } else if (result.kind === 'failed') {
        state.lost.push(draft);
    } else if (!retried && state.lost.length) {
        // Refused, but an earlier save of ours may be what the account holds. Adopt its revision only if so.
        const account = await fetchLibrarySync(api, options);
        if (account.kind !== 'ok' || !state.lost.some((sent) => (sent ? sameShared(account.draft, sent) : account.draft === null))) return;
        state.revision = account.draftRevision;
        await send(api, userId, draft, true);
    }
}

function sync(api: Requester | undefined, userId: string, draft: SharedDraft | null): Promise<void> {
    if (!api) return Promise.resolve();
    writes = writes.then(() => send(api, userId, draft)).catch(() => undefined);
    return writes;
}

export async function loadDraft(modelId: string, cache: Cache = appCache, userId: string | undefined = getCacheUser(), api?: Requester): Promise<CreateDraft | null> {
    const saved = await cache.read<unknown>(POLICIES.createDraft, userId).catch(() => null);
    const parsed = saved ? parseDraft(saved.value, modelId) : null;
    const draft = parsed && !draftIsEmpty(parsed) ? parsed : null;
    if (!api || !userId) return draft;
    await writes;
    const account = await fetchLibrarySync(api);
    const state: Remote = { userId, ok: account.kind === 'ok', revision: account.kind === 'ok' ? account.draftRevision : undefined, lost: [], owns: false };
    remote = state;
    if (account.kind !== 'ok') return draft;
    const theirs = fromSharedDraft(account.draft, modelId);
    const useTheirs = !!theirs && !draftIsEmpty(theirs) && (!draft || (account.draftUpdatedAt ?? 0) > (saved?.meta.savedAt ?? 0));
    const mine = draft ? toSharedDraft(draft) : null;
    state.owns = !account.draft || useTheirs || (!!mine && sameShared(account.draft, mine));
    return useTheirs ? theirs : draft;
}

// An empty form clears the draft instead of saving one.
export async function saveDraft(draft: CreateDraft, cache: Cache = appCache, userId: string | undefined = getCacheUser(), api?: Requester): Promise<void> {
    if (!userId) return;
    if (draftIsEmpty(draft)) return clearDraft(cache, userId, api);
    await cache.write(POLICIES.createDraft, draft, userId);
    const shared = toSharedDraft(draft);
    if (shared) await sync(api, userId, shared);
}

export async function clearDraft(cache: Cache = appCache, userId: string | undefined = getCacheUser(), api?: Requester): Promise<void> {
    if (!userId) return;
    // The cache has no single-key delete; an empty value is read back as no draft.
    await cache.write(POLICIES.createDraft, null, userId);
    await sync(api, userId, null);
}
