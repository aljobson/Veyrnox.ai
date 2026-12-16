import { Platform } from 'react-native';
import {
    generationCatalogId, generationPlanFor, intervalFor, isRetiredGenerationProduct,
    type DisplayPackage, type GenerationCatalogPlan, type GenerationPlan, type RcPackage,
} from '../lib/billing';

// Paid-only offer rules for the Generation paywall (0659 posture). Pure, so every rejected case is unit-tested.
// A card is shown only when the store will take the full price straight away and the server says exactly how many
// credits the plan grants. Anything else (any introductory phase, odd price data, a missing or disputed grant) is
// withheld, never shown with a guess.

export type PaidTerms = 'ok' | 'no_price' | 'no_currency' | 'intro_offer' | 'malformed_intro' | 'store_option';
export type PlanCadence = 'month' | 'year';
export type RestoreVerdict = 'restored' | 'none' | 'unverified';
export type EntitlementKey = 'generation' | 'publish';

export interface PaidPlan extends DisplayPackage {
    readonly interval: PlanCadence;
    readonly generationPlan: GenerationPlan;
    /** Credits granted each month, from the server catalog. */
    readonly grant: number;
    /** The exact offer shown (product, price, store option and grant), compared again at the final handoff. */
    readonly fingerprint: string;
}

const INTRO_UNITS = new Set(['DAY', 'WEEK', 'MONTH', 'YEAR']);
const TIER_ORDER: Record<GenerationPlan, number> = { lite: 0, starter: 1, plus: 2 };
const GENERATION_FAMILY = /^ai\.veyrnox\.generation\./;
const PUBLISH_FAMILY = /^ai\.veyrnox\.publish\./;
const INFINITE_RECURRING = 1;

function introShape(value: unknown): 'none' | 'intro' | 'malformed' {
    if (value === null || value === undefined) return 'none';
    if (typeof value !== 'object' || Array.isArray(value)) return 'malformed';
    const { price, periodUnit, periodNumberOfUnits } = value as Record<string, unknown>;
    const wellFormed = typeof price === 'number' && Number.isFinite(price) && typeof periodUnit === 'string' && INTRO_UNITS.has(periodUnit)
        && Number.isSafeInteger(periodNumberOfUnits) && (periodNumberOfUnits as number) > 0;
    return wellFormed ? 'intro' : 'malformed';
}

const record = (value: unknown): Record<string, unknown> | null =>
    value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

// Google Play buys the package's default option, which RevenueCat picks as the longest free trial or cheapest intro
// when one exists. Only a single, full-price, endlessly renewing base-plan phase is an immediate full charge, and that
// phase must charge exactly the product's own price for exactly its own period. On Android a subscription with no
// default option has no evidence of what the store will charge, so it is refused.
function isSubscription(product: Record<string, unknown>): boolean {
    return (typeof product.subscriptionPeriod === 'string' && product.subscriptionPeriod !== '') || product.productCategory === 'SUBSCRIPTION';
}
function storeOptionOk(product: Record<string, unknown>, os: string): boolean {
    const options = product.subscriptionOptions;
    const option = product.defaultOption;
    if (option === null || option === undefined) {
        if (os === 'android' && isSubscription(product)) return false;
        return !(Array.isArray(options) && options.length > 0);
    }
    const shape = record(option);
    if (!shape || shape.isBasePlan !== true || shape.isPrepaid === true) return false;
    if (shape.freePhase != null || shape.introPhase != null) return false;
    if (typeof shape.storeProductId === 'string' && shape.storeProductId !== product.identifier) return false;
    const phases = shape.pricingPhases;
    if (!Array.isArray(phases) || phases.length !== 1) return false;
    const phase = record(phases[0]);
    const price = record(phase?.price);
    if (!phase || !price || phase.recurrenceMode !== INFINITE_RECURRING || phase.offerPaymentMode != null) return false;
    if (typeof price.amountMicros !== 'number' || price.amountMicros <= 0 || price.currencyCode !== product.currencyCode) return false;
    if (price.amountMicros !== Math.round((product.price as number) * 1_000_000)) return false;
    const cadence = record(phase.billingPeriod)?.iso8601;
    return typeof cadence === 'string' && cadence !== '' && (typeof product.subscriptionPeriod !== 'string' || cadence === product.subscriptionPeriod);
}

/**
 * Whether buying this product is an immediate, positive, full-price charge in a named currency. The one shared
 * paid-only rule: every screen checks it before showing an offer, and the provider checks it again right before the
 * store sheet opens.
 */
export function paidOnlyTerms(product: RcPackage['product'] | null | undefined, os: string = Platform.OS): PaidTerms {
    const shape = record(product);
    if (!shape) return 'no_price';
    const { price, priceString, currencyCode } = shape;
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return 'no_price';
    if (typeof priceString !== 'string' || priceString.trim() === '') return 'no_price';
    if (typeof currencyCode !== 'string' || !/^[A-Z]{3}$/.test(currencyCode)) return 'no_currency';
    const intro = introShape(shape.introPrice);
    if (intro === 'intro') return 'intro_offer';
    if (intro === 'malformed') return 'malformed_intro';
    if (!storeOptionOk(shape, os)) return 'store_option';
    return 'ok';
}

// The store option the sheet will charge, so a changed option under the same product id is a different offer.
function optionTerms(product: RcPackage['product']): unknown {
    const option = record((product as unknown as Record<string, unknown>).defaultOption);
    if (!option) return null;
    const phase = Array.isArray(option.pricingPhases) ? record(option.pricingPhases[0]) : null;
    return [option.id ?? null, record(phase?.price)?.amountMicros ?? null, record(phase?.billingPeriod)?.iso8601 ?? null];
}

