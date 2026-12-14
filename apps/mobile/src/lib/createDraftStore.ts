import type { ApiClient } from './api';
import { firstRunEnabled, approvedSignupDraft, pendingSignupDraft, retireSignupDraft, signupDraftHeld, boundedSignupRead, signupRecordKept, revokeSignupApproval, captureSignupDecision, captureSignupDraftRevision } from './signupDraft';
import { appCache, getCacheUser } from './appCache';
import { POLICIES, type Cache, type CheckedRead } from './cache';
import { rememberWords, wordsKey, type DraftForm } from './draftWords';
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
type PhoneDraft = CreateDraft & { signupConflict?: true };
type Approval = { revision: string | null | undefined };
type SyncResult = { behind: boolean; conflict?: boolean };
export const protectedPhone = (value: unknown): boolean => !!value && typeof value === 'object' && 'signupConflict' in value && value.signupConflict === true;
async function readPhone(cache: Cache, userId: string | undefined): Promise<CheckedRead> {
    try {
        if (cache.readChecked) return await cache.readChecked(POLICIES.createDraft, userId);
        const saved = await cache.read<unknown>(POLICIES.createDraft, userId);
        return saved ? { state: 'present', value: saved.value, savedAt: saved.meta.savedAt } : { state: 'absent' };
    } catch { return { state: 'error' }; }
}
// Keep a timed-out discovery for the next save, rather than queueing another slow read every time.
let arrivalRead: { userId: string; modelId: string; current: () => boolean; read: ReturnType<typeof approvedSignupDraft> } | null = null;
async function readApproval(userId: string, modelId: string, current: () => boolean) {
    if (!arrivalRead || arrivalRead.userId !== userId || arrivalRead.modelId !== modelId || !arrivalRead.current()) {
        const revision = captureSignupDraftRevision(), decision = captureSignupDecision();
        const valid = () => revision() && decision() && current();
        arrivalRead = { userId, modelId, current: valid, read: approvedSignupDraft(userId, modelId, valid) };
    }
    const pending = arrivalRead;
    const result = await boundedSignupRead(pending.read, undefined);
    if (result !== undefined && arrivalRead === pending) arrivalRead = null;
    return pending.current() ? result : undefined;
}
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

// Editing can skip recovery, but autosave still needs this mount's account revision.
export async function connectDraftAccount(userId: string | undefined, api: Requester): Promise<void> {
    if (userId) await connect(userId, api);
}

// True when an account copy exists that did not get these words, so an older one could come back later.
async function send(api: Requester, userId: string, draft: SharedDraft | null, current: () => boolean, retried = false, approval?: Approval): Promise<SyncResult> {
    const state = remote;
    if (!state || state.userId !== userId) return { behind: false };
    if (!state.ok) return { behind: !state.off };
    // The request is signed by whoever is signed in when it starts: never send after the session has changed.
    if (!current() || await signupDraftHeld(userId) || !current()) return { behind: false };
    // owner: a write queued by one account is never sent with the token of the next.
    const options = { owner: userId, timeoutMs: WRITE_TIMEOUT_MS };
    // A reconnect cannot advance an approval's base, including on a later automatic retry after a lost answer.
    if (approval) state.revision = approval.revision;
    const base = state.revision;
    const result = draft ? await pushDraft(api, draft, base, options) : await clearRemoteDraft(api, base, options);
    if (result.kind === 'stored') {
        state.revision = result.revision;
        state.lost = [];
        return { behind: false };
    }
    if (result.kind === 'failed') {
        state.lost.push(draft);
    } else if (!retried && (approval || state.lost.length)) {
        // Refused, but an earlier save of ours may be what the account holds. Adopt its revision only if so.
        const account = await fetchLibrarySync(api, options);
        if (account.kind !== 'ok') return { behind: true, conflict: true };
        if (approval && draft && sameShared(account.draft, draft)) {
            state.revision = account.draftRevision;
            state.lost = [];
            return { behind: false };
        }
        if (!state.lost.some((sent) => (sent ? sameShared(account.draft, sent) : account.draft === null))) return { behind: true, conflict: true };
        state.revision = account.draftRevision;
        return send(api, userId, draft, current, true, approval ? { revision: account.draftRevision } : undefined);
    }
    return { behind: true, conflict: result.kind === 'conflict' };
}

