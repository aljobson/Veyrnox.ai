import * as SecureStore from 'expo-secure-store';
import { writeFirstGoal } from '../src/lib/firstGoalStore';
import { loadFirstOnboarding, replayFirstOnboarding, writeFirstOnboarding, writeFirstProfile } from '../src/lib/firstProfileStore';
import { setFirstRunUser, takeFirstRunMusic } from '../src/lib/firstRunPending';
import { pushFirstAnswers } from '../src/lib/firstProfileSync';
import {
    PRE_AUTH_ONBOARDING_SLOT,
    applyPendingPreAuthOnboarding,
    browsePreAuthOnboarding,
    completePreAuthOnboarding,
    parsePreAuthOnboarding,
    readPreAuthOnboarding,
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
    writeFirstOnboarding: jest.fn(async () => undefined),
    replayFirstOnboarding: jest.fn(async () => null),
    loadFirstOnboarding: jest.fn(),
}));
jest.mock('../src/lib/firstProfileSync', () => ({ pushFirstAnswers: jest.fn(async () => undefined) }));

const answers = { role: 'creator' as const, goal: 'video' as const, destination: 'youtube' as const };

beforeEach(() => {
    mockDisk.clear();
    jest.clearAllMocks();
});

test.each([null, '', '{bad', '[]', '{}', '{"version":2}', '{"version":1,"role":"private"}'])('malformed or unknown state resumes safely: %s', raw => {
    expect(parsePreAuthOnboarding(raw)).toEqual({ role: null, goal: null, destination: null, completed: false, pending: false, resume: 'sign-in' });
});

test('partial answers survive a restart without claiming a completed result', async () => {
    await savePreAuthAnswers({ role: 'business' });
    expect(await readPreAuthOnboarding()).toEqual({ role: 'business', goal: null, destination: null, completed: false, pending: false, resume: 'sign-in' });
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(PRE_AUTH_ONBOARDING_SLOT, expect.stringContaining('"role":"business"'));
});

test('guest browsing remembers the route and only carries a complete result into a later account', async () => {
    await browsePreAuthOnboarding();
    expect(await readPreAuthOnboarding()).toMatchObject({ completed: true, pending: false, resume: 'preview' });

    mockDisk.clear();
    await savePreAuthAnswers(answers);
    await browsePreAuthOnboarding();
    expect(await readPreAuthOnboarding()).toEqual({ ...answers, completed: true, pending: true, resume: 'preview' });
});

test('a completed result is applied once and retires the older account onboarding across restarts', async () => {
    await completePreAuthOnboarding(answers, 'sign-in');
    const request = jest.fn(async <T,>() => ({} as T)) as unknown as jest.MockedFunction<ApiClient['request']>;
    const task: ClientTask = { gen: 4, user: 'account-a', current: () => true };

    await expect(applyPendingPreAuthOnboarding({ request }, task)).resolves.toBe(true);
    expect(writeFirstGoal).toHaveBeenCalledWith('video');
    expect(writeFirstProfile).toHaveBeenCalledWith({ role: 'creator', destination: 'youtube' });
    expect(pushFirstAnswers).toHaveBeenCalledWith({ request }, answers, task);
    expect(writeFirstOnboarding).toHaveBeenCalledWith('account-a', expect.objectContaining({
        ...answers, currentStep: 'recap', completed: false, pending: true, completeRequested: true,
    }), task);
    expect(replayFirstOnboarding).toHaveBeenCalledWith({ request }, task, expect.objectContaining({ completeRequested: true }));
    expect(await readPreAuthOnboarding()).toEqual({ ...answers, completed: true, pending: false, resume: 'sign-in' });
    await expect(applyPendingPreAuthOnboarding({ request }, task)).resolves.toBe(false);
    expect(writeFirstGoal).toHaveBeenCalledTimes(1);
});

test('the full result is saved to the account before it is sent', async () => {
    await completePreAuthOnboarding(answers, 'sign-in');
    const order: string[] = [];
    jest.mocked(writeFirstOnboarding).mockImplementationOnce(async () => { order.push('account'); });
    jest.mocked(pushFirstAnswers).mockImplementationOnce(async () => { order.push('send'); });
    const request = jest.fn() as unknown as ApiClient['request'];
    await applyPendingPreAuthOnboarding({ request }, { gen: 4, user: 'account-a', current: () => true });
    expect(order).toEqual(['account', 'send']);
});

test('without a signed-in task a full result stays pending and nothing is sent', async () => {
    await completePreAuthOnboarding(answers, 'sign-in');
    const request = jest.fn() as unknown as ApiClient['request'];
    await expect(applyPendingPreAuthOnboarding({ request })).resolves.toBe(false);
    await expect(applyPendingPreAuthOnboarding({ request }, { gen: 4, user: 'account-a', current: () => false })).resolves.toBe(false);
    expect(pushFirstAnswers).not.toHaveBeenCalled();
    expect(writeFirstOnboarding).not.toHaveBeenCalled();
    expect(await readPreAuthOnboarding()).toMatchObject({ pending: true });
});

test('a session that ends while the answers are sent keeps the claim pending for the next sign-in', async () => {
    await completePreAuthOnboarding(answers, 'sign-in');
    let live = true;
    jest.mocked(pushFirstAnswers).mockImplementationOnce(async () => { live = false; });
    const request = jest.fn() as unknown as ApiClient['request'];
    await expect(applyPendingPreAuthOnboarding({ request }, { gen: 4, user: 'account-a', current: () => live })).resolves.toBe(false);
    expect(writeFirstOnboarding).toHaveBeenCalledWith('account-a', expect.objectContaining({ pending: true, completeRequested: true }), expect.anything());
    expect(replayFirstOnboarding).not.toHaveBeenCalled();
    expect(await readPreAuthOnboarding()).toMatchObject({ pending: true });
});

test('audio with all three answers still opens Music for that account after sign-in', async () => {
    setFirstRunUser(null); setFirstRunUser('account-a');
    await completePreAuthOnboarding({ goal: 'audio', role: 'creator', destination: 'tiktok' }, 'sign-in');
    const request = jest.fn() as unknown as ApiClient['request'];
    await expect(applyPendingPreAuthOnboarding({ request }, { gen: 4, user: 'account-a', current: () => true })).resolves.toBe(true);
    expect(takeFirstRunMusic('account-b')).toBe(false);
    expect(takeFirstRunMusic('account-a')).toBe(true);
    setFirstRunUser(null);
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
        expect(pushFirstAnswers).not.toHaveBeenCalled();
        const envelope = { goal, role: null, destination: null, version: 0, currentStep: null, completed: true, pending: true };
        expect(writeFirstOnboarding).toHaveBeenCalledWith('account-b', envelope, task);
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
        expect(writeFirstOnboarding).toHaveBeenCalledWith('account-b', expect.objectContaining({ role: 'business', destination: 'reels', version: 0 }), task);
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
        expect(writeFirstOnboarding).toHaveBeenCalledWith('account-b', expect.objectContaining({ goal: 'image', version: 0, pending: true }), task);
        expect(replayFirstOnboarding).not.toHaveBeenCalled();
    });

    test('without a signed-in task the answer stays pending', async () => {
        await only('image');
        await expect(applyPendingPreAuthOnboarding({ request })).resolves.toBe(false);
        expect(await readPreAuthOnboarding()).toMatchObject({ pending: true });
    });
});
