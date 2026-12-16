import {
    generationCatalogId, generationPlanFor, intervalFor, isRetiredGenerationProduct,
    type DisplayPackage, type GenerationCatalogPlan, type GenerationPlan, type RcPackage,
} from '../lib/billing';

// Paid-only offer rules for the Generation paywall (0659 posture). Pure, so every rejected case is unit-tested.
// A card is shown only when the store will take the full price straight away and the server says exactly how many
// credits the plan grants. Anything else (any introductory phase, odd price data, a missing or disputed grant) is
// withheld, never shown with a guess.

export type PaidTerms = 'ok' | 'no_price' | 'intro_offer' | 'malformed_intro';
export type PlanCadence = 'month' | 'year';
export type RestoreVerdict = 'restored' | 'none' | 'unverified';

export interface PaidPlan extends DisplayPackage {
    readonly interval: PlanCadence;
    readonly generationPlan: GenerationPlan;
    /** Credits granted each month, from the server catalog. */
    readonly grant: number;
}

const INTRO_UNITS = new Set(['DAY', 'WEEK', 'MONTH', 'YEAR']);
const TIER_ORDER: Record<GenerationPlan, number> = { lite: 0, starter: 1, plus: 2 };
const GENERATION_FAMILY = /^ai\.veyrnox\.generation\./;

function introShape(value: unknown): 'none' | 'intro' | 'malformed' {
    if (value === null || value === undefined) return 'none';
    if (typeof value !== 'object' || Array.isArray(value)) return 'malformed';
    const { price, periodUnit, periodNumberOfUnits } = value as Record<string, unknown>;
    const wellFormed = typeof price === 'number' && Number.isFinite(price) && typeof periodUnit === 'string' && INTRO_UNITS.has(periodUnit)
        && Number.isSafeInteger(periodNumberOfUnits) && (periodNumberOfUnits as number) > 0;
    return wellFormed ? 'intro' : 'malformed';
}

/** Whether buying this product is an immediate, positive, full-price charge. */
export function paidOnlyTerms(product: RcPackage['product']): PaidTerms {
    const { price, priceString } = product as { price?: unknown; priceString?: unknown };
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return 'no_price';
    if (typeof priceString !== 'string' || priceString.trim() === '') return 'no_price';
    const intro = introShape((product as { introPrice?: unknown }).introPrice);
    if (intro === 'intro') return 'intro_offer';
    if (intro === 'malformed') return 'malformed_intro';
    return 'ok';
}

function grantFor(catalog: readonly GenerationCatalogPlan[], id: string | null): number | null {
    if (!id) return null;
    const values = new Set(catalog.filter(row => row.id === id).map(row => row.credits));
    if (values.size !== 1) return null;
    const [credits] = values;
    return Number.isSafeInteger(credits) && credits > 0 ? credits : null;
}

/** The Generation cards that may be shown, and how many generation-family packages were held back. */
export function resolvePaidPlans(packages: readonly RcPackage[], catalog: readonly GenerationCatalogPlan[]): { plans: PaidPlan[]; withheld: number } {
    const candidates = packages.filter(pkg => typeof pkg?.product?.identifier === 'string' && GENERATION_FAMILY.test(pkg.product.identifier));
    const counts = new Map<string, number>();
    candidates.forEach(pkg => counts.set(pkg.product.identifier, (counts.get(pkg.product.identifier) ?? 0) + 1));
    const plans = candidates.flatMap((pkg): PaidPlan[] => {
        const productId = pkg.product.identifier;
        if (isRetiredGenerationProduct(productId) || counts.get(productId) !== 1) return [];
        const generationPlan = generationPlanFor(productId);
        const interval = intervalFor(productId);
        if (!generationPlan || (interval !== 'month' && interval !== 'year')) return [];
        if (paidOnlyTerms(pkg.product) !== 'ok') return [];
        const grant = grantFor(catalog, generationCatalogId(productId));
        if (grant === null) return [];
        return [{
            id: pkg.identifier, productId, title: pkg.product.title, priceString: pkg.product.priceString,
            price: pkg.product.price ?? null, currencyCode: pkg.product.currencyCode, pricePerMonthString: pkg.product.pricePerMonthString,
            credits: null, interval, generationPlan, trialDays: null, grant,
        }];
    }).sort((a, b) => TIER_ORDER[a.generationPlan] - TIER_ORDER[b.generationPlan] || (a.interval === b.interval ? 0 : a.interval === 'month' ? -1 : 1));
    return { plans, withheld: candidates.length - plans.length };
}

/** Monthly first; Starter when offered, else the first eligible plan. Selecting never charges. */
export function initialSelection(plans: readonly PaidPlan[]): { cadence: PlanCadence; chosenId: string | null } {
    const cadence: PlanCadence = plans.some(p => p.interval === 'month') || plans.length === 0 ? 'month' : 'year';
    const inCadence = plans.filter(p => p.interval === cadence);
    const chosen = inCadence.find(p => p.generationPlan === 'starter') ?? inCadence[0] ?? null;
    return { cadence, chosenId: chosen?.id ?? null };
}

/** The same tier in the new billing period, or null so the person picks again. */
export function chooseOnCadence(plans: readonly PaidPlan[], chosenId: string | null, cadence: PlanCadence): string | null {
    const tier = plans.find(p => p.id === chosenId)?.generationPlan;
    if (!tier) return null;
    return plans.find(p => p.generationPlan === tier && p.interval === cadence)?.id ?? null;
}

interface EntitlementInfo {
    readonly entitlements?: { readonly active?: Readonly<Record<string, { readonly productIdentifier?: unknown; readonly isActive?: unknown } | undefined>> } | null;
    readonly activeSubscriptions?: readonly string[] | null;
}

const baseProduct = (value: string) => value.split(':', 1)[0];
const entitlementKey = (productId: string) => GENERATION_FAMILY.test(productId) ? 'generation'
    : /^ai\.veyrnox\.publish\./.test(productId) ? 'publish' : null;

/** True only when the account's own entitlement for this product family is active and points at this product. */
export function planEntitled(info: EntitlementInfo | null | undefined, productId: string): boolean {
    const key = entitlementKey(baseProduct(productId));
    const entry = key ? info?.entitlements?.active?.[key] : undefined;
    if (!entry || entry.isActive !== true || typeof entry.productIdentifier !== 'string') return false;
    return baseProduct(entry.productIdentifier) === baseProduct(productId);
}

/** Success needs a verified Generation or Publish entitlement; "none" needs a definitive empty answer. */
export function restoreVerdict(info: EntitlementInfo | null | undefined): RestoreVerdict {
    const active = info?.entitlements?.active;
    const subscriptions = info?.activeSubscriptions;
    if (!active || typeof active !== 'object' || !Array.isArray(subscriptions)) return 'unverified';
    const verified = (['generation', 'publish'] as const).some(key => {
        const entry = active[key];
        return typeof entry?.productIdentifier === 'string' && entry.isActive === true && entitlementKey(baseProduct(entry.productIdentifier)) === key;
    });
    if (verified) return 'restored';
    return Object.keys(active).length === 0 && subscriptions.length === 0 ? 'none' : 'unverified';
}
