import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { MilestoneKey } from './yourWins';

// Runtime flag for the post-Win App Store rating prompt. Stays OFF by default until
// EXPO_PUBLIC_APP_RATING_PROMPT_ENABLED is explicitly set to "true".
export const APP_RATING_PROMPT_ENABLED_ENV = 'EXPO_PUBLIC_APP_RATING_PROMPT_ENABLED';
export const appRatingPromptEnabled = (
    value: string | undefined = process.env.EXPO_PUBLIC_APP_RATING_PROMPT_ENABLED,
): boolean => value === 'true';

export const APP_RATING_RATED_VERSION = 1;
export const APP_RATING_RATED_SLOT = `veyrnox.appRating.rated.v${APP_RATING_RATED_VERSION}`;

export type AppRatingOutcome = 'win' | 'failed' | 'cancelled';

export interface AppRatingTriggerInput {
    readonly enabled: boolean;
    readonly platform: string;
    readonly rated: boolean;
    readonly outcome: AppRatingOutcome;
    readonly pathname: string | null | undefined;
    readonly onboardingActive?: boolean;
    readonly paywallVisible?: boolean;
}

const BLOCKED_ROUTES = new Set([
    '/onboarding',
    '/first-run',
    '/welcome',
    '/vibe',
    '/analytics-consent',
    '/notification-primer',
    '/sign-in',
    '/try-create',
    '/preview',
    '/paywall',
    '/rate',
]);

export function isRatingPromptBlockedRoute(pathname: string | null | undefined): boolean {
    if (!pathname) return false;
    return BLOCKED_ROUTES.has(pathname) || pathname.startsWith('/onboarding/') || pathname.startsWith('/paywall/');
}

// Trigger rules:
// - Runtime flag must be ON (OFF by default).
// - iOS only (native StoreReview sheet).
// - Only after a successful Win (never after failed or cancelled actions).
// - Never once the local "rated" flag is set.
// - Never during onboarding or while on / showing the paywall.
export function shouldShowAppRatingPrompt(input: AppRatingTriggerInput): boolean {
    if (!input.enabled) return false;
    if (input.platform !== 'ios') return false;
    if (input.rated) return false;
    if (input.outcome !== 'win') return false;
    if (input.onboardingActive) return false;
    if (input.paywallVisible) return false;
    if (isRatingPromptBlockedRoute(input.pathname)) return false;
    return true;
}

export function parseAppRated(raw: string | null | undefined): boolean {
    if (!raw) return false;
    try {
        const value = JSON.parse(raw) as { version?: unknown; rated?: unknown } | null;
        return Boolean(value && !Array.isArray(value) && value.version === APP_RATING_RATED_VERSION && value.rated === true);
    } catch {
        return false;
    }
}

export const serializeAppRated = (now: Date = new Date()): string =>
    JSON.stringify({ version: APP_RATING_RATED_VERSION, rated: true, at: now.toISOString() });

export async function loadAppRated(): Promise<boolean> {
    try {
        return parseAppRated(await SecureStore.getItemAsync(APP_RATING_RATED_SLOT));
    } catch {
        // Fail closed: an unreadable store never causes repeated prompts.
        return true;
    }
}

export async function markAppRated(now: Date = new Date()): Promise<void> {
    try {
        await SecureStore.setItemAsync(APP_RATING_RATED_SLOT, serializeAppRated(now));
    } catch {
        // Storage failure is non-fatal.
    }
}

// Pub/sub for completed Your Wins celebrations (`winsMilestone` after onDone).
// Kept decoupled from the win card, win copy, and celebration UI so the rating
// request is always presented as its own separate prompt afterwards.
type WinListener = (milestone: MilestoneKey) => void;
const winListeners = new Set<WinListener>();

export function notifyWinCompleted(milestone: MilestoneKey): void {
    winListeners.forEach(listener => listener(milestone));
}

export function onWinCompleted(listener: WinListener): () => void {
    winListeners.add(listener);
    return () => { winListeners.delete(listener); };
}

export interface NativeReviewDeps {
    readonly platform?: string;
    readonly isAvailableAsync: () => Promise<boolean>;
    readonly requestReview: () => Promise<void>;
    readonly markRated: () => Promise<void>;
}

// Calls Apple's native SKStoreReviewController via expo-store-review.
// Apple caps display frequency (up to 3 times per 365 days and never on TestFlight)
// and resolves without telling the app whether the sheet actually appeared or if the
// user submitted a rating. When the native call completes, we set the local "rated"
// flag so we never loop prompts, and any native error is swallowed non-blockingly.
export async function requestNativeReviewAndMarkRated(deps: NativeReviewDeps): Promise<boolean> {
    if ((deps.platform ?? Platform.OS) !== 'ios') return false;
    try {
        if (!(await deps.isAvailableAsync())) return false;
        await deps.requestReview();
        await deps.markRated();
        return true;
    } catch {
        return false;
    }
}