function sync(api: Requester | undefined, userId: string, draft: SharedDraft | null, current: () => boolean, approval?: Approval): Promise<SyncResult> {
    if (!api) return Promise.resolve({ behind: false });
    const run = writes.then(() => send(api, userId, draft, current, false, approval)).catch(() => ({ behind: true }));
    writes = run;
    return run;
}

// Erase only what the form held: read the account in write order, and delete just that. Otherwise nothing is removed.
function erase(api: Requester | undefined, userId: string, form: DraftForm, current: () => boolean): Promise<unknown> {
    if (!api) return Promise.resolve();
    const run = writes.then(async () => {
        const state = remote;
        if (!state?.ok || state.userId !== userId) return;
        const account = await fetchLibrarySync(api, { owner: userId, timeoutMs: WRITE_TIMEOUT_MS });
        if (account.kind !== 'ok' || !account.draft || !form.has(wordsKey(account.draft))) return;
        state.revision = account.draftRevision;
        await send(api, userId, null, current);
    }).catch(() => undefined);
    writes = run;
    return run;
}

export async function loadDraft(modelId: string, cache: Cache = appCache, userId: string | undefined = getCacheUser(), api?: Requester): Promise<CreateDraft | null> {
    const phone = await readPhone(cache, userId);
    const saved = phone.state === 'present' ? phone : null;
    const parsed = saved ? parseDraft(saved.value, modelId) : null;
    const draft = parsed && !draftIsEmpty(parsed) ? parsed : null;
    if (!api || !userId) return draft;
    const account = await connect(userId, api);
    if (account.kind !== 'ok' || phone.state === 'error' || (parsed && protectedPhone(saved?.value))) return draft;
    const theirs = fromSharedDraft(account.draft, modelId);
    if (!theirs || draftIsEmpty(theirs)) return draft;
    return !draft || (account.draftUpdatedAt ?? 0) > (saved?.savedAt ?? 0) ? theirs : draft;
}

// The signup arrival is newer intent regardless of the account's timestamp or this phone's clock.
// A failed cache write still displays the words, but leaves the durable arrival available after a restart.
export async function restoreSignupDraft(modelId: string, userId: string | undefined, current: () => boolean, cache: Cache = appCache, api?: Requester): Promise<CreateDraft | null> {
    if (!userId || !current()) return null;
    const arrival = await approvedSignupDraft(userId, modelId, current);
    if (!arrival || !current()) return null;
    // A crash after refusal must not replay an approval whose revocation was still queued.
    const phone = await readPhone(cache, userId);
    if (phone.state === 'error') return null;
    if (phone.state === 'present' && protectedPhone(phone.value)) { await revokeSignupApproval(userId, current); return null; }
    const draft: CreateDraft = { v: SAVED_DRAFT_VERSION, modelId, prompt: arrival.prompt, duration: null, aspect: null, count: 1, seed: '', negative: '' };
    // The arrival skips loadDraft, so connect here, before saving: the account copy gets the words too, and a later
    // edit, discard or send reaches it.
    if (api && current()) await connect(userId, api);
    await saveDraft(draft, cache, userId, api, current, false, false, { revision: arrival.approvedRevision }).catch(() => undefined);
    return current() ? draft : null;
}

