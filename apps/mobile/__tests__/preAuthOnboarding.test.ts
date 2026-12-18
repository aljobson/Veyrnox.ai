import * as SecureStore from 'expo-secure-store';
import { writeFirstGoal } from '../src/lib/firstGoalStore';
import { loadFirstOnboarding, replayFirstOnboarding, writeFirstOnboardingOver as writeFirstOnboarding, writeFirstProfile } from '../src/lib/firstProfileStore';
import { setFirstRunUser, takeFirstRunMusic } from '../src/lib/firstRunPending';
import {
    PRE_AUTH_ONBOARDING_SLOT,
    applyPendingPreAuthOnboarding,
    browsePreAuthOnboarding,
    completePreAuthOnboarding,
    parsePreAuthOnboarding,
    readPreAuthOnboarding,
    reopenPreAuthOnboarding,
    savePreAuthAnswers,
} from '../src/lib/preAuthOnboarding';
import type { ApiClient, ClientTask } from '../src/lib/api';

const mockDisk = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
    getItemAsync: jest.fn(async (key: string) => mockDisk.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => { mockDisk.set(key, value); }),
}));
jest.mock('../src/lib/firstGoalStore', () => ({ writeFirstGoal: jest.fn(async () => undefined) }));
jest.mock('../src/lib/firstProfileStore', () => ({
    writeFirstProfile: jest.fn(async () => undefined),
    writeFirstOnboardingOver: jest.fn(async () => true),
    replayFirstOnboarding: jest.fn(async () => null),
    loadFirstOnboarding: jest.fn(),
}));

const answers = { role: 'creator' as const, goal: 'video' as const, destination: 'youtube' as const };
const fresh = { goal: null, role: null, destination: null, version: 1 as const, currentStep: 'goal' as const, completed: false };

beforeEach(() => {
    mockDisk.clear();
    jest.clearAllMocks();
});

test.each([null, '', '{bad', '[]', '{}', '{"version":2}', '{"version":1,"role":"private"}'])('malformed or unknown state resumes safely: %s', raw => {
    expect(parsePreAuthOnboarding(raw)).toEqual({ role: null, goal: null, destination: null, completed: false, pending: false, resume: 'sign-in', owner: null });
});

test('partial answers survive a restart without claiming a completed result', async () => {
    await savePreAuthAnswers({ role: 'business' });
    expect(await readPreAuthOnboarding()).toEqual({ role: 'business', goal: null, destination: null, completed: false, pending: false, resume: 'sign-in', owner: null });
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(PRE_AUTH_ONBOARDING_SLOT, expect.stringContaining('"role":"business"'));
});

test('guest browsing remembers the route and only carries a complete result into a later account', async () => {
    await browsePreAuthOnboarding();
    expect(await readPreAuthOnboarding()).toMatchObject({ completed: true, pending: false, resume: 'preview' });

    mockDisk.clear();
    await savePreAuthAnswers(answers);
    await browsePreAuthOnboarding();
    expect(await readPreAuthOnboarding()).toEqual({ ...answers, completed: true, pending: true, resume: 'preview', owner: null });
});

test('a completed result is applied once and retires the older account onboarding across restarts', async () => {
    await completePreAuthOnboarding(answers, 'sign-in');
    const request = jest.fn(async <T,>() => ({} as T)) as unknown as jest.MockedFunction<ApiClient['request']>;
    const task: ClientTask = { gen: 4, user: 'account-a', current: () => true };
    jest.mocked(loadFirstOnboarding).mockResolvedValue(fresh);

    await expect(applyPendingPreAuthOnboarding({ request }, task)).resolves.toBe(true);
    expect(writeFirstGoal).toHaveBeenCalledWith('video');
    expect(writeFirstProfile).toHaveBeenCalledWith({ role: 'creator', destination: 'youtube' });
    expect(writeFirstOnboarding).toHaveBeenCalledWith('account-a', expect.objectContaining({
        ...answers, currentStep: 'recap', completed: false, pending: true, completeRequested: true,
    }), task, fresh);
    expect(replayFirstOnboarding).toHaveBeenCalledWith({ request }, task, expect.objectContaining({ completeRequested: true }));
    expect(await readPreAuthOnboarding()).toEqual({ ...answers, completed: true, pending: false, resume: 'sign-in', owner: 'account-a' });
    await expect(applyPendingPreAuthOnboarding({ request }, task)).resolves.toBe(false);
    expect(writeFirstGoal).toHaveBeenCalledTimes(1);
});

