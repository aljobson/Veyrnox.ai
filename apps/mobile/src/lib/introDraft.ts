import * as SecureStore from 'expo-secure-store';
import { FIRST_DESTINATIONS, FIRST_ROLES, ONE_QUESTION_CHOICES, type FirstDestination, type FirstRole, type OneQuestionChoice, type OneQuestionGoal } from './firstProfile';
import { firstRunExample } from './firstRunExamples';
import { t } from './i18n';

export const presets = ['story', 'product', 'how', 'other'] as const;
export interface IntroDraft {
    goal: OneQuestionGoal;
    choice: OneQuestionChoice | 'publish';
    step: number;
    role?: FirstRole;
    destination?: FirstDestination;
    preset?: typeof presets[number];
    offer?: boolean;
    exited?: boolean;
}
const key = (owner: string) => 'veyrnox.intro.v1.' + owner;
const day = 24 * 60 * 60 * 1000;
let writes = Promise.resolve();
export function storeIntro(owner: string, draft: IntroDraft | null) {
    const save = () => draft ? SecureStore.setItemAsync(key(owner), JSON.stringify({ ...draft, expires: Date.now() + day }))
        : SecureStore.deleteItemAsync(key(owner));
    const result = writes.then(save);
    writes = result.catch(() => undefined);
    return result;
}
export async function readIntro(owner: string): Promise<IntroDraft | null> {
    await writes;
    const raw = await SecureStore.getItemAsync(key(owner));
    if (!raw) return null;
    try {
        const d = JSON.parse(raw);
        if (d.expires <= Date.now()) {
            if (await SecureStore.getItemAsync(key(owner)) === raw) await storeIntro(owner, null);
            return null;
        }
        const goal = d.choice === 'publish' ? 'publish' : ONE_QUESTION_CHOICES.find(item => item.id === d.choice)?.goal;
        if (!goal || goal !== d.goal || !(d.expires > Date.now()) || !Number.isInteger(d.step) || d.step < 0 || d.step > (goal === 'video' ? 3 : 2)) return null;
        if ((d.role !== undefined || d.step > 1) && !FIRST_ROLES.includes(d.role)) return null;
        if ((d.destination !== undefined || d.step > 2) && !FIRST_DESTINATIONS.includes(d.destination)) return null;
        if (d.preset !== undefined && (goal !== 'video' || !presets.includes(d.preset))) return null;
        if (d.offer && (owner !== 'guest' || !d.role || !d.destination || (goal === 'video' && !d.preset))) return null;
        return d;
    } catch { return null; }
}

// A local hint for the next empty form only. Never a route parameter or a prompt.
export function clearIntroSession(owner: string) {
    hint = undefined;
    void storeIntro(owner, null).catch(() => undefined);
}
let hint: { owner: string; model: string; draft: IntroDraft } | undefined;
export function prepareVideo(owner: string, model: string, draft: IntroDraft) {
    hint = { owner, model, draft };
}
export function takeVideoHint(owner: string | null, model: string) {
    if (!hint || owner !== hint.owner || model !== hint.model) return null;
    const { draft } = hint;
    hint = undefined;
    return videoHint(draft);
}
export function videoHint(draft: IntroDraft | null) {
    return draft?.preset ? { placeholder: t(`onboarding.intro.${draft.preset}Hint`), example: firstRunExample(draft.role, 'video') } : null;
}
