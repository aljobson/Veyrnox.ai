import type { DisplayPackage, Interval } from './billing';

export const CADENCES = ['week', 'month', 'year'] as const satisfies readonly Interval[];

/** The wording each billing period uses, so no screen has to branch on the period itself. */
export const CADENCE_COPY = {
    week: { label: 'unlock.plan.week', price: 'creditsPage.perWeek', offerPrice: 'creditsPage.perWeek', cta: 'paywallOffer.ctaWeekly', period: 'credits.paywall.week', allowance: 'credits.plan.allowanceWeekly', expiry: 'creditsPage.weeklyExpiry' },
    month: { label: 'creditsPage.monthly', price: 'creditsPage.perMonth', offerPrice: 'paywallOffer.perMonth', cta: 'paywallOffer.ctaMonthly', period: 'credits.paywall.month', allowance: 'credits.plan.allowance', expiry: 'creditsPage.monthlyExpiry' },
    year: { label: 'creditsPage.yearly', price: 'creditsPage.perYear', offerPrice: 'paywallOffer.perYear', cta: 'paywallOffer.ctaYearly', period: 'credits.paywall.year', allowance: 'credits.plan.allowance', expiry: 'creditsPage.yearlyExpiry' },
} as const satisfies Record<Interval, Record<string, string>>;

type Offered = readonly Pick<DisplayPackage, 'interval'>[];
export const offeredCadences = (plans: Offered): Interval[] => CADENCES.filter(value => plans.some(p => p.interval === value));

/** Monthly first; weekly opens only when it is all there is. */
export const defaultCadence = (plans: Offered): Interval =>
    (['month', 'year', 'week'] as const).find(value => plans.some(p => p.interval === value)) ?? 'month';
