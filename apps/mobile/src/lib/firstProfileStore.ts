import * as SecureStore from 'expo-secure-store';
import { appStorage } from './appCache';
import type { ApiClient, ClientTask } from './api';
import { FIRST_ONBOARDING_SLOT, FIRST_PROFILE_SLOT, defaultAspectFor, parseFirstOnboarding, parseFirstProfile, readRemoteFirstProfile, serializeFirstOnboarding, serializeFirstProfile, type FirstAnswers, type FirstOnboarding, type FirstProfile, type StoredDestination, type StoredRole } from './firstProfile';
import { readFirstGoal, writeFirstGoal } from './firstGoalStore';
import { fetchRemoteFirstAnswers, pushFirstOnboarding } from './firstProfileSync';
import type { StoredFirstGoal } from './firstGoal';

// Same two places as the first goal (firstGoalStore): the keychain survives a sign-out, the cache is the fallback.
// A failure to read only means the questions may be asked once more; a failure to save only means the same.
export async function readFirstProfile(): Promise<FirstProfile> {
    const fromKeychain = parseFirstProfile(await SecureStore.getItemAsync(FIRST_PROFILE_SLOT).catch(() => null));
    if (fromKeychain.role || fromKeychain.destination) return fromKeychain;
    return parseFirstProfile(await appStorage.get(FIRST_PROFILE_SLOT).catch(() => null));
}

// A real word on this phone is never replaced by "skipped" (the server keeps the same rule).
const keep = <T extends string>(old: T | null, next: T | null | undefined): T | null => (next == null ? old : next === 'skipped' && old ? old : next);

export async function writeFirstProfile(answers: { readonly role?: StoredRole | null; readonly destination?: StoredDestination | null }): Promise<FirstProfile> {
    const now = await readFirstProfile();
    const merged: FirstProfile = { role: keep(now.role, answers.role), destination: keep(now.destination, answers.destination) };
    if (merged.role || merged.destination) {
        const raw = serializeFirstProfile(merged);
        await Promise.all([SecureStore.setItemAsync(FIRST_PROFILE_SLOT, raw).catch(() => undefined), appStorage.set(FIRST_PROFILE_SLOT, raw).catch(() => undefined)]);
    }
    return merged;
}

export async function readFirstOnboarding(owner: string): Promise<FirstOnboarding | null> {
    const secure = parseFirstOnboarding(await SecureStore.getItemAsync(FIRST_ONBOARDING_SLOT).catch(() => null), owner);
    if (secure) return secure;
    return parseFirstOnboarding(await appStorage.get(FIRST_ONBOARDING_SLOT).catch(() => null), owner);
}

let onboardingWrites: Promise<void> = Promise.resolve();
// Resolves true only when the keychain holds this record: reads prefer the keychain, so the cache alone could be hidden
// by an older keychain copy. A stale task or a failed keychain write resolves false, so a caller handing answers over
// keeps its own copy and retries.
export function writeFirstOnboarding(owner: string, state: FirstOnboarding, task?: ClientTask): Promise<boolean> {
    let saved = false;
    const run = async () => {
        if (!owner || (task && !task.current())) return;
        const raw = serializeFirstOnboarding(owner, state);
        saved = await SecureStore.setItemAsync(FIRST_ONBOARDING_SLOT, raw).then(() => true, () => false);
        if (task && !task.current()) { saved = false; return; }
        await appStorage.set(FIRST_ONBOARDING_SLOT, raw).catch(() => undefined);
    };
    onboardingWrites = onboardingWrites.then(run, run);
    return onboardingWrites.then(() => saved);
}

