import type { PurchaseOperation } from '../../billing/storePurchaseStore';
import { t } from '../../lib/i18n';
import { pendingPlanText } from './pendingPlanText';

export type OfferStatusKey =
    | 'paywallOffer.waitingStore' | 'paywallOffer.restoring' | 'paywallOffer.cancelled' | 'paywallOffer.pending'
    | 'paywallOffer.restorePending' | 'paywallOffer.none' | 'paywallOffer.active' | 'paywallOffer.storeUnavailable' | 'credits.error';

// What the paywall says about the purchase or restore in progress. Only an entitlement-verified result says the plan is
// active; a restore that could not be verified says it is waiting, never that nothing was found.
export function offerStatus(operation: Pick<PurchaseOperation, 'phase' | 'kind' | 'outcome'>): OfferStatusKey | null {
    const restore = operation.kind === 'restore';
    if (operation.phase === 'preparing' || operation.phase === 'store' || operation.phase === 'confirming') {
        return restore ? 'paywallOffer.restoring' : 'paywallOffer.waitingStore';
    }
    switch (operation.outcome?.kind) {
        case 'cancelled': return 'paywallOffer.cancelled';
        case 'pending': return restore ? 'paywallOffer.restorePending' : 'paywallOffer.pending';
        case 'nothingToRestore': return 'paywallOffer.none';
        case 'subscribed': case 'restored': return 'paywallOffer.active';
        case 'sales_closed': return 'paywallOffer.storeUnavailable';
        case 'error': return 'credits.error';
        default: return null;
    }
}

/** The same, as the words shown. A held plan also says when it can be tried again. */
export function offerStatusText(operation: Pick<PurchaseOperation, 'phase' | 'kind' | 'outcome'>): string | null {
    const key = offerStatus(operation);
    if (key === 'paywallOffer.pending' && operation.outcome?.kind === 'pending') return pendingPlanText(operation.outcome.retryAt);
    return key ? t(key) : null;
}
