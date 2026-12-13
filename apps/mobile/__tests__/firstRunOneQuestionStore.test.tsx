import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as SecureStore from 'expo-secure-store';
import { PreAuthOneQuestion } from '../src/components/PreAuthOneQuestion';
import type { ApiClient, ClientTask } from '../src/lib/api';
import { ONE_QUESTION_GOALS, goalOnlyOnboarding, needsOneQuestion } from '../src/lib/firstProfile';
import { loadFirstAnswers, loadFirstOnboarding, readAccountDestinationAspect, readFirstOnboarding, replayFirstOnboarding, writeFirstOnboarding, writeFirstOnboardingOver, writeFirstProfile } from '../src/lib/firstProfileStore';
import { PRE_AUTH_ONBOARDING_SLOT } from '../src/lib/preAuthOnboarding';
import { t } from '../src/lib/i18n';

jest.setTimeout(20000);

const mockDisk = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
    getItemAsync: jest.fn(async (key: string) => mockDisk.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => { mockDisk.set(key, value); }),
    deleteItemAsync: jest.fn(async (key: string) => { mockDisk.delete(key); }),
}));
const mockPush = jest.fn(), mockReplace = jest.fn();
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: mockPush, replace: mockReplace }) }));
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../src/lib/analytics/events', () => ({ captureEvent: jest.fn() }));
jest.mock('../src/lib/markWelcomeSeen', () => ({ markWelcomeSeen: jest.fn(async () => undefined) }));

const task = (user: string): ClientTask => ({ gen: 1, user, current: () => true });
const envelope = goalOnlyOnboarding('video', { role: 'business', destination: 'reels' });
beforeEach(() => { mockDisk.clear(); jest.clearAllMocks(); });

test('the question list and "who is asked" rule match the web', () => {
    const fs = require('fs'), path = require('path');
    const web = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'app', 'veyrnox', '_lib', 'firstProfile.js'), 'utf8');
    expect(web).toContain("ONE_QUESTION_GOALS = ['image', 'video', 'audio', 'edit']");
    expect([...ONE_QUESTION_GOALS]).toEqual(['image', 'video', 'audio', 'edit']);
    expect(needsOneQuestion({ goal: null, completed: false })).toBe(true);
    expect(needsOneQuestion({ goal: null, role: null })).toBe(true);
    expect(needsOneQuestion({ goal: null, role: 'pro' })).toBe(false);
    expect(needsOneQuestion({ goal: 'edit', completed: false })).toBe(false);
    expect(needsOneQuestion({ goal: null, completed: true })).toBe(false);
});

test('a version-0 replay sends only the goal and settles, keeping role and destination', async () => {
    await writeFirstOnboarding('A', envelope);
    const request = jest.fn(async () => ({ goal: 'video', role: null, destination: null, changed: true }));
    await replayFirstOnboarding({ request } as unknown as ApiClient, task('A'), envelope);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith('/api/v1/first-goal', expect.objectContaining({ method: 'PUT', body: JSON.stringify({ goal: 'video' }) }), expect.anything());
    expect(await readFirstOnboarding('A')).toMatchObject({ goal: 'video', role: 'business', destination: 'reels', version: 0, completed: true });
    expect((await readFirstOnboarding('A'))?.pending).toBeFalsy();
});

test('a failed version-0 replay stays complete and pending', async () => {
    await writeFirstOnboarding('A', envelope);
    const request = jest.fn(async () => { throw new Error('offline'); });
    await replayFirstOnboarding({ request } as unknown as ApiClient, task('A'), envelope);
    expect(await readFirstOnboarding('A')).toMatchObject({ completed: true, pending: true, role: 'business', destination: 'reels' });
});

test('a second account on one phone does not inherit the first account\'s destination', async () => {
    await writeFirstProfile({ destination: 'tiktok' });
    await writeFirstOnboarding('A', { ...envelope, destination: 'tiktok' });
    const request = jest.fn(async () => ({ goal: null, role: null, destination: null, version: 1, current_step: 'goal', completed: false }));
    const api = { request } as unknown as ApiClient;
    expect(await readAccountDestinationAspect(api, task('A'))).toBe('9:16');
    expect(request).not.toHaveBeenCalled();
    expect(await readAccountDestinationAspect(api, task('B'))).toBeNull();
});

test('Home, offline, orders by this account only', async () => {
    await writeFirstProfile({ role: 'pro', destination: 'tiktok' });
    await writeFirstOnboarding('A', envelope);
    const api = { request: jest.fn(async () => { throw new Error('offline'); }) } as unknown as ApiClient;
    expect(await loadFirstAnswers(api, 'A')).toEqual({ goal: 'video', role: 'business', destination: 'reels' });
    expect(await loadFirstAnswers(api, 'B')).toEqual({ goal: null, role: null, destination: null });
    expect(await loadFirstAnswers(api)).toMatchObject({ role: 'pro', destination: 'tiktok' });
});