// A handoff's write: like writeFirstOnboarding, but checked inside the write queue so an unsent record the account saved
// after `seen` was read is never replaced. Resolves false (nothing written) when such a record is there.
export function writeFirstOnboardingOver(owner: string, state: FirstOnboarding, task: ClientTask, seen: FirstOnboarding | null): Promise<boolean> {
    let saved = false;
    const run = async () => {
        if (!owner || !task.current()) return;
        const latest = await readFirstOnboarding(owner);
        if (!task.current()) return;
        if (latest?.pending && !samePendingIntent(latest, state) && !(seen?.pending && samePendingIntent(latest, seen))) return;
        const raw = serializeFirstOnboarding(owner, state);
        saved = await SecureStore.setItemAsync(FIRST_ONBOARDING_SLOT, raw).then(() => true, () => false);
        if (!task.current()) { saved = false; return; }
        // A rejected final save must not reappear as complete from the backup cache.
        if (!saved) return;
        await appStorage.set(FIRST_ONBOARDING_SLOT, raw).catch(() => undefined);
    };
    onboardingWrites = onboardingWrites.then(run, run);
    return onboardingWrites.then(() => saved);
}

let onboardingReplays: Promise<FirstOnboarding | null> = Promise.resolve(null);
const samePendingIntent = (left: FirstOnboarding | null, right: FirstOnboarding): boolean =>
    (['version', 'goal', 'destination', 'role', 'currentStep', 'completeRequested'] as const)
        .every(key => (left?.[key] ?? null) === (right[key] ?? null));

// The write queue closes the read/write race with a newer answer: an older network acknowledgement may settle only
// the exact pending envelope it replayed.
function writeReplayResult(owner: string, state: FirstOnboarding, expected: FirstOnboarding, task: ClientTask): Promise<FirstOnboarding | null> {
    let result: FirstOnboarding | null = null;
    const run = async () => {
        if (!task.current()) return;
        const current = await readFirstOnboarding(owner);
        if (!task.current()) return;
        if (current?.pending && !samePendingIntent(current, expected)) { result = current; return; }
        const raw = serializeFirstOnboarding(owner, state);
        await SecureStore.setItemAsync(FIRST_ONBOARDING_SLOT, raw).catch(() => undefined);
        if (!task.current()) return;
        await appStorage.set(FIRST_ONBOARDING_SLOT, raw).catch(() => undefined);
        if (task.current()) result = state;
    };
    onboardingWrites = onboardingWrites.then(run, run);
    return onboardingWrites.then(() => result);
}

export function replayFirstOnboarding(api: Pick<ApiClient, 'request'>, task: ClientTask, state: FirstOnboarding): Promise<FirstOnboarding | null> {
    const run = async (): Promise<FirstOnboarding | null> => {
        if (!task.user || !task.current() || !state.pending) return state;
        // A queued replay may have been superseded while it waited. Always send the newest durable envelope.
        const latest = await readFirstOnboarding(task.user);
        if (!task.current()) return null;
        const desired = latest?.pending ? latest : state;
        if (desired.version === 0) {
            let response: unknown = null;
            let succeeded = false;
            try {
                response = await api.request('/api/v1/first-goal', {
                    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ goal: desired.goal }),
                }, { task, owner: task.user, timeoutMs: 5000 });
                succeeded = true;
            } catch { /* keep the completed local answer pending */ }
            if (!task.current()) return null;
            const profile = readRemoteFirstProfile(response);
            const settled: FirstOnboarding = { ...desired,
                role: profile.kind === 'profile' ? profile.role ?? desired.role : desired.role,
                destination: profile.kind === 'profile' ? profile.destination ?? desired.destination : desired.destination,
                pending: !succeeded };
            return writeReplayResult(task.user, settled, desired, task);
        }
        let failed = false;
        for (const step of ['goal', 'destination', 'role'] as const) {
            const answer = desired[step];
            if (typeof answer !== 'string') continue;
            if (!await pushFirstOnboarding(api, task, { currentStep: step, answer })) { failed = true; break; }
            if (!task.current()) return null;
        }
        if (!failed && desired.completeRequested && desired.goal !== 'skipped') {
            if (!await pushFirstOnboarding(api, task, { currentStep: 'recap', completed: true })) failed = true;
        }
        if (!task.current()) return null;
        const remote = await fetchRemoteFirstAnswers(api, task, task.user);
        if (!task.current()) return null;
        if (remote.kind === 'answers' && remote.version !== undefined && remote.completed === true) {
            const settled: FirstOnboarding = { goal: remote.goal, role: remote.role, destination: remote.destination,
                version: remote.version, currentStep: null, completed: true };
            return writeReplayResult(task.user, settled, desired, task);
        }
        if (!failed && !desired.completeRequested && remote.kind === 'answers' && remote.version !== undefined && remote.completed !== undefined) {
            const settled: FirstOnboarding = { goal: remote.goal, role: remote.role, destination: remote.destination,
                version: remote.version, currentStep: remote.currentStep ?? null, completed: remote.completed };
            return writeReplayResult(task.user, settled, desired, task);
        }
        const pending: FirstOnboarding = { ...desired, version: 1, completed: false, pending: true,
            currentStep: remote.kind === 'answers' && remote.currentStep ? remote.currentStep : desired.currentStep ?? 'goal' };
        return writeReplayResult(task.user, pending, desired, task);
    };
    const result = onboardingReplays.then(run, run);
    onboardingReplays = result;
    return result;
}

