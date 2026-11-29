import { appCache, appStorage } from './appCache';
import type { Cache, CacheStorage } from './cache';
import { saveDraft } from './createDraftStore';
import { SAVED_DRAFT_VERSION } from './createOptions';
import { SIGNUP_DRAFT_SLOT, firstRunEnabled, readSignupDraft, setSignupArrival } from './signupDraft';

// ADR-0380: hands the words kept before sign-up to the account that has just signed in.
interface ClaimServices {
    readonly store?: CacheStorage;
    readonly cache?: Cache;
    readonly now?: number;
}

// The record is removed before it is used, so it can never reach a second account; if it cannot be removed,
// nothing is handed over. It replaces that account's unsent Create draft (ADR-0340).
async function claim(userId: string, current: () => boolean, { store = appStorage, cache = appCache, now = Date.now() }: ClaimServices): Promise<void> {
    const draft = await readSignupDraft(store, now);
    if (!draft) return;
    try {
        await store.remove(SIGNUP_DRAFT_SLOT);
    } catch {
        return;
    }
    if (!current()) return;
    await saveDraft({ v: SAVED_DRAFT_VERSION, modelId: draft.modelId, prompt: draft.prompt, duration: null, aspect: null, count: 1, seed: '', negative: '' }, cache, userId);
    if (current()) setSignupArrival(userId, draft.modelId);
}

// One claim at a time: the gate that calls this runs again on every route change.
let claiming: Promise<void> | null = null;
export async function claimSignupDraft(userId: string, current: () => boolean, services: ClaimServices = {}): Promise<void> {
    if (!firstRunEnabled()) return;
    claiming ??= claim(userId, current, services).catch(() => undefined).finally(() => { claiming = null; });
    await claiming;
}