// An empty form clears its normal draft. Only a form that displayed the arrival may retire it by emptying it.
export async function saveDraft(draft: CreateDraft, cache: Cache = appCache, userId: string | undefined = getCacheUser(), api?: Requester, current: () => boolean = sameOwner(), arrivalShown = false, deliberateEdit = false, approval?: Approval, form?: DraftForm): Promise<void> {
    if (!userId || !current() || await signupDraftHeld(userId) || !current()) return;
    const phone = await readPhone(cache, userId);
    if (!current()) return;
    // Automatic rewrites and empty autosaves cannot release conflict protection, even after the signup record expires.
    if (!deliberateEdit && (phone.state === 'error' || (!approval && phone.state === 'present' && protectedPhone(phone.value)))) return;
    let canSync = true;
    if (!approval && !deliberateEdit && firstRunEnabled()) {
        const arrival = await readApproval(userId, draft.modelId, current);
        // An unresolved arrival read must not let an automatic retry adopt a freshly connected account revision.
        if (arrival === undefined) canSync = false;
        if (arrival?.prompt === draft.prompt) approval = { revision: arrival.approvedRevision };
    }
    if (!current()) return;
    if (draftIsEmpty(draft)) {
        if (arrivalShown) await retireSignupDraft(userId, current);
        if (form && !form.size) return;
        return clearStoredDraft(cache, userId, current, api, form);
    }
    rememberWords(form, draft);
    // Persist the protection with the words before attempting the conditional arrival write: a crash is safe too.
    await cache.write(POLICIES.createDraft, approval ? { ...draft, signupConflict: true } : draft, userId);
    if (!current()) return;
    if (!canSync) {
        // An account retry still needs the arrival's original revision. With no account, a verified phone copy suffices.
        if (!api) { arrivalRead = null; await retireOnceSafe(draft, cache, userId, current, false); }
        return;
    }
    if (approval) {
        const saved = await cache.read<PhoneDraft>(POLICIES.createDraft, userId).catch(() => null);
        if (!current() || JSON.stringify(saved?.value) !== JSON.stringify({ ...draft, signupConflict: true })) return;
    }
    const shared = toSharedDraft(draft);
    const result: SyncResult = shared ? await sync(api, userId, shared, current, approval) : { behind: false };
    if (approval && current()) {
        if (result.conflict) { await revokeSignupApproval(userId, current); return; }
        const saved = await cache.read<PhoneDraft>(POLICIES.createDraft, userId).catch(() => null);
        if (current() && JSON.stringify(saved?.value) === JSON.stringify({ ...draft, signupConflict: true })) await cache.write(POLICIES.createDraft, draft, userId);
    }
    if (firstRunEnabled()) await retireOnceSafe(draft, cache, userId, current, result.behind);
}

// The kept sign-up words are let go once these are safely stored. While the account copy is behind, the unchanged
// words stay kept, so a restart cannot lose them to an older account draft. Changed words are newer intent.
async function retireOnceSafe(draft: CreateDraft, cache: Cache, userId: string, current: () => boolean, behind: boolean): Promise<void> {
    const saved = await cache.read<CreateDraft>(POLICIES.createDraft, userId).catch(() => null);
    if (!saved || JSON.stringify(saved.value) !== JSON.stringify(draft) || !current()) return;
    if (behind && (await boundedSignupRead(pendingSignupDraft(userId, draft.modelId, current), null))?.prompt === draft.prompt) return;
    await retireSignupDraft(userId, current);
}

/** Whether the phone really holds exactly this draft: a failed write is silent, so only reading it back can tell. */
export async function draftIsOnPhone(draft: CreateDraft, userId: string | undefined = getCacheUser(), cache: Cache = appCache): Promise<boolean> {
    const phone = await readPhone(cache, userId);
    if (phone.state !== 'present' || !phone.value || typeof phone.value !== 'object') return false;
    const { signupConflict: _conflict, ...held } = phone.value as PhoneDraft;
    return JSON.stringify(held) === JSON.stringify(draft);
}
export async function clearDraft(cache: Cache = appCache, userId: string | undefined = getCacheUser(), api?: Requester, current: () => boolean = sameOwner(), form?: DraftForm): Promise<void> {
    if (!userId || !current() || await signupDraftHeld(userId) || !current()) return;
    await retireSignupDraft(userId, current);
    await clearStoredDraft(cache, userId, current, api, form);
}

