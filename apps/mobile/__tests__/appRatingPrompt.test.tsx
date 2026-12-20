import { act } from 'react';
import { createRoot } from 'test-renderer';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
    APP_RATING_RATED_SLOT,
    APP_RATING_RATED_VERSION,
    appRatingPromptEnabled,
    loadAppRated,
    markAppRated,
    notifyWinCompleted,
    parseAppRated,
    requestNativeReviewAndMarkRated,
    serializeAppRated,
    shouldShowAppRatingPrompt,
} from '../src/lib/appRatingPrompt';
import { AppRatingPromptHost } from '../src/components/AppRatingPromptHost';
import { createWinsCoordinator } from '../src/lib/yourWinsCelebrations';
import type { CelebrationEvent } from '../src/lib/veyMotion';
import type { YourWins } from '../src/lib/yourWins';

const mockPush = jest.fn();
let mockPathname = '/wins';

jest.mock('expo-router', () => ({
    useRouter: () => ({ push: mockPush }),
    usePathname: () => mockPathname,
}));

jest.mock('expo-secure-store', () => ({
    getItemAsync: jest.fn(async () => null),
    setItemAsync: jest.fn(async () => undefined),
}));

const originalFlag = process.env.EXPO_PUBLIC_APP_RATING_PROMPT_ENABLED;
const originalOS = Platform.OS;

afterEach(() => {
    jest.clearAllMocks();
    jest.useRealTimers();
    mockPathname = '/wins';
    if (originalFlag === undefined) delete process.env.EXPO_PUBLIC_APP_RATING_PROMPT_ENABLED;
    else process.env.EXPO_PUBLIC_APP_RATING_PROMPT_ENABLED = originalFlag;
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
});

describe('appRatingPrompt runtime flag', () => {
    it('stays OFF by default and only enables when explicitly "true"', () => {
        delete process.env.EXPO_PUBLIC_APP_RATING_PROMPT_ENABLED;
        expect(appRatingPromptEnabled()).toBe(false);
        expect(appRatingPromptEnabled(undefined)).toBe(false);
        expect(appRatingPromptEnabled('')).toBe(false);
        expect(appRatingPromptEnabled('false')).toBe(false);
        expect(appRatingPromptEnabled('1')).toBe(false);
        expect(appRatingPromptEnabled('true')).toBe(true);
    });
});

describe('shouldShowAppRatingPrompt trigger rules', () => {
    const base = {
        enabled: true,
        platform: 'ios',
        rated: false,
        outcome: 'win' as const,
        pathname: '/wins',
        onboardingActive: false,
        paywallVisible: false,
    };

    it('triggers after a Win on iOS when enabled and not yet rated', () => {
        expect(shouldShowAppRatingPrompt(base)).toBe(true);
        expect(shouldShowAppRatingPrompt({ ...base, pathname: '/' })).toBe(true);
        expect(shouldShowAppRatingPrompt({ ...base, pathname: '/create/veo-3.1-lite-kie' })).toBe(true);
    });

    it('never triggers when runtime flag is OFF', () => {
        expect(shouldShowAppRatingPrompt({ ...base, enabled: false })).toBe(false);
    });

    it('never triggers on non-iOS platforms', () => {
        expect(shouldShowAppRatingPrompt({ ...base, platform: 'android' })).toBe(false);
        expect(shouldShowAppRatingPrompt({ ...base, platform: 'web' })).toBe(false);
    });

    it('never triggers once local rated flag is set', () => {
        expect(shouldShowAppRatingPrompt({ ...base, rated: true })).toBe(false);
    });

    it('never triggers after failed or cancelled actions', () => {
        expect(shouldShowAppRatingPrompt({ ...base, outcome: 'failed' })).toBe(false);
        expect(shouldShowAppRatingPrompt({ ...base, outcome: 'cancelled' })).toBe(false);
    });

    it('never triggers during onboarding or on the paywall', () => {
        for (const pathname of ['/onboarding', '/first-run', '/welcome', '/vibe', '/analytics-consent', '/notification-primer', '/paywall', '/rate']) {
            expect(shouldShowAppRatingPrompt({ ...base, pathname })).toBe(false);
        }
        expect(shouldShowAppRatingPrompt({ ...base, onboardingActive: true })).toBe(false);
        expect(shouldShowAppRatingPrompt({ ...base, paywallVisible: true })).toBe(false);
    });
});

