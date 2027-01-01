export function creditUnitPrice(offer) {
  if (
    !offer ||
    !Number.isFinite(offer.price_usd_cents) ||
    !Number.isFinite(offer.credits) ||
    offer.credits <= 0
  ) return null;
  return offer.price_usd_cents / offer.credits;
}

export function bestPackUnitPrice(packs) {
  if (!Array.isArray(packs)) return null;
  const prices = packs
    .map(creditUnitPrice)
    .filter((price) => price != null && price > 0);
  return prices.length ? Math.min(...prices) : null;
}

/** A saving is never overstated: always rounded down. The small step keeps an exact percentage exact. */
const wholePercent = (share) => Math.floor(share * 100 + 1e-9);

export function subscriptionSavingPercent(plan, packs) {
  const planPrice = creditUnitPrice(plan);
  const packPrice = bestPackUnitPrice(packs);
  if (planPrice == null || packPrice == null || planPrice >= packPrice) return null;
  const saving = wholePercent(1 - planPrice / packPrice);
  return saving >= 1 ? saving : null;
}

const monthlyTwin = (id) => id.replace(/-yearly$/, '-monthly');
/** What a yearly plan saves against twelve payments of its monthly twin, from the plan rows alone (no list price). */
export function yearlySaving(plan, plans) {
  if (plan?.billing_interval !== 'year' || !Array.isArray(plans)) return null;
  const monthly = plans.find((p) => p.id === monthlyTwin(plan.id) && p.billing_interval === 'month');
  if (!monthly) return null;
  const full = monthly.price_usd_cents * 12;
  const saved = full - plan.price_usd_cents;
  return saved > 0 ? { amountCents: saved, pct: wholePercent(saved / full) } : null;
}

/** The tier we point people to (owner, 2026-11-16): every tier costs about the same per credit, so the middle one is recommended. */
export const RECOMMENDED_PLAN_FAMILY = 'starter';
export const isRecommendedTier = (plan) => typeof plan?.id === 'string' && plan.id.split('-')[0] === RECOMMENDED_PLAN_FAMILY;
/** The one plan with the Recommended badge: that tier paid yearly (owner, 2027-01-01). */
export const isRecommendedPlan = (plan) => plan?.id === `${RECOMMENDED_PLAN_FAMILY}-yearly`;

/** Yearly first on every plan screen (owner, 2027-01-01); monthly, then weekly, only where no yearly plan is sold. */
export const defaultCadence = (plans) =>
  ['year', 'month', 'week'].find((value) => plans?.some((p) => p?.billing_interval === value)) ?? 'year';

/** The plan a public "Choose" link names (?plan=lite-monthly), so the visitor's pick is not replaced by the default. */
export function linkedPlanId(search) {
  const id = new URLSearchParams(search).get('plan') || '';
  return /^(lite|starter|plus)-(monthly|yearly)$/.test(id) ? id : '';
}

/**
 * The choice to keep after the plans are read. A plan that left the catalog is unchosen (null), except on the first
 * read, where it came from a link and nobody chose it here: '' opens the default. `ids` is null when the read failed.
 */
export function selectionAfterRead(selected, ids, isFirstRead) {
  if (!selected || ids?.includes(selected)) return selected;
  if (!isFirstRead) return null;
  return ids ? '' : selected;
}

// Keep retired names for owned subscriptions, but never offer them from stale catalogs.
export const RETIRED_PLAN_IDS = new Set(['ultra-monthly', 'ultra-yearly', 'ultra-weekly']);
export const saleablePlans = (plans) => plans.filter((plan) => !RETIRED_PLAN_IDS.has(plan.id));
export const ownedSubscriptionInterval = (sub, activePlan) => activePlan?.billing_interval || sub?.billing_interval
  || (sub?.plan_id?.endsWith('-yearly') ? 'year' : sub?.plan_id?.endsWith('-weekly') ? 'week' : 'month');
