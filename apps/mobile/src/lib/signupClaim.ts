import type { CacheStorage } from './cache';
import { captureSignupDraftRevision, claimSignupRecord, firstRunEnabled, setSignupArrival } from './signupDraft';

export const SIGNUP_CLAIM_TIMEOUT_MS = 2000;

// Storage is best effort: consent and welcome must remain reachable even when a file read stalls.
export async function claimSignupDraft(userId: string, current: () => boolean, services: { store?: CacheStorage; now?: number } = {}): Promise<void> {
    if (!firstRunEnabled()) return;
    let active = true;
    const unchanged = captureSignupDraftRevision();
    const valid = () => active && unchanged() && current();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const claim = async () => {
        const draft = await claimSignupRecord(userId, valid, services.store, services.now);
        if (draft && valid()) setSignupArrival(userId, draft.modelId);
    };
    try {
        await Promise.race([claim(), new Promise<void>(resolve => { timer = setTimeout(resolve, SIGNUP_CLAIM_TIMEOUT_MS); })]);
    } finally {
        active = false;
        clearTimeout(timer);
    }
}
