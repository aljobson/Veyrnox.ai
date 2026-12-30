import { planRetryAt } from '../../billing/planRetry';
import { getCacheUser } from '../../lib/appCache';
import { formatLocale, t } from '../../lib/i18n';

const MINUTE_MS = 60_000;

/** What a held plan purchase says: why it is held and, while that time is still ahead, when it can be tried again. */
export function pendingPlanText(retryAt: number | null | undefined): string {
    if (!retryAt || retryAt <= Date.now()) return t('paywallOffer.pending');
    // Rounded up, so the plan can be bought at the minute shown.
    const shown = new Date(Math.ceil(retryAt / MINUTE_MS) * MINUTE_MS);
    return t('paywallOffer.pendingUntil', { time: shown.toLocaleString(formatLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) });
}

/** The same, for a screen that buys this plan directly and only learns that it is held. */
export function heldPlanText(productId: string): string {
    const owner = getCacheUser();
    return pendingPlanText(owner ? planRetryAt(owner, productId) : null);
}
