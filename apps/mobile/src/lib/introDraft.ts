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
const GUEST = 'veyrnox.intro.v1.guest';
const USERS = 'veyrnox.intro.v1.users';
const day = 24 * 60 * 60 * 1000;
// Keep account drafts isolated under one resettable key. Serialize read-modify-write.
async function userDrafts(): Promise<Record<string, IntroDraft & { expires: number }>> {
    const raw = await SecureStore.getItemAsync(USERS);
    if (!raw) return {};
    try {
        return Object.fromEntries(Object.entries<IntroDraft & { expires: number }>(JSON.parse(raw))
            .filter(([owner, draft]) => owner.startsWith('user.') && draft?.expires > Date.now()));
    } catch { return {}; }
}

let writes = Promise.resolve();
export function storeIntro(owner: string, draft: IntroDraft | null) {
    const save = async () => {
        const next = draft && { ...draft, expires: Date.now() + day };
        if (owner === 'guest') {
            return next ? SecureStore.setItemAsync(GUEST, JSON.stringify(next)) : SecureStore.deleteItemAsync(GUEST);
        }
        const users = await userDrafts();
        if (next) users[owner] = next;
        else delete users[owner];
        return Object.keys(users).length ? SecureStore.setItemAsync(USERS, JSON.stringify(users)) : SecureStore.deleteItemAsync(USERS);
    };
    const result = writes.then(save);
    writes = result.catch(() => undefined);
    return result;
}
export async function readIntro(owner: string): Promise<IntroDraft | null> {
    await writes;
    const raw = owner === 'guest' ? await SecureStore.getItemAsync(GUEST) : null;
    const account = owner === 'guest' ? null : (await userDrafts())[owner];
    try {
        const d = raw ? JSON.parse(raw) : account;
        if (!d) return null;
        if (d.expires <= Date.now()) {
            if (owner === 'guest' && await SecureStore.getItemAsync(GUEST) === raw) await storeIntro(owner, null);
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
const hints = {
    story: () => t('onboarding.intro.storyHint'),
    product: () => t('onboarding.intro.productHint'),
    how: () => t('onboarding.intro.howHint'),
    other: () => t('onboarding.intro.otherHint'),
};

export function videoHint(draft: IntroDraft | null) {
    return draft?.preset ? { placeholder: hints[draft.preset](), example: firstRunExample(draft.role, 'video') } : null;
}
