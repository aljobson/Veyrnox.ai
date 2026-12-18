// Free trial on the generation plans (ADR-0316). One place decides whether a trial is offered, so the plans
// endpoint, the checkout request and the paywall can never disagree about it.

export const SUBSCRIPTION_TRIAL_DAYS = 3;
export const ALLOWED_TRIAL_DAYS = Object.freeze([0, SUBSCRIPTION_TRIAL_DAYS]);
// Stripe sends customer.subscription.trial_will_end this long before a trial ends; the reminder email follows it.
export const TRIAL_REMINDER_DAYS = 3;
export const SUBSCRIPTION_CONSENT_VERSION_TRIAL = 'credit-sub-trial-2026-11-01';

/** Strict trial-day check: only no-trial (0) or the approved 3-day intro trial is accepted. */
export const isAllowedTrialDays = (days) =>
  Number.isSafeInteger(days) && (days === 0 || days === SUBSCRIPTION_TRIAL_DAYS);

/** Returns 3 when SUBSCRIPTION_TRIAL_ENABLED is explicitly 'true'; otherwise 0 (no trial). */
export const subscriptionTrialDays = (env = process.env) =>
  (env?.SUBSCRIPTION_TRIAL_ENABLED === 'true' ? SUBSCRIPTION_TRIAL_DAYS : 0);
