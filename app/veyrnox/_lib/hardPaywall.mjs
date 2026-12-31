// Hard paywall decisions (ADR-0314). Pure so every state is testable; HardPaywallGate.jsx holds the fetching and UI.

// Compatibility export for older first-run code. Paid-only accounts receive no starter grant.
export const HARD_PAYWALL_STARTER_CREDITS = 0;

// The three-step flow (ADR-0316): trial, reminder, plans.
export { TRIAL_REMINDER_DAYS } from '../../../lib/subscriptions/trial.js';
export const STEP_COUNT = 3;

const LIVE_STATUSES = ['active', 'past_due'];

/** A plan counts when its subscription is live. Pending, ended and flagged rows do not. */
export const isLivePlan = (subscription) => Boolean(subscription) && LIVE_STATUSES.includes(subscription.status);

/** Credits that can still be spent: a finite number above zero. Anything else (zero, unread, failed) is not a balance to spend. */
export const hasSpendableBalance = (balance) => typeof balance === 'number' && Number.isFinite(balance) && balance > 0;

/**
 * "Let them spend" (ADR-0314 amendment 1): the gate shows when there is no live plan AND the balance is zero.
 * @param {{ enabled: boolean, signedIn: boolean, generation: object | null | undefined, publish: object | null | undefined, failed: boolean, balance: number | null | undefined }} input
 *   generation / publish / balance: undefined while loading, null when the account has none (balance: null = the read failed).
 *   failed: the AI Generation read failed (a Publish read that fails only means no Publish plan).
 *   balance: from the account's own balance read, never computed here.
 * @returns {'open' | 'checking' | 'unknown' | 'locked'}
 */
export function hardPaywallState({ enabled = true, signedIn, generation, publish, failed, balance }) {
  if (!enabled || !signedIn) return 'open';
  if (isLivePlan(generation) || isLivePlan(publish)) return 'open';
  if (hasSpendableBalance(balance)) return 'open';
  if (failed || balance === null) return 'unknown';
  if (generation === undefined || publish === undefined || balance === undefined) return 'checking';
  return 'locked';
}

// Admin tools carry their own Access and second-factor checks, and operators need them without a plan.
const EXEMPT_PREFIXES = ['/app/admin'];
export const isHardPaywallExempt = (pathname) =>
  typeof pathname === 'string' && EXEMPT_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

// Pages where a first-visit onboarding modal should not interrupt (admin tools, the pages that sell a plan themselves, legal pages).
const ONBOARDING_EXEMPT_PREFIXES = ['/app/admin', '/app/credits', '/app/publish/plan', '/legal'];
export const isOnboardingExempt = (pathname) =>
  typeof pathname === 'string' && ONBOARDING_EXEMPT_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

/** The introduction screens are shown only while the server offers a trial; with none the single plans screen stands. */
export const hasIntroSteps = (trialDays, step) => Number.isSafeInteger(trialDays) && trialDays > 0 && step < STEP_COUNT;