async function clearStoredDraft(cache: Cache, userId: string, current: () => boolean, api?: Requester, form?: DraftForm): Promise<void> {
    if (!current() || await signupDraftHeld(userId) || !current()) return;
    // The cache has no single-key delete; an empty value is read back as no draft.
    await cache.write(POLICIES.createDraft, null, userId);
    await (form ? erase(api, userId, form, current) : sync(api, userId, null, current));
}

// Release only after the decision is durable. Keeping saved drops the protected arrival so the account can win.
export async function releaseSignupConflict(userId: string, current: () => boolean, useNew = true): Promise<boolean> {
    if (!current() || !appCache.readChecked) return false;
    const saved = await appCache.readChecked(POLICIES.createDraft, userId);
    if (!current() || saved.state === 'error') return false;
    if (saved.state === 'present' && protectedPhone(saved.value)) {
        const { signupConflict: _conflict, ...draft } = saved.value as PhoneDraft;
        const value = useNew ? draft : null;
        await appCache.write(POLICIES.createDraft, value, userId);
        const confirmed = await appCache.readChecked(POLICIES.createDraft, userId);
        if (confirmed.state !== 'present' || JSON.stringify(confirmed.value) !== JSON.stringify(value)) return false;
    }
    return current();
}

/** The draft on this phone, whatever its model. Null when there is nothing to show. */
export async function phoneDraft(userId: string | undefined = getCacheUser(), cache: Cache = appCache): Promise<CreateDraft | null> {
    const phone = userId ? await readPhone(cache, userId) : null;
    return phone?.state === 'present' ? keptDraft(phone.value, parseDraft) ?? null : null;
}
/** Its model, so the Create tab can open on it. */
export const phoneDraftModel = async (...from: Parameters<typeof phoneDraft>): Promise<string | null> => (await phoneDraft(...from))?.modelId ?? null;

const KEPT_READ_MS = 2000;
// The draft, null when there is something here that is not one, undefined when there is nothing to keep.
const keptDraft = (value: unknown, read: (value: unknown, modelId: string) => CreateDraft | null): CreateDraft | null | undefined => {
    if (value === null || value === undefined) return undefined;
    const draft = typeof value === 'object' && 'modelId' in value && typeof value.modelId === 'string' ? read(value, value.modelId) : null;
    return draft && draftIsEmpty(draft) ? undefined : draft;
};

// The saved draft a filled-in example would overwrite, and the model whose form shows it. Opening a form restores its
// draft and autosaves it, so a model is named only when that cannot replace a second copy. A copy that could not be read
// counts as one. null: there is nothing to keep.
export async function createDraftToKeep(userId: string, api: Requester, cache: Cache = appCache): Promise<{ modelId: string | null } | null> {
    const [phone, account, signup] = await Promise.all([
        boundedSignupRead<CheckedRead>(readPhone(cache, userId), { state: 'error' }, KEPT_READ_MS),
        boundedSignupRead(writes.then(() => fetchLibrarySync(api, { owner: userId, timeoutMs: KEPT_READ_MS })), { kind: 'unavailable' as const }, KEPT_READ_MS),
        signupRecordKept(userId, KEPT_READ_MS),
    ]);
    if (signup) return { modelId: null };
    const local = phone.state === 'present' ? keptDraft(phone.value, parseDraft) : phone.state === 'error' ? null : undefined;
    const shared = account.kind === 'ok' ? keptDraft(account.draft ?? (account.draftPresent ? {} : null), fromSharedDraft)
        : 'off' in account && account.off ? undefined : null;
    if (local === undefined && shared === undefined) return null;
    if (local && phone.state === 'present' && protectedPhone(phone.value)) return { modelId: local.modelId };
    if (local === null || shared === null) return { modelId: null };
    if (local && shared && (local.modelId !== shared.modelId || wordsKey(local) !== wordsKey(shared))) return { modelId: null };
    return { modelId: (local ?? shared)!.modelId };
}