/** What the person agreed to: a different product, price, currency, price text or grant is a different offer. */
export function offerFingerprint(product: RcPackage['product'], grant: number | null): string {
    return JSON.stringify([product.identifier, product.price ?? null, product.currencyCode ?? null, product.priceString, optionTerms(product), grant]);
}
/** The same fingerprint for a shown card, so a choice can be compared with the package at the final handoff. */
export const planFingerprint = (plan: PaidPlan): string => plan.fingerprint;

/**
 * The retention ("stay") discount may be bought only on verified terms: a full-price base product, and a discount with
 * a positive price, a whole positive number of cycles and a named period.
 */
export function stayTermsOk(product: RcPackage['product'] | null | undefined, identifier = 'stay15', os: string = Platform.OS): boolean {
    if (paidOnlyTerms(product, os) !== 'ok' || !product) return false;
    const discount = record(product.discounts?.find(item => item?.identifier === identifier));
    if (!discount) return false;
    const { price, cycles, period, priceString } = discount;
    return typeof price === 'number' && Number.isFinite(price) && price > 0 && price < (product.price as number)
        && Number.isSafeInteger(cycles) && (cycles as number) > 0 && typeof period === 'string' && period !== ''
        && typeof priceString === 'string' && priceString.trim() !== '';
}

function grantFor(catalog: readonly GenerationCatalogPlan[], id: string | null, interval: PlanCadence): number | null {
    if (!id) return null;
    const rows = catalog.filter(row => row.id === id);
    // Paid-only (0659): the server must say, as the number 0, that the plan has no trial, and name the same period.
    if (rows.length === 0 || rows.some(row => row.trialDays !== 0 || row.interval !== interval)) return null;
    const values = new Set(rows.map(row => row.credits));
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
        const grant = grantFor(catalog, generationCatalogId(productId), interval);
        if (grant === null) return [];
        return [{
            id: pkg.identifier, productId, title: pkg.product.title, priceString: pkg.product.priceString,
            price: pkg.product.price ?? null, currencyCode: pkg.product.currencyCode, pricePerMonthString: pkg.product.pricePerMonthString,
            credits: null, interval, generationPlan, trialDays: null, grant, fingerprint: offerFingerprint(pkg.product, grant),
        }];
    }).sort((a, b) => TIER_ORDER[a.generationPlan] - TIER_ORDER[b.generationPlan] || (a.interval === b.interval ? 0 : a.interval === 'month' ? -1 : 1));
    return { plans, withheld: candidates.length - plans.length };
}

/** Publish plans that may be offered: a known weekly, monthly or annual Publish product sold at its full price. */
export function paidPublishPackages<T extends RcPackage>(packages: readonly T[]): T[] {
    const counts = new Map<string, number>();
    packages.forEach(pkg => { const id = pkg?.product?.identifier; if (typeof id === 'string') counts.set(id, (counts.get(id) ?? 0) + 1); });
    return packages.filter(pkg => typeof pkg?.product?.identifier === 'string' && PUBLISH_FAMILY.test(pkg.product.identifier)
        && counts.get(pkg.product.identifier) === 1 && intervalFor(pkg.product.identifier) !== null && paidOnlyTerms(pkg.product) === 'ok');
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

interface EntitlementEntry { readonly productIdentifier?: unknown; readonly productPlanIdentifier?: unknown; readonly isActive?: unknown }
interface EntitlementInfo {
    readonly entitlements?: { readonly active?: Readonly<Record<string, EntitlementEntry | undefined>> } | null;
    readonly activeSubscriptions?: readonly string[] | null;
}

export const entitlementKey = (productId: string): EntitlementKey | null => GENERATION_FAMILY.test(productId) ? 'generation'
    : PUBLISH_FAMILY.test(productId) ? 'publish' : null;

// The exact store product an entitlement names: on Google Play the base plan travels separately, so it is joined back
// ("sub:base") and compared whole. A different base plan of the same subscription is a different product.
function entitledProduct(entry: EntitlementEntry): string | null {
    if (typeof entry.productIdentifier !== 'string' || entry.productIdentifier === '') return null;
    const plan = entry.productPlanIdentifier;
    if (plan === null || plan === undefined || plan === '' || entry.productIdentifier.includes(':')) return entry.productIdentifier;
    return typeof plan === 'string' ? `${entry.productIdentifier}:${plan}` : null;
}

/** True only when the account's own entitlement for this product family is active and names exactly this product. */
export function planEntitled(info: EntitlementInfo | null | undefined, productId: string): boolean {
    const key = entitlementKey(productId);
    const entry = key ? info?.entitlements?.active?.[key] : undefined;
    if (!entry || entry.isActive !== true) return false;
    return entitledProduct(entry) === productId;
}

/**
 * Success needs a verified entitlement ("restored"), for `required` only when given; "none" needs a definitive empty
 * answer. A Publish restore that found only Generation is not a Publish success.
 */
export function restoreVerdict(info: EntitlementInfo | null | undefined, required?: EntitlementKey): RestoreVerdict {
    const active = info?.entitlements?.active;
    const subscriptions = info?.activeSubscriptions;
    if (!active || typeof active !== 'object' || !Array.isArray(subscriptions)) return 'unverified';
    const keys: readonly EntitlementKey[] = required ? [required] : ['generation', 'publish'];
    const verified = keys.some(key => {
        const entry = active[key];
        const product = entry && entry.isActive === true ? entitledProduct(entry) : null;
        return product !== null && entitlementKey(product) === key;
    });
    if (verified) return 'restored';
    if (Object.keys(active).length === 0 && subscriptions.length === 0) return 'none';
    // Something else is active (for example Generation when Publish was asked for): nothing to restore for this.
    return required && keys.every(key => active[key] === undefined) ? 'none' : 'unverified';
}
