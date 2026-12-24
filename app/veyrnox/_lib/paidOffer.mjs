import { internalModelId } from '../../../lib/publicModelIds.js';
import { pricedDuration } from '../../../lib/veoLiteDuration.js';
import { isAllowedTrialDays } from '../../../lib/subscriptions/trial.js';
// Which paid offers a paywall surface may show (PAYWALL-6PILLAR-WEB-01). Pure, so every state is testable.
// Generation plans, one-time credit packs and Publish plans are three separate surfaces: none borrows another's rows.
import { RETIRED_PLAN_IDS, RECOMMENDED_PLAN_FAMILY } from './subscriptionPlans.js';

export const OFFER_SURFACES = Object.freeze(['generation', 'packs', 'publish']);

const INTERVALS = new Set(['week', 'month', 'year']);
const isCents = (value) => Number.isSafeInteger(value) && value > 0;
// Only a known tier, named for its own cadence ("plus-yearly" bills yearly), is a generation offer.
const GENERATION_FAMILIES = new Set(['lite', 'starter', 'plus']);
const CADENCE_SUFFIX = { week: 'weekly', month: 'monthly', year: 'yearly' };
const isPlanRow = (p) => typeof p?.id === 'string' && p.id.length > 0 && INTERVALS.has(p.billing_interval) && isCents(p.price_usd_cents);

/**
 * Strictly paid-only terms: the catalog must say, as a number, that new sales carry zero trial days.
 */
export const isPaidOnlyCatalog = (catalog) =>
  Boolean(catalog) && typeof catalog === 'object' && Number.isSafeInteger(catalog.trial_days) && catalog.trial_days === 0;

/**
 * Supported catalog trial terms: either no trial (0) or the approved 3-day intro trial.
 * Any other number, string, null or missing value is never coerced: the offer is unavailable.
 */
export const isAllowedTrialCatalog = (catalog) =>
  Boolean(catalog) && typeof catalog === 'object' && isAllowedTrialDays(catalog.trial_days);

const isGenerationRow = (p) => isPlanRow(p) && !RETIRED_PLAN_IDS.has(p.id) && Number.isSafeInteger(p.credits) && p.credits > 0
  && GENERATION_FAMILIES.has(p.id.split('-')[0]) && p.id === `${p.id.split('-')[0]}-${CADENCE_SUFFIX[p.billing_interval]}`;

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
  if (!isAllowedTrialCatalog(catalog)) return unavailable('trial_terms');
  const rows = catalog.plans.filter(isGenerationRow);
  // Two rows for one tier and cadence cannot both be the offer: neither is shown.
  const seen = rows.reduce((count, p) => ({ ...count, [p.id]: (count[p.id] || 0) + 1 }), {});
  return open(rows.filter((p) => seen[p.id] === 1));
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

export const OFFER_CURRENCY = 'usd';
const consentVersionOf = (plan, catalog) => (catalog?.trial_days > 0 ? catalog.consent_version_trial
  : plan.billing_interval === 'year' ? catalog.consent_version_yearly : catalog.consent_version);

/**
 * The exact terms a consent tick covers (PR-3275, CWE-841): account, tier, plan, cadence, currency, price, grant,
 * trial days (0 or 3) and the consent text version. Any change makes a new key, so an older tick never counts.
 * The short-lived server quote is not part of it: a fresh quote for the same terms keeps the same key.
 * @returns {string | null} null when there is nothing a person could agree to
 */
export function offerSnapshot(account, plan, catalog) {
  if (!account || !plan || !isAllowedTrialCatalog(catalog) || !isGenerationRow(plan)) return null;
  const consentVersion = consentVersionOf(plan, catalog);
  if (typeof consentVersion !== 'string' || !consentVersion) return null;
  return JSON.stringify({ account, family: planFamily(plan.id), plan_id: plan.id, billing_interval: plan.billing_interval,
    currency: OFFER_CURRENCY, price_usd_cents: plan.price_usd_cents, credits: plan.credits, trial_days: catalog.trial_days,
    consent_version: consentVersion });
}