describe('a full first-run result (goal, role and destination)', () => {
    const request = jest.fn() as unknown as ApiClient['request'];
    const taskFor = (user: string, live = () => true): ClientTask => ({ gen: 4, user, current: live });
    afterEach(() => setFirstRunUser(null));

    test('an account that already answered keeps its own answers', async () => {
        await completePreAuthOnboarding({ goal: 'audio', role: 'creator', destination: 'tiktok' }, 'sign-in');
        jest.mocked(loadFirstOnboarding).mockResolvedValue({ goal: 'video', role: 'business', destination: 'youtube', version: 1, currentStep: null, completed: true });
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-a'))).resolves.toBe(true);
        expect(writeFirstOnboarding).not.toHaveBeenCalled();
        expect(writeFirstProfile).not.toHaveBeenCalled();
        expect(replayFirstOnboarding).not.toHaveBeenCalled();
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: false });
    });

    test('an account that cannot be read gets nothing yet; the claim waits for that account to be readable', async () => {
        await completePreAuthOnboarding(answers, 'sign-in');
        jest.mocked(loadFirstOnboarding).mockResolvedValue(null);
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-a'))).resolves.toBe(false);
        expect(loadFirstOnboarding).toHaveBeenCalledWith({ request }, expect.anything(), { requireAccount: true });
        expect(writeFirstOnboarding).not.toHaveBeenCalled();
        expect(writeFirstProfile).not.toHaveBeenCalled();
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: true, owner: 'account-a' });

        jest.mocked(loadFirstOnboarding).mockResolvedValue(fresh);
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-a'))).resolves.toBe(true);
        expect(writeFirstOnboarding).toHaveBeenCalledWith('account-a', expect.objectContaining({ ...answers, completeRequested: true }), expect.anything(), expect.anything());
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: false });
    });

    test('a claimed result is never applied to a different account, even after a crash before retirement', async () => {
        await completePreAuthOnboarding(answers, 'sign-in');
        jest.mocked(loadFirstOnboarding).mockResolvedValue(null);
        await applyPendingPreAuthOnboarding({ request }, taskFor('account-a'));
        jest.mocked(loadFirstOnboarding).mockResolvedValue(fresh);
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-b'))).resolves.toBe(false);
        expect(loadFirstOnboarding).toHaveBeenCalledTimes(1);
        expect(writeFirstOnboarding).not.toHaveBeenCalled();
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: true, owner: 'account-a' });
    });

    test('a save that did not persist keeps the claim for the same account to retry', async () => {
        await completePreAuthOnboarding(answers, 'sign-in');
        jest.mocked(loadFirstOnboarding).mockResolvedValue(fresh);
        jest.mocked(writeFirstOnboarding).mockResolvedValueOnce(false);
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-a'))).resolves.toBe(false);
        expect(replayFirstOnboarding).not.toHaveBeenCalled();
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: true, owner: 'account-a' });
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-b'))).resolves.toBe(false);
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-a'))).resolves.toBe(true);
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: false });
    });

    test('a claim the phone cannot record moves nothing', async () => {
        await completePreAuthOnboarding(answers, 'sign-in');
        jest.mocked(loadFirstOnboarding).mockResolvedValue(fresh);
        jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('keychain locked'));
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-a'))).resolves.toBe(false);
        expect(loadFirstOnboarding).not.toHaveBeenCalled();
        expect(writeFirstOnboarding).not.toHaveBeenCalled();
    });

    test('without a current signed-in task the result stays pending and nothing is written', async () => {
        await completePreAuthOnboarding(answers, 'sign-in');
        await expect(applyPendingPreAuthOnboarding({ request })).resolves.toBe(false);
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-a', () => false))).resolves.toBe(false);
        expect(writeFirstOnboarding).not.toHaveBeenCalled();
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: true });
    });

    test('a session that ends once the account owns the answers never passes them to the next account', async () => {
        await completePreAuthOnboarding(answers, 'sign-in');
        jest.mocked(loadFirstOnboarding).mockResolvedValue(fresh);
        let live = true;
        jest.mocked(writeFirstOnboarding).mockImplementationOnce(async () => { live = false; return false; });
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-a', () => live))).resolves.toBe(false);
        expect(replayFirstOnboarding).not.toHaveBeenCalled();
        jest.mocked(writeFirstOnboarding).mockClear();
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-b'))).resolves.toBe(false);
        expect(writeFirstOnboarding).not.toHaveBeenCalled();
        expect(writeFirstGoal).toHaveBeenCalledTimes(1);
    });

    test('an account\'s own unsent answers are kept; only this handoff\'s own unsent copy is resumed', async () => {
        await completePreAuthOnboarding(answers, 'sign-in');
        const own = { goal: 'image', role: 'business', destination: 'reels', version: 1, currentStep: 'role', completed: false, pending: true } as const;
        jest.mocked(loadFirstOnboarding).mockResolvedValue(own);
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-a'))).resolves.toBe(true);
        expect(writeFirstOnboarding).not.toHaveBeenCalled();
        expect(writeFirstProfile).not.toHaveBeenCalled();
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: false });

        await completePreAuthOnboarding(answers, 'sign-in');
        const resumed = { ...answers, version: 1, currentStep: 'recap', completed: false, pending: true, completeRequested: true } as const;
        jest.mocked(loadFirstOnboarding).mockResolvedValue(resumed);
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-a'))).resolves.toBe(true);
        expect(writeFirstOnboarding).toHaveBeenCalledWith('account-a', expect.objectContaining({ ...answers, completeRequested: true }), expect.anything(), expect.anything());
    });

    test('audio with all three answers still opens Music for that account after sign-in', async () => {
        setFirstRunUser(null); setFirstRunUser('account-a');
        await completePreAuthOnboarding({ goal: 'audio', role: 'creator', destination: 'tiktok' }, 'sign-in');
        jest.mocked(loadFirstOnboarding).mockResolvedValue(fresh);
        await expect(applyPendingPreAuthOnboarding({ request }, taskFor('account-a'))).resolves.toBe(true);
        expect(takeFirstRunMusic('account-b')).toBe(false);
        expect(takeFirstRunMusic('account-a')).toBe(true);
    });
});

