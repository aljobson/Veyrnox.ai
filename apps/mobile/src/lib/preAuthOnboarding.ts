import { rememberIntroRoute, rememberFirstRunMusic } from './firstRunPending';
import * as SecureStore from 'expo-secure-store';
import type { ApiClient, ClientTask } from './api';
import type { StoredFirstGoal } from './firstGoal';
import { writeFirstGoal } from './firstGoalStore';
import { goalOnlyOnboarding, hasRealAnswer, needsOneQuestion, type StoredDestination, type StoredRole } from './firstProfile';
import { loadFirstOnboarding, replayFirstOnboarding, writeFirstOnboardingOver, writeFirstProfile } from './firstProfileStore';

// Personalisation happens before authentication. This record contains only three fixed-choice words; never a prompt,
// file, email address or credential. `completed` keeps returning signed-out people out of the quiz, while `pending`
// means the answers still belong to the next account that signs in on this phone.
export const PRE_AUTH_ONBOARDING_VERSION = 1;
export const PRE_AUTH_ONBOARDING_SLOT = `veyrnox.preAuthOnboarding.v${PRE_AUTH_ONBOARDING_VERSION}`;

export interface PreAuthAnswers {
    readonly role: StoredRole | null;
    readonly goal: StoredFirstGoal | null;
    readonly destination: StoredDestination | null;
}

export interface PreAuthOnboarding extends PreAuthAnswers {
    readonly route?: '/editor' | '/beats' | '/publish';
    readonly reopened?: boolean;
    readonly completed: boolean;
    readonly pending: boolean;
    readonly resume: 'sign-in' | 'preview';
    // The account that began taking these answers. Once set, no other account can take them, even after a crash.
    readonly owner: string | null;
}

const EMPTY: PreAuthOnboarding = { role: null, goal: null, destination: null, completed: false, pending: false, resume: 'sign-in', owner: null };
const OWNER = /^[A-Za-z0-9-]{1,128}$/;
const ROLES = new Set(['creator', 'business', 'pro', 'hobbyist', 'beginner', 'skipped']);
const GOALS = new Set(['image', 'video', 'audio', 'edit', 'publish', 'unsure', 'skipped']);
const DESTINATIONS = new Set(['tiktok', 'reels', 'youtube', 'private', 'skipped']);

export function parsePreAuthOnboarding(raw: string | null | undefined): PreAuthOnboarding {
    if (!raw) return EMPTY;
    try {
        const value = JSON.parse(raw) as Record<string, unknown> | null;
        if (!value || Array.isArray(value) || value.version !== PRE_AUTH_ONBOARDING_VERSION) return EMPTY;
        const role = typeof value.role === 'string' && ROLES.has(value.role) ? value.role as StoredRole : null;
        const goal = typeof value.goal === 'string' && GOALS.has(value.goal) ? value.goal as StoredFirstGoal : null;
        const destination = typeof value.destination === 'string' && DESTINATIONS.has(value.destination) ? value.destination as StoredDestination : null;
        return {
            role,
            goal,
            destination,
            ...(value.route === '/editor' || value.route === '/beats' || value.route === '/publish' ? { route: value.route } : {}),
            ...(value.reopened === true && !value.completed ? { reopened: true } : {}),
            completed: value.completed === true,
            pending: value.pending === true,
            resume: value.resume === 'preview' ? 'preview' : 'sign-in',
            owner: typeof value.owner === 'string' && OWNER.test(value.owner) ? value.owner : null,
        };
    } catch {
        return EMPTY;
    }
}

async function write(value: PreAuthOnboarding): Promise<boolean> {
    return SecureStore.setItemAsync(PRE_AUTH_ONBOARDING_SLOT, JSON.stringify({ version: PRE_AUTH_ONBOARDING_VERSION, ...value }))
        .then(() => true, () => false);
}

export async function readPreAuthOnboarding(): Promise<PreAuthOnboarding> {
    return parsePreAuthOnboarding(await SecureStore.getItemAsync(PRE_AUTH_ONBOARDING_SLOT).catch(() => null));
}

// Reopen the last unanswered question without discarding the earlier choices. Answers an account has already claimed
// stay that account's: reopening them starts the questions afresh, so no later account can take them.
export async function reopenPreAuthOnboarding(): Promise<boolean> {
    try {
        // A failed read must not look like an empty record: that would overwrite the saved answers.
        const current = parsePreAuthOnboarding(await SecureStore.getItemAsync(PRE_AUTH_ONBOARDING_SLOT));
        if (current.owner) return await write({ ...EMPTY, resume: current.resume });
        return await write({
            ...current,
            reopened: true,
            completed: false,
            pending: false,
            owner: null,
            destination: current.role && current.goal && current.destination ? null : current.destination,
        });
    } catch {
        return false;
    }
}