describe('local rated flag and native StoreReview call', () => {
    it('round-trips the rated flag and rejects invalid records', () => {
        const raw = serializeAppRated(new Date('2026-12-20T10:00:00Z'));
        expect(parseAppRated(raw)).toBe(true);
        expect(parseAppRated(null)).toBe(false);
        expect(parseAppRated('bad-json')).toBe(false);
        expect(parseAppRated(JSON.stringify({ version: APP_RATING_RATED_VERSION + 1, rated: true }))).toBe(false);
        expect(parseAppRated(JSON.stringify({ version: APP_RATING_RATED_VERSION, rated: false }))).toBe(false);
    });

    it('persists and loads rated state via SecureStore, failing closed on read errors', async () => {
        await markAppRated(new Date('2026-12-20T10:00:00Z'));
        expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
            APP_RATING_RATED_SLOT,
            JSON.stringify({ version: APP_RATING_RATED_VERSION, rated: true, at: '2026-12-20T10:00:00.000Z' }),
        );
        (SecureStore.getItemAsync as jest.Mock).mockRejectedValueOnce(new Error('keychain locked'));
        await expect(loadAppRated()).resolves.toBe(true);
    });

    it('calls expo-store-review on iOS and marks rated on completion', async () => {
        const isAvailableAsync = jest.fn(async () => true);
        const requestReview = jest.fn(async () => undefined);
        const markRated = jest.fn(async () => undefined);

        await expect(requestNativeReviewAndMarkRated({
            platform: 'ios',
            isAvailableAsync,
            requestReview,
            markRated,
        })).resolves.toBe(true);
        expect(isAvailableAsync).toHaveBeenCalledTimes(1);
        expect(requestReview).toHaveBeenCalledTimes(1);
        expect(markRated).toHaveBeenCalledTimes(1);
    });

    it('does not call requestReview or mark rated when unavailable, non-iOS, or native call throws', async () => {
        const markRated = jest.fn(async () => undefined);
        const requestReview = jest.fn(async () => undefined);

        await expect(requestNativeReviewAndMarkRated({
            platform: 'ios',
            isAvailableAsync: async () => false,
            requestReview,
            markRated,
        })).resolves.toBe(false);
        expect(requestReview).not.toHaveBeenCalled();
        expect(markRated).not.toHaveBeenCalled();

        await expect(requestNativeReviewAndMarkRated({
            platform: 'android',
            isAvailableAsync: async () => true,
            requestReview,
            markRated,
        })).resolves.toBe(false);
        expect(requestReview).not.toHaveBeenCalled();

        await expect(requestNativeReviewAndMarkRated({
            platform: 'ios',
            isAvailableAsync: async () => true,
            requestReview: async () => { throw new Error('native error'); },
            markRated,
        })).resolves.toBe(false);
        expect(markRated).not.toHaveBeenCalled();
    });
});

describe('AppRatingPromptHost and winsMilestone wiring', () => {
    it('stays silent after a Win when the runtime flag is OFF', async () => {
        jest.useFakeTimers();
        delete process.env.EXPO_PUBLIC_APP_RATING_PROMPT_ENABLED;
        Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
        (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(null);

        const root = createRoot();
        await act(async () => root.render(<AppRatingPromptHost />));
        await act(async () => { notifyWinCompleted('creations_10'); });
        await act(async () => { jest.runAllTimers(); });

        expect(mockPush).not.toHaveBeenCalled();
        await act(async () => root.unmount());
    });

    it('opens the separate /rate prompt after a Win when enabled and not yet rated, then stops once rated', async () => {
        jest.useFakeTimers();
        process.env.EXPO_PUBLIC_APP_RATING_PROMPT_ENABLED = 'true';
        Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
        (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(null);

        const root = createRoot();
        await act(async () => root.render(<AppRatingPromptHost />));
        await act(async () => { notifyWinCompleted('creations_10'); });
        await act(async () => { jest.runAllTimers(); });
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(mockPush).toHaveBeenCalledWith('/rate');

        mockPush.mockClear();
        (SecureStore.getItemAsync as jest.Mock).mockResolvedValueOnce(serializeAppRated());
        await act(async () => { notifyWinCompleted('creations_50'); });
        await act(async () => { jest.runAllTimers(); });
        expect(mockPush).not.toHaveBeenCalled();

        await act(async () => root.unmount());
    });

    it('fires win completion only after winsMilestone is shown and dismissed (never when cancelled before showing)', async () => {
        jest.useFakeTimers();
        process.env.EXPO_PUBLIC_APP_RATING_PROMPT_ENABLED = 'true';
        Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
        (SecureStore.getItemAsync as jest.Mock).mockResolvedValue(null);

        const emitted: CelebrationEvent[] = [];
        const coordinator = createWinsCoordinator({
            owner: () => 'user-1',
            busy: () => false,
            read: async () => ['first_image'],
            write: async () => undefined,
            emit: event => { emitted.push(event); return true; },
        });
        const milestone = 'creations_10';
        const winsData: YourWins = {
            ok: true,
            week_start: '2026-12-14',
            week: { creations: { total: 10, by_type: { image: 10, video: 0, audio: 0, other: 0 } }, video_seconds: 0, credits_used: 10, posts: 0, views: null },
            all: { creations: { total: 10, by_type: { image: 10, video: 0, audio: 0, other: 0 } }, video_seconds: 0, credits_used: 10, posts: 0, views: null },
            milestones: [{ key: milestone, reached_at: '2026-12-20T10:00:00Z', progress: 10, target: 10 }],
        };

        const root = createRoot();
        await act(async () => root.render(<AppRatingPromptHost />));
        await coordinator.update('user-1', winsData);
        expect(emitted).toHaveLength(1);
        expect(emitted[0].kind).toBe('winsMilestone');

        // Cancelled before showing -> must not prompt.
        await act(async () => { emitted[0].onDone(); });
        await act(async () => { jest.runAllTimers(); });
        expect(mockPush).not.toHaveBeenCalled();

        // Shown then dismissed -> opens separate /rate prompt afterwards.
        await coordinator.update('user-1', winsData);
        expect(emitted).toHaveLength(2);
        await act(async () => {
            emitted[1].onShown?.();
            emitted[1].onDone();
        });
        await act(async () => { jest.runAllTimers(); });
        expect(mockPush).toHaveBeenCalledTimes(1);
        expect(mockPush).toHaveBeenCalledWith('/rate');

        await act(async () => root.unmount());
    });
});
