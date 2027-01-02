import { ApiError } from './api';
import type { BillingStatus } from '../billing/BillingProvider';

// Welcome routing and automatic offers. Signed-in paid actions are checked independently.
// Off unless EXPO_PUBLIC_HARD_PAYWALL_ENABLED is exactly "true".
export const hardPaywallEnabled = (value: string | undefined = process.env.EXPO_PUBLIC_HARD_PAYWALL_ENABLED): boolean => value === 'true';

export type HardPaywallState = 'open' | 'checking' | 'unknown' | 'locked';

export interface HardPaywallInputs {
    readonly enabled: boolean;
    readonly paidAccess: boolean;
    readonly accessResolved: boolean;
    readonly billingStatus: BillingStatus;
    /** The account's own balance read: a number once read, undefined while loading, null when the read failed. Never computed. */
    readonly balance: number | null | undefined;
}

/** Credits that can still be spent: a finite number above zero. */
export const hasSpendableBalance = (balance: unknown): boolean => typeof balance === 'number' && Number.isFinite(balance) && balance > 0;

// "Let them spend" (ADR-0108 amendment 2 / ADR-0314 amendment 1): no paid plan AND no credits means the paywall.
export function hardPaywallState({ enabled, paidAccess, accessResolved, billingStatus, balance }: HardPaywallInputs): HardPaywallState {
    if (!enabled || paidAccess) return 'open';
    if (hasSpendableBalance(balance)) return 'open';
    if (balance === null) return 'unknown';
    if (balance === undefined) return 'checking';
    if (billingStatus === 'loading' || (billingStatus === 'ready' && !accessResolved)) return 'checking';
    return 'locked';
}

/** After a spend the next screen change is the result flow (job, library, receipt): it is not judged. The one after is. */
export const onNavigation = (spentSinceRead: boolean): { judge: boolean; spentSinceRead: boolean } =>
    spentSinceRead ? { judge: false, spentSinceRead: false } : { judge: true, spentSinceRead: false };

// Store rules: the person can always read the terms and delete their account. First-run screens (welcome, the first-run questions, then the Vibe check) come before the paywall.
const EXEMPT = ['/delete-account', '/welcome', '/first-run', '/vibe', '/analytics-consent', '/notification-primer'];
export const isHardPaywallExempt = (pathname: string | null | undefined): boolean =>
    !!pathname && (EXEMPT.includes(pathname) || pathname.startsWith('/legal/'));

// Where the Welcome cards lead. Flag off: straight to the home screen (Create, LLM Chat, Film Studio...); the old
// four-box Start screen is gone. Flag on: Welcome -> Vibe check -> paywall, so the next stop is the Vibe check (or, if
// that is not switched on in this build, straight to the gated app).
export function afterWelcomeHref(hard: boolean, vibeAvailable: boolean): '/vibe?from=welcome' | '/' {
    if (!hard) return '/';
    return vibeAvailable ? '/vibe?from=welcome' : '/';
}

// Zero-grant hard paywall: kept as an exported compatibility constant while older
// call sites and tests migrate away from starter-credit messaging.
export const HARD_PAYWALL_STARTER_CREDITS = 0;

// ADR-0316: with a free trial on the chosen store plan the paywall is three screens (trial, control, plans). The trial
// length is whatever the store product says, so no screen promises a trial the store will not give.
export const HARD_PAYWALL_STEP_COUNT = 3;

/** Days of trial to introduce: the plan in view decides (no trial there means 0); with no plan in view, the first plan that has one. */
export function introTrialDays(plans: readonly { readonly trialDays?: number | null }[], chosen: { readonly trialDays?: number | null } | null): number {
    const days = chosen ? chosen.trialDays ?? 0 : plans.find(plan => (plan.trialDays ?? 0) > 0)?.trialDays ?? 0;
    return Number.isSafeInteger(days) && days > 0 ? days : 0;
}

/** The two introduction screens show only while there is a trial and the person has not reached the plans. */
export const hasIntroSteps = (trialDays: number, step: number): boolean => trialDays > 0 && step < HARD_PAYWALL_STEP_COUNT;

// ---- Paid actions (owner, 2026-11-01): people can look around the app and the paywall can be closed, but nothing that
// costs credits runs without confirmed access or spendable credits. The check sits in the API client's beforeSend, so every create, chat, editor
// export and montage path goes through it. It is an app-side guard (ADR-0108 amendment 2, "Limits"). The one exception is a kept song order that
// is sent again: it may be paid for already, and the server charges for it once at most (ADR-0374 amendment 4).
const PAID_ACTIONS: readonly RegExp[] = [
    /^\/api\/v1\/music\/songs\/[^/?]+\/track-adds$/,
    /^\/api\/v1\/music\/songs\/[^/?]+\/target-stems\/?$/,
    /^\/api\/v1\/music\/songs\/[^/?]+\/stems\/?$/,
    /^\/api\/v1\/music\/songs\/[^/?]+\/extends\/?$/,
    /^\/api\/v1\/music\/songs\/[^/?]+\/covers\/?$/,
    /^\/api\/v1\/music\/songs\/[^/?]+\/(sections|replacements)\/?$/,
    /^\/api\/v1\/editor\/speech-analyses\/?(\?|$)/,
    /^\/api\/v1\/editor\/ai-edit\/?(\?|$)/,
    /^\/api\/v1\/generations\/?$/,
    // Music: only the confirm step spends credits; quotes and reads stay open.
    /^\/api\/v1\/music\/generations\/?$/,
    /^\/api\/v1\/music\/videos\/submit\/?$/,
    /^\/api\/v1\/chat\/threads\/[^/]+\/messages\/?$/,
    /^\/api\/v1\/editor\/server-render\/?$/,
    /^\/api\/v1\/montage(\/|$)/,
];
const PAID_QUERY_ACTIONS: readonly RegExp[] = [
    /^\/api\/v1\/music\/songs\/[^/?]+\/?\?phase=confirm(?:&|$)/,
];
export const isPaidAction = (path: string, method: string): boolean => {
    if (method.toUpperCase() !== 'POST') return false;
    if (PAID_QUERY_ACTIONS.some(pattern => pattern.test(path))) return true;
    const clean = path.split('?')[0];
    return PAID_ACTIONS.some(pattern => pattern.test(clean));
};

let locked = hardPaywallEnabled();
const attempts = new Set<() => void>();
export const setHardPaywallLocked = (value: boolean): void => { locked = value; };
export const isHardPaywallLocked = (): boolean => locked;
export const onLockedAttempt = (fn: () => void): (() => void) => { attempts.add(fn); return () => { attempts.delete(fn); }; };

// Throws the typed error the screens turn into a message; the gate listens and opens the paywall again.
export function guardPaidAction(path: string, method: string): void {
    if (!locked || !isPaidAction(path, method)) return;
    attempts.forEach(fn => fn());
    throw new ApiError(402, 'subscription_required');
}