// `requireAccount` answers null unless the account itself was read, so a caller can wait for its real answers.
export async function loadFirstOnboarding(api: Pick<ApiClient, 'request'>, task: ClientTask,
    options?: { readonly requireAccount?: boolean }): Promise<FirstOnboarding | null> {
    if (!task.user || !task.current()) return null;
    const local = await readFirstOnboarding(task.user);
    if (!task.current()) return null;
    const remote = await fetchRemoteFirstAnswers(api, task, task.user);
    if (!task.current()) return null;
    if (remote.kind === 'answers' && remote.version !== undefined && remote.completed !== undefined) {
        // An account that already has a goal wins over a one-question answer this phone has not managed to send.
        const superseded = local?.version === 0 && remote.goal !== null;
        if (local?.pending && !remote.completed && !superseded) {
            // An answer given while the account could not be read carries no personalisation yet: take the account's.
            const known = local.version === 0 ? { ...local, role: local.role ?? remote.role, destination: local.destination ?? remote.destination } : local;
            if (known !== local) await writeFirstOnboarding(task.user, known, task);
            if (!task.current()) return null;
            void replayFirstOnboarding(api, task, known);
            return known;
        }
        const state: FirstOnboarding = { goal: remote.goal, role: remote.role, destination: remote.destination,
            version: remote.version, currentStep: remote.currentStep ?? null, completed: remote.completed };
        await writeFirstOnboarding(task.user, state, task);
        if (!task.current()) return null;
        if (remote.goal) void writeFirstGoal(remote.goal as StoredFirstGoal);
        await writeFirstProfile({ role: remote.role, destination: remote.destination });
        return task.current() ? state : null;
    }
    if (options?.requireAccount) return null;
    if (local?.pending && local.version !== 0) void replayFirstOnboarding(api, task, local);
    return local;
}

// Goal, role and destination as this person has them: the account's words when the server can be asked (including "none
// yet", so another account's copy on this phone never answers for this one), otherwise this phone's own copy.
export async function loadFirstAnswers(api: Pick<ApiClient, 'request'>, owner?: string | null): Promise<FirstAnswers> {
    const remote = await fetchRemoteFirstAnswers(api);
    if (remote.kind === 'answers') {
        if (remote.goal) void writeFirstGoal(remote.goal as StoredFirstGoal);
        await writeFirstProfile({ role: remote.role, destination: remote.destination });
        return { goal: remote.goal, role: remote.role, destination: remote.destination };
    }
    if (owner) {
        const own = await readFirstOnboarding(owner);
        return { goal: own?.goal ?? null, role: own?.role ?? null, destination: own?.destination ?? null };
    }
    const [goal, profile] = await Promise.all([readFirstGoal(), readFirstProfile()]);
    return { goal, ...profile };
}

// Where the person said it will go, as the ratio Create opens in (9:16 for TikTok and Reels, 16:9 for YouTube), or null.
export const readDestinationAspect = (): Promise<string | null> => readFirstProfile().then((p) => defaultAspectFor(p.destination)).catch(() => null);

export async function readAccountDestinationAspect(api: Pick<ApiClient, 'request'>, task: ClientTask): Promise<string | null> {
    const local = task.user ? await readFirstOnboarding(task.user) : null;
    const profile = local ?? await loadFirstOnboarding(api, task);
    return task.current() ? defaultAspectFor(profile?.destination) : null;
}
