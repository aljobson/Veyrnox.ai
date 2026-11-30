import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as SecureStore from 'expo-secure-store';
import { PreAuthOneQuestion } from '../src/components/PreAuthOneQuestion';
import type { ApiClient, ClientTask } from '../src/lib/api';
import { ONE_QUESTION_GOALS, goalOnlyOnboarding, needsOneQuestion } from '../src/lib/firstProfile';
import { loadFirstAnswers, loadFirstOnboarding, readAccountDestinationAspect, readFirstOnboarding, replayFirstOnboarding, writeFirstOnboarding, writeFirstProfile } from '../src/lib/firstProfileStore';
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
    expect(web).toContain("ONE_QUESTION_GOALS = ['image', 'video', 'audio']");
    expect([...ONE_QUESTION_GOALS]).toEqual(['image', 'video', 'audio']);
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

    test.each([['image', 'preview'], ['video', 'preview']] as const)('%s opens the signed-out Create for that kind', async (goal, resume) => {
        await mount();
        await press(t(goal === 'image' ? 'create.firstGoal.image' : 'create.firstGoal.video'));
        expect(mockReplace).toHaveBeenCalledWith({ pathname: '/try-create', params: { kind: goal } });
        expect(stored()).toMatchObject({ goal, role: null, destination: null, completed: true, pending: true, resume });
    });

    test('audio goes to sign-in, because Music needs an account', async () => {
        await mount();
        await press(t('create.firstGoal.audio'));
        expect(mockReplace).toHaveBeenCalledWith('/sign-in');
        expect(stored()).toMatchObject({ goal: 'audio', resume: 'sign-in', pending: true });
    });

    test('Skip opens the signed-out home', async () => {
        await mount();
        await press(t('create.firstGoal.skip'));
        expect(mockReplace).toHaveBeenCalledWith('/preview');
        expect(stored()).toMatchObject({ goal: 'skipped', resume: 'preview' });
    });

    test('"I already have an account" claims no answer', async () => {
        await mount();
        await press(t('onboarding.existing'));
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/sign-in', params: { from: 'existing' } });
        expect(stored()).toMatchObject({ goal: null, pending: false });
        expect(SecureStore.setItemAsync).toHaveBeenCalled();
    });
});
