import { captureSignupDecision, signupDraftHeld } from './signupDraft';

// Initialization may finish after a decision and render stale state. Only an actual form edit re-enables saving.
export function startDraftRecovery(userId: string | undefined) {
    let current = captureSignupDecision();
    let blocked = true;
    let edited = false;
    const ready = (userId ? signupDraftHeld(userId) : Promise.resolve(false)).then(held => { if (!edited) blocked = held; });
    return {
        ready,
        edited: () => edited,
        current: () => !blocked && current(),
        edit: () => { edited = true; blocked = false; current = captureSignupDecision(); },
    };
}
