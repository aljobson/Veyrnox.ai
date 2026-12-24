import type { DisplayPackage } from './billing';
import { formatNumber, t } from './i18n';

/** What a 3-day trial gives: any trial credits the server names, then when the plan's own credits start. */
export function trialGrantLine(plan: Pick<DisplayPackage, 'trialCredits'>): string {
    const starts = t('credits.trial.grant');
    return plan.trialCredits ? `${t('credits.trial.starter', { count: formatNumber(plan.trialCredits) })} ${starts}` : starts;
}