/**
 * The checkout body and retry identity for a fresh consent, or null: no checkout starts unless the tick was given for
 * exactly these terms and the server quoted them. The same terms keep the same attempt (one idempotency key, so a
 * retry never opens a second checkout); other terms get a new one.
 * @returns {null | { base: object, attempt: { signature: string, key: string } }}
 */
export function checkoutRequest({ account, plan, catalog, agreed, attempt, newKey }) {
  const snapshot = offerSnapshot(account, plan, catalog);
  const quote = catalog?.quotes?.[plan?.id];
  if (!snapshot || agreed !== snapshot || typeof quote !== 'string' || !quote) return null;
  const base = { plan_id: plan.id, consent: true, consent_version: consentVersionOf(plan, catalog),
    offer: { quote, billing_interval: plan.billing_interval, currency: OFFER_CURRENCY, price_usd_cents: plan.price_usd_cents,
      credits: plan.credits, trial_days: catalog.trial_days } };
  return { base, attempt: attempt?.signature === snapshot ? attempt : { signature: snapshot, key: newKey() } };
}

const PRICING_UNIT_SECONDS = 5;
const FINISHED_VIDEO_SECONDS = 30;

// The shortest clip a video row sells: the length a person gets and what it is charged. Null when the length is unknown.
function clipExample(model) {
  const sold = model.durations?.[0] ?? PRICING_UNIT_SECONDS;
  const { durationByOption, fixedDurationLabel } = model.capabilities.presentation ?? {};
  const length = /^(\d+)\s*s?$/i.exec(String(durationByOption?.[String(sold)] ?? fixedDurationLabel ?? sold).trim());
  if (!length || !Number(length[1]) || typeof model.name !== 'string') return null;
  const units = Math.ceil(pricedDuration(internalModelId(model.id), sold) / PRICING_UNIT_SECONDS);
  return { model: model.name.replace(/\s*\(\d+\s?s\)$/i, ''), seconds: Number(length[1]), credits: model.credits * units };
}

// Use the monthly grant even on annual plans. Never substitute the offline picker.
export function offerValues(catalog, grant) {
  if (catalog?.stale || !Array.isArray(catalog?.models) || !isCents(grant)) return null;
  const prices = new Map();
  let clip = null;
  for (const model of catalog.models) {
    if (!model?.capabilities || model.gated || model.premium) continue;
    const inputs = model.capabilities.inputs ?? {};
    const media = model.capabilities.media ?? {};
    const kind = model.modality;
    if (Object.values(media).some(slot => slot?.required)) continue;
    if (kind === 'text-to-video' && (inputs.plan_id || inputs.topic || inputs.clips)) continue;
    if (kind === 'text-to-audio' && !inputs.lyrics) continue;
    if (!isCents(model.credits)) return null;
    if (kind === 'text-to-video') {
      const example = clipExample(model);
      if (example && (!clip || example.credits < clip.credits)) clip = example;
      continue;
    }
    prices.set(kind, Math.min(prices.get(kind) ?? Infinity, model.credits));
  }
  const image = prices.get('text-to-image');
  const song = prices.get('text-to-audio');
  if (!clip || !image || !song) return null;
  const count = (credits) => Math.floor(grant / credits);
  const clipsNeeded = Math.ceil(FINISHED_VIDEO_SECONDS / clip.seconds);
  return {
    images: count(image), clips: count(clip.credits), songs: count(song), clip,
    finished: { seconds: FINISHED_VIDEO_SECONDS, clips: clipsNeeded, credits: clipsNeeded * clip.credits },
  };
}

export function exampleCredits(catalog, kind) {
  if (catalog?.stale || !Array.isArray(catalog?.models)) return null;
  const ids = kind === 'image'
    ? ['nano-banana-pro-grsai']
    : ['nano-banana-pro-edit-grsai', 'kling-3.0-i2v'];
  let total = 0;
  for (const id of ids) {
    const row = catalog.models.find(model => !model?.gated && internalModelId(model?.id) === id);
    if (!isCents(row?.credits)) return null;
    total += row.credits;
  }
  return total;
}
