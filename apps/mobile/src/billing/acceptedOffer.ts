import { Platform } from 'react-native';
import type { ApiClient } from '../lib/api';
import { creditsFor, generationPlanFor, parseGenerationCatalog, parsePackCatalog, type RcPackage } from '../lib/billing';
import { entitlementKey, offerFingerprint, paidOnlyTerms, paidPublishPackages, resolvePaidPlans, stayTermsOk, subscriptionDays } from './paidOffer';

// The one offer a person accepted on screen, carried unchanged from the card they tapped to the store handoff on every
// route (Credits, the hard wall, the contextual sheet, the dashboard paywall, the stay offer). Immediately before the
// store sheet opens the provider checks it again against the live package and a fresh server catalog, so a price,
// store option, trial or grant that changed after the card was drawn never reaches the store (CWE-367).

export type AcceptedKind = 'generation' | 'publish' | 'pack' | 'stay';
export interface AcceptedOffer {
    readonly kind: AcceptedKind;
    readonly productId: string;
    /** Credits the server said the plan grants each month, or the pack grants once; null for Publish and stay. */
    readonly grant: number | null;
    readonly fingerprint: string;
}

const STAY_DISCOUNT = 'stay15';

function fingerprintFor(product: RcPackage['product'], kind: AcceptedKind, grant: number | null): string {
    const base = offerFingerprint(product, grant);
    if (kind !== 'stay') return base;
    const discount = product.discounts?.find(item => item?.identifier === STAY_DISCOUNT) as Record<string, unknown> | undefined;
    return JSON.stringify([base, discount?.identifier ?? null, discount?.price ?? null, discount?.cycles ?? null, discount?.period ?? null]);
}

const kindOk = (productId: string, kind: AcceptedKind): boolean => kind === 'pack' ? entitlementKey(productId) === null
    : kind === 'generation' ? generationPlanFor(productId) !== null
        : kind === 'publish' ? entitlementKey(productId) === 'publish' : entitlementKey(productId) !== null;

function validTerms(product: RcPackage['product'], kind: AcceptedKind): boolean {
    if (kind === 'stay') return stayTermsOk(product, STAY_DISCOUNT);
    if (kind === 'pack') return paidOnlyTerms(product) === 'ok';
    return subscriptionDays(product) !== null;
}

/** Snapshot of exactly what the card showed. Null when the package is not something this kind of card may sell. */
export function acceptOffer(pkg: RcPackage | null | undefined, kind: AcceptedKind, grant: number | null): AcceptedOffer | null {
    const productId = pkg?.product?.identifier;
    if (!pkg || typeof productId !== 'string' || productId === '' || !kindOk(productId, kind)) return null;
    if (!validTerms(pkg.product, kind)) return null;
    const needsGrant = kind === 'generation' || kind === 'pack';
    if (needsGrant !== (grant !== null) || (grant !== null && (!Number.isSafeInteger(grant) || grant <= 0))) return null;
    return { kind, productId, grant, fingerprint: fingerprintFor(pkg.product, kind, grant) };
}

/** The live package still shows exactly the accepted offer, including verified trial terms. No network. */
export function matchesAccepted(pkg: RcPackage | null | undefined, accepted: AcceptedOffer | null | undefined): boolean {
    if (!pkg?.product || !accepted || pkg.product.identifier !== accepted.productId || !kindOk(accepted.productId, accepted.kind)) return false;
    if (!validTerms(pkg.product, accepted.kind)) return false;
    return fingerprintFor(pkg.product, accepted.kind, accepted.grant) === accepted.fingerprint;
}

/**
 * The final check before the store sheet: the live package matches the accepted offer and a fresh server catalog (never
 * a cached one) still grants exactly what was shown. A Generation plan also needs a supported server trial policy. Any failure, including a failed read, is false.
 */
export async function confirmAccepted(pkg: RcPackage, accepted: AcceptedOffer, api: Pick<ApiClient, 'request'>, os: string = Platform.OS): Promise<boolean> {
    if (!matchesAccepted(pkg, accepted)) return false;
    try {
        if (accepted.kind === 'generation') {
            const catalog = parseGenerationCatalog(await api.request<unknown>('/api/credit-subscription-plans', { cache: 'no-store' }));
            const [plan] = resolvePaidPlans([pkg], catalog).plans;
            return plan !== undefined && plan.grant === accepted.grant && plan.fingerprint === accepted.fingerprint && matchesAccepted(pkg, accepted);
        }
        if (accepted.kind === 'pack') {
            const catalog = parsePackCatalog(await api.request<unknown>(`/api/credit-packs?channel=${os === 'android' ? 'android' : 'ios'}`, { cache: 'no-store' }));
            return creditsFor(accepted.productId, catalog) === accepted.grant && matchesAccepted(pkg, accepted);
        }
        if (accepted.kind === 'publish') return paidPublishPackages([pkg]).length === 1;
        return stayTermsOk(pkg.product, STAY_DISCOUNT);
    } catch {
        return false;
    }
}