test.each([[true], [false]])('an unsent answer never replaces a goal the account already has (account completed: %s)', async completed => {
    await writeFirstOnboarding('A', envelope);
    const request = jest.fn(async () => ({ goal: 'image', role: null, destination: null, version: 1, current_step: completed ? null : 'destination', completed }));
    expect(await loadFirstOnboarding({ request } as unknown as ApiClient, task('A'))).toMatchObject({ goal: 'image' });
    expect(request.mock.calls.every(call => ((call as unknown[])[1] as { method?: string }).method !== 'PUT')).toBe(true);
});

test('an unsent answer waits while the account cannot be read, then is sent', async () => {
    await writeFirstOnboarding('A', envelope);
    const offline = jest.fn(async () => { throw new Error('offline'); });
    expect(await loadFirstOnboarding({ request: offline } as unknown as ApiClient, task('A'))).toMatchObject({ goal: 'video', pending: true });
    expect(offline).toHaveBeenCalledTimes(1);
    const request = jest.fn(async () => ({ goal: null, role: null, destination: null, version: 1, current_step: 'goal', completed: false }));
    await loadFirstOnboarding({ request } as unknown as ApiClient, task('A'));
    await new Promise(resolve => setTimeout(resolve, 0)); await new Promise(resolve => setTimeout(resolve, 0));
    expect(request).toHaveBeenCalledWith('/api/v1/first-goal', expect.objectContaining({ method: 'PUT', body: '{"goal":"video"}' }), expect.anything());
});

test('an answer given while the account was unreadable takes its role and destination on the next load, even if sending fails', async () => {
    await writeFirstOnboarding('A', goalOnlyOnboarding('image'));
    const request = jest.fn(async (_path: string, init?: { method?: string }) => {
        if (init?.method === 'PUT') throw new Error('offline');
        return { goal: null, role: 'business', destination: 'reels', version: 1, current_step: 'goal', completed: false };
    });
    const api = { request } as unknown as ApiClient;
    expect(await loadFirstOnboarding(api, task('A'))).toMatchObject({ goal: 'image', role: 'business', destination: 'reels', pending: true });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(await readFirstOnboarding('A')).toMatchObject({ role: 'business', destination: 'reels', pending: true });
    expect(await readAccountDestinationAspect(api, task('A'))).toBe('9:16');
});

test('an account record counts as saved only when the keychain holds it, not the backup cache alone', async () => {
    await expect(writeFirstOnboarding('account-a', envelope, task('account-a'))).resolves.toBe(true);
    jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('keychain locked'));
    await expect(writeFirstOnboarding('account-a', { ...envelope, goal: 'image' }, task('account-a'))).resolves.toBe(false);
    await expect(writeFirstOnboarding('account-a', envelope, { gen: 1, user: 'account-a', current: () => false })).resolves.toBe(false);
});

test('a handoff write never replaces unsent answers the account saved after it looked', async () => {
    const seen = { goal: null, role: null, destination: null, version: 1, currentStep: 'goal', completed: false } as const;
    const handoff = { goal: 'video', role: 'creator', destination: 'youtube', version: 1, currentStep: 'recap', completed: false, pending: true, completeRequested: true } as const;
    const theirs = { goal: 'image', role: 'business', destination: 'reels', version: 1, currentStep: 'role', completed: false, pending: true } as const;
    await writeFirstOnboarding('account-a', theirs, task('account-a'));
    await expect(writeFirstOnboardingOver('account-a', handoff, task('account-a'), seen)).resolves.toBe(false);
    expect(await readFirstOnboarding('account-a')).toMatchObject({ goal: 'image', role: 'business', destination: 'reels' });

    await writeFirstOnboarding('account-a', seen, task('account-a'));
    await expect(writeFirstOnboardingOver('account-a', handoff, task('account-a'), seen)).resolves.toBe(true);
    await expect(writeFirstOnboardingOver('account-a', handoff, task('account-a'), seen)).resolves.toBe(true);
    expect(await readFirstOnboarding('account-a')).toMatchObject({ goal: 'video', role: 'creator', destination: 'youtube', pending: true });
});

