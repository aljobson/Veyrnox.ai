jest.mock('../src/components/GoalPreviewStage', () => ({ GoalPreviewStage: () => null }));
import * as pendingLink from '../src/lib/pendingLink';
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
    const press = async (label: string, link = false) => {
        const node = root.container.queryAll(n => (link ? n.props.accessibilityRole === 'link' : n.props.accessibilityRole === 'button' || n.props.accessibilityRole === 'radio') && n.props.accessibilityLabel === label)[0];
        await act(async () => { node.props.onClick(event); await Promise.resolve(); });
    };
    const mount = async () => { await act(async () => { root.render(<PreAuthOneQuestion />); await Promise.resolve(); }); };
    const stored = () => JSON.parse(mockDisk.get(PRE_AUTH_ONBOARDING_SLOT)!);
    beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
    afterEach(async () => { await act(async () => root.unmount()); });

    const hasText = (text: string) => root.container.queryAll(n => n.props.children === text).length > 0;
    test.each(['image', 'video', 'audio', 'editVideo', 'editMusic'] as const)('%s walks goal -> destination -> role before the offer', async choice => {
        await mount();
        const label = t(`create.firstGoal.${choice}`);
        await press(label);
        expect(mockReplace).not.toHaveBeenCalled();
        await press(label);
        expect(mockReplace).not.toHaveBeenCalled();
        // Step 2: destination question appears after goal.
        expect(hasText(t('onboarding.destination.title'))).toBe(true);
        await press(t('create.firstRun.dest.tiktok'));
        // Step 3: role question (all 5 roles) appears after destination.
        expect(hasText(t('onboarding.role.title'))).toBe(true);
        expect(hasText(t('create.firstRun.role.creator'))).toBe(true);
        expect(hasText(t('create.firstRun.role.business'))).toBe(true);
        expect(hasText(t('create.firstRun.role.pro'))).toBe(true);
        expect(hasText(t('create.firstRun.role.hobbyist'))).toBe(true);
        expect(hasText(t('create.firstRun.role.beginner'))).toBe(true);
        await press(t('create.firstRun.role.creator'));
        expect(hasText(t('paywallOffer.title'))).toBe(true);
        await press(t('credits.paywall.later'));
        const edit = choice.startsWith('edit');
        expect(mockReplace).toHaveBeenCalledWith(edit ? { pathname: '/sign-in', params: { from: 'onboarding' } }
            : { pathname: '/try-create', params: { kind: choice === 'audio' ? 'song' : choice } });
        expect(stored()).toMatchObject({ goal: edit ? 'edit' : choice, destination: 'tiktok', role: 'creator', completed: true, pending: true });
    });

    test.each(['paywallOffer.terms', 'chrome.privacyPolicy'] as const)('%s opens in place and returns to the offer', async key => {
        await mount();
        await press(t('create.firstGoal.image'));
        await press(t('create.firstGoal.image'));
        await press(t('create.firstRun.dest.youtube'));
        await press(t('create.firstRun.role.pro'));
        await press(t(key), true);
        expect(hasText(t('paywallOffer.title'))).toBe(false);
        await press(t('common.close'));
        expect(hasText(t('paywallOffer.title'))).toBe(true);
        expect(mockReplace).not.toHaveBeenCalled();
    });

    test.each(['oauth.signIn', 'credits.restore'] as const)('%s requests sign-in and a store review only', async key => {
        const remember = jest.spyOn(pendingLink, 'rememberPendingLink').mockReturnValue(true);
        try {
            await mount();
            await press(t('create.firstGoal.image'));
            await press(t('create.firstGoal.image'));
            await press(t('create.firstRun.dest.reels'));
            await press(t('create.firstRun.role.hobbyist'));
            expect(remember).not.toHaveBeenCalled();
            await press(t(key));
            expect(remember).toHaveBeenCalledWith('/credits');
            expect(mockReplace).toHaveBeenCalledWith({ pathname: '/sign-in', params: { from: 'onboarding' } });
            expect(stored()).toMatchObject({ goal: 'image', destination: 'reels', role: 'hobbyist', completed: true });
        } finally { remember.mockRestore(); }
    });

    test('Skip opens the signed-out home', async () => {
        await mount();
        await press(t('create.firstGoal.skip'));
        expect(mockReplace).toHaveBeenCalledWith('/preview');
        expect(stored()).toMatchObject({ goal: 'skipped', resume: 'preview' });
    });

    test('an older goal and role survive resume without another question', async () => {
        mockDisk.set(PRE_AUTH_ONBOARDING_SLOT, JSON.stringify({ version: 1, goal: 'video', role: 'business', destination: null, completed: false }));
        await mount();
        await press(t('credits.paywall.later'));
        expect(mockReplace).toHaveBeenCalledWith({ pathname: '/try-create', params: { kind: 'video' } });
        expect(stored()).toMatchObject({ goal: 'video', role: 'business', destination: null, completed: true });
    });

    test('Back allows a new choice before opening the form', async () => {
        await mount();
        await press(t('create.firstGoal.image'));
        await press(t('preview.back'));
        await press(t('create.firstGoal.audio'));
        await press(t('create.firstGoal.audio'));
        expect(stored()).toMatchObject({ goal: 'audio' });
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
