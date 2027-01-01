import { storeIntro, readIntro } from '../src/lib/introDraft';
import * as pendingLink from '../src/lib/pendingLink';
import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { StyleSheet } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { PreAuthOneQuestion } from '../src/components/PreAuthOneQuestion';
import type { ApiClient, ClientTask } from '../src/lib/api';
import { ONE_QUESTION_GOALS, goalOnlyOnboarding, needsOneQuestion } from '../src/lib/firstProfile';
import { loadFirstAnswers, loadFirstOnboarding, readAccountDestinationAspect, readFirstOnboarding, replayFirstOnboarding, writeFirstOnboarding, writeFirstOnboardingOver, writeFirstProfile } from '../src/lib/firstProfileStore';
import { PRE_AUTH_ONBOARDING_SLOT } from '../src/lib/preAuthOnboarding';
import { t } from '../src/lib/i18n';

jest.mock('../src/components/GoalPreviewStage', () => ({ GoalPreviewStage: () => null }));
jest.setTimeout(20000);

const mockDisk = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
    getItemAsync: jest.fn(async (key: string) => mockDisk.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => { mockDisk.set(key, value); }),
    deleteItemAsync: jest.fn(async (key: string) => { mockDisk.delete(key); }),
}));
const mockPush = jest.fn(), mockReplace = jest.fn();
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: mockPush, replace: mockReplace }),
    useFocusEffect: (effect: () => void | (() => void)) => require('react').useEffect(effect, [effect]) }));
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
        // A chosen answer holds for a beat before the next question, and that question takes taps a beat after it opens.
        await act(async () => { node.props.onClick(event); await jest.advanceTimersByTimeAsync(400); });
        await act(async () => { await jest.advanceTimersByTimeAsync(400); });
    };
    const mount = async () => { await act(async () => { root.render(<PreAuthOneQuestion />); await Promise.resolve(); }); };
    const stored = () => JSON.parse(mockDisk.get(PRE_AUTH_ONBOARDING_SLOT)!);
    beforeEach(() => { jest.useFakeTimers(); (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
    afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });

    const hasText = (text: string) => root.container.queryAll(n => n.props.children === text).length > 0;
    const shared = async () => {
        await press(t('onboarding.intro.creator'));
        await press('TikTok · 9:16');
    };
    const restart = async () => { await act(async () => root.unmount()); root = createRoot(); await mount(); };
    test.each(['image', 'video', 'audio', 'editVideo', 'editMusic', 'publish'] as const)('%s resumes exactly and offers once after the last answer', async choice => {
        await mount();
        await press(t(`create.firstGoal.${choice}`));
        const total = choice === 'video' ? 3 : 2;
        const step = (current: number) => expect(hasText(t('onboarding.intro.step', { current, total }))).toBe(true);
        step(1);
        await press(t('onboarding.intro.creator'));
        await restart();
        step(2);
        await press(t('onboarding.back'));
        step(1);
        await press(t('onboarding.intro.creator'));
        step(2);
        await press('TikTok · 9:16');
        if (choice === 'video') {
            step(3);
            await press(t('onboarding.back'));
            step(2);
            await press('TikTok · 9:16');
            step(3);
            expect(hasText(t('paywallOffer.title'))).toBe(false);
            await press(t('onboarding.intro.story'));
        }
        expect(mockDisk.has(PRE_AUTH_ONBOARDING_SLOT)).toBe(false);
        expect(hasText(t('paywallOffer.title'))).toBe(true);
        await restart();
        expect(hasText(t('paywallOffer.title'))).toBe(true);
        await press(t('credits.paywall.later'));
        const edit = choice.startsWith('edit');
        expect(mockReplace).toHaveBeenCalledWith(edit || choice === 'publish' ? { pathname: '/sign-in', params: { from: 'onboarding' } }
            : { pathname: '/try-create', params: { kind: choice === 'audio' ? 'song' : choice } });
        expect(stored()).toMatchObject({ goal: edit ? 'edit' : choice, role: 'creator', destination: 'tiktok', completed: true, pending: true });
        expect(stored()).not.toHaveProperty('preset');
        if (edit) expect(stored().route).toBe(choice === 'editMusic' ? '/beats' : '/editor');
    });

    test('the second half of a double tap never answers or skips the page that just opened', async () => {
        const tapAfter = async (ms: number, label: string) => {
            await act(async () => { await jest.advanceTimersByTimeAsync(ms); });
            await act(async () => { root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label)[0].props.onClick(event); });
        };
        const settle = () => act(async () => { await jest.advanceTimersByTimeAsync(1000); });
        await mount();
        await tapAfter(0, t('create.firstGoal.image'));
        await tapAfter(150, t('onboarding.intro.creator'));
        await settle();
        expect(hasText(t('onboarding.role.title'))).toBe(true);
        await tapAfter(0, t('onboarding.intro.creator'));
        await tapAfter(300, 'TikTok · 9:16');
        await tapAfter(50, t('create.firstGoal.skip'));
        await settle();
        expect(hasText(t('onboarding.intro.where'))).toBe(true);
        expect(mockReplace).not.toHaveBeenCalled();
        await press('TikTok · 9:16');
        expect(hasText(t('paywallOffer.title'))).toBe(true);
    });

    const failSlowly = () => jest.mocked(SecureStore.setItemAsync)
        .mockImplementationOnce(() => new Promise((_, reject) => { setTimeout(() => reject(new Error('keychain locked')), 300); }));
    test('a save that fails after a newer one has taken over shows no error', async () => {
        await mount();
        await press(t('create.firstGoal.image'));
        failSlowly();
        await press(t('onboarding.intro.creator'));
        expect(hasText(t('onboarding.intro.where'))).toBe(true);
        expect(hasText(t('onboarding.intro.error'))).toBe(false);
        failSlowly();
        await press('TikTok · 9:16');
        expect(hasText(t('paywallOffer.title'))).toBe(true);
        expect(hasText(t('onboarding.intro.error'))).toBe(false);
    });

    test('a last answer that cannot be saved says so, and Retry finishes', async () => {
        await mount();
        await press(t('create.firstGoal.image'));
        await press(t('onboarding.intro.creator'));
        jest.mocked(SecureStore.setItemAsync).mockRejectedValueOnce(new Error('keychain locked')).mockRejectedValueOnce(new Error('keychain locked'));
        await press('TikTok · 9:16');
        expect(hasText(t('onboarding.intro.error'))).toBe(true);
        expect(hasText(t('paywallOffer.title'))).toBe(false);
        await press(t('recovery.retry'));
        expect(hasText(t('paywallOffer.title'))).toBe(true);
        expect(hasText(t('onboarding.intro.error'))).toBe(false);
    });

    test.each([1, 2, 3])('skip on step %i discards partial answers', async step => {
        await mount();
        await press(t('create.firstGoal.video'));
        if (step > 1) await press(t('onboarding.intro.creator'));
        if (step > 2) await press('TikTok · 9:16');
        await press(t('create.firstGoal.skip'));
        expect(stored()).toMatchObject({ goal: 'skipped', role: null, destination: null });
        expect(hasText(t('paywallOffer.title'))).toBe(false);
    });

    test.each(['paywallOffer.terms', 'chrome.privacyPolicy'] as const)('%s opens in place and returns to the offer', async key => {
        await mount();
        await press(t('create.firstGoal.image'));
        await shared();
        await press(t(key), true);
        const offer = () => root.container.queryAll(n => n.props.testID === 'onboarding-offer')[0];
        expect(offer().props.accessibilityElementsHidden).toBe(true);
        expect(StyleSheet.flatten(offer().props.style).display).toBe('none');
        await press(t('common.close'));
        expect(offer().props.accessibilityElementsHidden).toBe(false);
        expect(hasText(t('paywallOffer.title'))).toBe(true);
        expect(mockReplace).not.toHaveBeenCalled();
    });

    test.each(['oauth.signIn', 'credits.restore'] as const)('%s requests sign-in and a store review only', async key => {
        const remember = jest.spyOn(pendingLink, 'rememberPendingLink').mockReturnValue(true);
        try {
            await mount();
            await press(t('create.firstGoal.image'));
            await shared();
            expect(remember).not.toHaveBeenCalled();
            await press(t(key));
            expect(remember).toHaveBeenCalledWith('/credits');
            expect(mockReplace).toHaveBeenCalledWith({ pathname: '/sign-in', params: { from: 'onboarding' } });
            expect(stored()).toMatchObject({ goal: 'image', completed: true });
        } finally { remember.mockRestore(); }
    });

    test('Skip opens the signed-out home', async () => {
        await mount();
        await press(t('create.firstGoal.skip'));
        expect(mockReplace).toHaveBeenCalledWith('/preview');
        expect(stored()).toMatchObject({ goal: 'skipped', resume: 'preview' });
    });

    test('a legacy saved goal alone cannot trigger an offer', async () => {
        mockDisk.set(PRE_AUTH_ONBOARDING_SLOT, JSON.stringify({ version: 1, goal: 'video', role: 'business', destination: null, completed: false }));
        await mount();
        expect(hasText(t('paywallOffer.title'))).toBe(false);
        expect(mockReplace).not.toHaveBeenCalled();
    });

    test('changing from Video to Edit Music keeps shared answers only', async () => {
        await mount();
        await press(t('create.firstGoal.video'));
        await shared();
        // Back straight after the last tap, so the video-only answer is saved but not finished.
        const preset = root.container.queryAll(n => n.props.accessibilityLabel === t('onboarding.intro.product') && n.props.onClick)[0];
        await act(async () => { preset.props.onClick(event); });
        for (let i = 0; i < 3; i++) await press(t('onboarding.back'));
        await press(t('create.firstGoal.editMusic'));
        await shared();
        await press(t('credits.paywall.later'));
        expect(stored()).toMatchObject({ goal: 'edit', route: '/beats', role: 'creator', destination: 'tiktok' });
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

test('the v1 queue syncs both profile fields and completes without a video preset', async () => {
    const record = { ...goalOnlyOnboarding('video', { role: 'business', destination: 'youtube' }),
        version: 1, currentStep: 'recap', completed: false, completeRequested: true } as const;
    await writeFirstOnboarding('A', record);
    const sent: unknown[] = [];
    const request = async (_path: string, init?: { body?: string }) => {
        if (init?.body) sent.push(JSON.parse(init.body));
        return { goal: 'video', role: 'business', destination: 'youtube', version: 1, current_step: null, completed: true };
    };
    await replayFirstOnboarding({ request } as unknown as ApiClient, task('A'), record);
    expect(sent).toEqual([
        { version: 1, current_step: 'goal', completed: false, goal: 'video' },
        { version: 1, current_step: 'destination', completed: false, destination: 'youtube' },
        { version: 1, current_step: 'role', completed: false, role: 'business' },
        { version: 1, current_step: 'recap', completed: true },
    ]);
    expect(await readFirstOnboarding('A')).toMatchObject({ completed: true, role: 'business', destination: 'youtube' });
});

test('resettable intro slots isolate concurrent accounts and guest drafts', async () => {
    const video = { choice: 'video', goal: 'video', step: 1 } as const;
    const image = { choice: 'image', goal: 'image', step: 1 } as const;
    await Promise.all([storeIntro('user.A', video), storeIntro('user.B', image), storeIntro('guest', image)]);
    expect(await readIntro('user.A')).toMatchObject(video);
    expect(await readIntro('user.B')).toMatchObject(image);
    await storeIntro('user.A', null);
    expect(await readIntro('user.A')).toBeNull();
    expect(await readIntro('user.B')).toMatchObject(image);
    expect(await readIntro('guest')).toMatchObject(image);
    await storeIntro('user.B', null);
    await storeIntro('guest', null);
    expect(mockDisk.size).toBe(0);
});