describe('one question (ADR-0380 phase 4)', () => {
    const request = jest.fn(async <T,>() => ({} as T)) as unknown as jest.MockedFunction<ApiClient['request']>;
    const task: ClientTask = { gen: 5, user: 'account-b', current: () => true };
    const only = (goal: 'image' | 'audio' | 'skipped') => completePreAuthOnboarding({ goal, role: null, destination: null }, goal === 'audio' ? 'sign-in' : 'preview');
    beforeEach(() => {
        setFirstRunUser(null); setFirstRunUser('account-b');
        jest.mocked(loadFirstOnboarding).mockResolvedValue({ goal: null, role: null, destination: null, version: 1, currentStep: 'goal', completed: false });
    });
    afterAll(() => setFirstRunUser(null));

    test.each(['image', 'skipped'] as const)('a goal-only answer (%s) is applied as a completed version-0 envelope, never the three-step journey', async goal => {
        await only(goal);
        await expect(applyPendingPreAuthOnboarding({ request }, task)).resolves.toBe(true);
        expect(writeFirstGoal).toHaveBeenCalledWith(goal);
        expect(writeFirstProfile).not.toHaveBeenCalled();
        const envelope = { goal, role: null, destination: null, version: 0, currentStep: null, completed: true, pending: true };
        expect(writeFirstOnboarding).toHaveBeenCalledWith('account-b', envelope, task, expect.anything());
        expect(replayFirstOnboarding).toHaveBeenCalledWith({ request }, task, envelope);
        expect(takeFirstRunMusic('account-b')).toBe(false);
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: false, completed: true });
        await expect(applyPendingPreAuthOnboarding({ request }, task)).resolves.toBe(false);
    });

    test('audio takes that account to Music once, and nobody else', async () => {
        await only('audio');
        await applyPendingPreAuthOnboarding({ request }, task);
        expect(takeFirstRunMusic('account-c')).toBe(false);
        expect(takeFirstRunMusic('account-b')).toBe(true);
        expect(takeFirstRunMusic('account-b')).toBe(false);
    });

    test('the account\'s own role and destination survive the answer', async () => {
        jest.mocked(loadFirstOnboarding).mockResolvedValueOnce({ goal: null, role: 'business', destination: 'reels', version: 1, currentStep: 'goal', completed: false });
        await only('image');
        await applyPendingPreAuthOnboarding({ request }, task);
        expect(writeFirstOnboarding).toHaveBeenCalledWith('account-b', expect.objectContaining({ role: 'business', destination: 'reels', version: 0 }), task, expect.anything());
    });

    test.each([
        { goal: 'video', role: null, destination: null, version: 1, currentStep: 'destination', completed: false },
        { goal: null, role: null, destination: null, version: 0, currentStep: null, completed: true },
    ] as const)('an account that already answered keeps its answer, and audio still opens Music (%o)', async known => {
        jest.mocked(loadFirstOnboarding).mockResolvedValueOnce(known);
        await only('audio');
        await expect(applyPendingPreAuthOnboarding({ request }, task)).resolves.toBe(true);
        expect(writeFirstGoal).not.toHaveBeenCalled();
        expect(writeFirstOnboarding).not.toHaveBeenCalled();
        expect(replayFirstOnboarding).not.toHaveBeenCalled();
        expect(takeFirstRunMusic('account-b')).toBe(true);
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: false });
    });

    test('an account that could not be read keeps the answer here and sends nothing yet', async () => {
        jest.mocked(loadFirstOnboarding).mockResolvedValueOnce(null);
        await only('image');
        await applyPendingPreAuthOnboarding({ request }, task);
        expect(writeFirstOnboarding).toHaveBeenCalledWith('account-b', expect.objectContaining({ goal: 'image', version: 0, pending: true }), task, null);
        expect(replayFirstOnboarding).not.toHaveBeenCalled();
    });

    test('a goal-only save that did not persist keeps the claim for this account only', async () => {
        await only('image');
        jest.mocked(writeFirstOnboarding).mockResolvedValueOnce(false);
        await expect(applyPendingPreAuthOnboarding({ request }, task)).resolves.toBe(false);
        expect(replayFirstOnboarding).not.toHaveBeenCalled();
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: true, owner: 'account-b' });
        await expect(applyPendingPreAuthOnboarding({ request }, { ...task, user: 'account-c' })).resolves.toBe(false);
    });

    test('a goal-only retry that finds only its own unsent copy saves it again before letting go', async () => {
        await only('image');
        const ownCopy = { goal: 'image', role: null, destination: null, version: 0, currentStep: null, completed: true, pending: true } as const;
        jest.mocked(loadFirstOnboarding).mockResolvedValueOnce(ownCopy);
        jest.mocked(writeFirstOnboarding).mockResolvedValueOnce(false);
        await expect(applyPendingPreAuthOnboarding({ request }, task)).resolves.toBe(false);
        expect(writeFirstOnboarding).toHaveBeenCalledWith('account-b', ownCopy, task, ownCopy);
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: true, owner: 'account-b' });
    });

    test('without a signed-in task the answer stays pending', async () => {
        await only('image');
        await expect(applyPendingPreAuthOnboarding({ request })).resolves.toBe(false);
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: true });
    });
});


