// Free trial on the generation plans (ADR-0316). One place decides whether a trial is offered, so the plans
// endpoint, the checkout request and the three-step paywall can never disagree about it.

export const SUBSCRIPTION_TRIAL_DAYS = 7;
// Stripe sends customer.subscription.trial_will_end this long before a trial ends; the reminder email follows it.
export const TRIAL_REMINDER_DAYS = 3;
export const SUBSCRIPTION_CONSENT_VERSION_TRIAL = 'credit-sub-trial-2026-11-01';

/** Paid-only policy: new checkouts never receive a free trial, even if a stale deployment variable remains set. */
export const subscriptionTrialDays = () => 0;