export async function savePreAuthAnswers(answers: Partial<PreAuthAnswers>): Promise<PreAuthOnboarding> {
    const current = await readPreAuthOnboarding();
    const next = { ...current, ...answers, completed: false, pending: false, owner: null };
    await write(next);
    return next;
}

export async function completePreAuthOnboarding(answers: PreAuthAnswers, resume: 'sign-in' | 'preview', route?: PreAuthOnboarding['route']): Promise<void> {
    if (!await write({ ...answers, completed: true, pending: true, resume, owner: null, route })) throw new Error('onboarding storage');
}

// A returning person may go straight to sign-in from the opening screen. Remember that choice without claiming any
// answers for the next account; the caller also retires the legacy post-sign-in welcome so onboarding is not repeated.
export async function skipPreAuthOnboarding(): Promise<void> {
    const current = await readPreAuthOnboarding();
    await write({ ...current, completed: true, pending: false, resume: 'sign-in' });
}

// Looking around is a complete signed-out path, not a temporary detour to account creation. Keep any answers already
// chosen, but claim them for a future account only when the full result exists.
export async function browsePreAuthOnboarding(): Promise<void> {
    const current = await readPreAuthOnboarding();
    const hasResult = !!current.goal;
    await write({ ...current, completed: true, pending: hasResult, resume: 'preview' });
}

export async function hasCompletedPreAuthOnboarding(): Promise<boolean> {
    return (await readPreAuthOnboarding()).completed;
}

// Called only after authentication. The phone first records which account is taking the answers, then copies the three
// fixed choices into that account's stores, and retires its own copy only once the account's copy is saved. A crash or a
// failed write at any point leaves the answers claimed by that account alone, so the next pass for it resumes and no
// other account on this phone can receive them.
export async function applyPendingPreAuthOnboarding(api: Pick<ApiClient, 'request'>, task?: ClientTask): Promise<boolean> {
    const current = await readPreAuthOnboarding();
    if (!current.completed || !current.pending) return false;
    if (!task?.user || !task.current()) return false;
    if (current.owner && current.owner !== task.user) return false;
    const claimed: PreAuthOnboarding = { ...current, owner: task.user };
    if (!current.owner && !await write(claimed)) return false;
    if (!task.current()) return false;
    const retire = async () => (await write({ ...claimed, pending: false, resume: 'sign-in' })) && task.current();
    if (current.goal && (!current.role || !current.destination)) {
        const known = await loadFirstOnboarding(api, task);
        if (!task.current()) return false;
        // An account that already answered keeps its answer; this phone's choice only decides where it opens. An unsent
        // goal-only record with this same goal is this handoff's own earlier attempt, and is saved again until the
        // keychain holds it.
        const ownAttempt = known?.pending === true && known.version === 0 && known.goal === current.goal;
        if (!known || needsOneQuestion(known) || ownAttempt) {
            const account = ownAttempt && known ? known : goalOnlyOnboarding(current.goal, { role: known?.role ?? current.role, destination: known?.destination ?? current.destination });
            await writeFirstGoal(current.goal);
            if (!task.current()) return false;
            if (!await writeFirstOnboardingOver(task.user, account, task, known) || !task.current()) return false;
            // An account that could not be read is reconciled by the next successful load, before anything is sent.
            if (known) void replayFirstOnboarding(api, task, account);
        }
        if (current.route) rememberIntroRoute(task.user, current.route);
        if (current.goal === 'audio') rememberFirstRunMusic(task.user);
        return retire();
    }
    // The full result moves only into an account that was read: an unreadable one waits, so its own answers are never
    // replaced by a later replay of this phone's copy.
    const known = await loadFirstOnboarding(api, task, { requireAccount: true });
    if (!known || !task.current()) return false;
    // An account that already answered keeps its own answers; this phone's choices only decide where it opens. An
    // unsent account record is this handoff's own earlier attempt only when it carries exactly these answers; any other
    // unsent record is the account's own intent and is kept.
    const resumesThisHandoff = known.pending === true && known.completeRequested === true
        && known.goal === current.goal && known.role === current.role && known.destination === current.destination;
    const accountAnswered = known.pending ? !resumesThisHandoff : (known.completed || hasRealAnswer(known));
    if (!accountAnswered) {
        await Promise.all([
            current.goal ? writeFirstGoal(current.goal) : Promise.resolve(),
            writeFirstProfile({ role: current.role, destination: current.destination }),
        ]);
        if (!task.current()) return false;
        const account = {
            goal: current.goal,
            role: current.role,
            destination: current.destination,
            version: 1 as const,
            currentStep: 'recap' as const,
            completed: false,
            pending: true,
            completeRequested: true,
        };
        if (!await writeFirstOnboardingOver(task.user, account, task, known) || !task.current()) return false;
        void replayFirstOnboarding(api, task, account);
    }
    if (current.route) rememberIntroRoute(task.user, current.route);
    if (current.goal === 'audio') rememberFirstRunMusic(task.user);
    return retire();
}