test('reopening a complete record keeps Q1/Q2 and resume, opens Q3 and retires the handoff', async () => {
    mockDisk.set(PRE_AUTH_ONBOARDING_SLOT, JSON.stringify({ version: 1, ...answers, completed: true, pending: true, resume: 'preview' }));
    await expect(reopenPreAuthOnboarding()).resolves.toBe(true);
    expect(await readPreAuthOnboarding()).toEqual({ ...answers, reopened: true, destination: null, completed: false, pending: false, owner: null, resume: 'preview' });
});

test('reopening answers claimed by an account starts afresh, so another account never receives them', async () => {
    mockDisk.set(PRE_AUTH_ONBOARDING_SLOT, JSON.stringify({ version: 1, ...answers, completed: true, pending: true, owner: 'account-a', resume: 'preview' }));
    await expect(reopenPreAuthOnboarding()).resolves.toBe(true);
    expect(await readPreAuthOnboarding()).toEqual({ role: null, goal: null, destination: null, completed: false, pending: false, owner: null, resume: 'preview' });

    const reAnswered = { role: 'business', goal: 'image', destination: 'reels' } as const;
    await completePreAuthOnboarding(reAnswered, 'preview');
    const request = jest.fn(async <T,>() => ({} as T)) as unknown as jest.MockedFunction<ApiClient['request']>;
    jest.mocked(loadFirstOnboarding).mockResolvedValue(fresh);
    await expect(applyPendingPreAuthOnboarding({ request }, { gen: 1, user: 'account-b', current: () => true })).resolves.toBe(true);
    expect(writeFirstProfile).toHaveBeenCalledWith({ role: 'business', destination: 'reels' });
    expect(writeFirstProfile).not.toHaveBeenCalledWith(expect.objectContaining({ role: answers.role }));
    expect(writeFirstGoal).not.toHaveBeenCalledWith(answers.goal);
});

