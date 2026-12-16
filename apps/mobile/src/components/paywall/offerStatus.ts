import type { PurchaseOperation } from '../../billing/storePurchaseStore';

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