describe('the signed-out screen', () => {
    let root: Root;
    const event = { nativeEvent: {}, currentTarget: 1, target: 1 };
    const press = async (label: string) => {
        const node = root.container.queryAll(n => (n.props.accessibilityRole === 'button' || n.props.accessibilityRole === 'radio') && n.props.accessibilityLabel === label)[0];
        await act(async () => { node.props.onClick(event); await Promise.resolve(); });
    };
    const mount = async () => { await act(async () => { root.render(<PreAuthOneQuestion />); await Promise.resolve(); }); };
    const stored = () => JSON.parse(mockDisk.get(PRE_AUTH_ONBOARDING_SLOT)!);
    beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
    afterEach(async () => { await act(async () => root.unmount()); });

    const roleAndDestination = async () => {
        await press(t('create.firstRun.role.creator'));
        await press(t('create.firstRun.dest.tiktok'));
    };
    const hasText = (text: string) => root.container.queryAll(n => n.props.children === text).length > 0;

    test.each([['image', 'preview'], ['video', 'preview']] as const)('%s asks who you are and where you post, then opens the signed-out Create', async (goal, resume) => {
        await mount();
        await press(t(goal === 'image' ? 'create.firstGoal.image' : 'create.firstGoal.video'));
        expect(mockReplace).not.toHaveBeenCalled();
        expect(hasText(t('onboarding.role.title'))).toBe(true);
        await press(t('create.firstRun.role.creator'));
        expect(hasText(t('onboarding.destination.title'))).toBe(true);
        await press(t('create.firstRun.dest.tiktok'));
        expect(mockReplace).toHaveBeenCalledWith({ pathname: '/try-create', params: { kind: goal } });
        expect(stored()).toMatchObject({ goal, role: 'creator', destination: 'tiktok', completed: true, pending: true, resume });
    });

    test('audio asks both questions, then goes to the personalised sign-in, because Music needs an account', async () => {
        await mount();
        await press(t('create.firstGoal.audio'));
        await roleAndDestination();
        expect(mockReplace).toHaveBeenCalledWith({ pathname: '/sign-in', params: { from: 'onboarding' } });
        expect(stored()).toMatchObject({ goal: 'audio', role: 'creator', destination: 'tiktok', resume: 'sign-in', pending: true });
    });

    test.each(['editVideo', 'editMusic'] as const)('%s asks both questions, then goes to the personalised sign-in, because editing needs an account', async (label) => {
        await mount();
        await press(t(`create.firstGoal.${label}`));
        await roleAndDestination();
        expect(mockReplace).toHaveBeenCalledWith({ pathname: '/sign-in', params: { from: 'onboarding' } });
        expect(stored()).toMatchObject({ goal: 'edit', role: 'creator', destination: 'tiktok', resume: 'sign-in', pending: true });
    });

    test('Skip on every question opens the signed-out home', async () => {
        await mount();
        await press(t('create.firstGoal.skip'));
        await press(t('create.firstGoal.skip'));
        await press(t('create.firstGoal.skip'));
        expect(mockReplace).toHaveBeenCalledWith('/preview');
        expect(stored()).toMatchObject({ goal: 'skipped', role: 'skipped', destination: 'skipped', resume: 'preview' });
    });

    test('each answer is saved at once, and a reopened app resumes at the next open question', async () => {
        await mount();
        await press(t('create.firstGoal.video'));
        await press(t('create.firstRun.role.business'));
        expect(stored()).toMatchObject({ goal: 'video', role: 'business', destination: null, completed: false });
        await act(async () => root.unmount());
        root = createRoot();
        await mount();
        expect(hasText(t('onboarding.destination.title'))).toBe(true);
        await press(t('create.firstRun.dest.reels'));
        expect(mockReplace).toHaveBeenCalledWith({ pathname: '/try-create', params: { kind: 'video' } });
    });

    test('Back returns to the previous question and a changed answer walks forward again', async () => {
        await mount();
        await press(t('create.firstGoal.image'));
        await press(t('create.firstRun.role.pro'));
        await press(t('onboarding.back'));
        expect(hasText(t('onboarding.role.title'))).toBe(true);
        await press(t('create.firstRun.role.hobbyist'));
        expect(hasText(t('onboarding.destination.title'))).toBe(true);
        expect(stored()).toMatchObject({ role: 'hobbyist' });
    });

    test('"I already have an account" claims no answer', async () => {
        await mount();
        await press(t('onboarding.existing'));
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/sign-in', params: { from: 'existing' } });
        expect(stored()).toMatchObject({ goal: null, pending: false });
        expect(SecureStore.setItemAsync).toHaveBeenCalled();
    });

    test('Browse examples is visible on question one and reaches preview without claiming an answer', async () => {
        await mount();
        expect(hasText(t('onboarding.preview'))).toBe(true);
        await press(t('onboarding.preview'));
        expect(mockReplace).toHaveBeenCalledWith('/preview');
        expect(mockPush).not.toHaveBeenCalled();
        expect(stored()).toMatchObject({ goal: null, role: null, destination: null, completed: true, pending: false, resume: 'preview' });
    });
});
