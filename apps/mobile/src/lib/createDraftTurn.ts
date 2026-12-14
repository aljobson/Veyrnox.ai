import { getCacheUser } from './appCache';
import { boundedSignupRead } from './signupDraft';

// The Create tab stays open under a pushed Create page, and both keep the one unsent draft of the account. This says whose
// words are the newest: a slow save of the older form is dropped, and the tab can see on return that a page wrote since.
type Turn = { readonly form: object; readonly owner: string | undefined; readonly edited: boolean };
let last: Turn | null = null;
let saving: Promise<unknown> = Promise.resolve();

/** Called when a form has something to save. The result says whether that save is still the newest one. */
export function claimDraftTurn(form: object, edited: boolean): () => boolean {
    last = { form, owner: getCacheUser(), edited };
    return () => !last || last.form === form || last.owner !== getCacheUser();
}
/** After its words were sent, a form no longer has a draft the others should take over. */
export function releaseDraftTurn(form: object) {
    if (last?.form === form) last = { ...last, edited: false };
}
/** 'mine': nothing happened elsewhere. 'theirs': a person typed in another form since. 'untouched': it only opened or sent. */
export function draftTurn(form: object): 'mine' | 'theirs' | 'untouched' {
    if (!last || last.form === form || last.owner !== getCacheUser()) return 'mine';
    return last.edited ? 'theirs' : 'untouched';
}
export function trackDraftSave<T>(save: Promise<T>): Promise<T> {
    saving = Promise.allSettled([saving, save]);
    return save;
}
const SAVE_WAIT_MS = 3000;
/** A form that is about to read the draft waits for a save that is still running, but never for long. */
export const draftSavesSettled = (): Promise<unknown> => boundedSignupRead<unknown>(saving, undefined, SAVE_WAIT_MS);
