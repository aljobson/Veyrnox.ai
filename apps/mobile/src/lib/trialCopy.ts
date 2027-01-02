import type { DisplayPackage } from './billing';
import { formatNumber, t } from './i18n';
import { CADENCE_COPY } from './planCadence';

/** What a 3-day trial gives: any trial credits the server names, then when the plan's own credits start. */
export function trialGrantLine(plan: Pick<DisplayPackage, 'trialCredits'>): string {
    const starts = t('credits.trial.grant');
    return plan.trialCredits ? `${t('credits.trial.starter', { count: formatNumber(plan.trialCredits) })} ${starts}` : starts;
}

/** "3 days free, then £100.00 / year": said beside the button on every plan the store offers a trial on. */
export function trialThenLine(plan: Pick<DisplayPackage, 'trialDays' | 'interval' | 'priceString'> | null | undefined): string | null {
    if (!plan?.trialDays || !plan.interval) return null;
    const price = t(CADENCE_COPY[plan.interval].offerPrice, { price: plan.priceString });
    return t('paywallOffer.trialThen', { days: formatNumber(plan.trialDays), price });
}