test.each([
    { role: 'creator', goal: null, destination: 'skipped' },
    { role: null, goal: 'image', destination: null },
    { role: 'business', goal: 'audio', destination: null },
])('reopening partial answers preserves them: %s', async partial => {
    mockDisk.set(PRE_AUTH_ONBOARDING_SLOT, JSON.stringify({ version: 1, ...partial, completed: true, pending: true, resume: 'sign-in' }));
    await expect(reopenPreAuthOnboarding()).resolves.toBe(true);
    expect(await readPreAuthOnboarding()).toEqual({ ...partial, reopened: true, completed: false, pending: false, owner: null, resume: 'sign-in' });
});

test('reopening after a failed read writes nothing and keeps the saved answers', async () => {
    await completePreAuthOnboarding(answers, 'preview');
    jest.mocked(SecureStore.getItemAsync).mockRejectedValueOnce(new Error('locked'));
    const writes = jest.mocked(SecureStore.setItemAsync).mock.calls.length;
    await expect(reopenPreAuthOnboarding()).resolves.toBe(false);
    expect(SecureStore.setItemAsync).toHaveBeenCalledTimes(writes);
    expect(await readPreAuthOnboarding()).toEqual({ ...answers, completed: true, pending: true, resume: 'preview', owner: null });
    await expect(reopenPreAuthOnboarding()).resolves.toBe(true);
});

test('reopening reports failed persistence and never throws', async () => {
    await completePreAuthOnboarding(answers, 'preview');
    jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('locked'));
    await expect(reopenPreAuthOnboarding()).resolves.toBe(false);
    expect((await readPreAuthOnboarding()).completed).toBe(true);
    jest.mocked(SecureStore.setItemAsync).mockImplementationOnce(() => { throw new Error('native failure'); });
    await expect(reopenPreAuthOnboarding()).resolves.toBe(false);
});
