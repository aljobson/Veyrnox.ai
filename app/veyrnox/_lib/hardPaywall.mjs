// Hard paywall decisions (ADR-0314). Pure so every state is testable; HardPaywallGate.jsx holds the fetching and UI.

// Keep equal to the sign-up grant (ADR-0013). The paywall quotes this fixed amount, never the balance.
export const HARD_PAYWALL_STARTER_CREDITS = 50;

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
export function hardPaywallState({ enabled, signedIn, generation, publish, failed, balance }) {
  if (!enabled || !signedIn) return 'open';
  if (isLivePlan(generation) || isLivePlan(publish)) return 'open';
  if (hasSpendableBalance(balance)) return 'open';
  if (failed || balance === null) return 'unknown';
  if (generation === undefined || publish === undefined || balance === undefined) return 'checking';
  return 'locked';
}

/**
 * After a spend the next page change is the result flow (job, library, receipt): it is not judged. The one after is.
 * @param {boolean} spentSinceRead a spend (balance event) happened since the balance was last judged
 * @returns {{ judge: boolean, spentSinceRead: boolean }}
 */
export const onNavigation = (spentSinceRead) => (spentSinceRead ? { judge: false, spentSinceRead: false } : { judge: true, spentSinceRead: false });

// Admin tools carry their own Access and second-factor checks, and operators need them without a plan.
const EXEMPT_PREFIXES = ['/app/admin'];
export const isHardPaywallExempt = (pathname) =>
  typeof pathname === 'string' && EXEMPT_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

/** The introduction screens are shown only while the server offers a trial; with none the single plans screen stands. */
export const hasIntroSteps = (trialDays, step) => Number.isSafeInteger(trialDays) && trialDays > 0 && step < STEP_COUNT;
