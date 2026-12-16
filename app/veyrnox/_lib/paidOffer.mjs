// Which paid offers a paywall surface may show (PAYWALL-6PILLAR-WEB-01). Pure, so every state is testable.
// Generation plans, one-time credit packs and Publish plans are three separate surfaces: none borrows another's rows.
import { RETIRED_PLAN_IDS, RECOMMENDED_PLAN_FAMILY } from './subscriptionPlans.js';

export const OFFER_SURFACES = Object.freeze(['generation', 'packs', 'publish']);

const INTERVALS = new Set(['week', 'month', 'year']);
const isCents = (value) => Number.isSafeInteger(value) && value > 0;
const isPlanRow = (p) => typeof p?.id === 'string' && p.id.length > 0 && INTERVALS.has(p.billing_interval) && isCents(p.price_usd_cents);

/**
 * Paid-only terms (0659): the catalog must say, as a number, that new sales carry zero trial days.
 * A positive, negative, fractional, string, null or missing value is never coerced: the offer is unavailable.
 */
export const isPaidOnlyCatalog = (catalog) =>
  Boolean(catalog) && typeof catalog === 'object' && Number.isSafeInteger(catalog.trial_days) && catalog.trial_days === 0;

const unavailable = (reason) => ({ status: 'unavailable', reason, offers: Object.freeze([]) });
const open = (offers) => (offers.length ? { status: 'open', reason: null, offers: Object.freeze(offers) } : unavailable('no_offers'));

/**
 * @param {'generation' | 'packs' | 'publish'} surface
 * @param {object | null | undefined} catalog the surface's own response body
 * @returns {{ status: 'open' | 'unavailable', reason: null | 'no_catalog' | 'trial_terms' | 'no_offers', offers: readonly object[] }}
 */
export function resolveOffers(surface, catalog) {
  if (!OFFER_SURFACES.includes(surface)) throw new Error(`unknown offer surface: ${surface}`);
  if (!catalog || typeof catalog !== 'object') return unavailable('no_catalog');
  if (surface === 'packs') {
    if (!Array.isArray(catalog.packs)) return unavailable('no_catalog');
    return open(catalog.packs.filter((p) => typeof p?.id === 'string' && isCents(p.price_usd_cents) && Number.isSafeInteger(p.credits) && p.credits > 0));
  }
  if (!Array.isArray(catalog.plans)) return unavailable('no_catalog');
  if (surface === 'publish') {
    // A generation catalog carries trial_days; a Publish catalog never does, so the two cannot be swapped.
    if ('trial_days' in catalog) return unavailable('no_catalog');
    return open(catalog.plans.filter(isPlanRow));
  }
  if (!isPaidOnlyCatalog(catalog)) return unavailable('trial_terms');
  return open(catalog.plans.filter((p) => isPlanRow(p) && !RETIRED_PLAN_IDS.has(p.id)
    && Number.isSafeInteger(p.credits) && p.credits > 0));
}

/** The tier of a plan id: "plus-yearly" is "plus". */
export const planFamily = (id) => (typeof id === 'string' && id ? id.split('-')[0] : null);

const forCadence = (plans, cadence) => (Array.isArray(plans) ? plans.filter((p) => p?.billing_interval === cadence) : []);

/** Starter is preselected; without a Starter plan for this cadence, the first eligible plan. */
export function defaultPlanId(plans, cadence) {
  const shown = forCadence(plans, cadence);
  return (shown.find((p) => planFamily(p.id) === RECOMMENDED_PLAN_FAMILY) || shown[0])?.id ?? null;
}

/** Switching Monthly/Yearly keeps the tier; when that tier has no plan there, the choice is cleared (null). */
export function planForCadence(selectedId, plans, cadence) {
  const family = planFamily(selectedId);
  if (!family) return null;
  return forCadence(plans, cadence).find((p) => planFamily(p.id) === family)?.id ?? null;
}
