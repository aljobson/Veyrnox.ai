// PAYWALL-6PILLAR-WEB-01: the web paywall sells paid-only plans. One pure module decides which offers a
// surface may show, so a stale or trial-bearing catalog can never reach a checkout button.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPaidOnlyCatalog, resolveOffers, defaultPlanId, planForCadence, planFamily, OFFER_SURFACES,
} from '../app/veyrnox/_lib/paidOffer.mjs';

const plan = (family, interval, cents, credits) => ({ id: `${family}-${interval}ly`, billing_interval: interval, price_usd_cents: cents, credits });
const PLANS = [
  plan('lite', 'month', 1000, 1050), plan('starter', 'month', 1900, 2000), plan('plus', 'month', 5900, 6200),
  plan('lite', 'year', 9699, 1050), plan('starter', 'year', 18299, 2000), plan('plus', 'year', 56900, 6200),
];
const catalog = (extra = {}) => ({ plans: PLANS, consent_version: 'm', consent_version_yearly: 'y', trial_days: 0, ...extra });

test('only a numeric integer trial_days of exactly zero counts as paid-only', () => {
  assert.equal(isPaidOnlyCatalog(catalog()), true);
  for (const trial_days of [7, 1, -1, 0.5, null, undefined, '0', '', false, Number.NaN, Infinity]) {
    assert.equal(isPaidOnlyCatalog(catalog({ trial_days })), false, String(trial_days));
  }
  const missing = catalog(); delete missing.trial_days;
  assert.equal(isPaidOnlyCatalog(missing), false, 'a missing field is never coerced to zero');
  for (const value of [null, undefined, 'x', 3, []]) assert.equal(isPaidOnlyCatalog(value), false);
});

test('a generation catalog that offers a trial is unavailable, never shown as plans', () => {
  for (const trial_days of [7, null, '0']) {
    assert.deepEqual(resolveOffers('generation', catalog({ trial_days })), { status: 'unavailable', reason: 'trial_terms', offers: [] });
  }
  assert.deepEqual(resolveOffers('generation', null), { status: 'unavailable', reason: 'no_catalog', offers: [] });
  assert.deepEqual(resolveOffers('generation', catalog({ plans: [] })), { status: 'unavailable', reason: 'no_offers', offers: [] });
});

test('generation offers are the saleable Lite, Starter and Plus rows only', () => {
  const withRetired = catalog({ plans: [...PLANS, plan('ultra', 'month', 12900, 2011), { id: 'bad', billing_interval: 'month', price_usd_cents: 'x', credits: 5 }] });
  const result = resolveOffers('generation', withRetired);
  assert.equal(result.status, 'open');
  assert.deepEqual(result.offers.map((p) => p.id), PLANS.map((p) => p.id));
  assert.ok(Object.isFrozen(result.offers), 'the resolved list is not mutated by callers');
});

test('surfaces stay separate: packs and publish never borrow generation rows', () => {
  assert.deepEqual(OFFER_SURFACES, ['generation', 'packs', 'publish']);
  const packs = [{ id: 'web-500', credits: 500, price_usd_cents: 500 }, { id: 'broken', credits: 0, price_usd_cents: 100 }];
  assert.deepEqual(resolveOffers('packs', { packs }).offers.map((p) => p.id), ['web-500']);
  assert.equal(resolveOffers('packs', catalog()).status, 'unavailable', 'a plan catalog is not a pack list');
  const publish = { plans: [{ id: 'publish-monthly', billing_interval: 'month', price_usd_cents: 900 }, { id: 'publish-odd', billing_interval: 'fortnight', price_usd_cents: 900 }] };
  assert.deepEqual(resolveOffers('publish', publish).offers.map((p) => p.id), ['publish-monthly']);
  assert.equal(resolveOffers('publish', catalog()).status, 'unavailable', 'generation plans are never sold as Publish');
  assert.throws(() => resolveOffers('cinema', catalog()), /unknown offer surface/);
});

test('Starter is the default; without it the first eligible plan for the cadence', () => {
  assert.equal(defaultPlanId(PLANS, 'month'), 'starter-monthly');
  assert.equal(defaultPlanId(PLANS, 'year'), 'starter-yearly');
  assert.equal(defaultPlanId(PLANS.filter((p) => !p.id.startsWith('starter')), 'month'), 'lite-monthly');
  assert.equal(defaultPlanId([], 'month'), null);
  assert.equal(defaultPlanId(PLANS.filter((p) => p.billing_interval === 'month'), 'year'), null);
});

test('a cadence change keeps the tier, or clears the choice when that tier has no plan there', () => {
  assert.equal(planFamily('plus-yearly'), 'plus');
  assert.equal(planForCadence('plus-monthly', PLANS, 'year'), 'plus-yearly');
  assert.equal(planForCadence('lite-yearly', PLANS, 'month'), 'lite-monthly');
  assert.equal(planForCadence('plus-monthly', PLANS.filter((p) => p.id !== 'plus-yearly'), 'year'), null);
  assert.equal(planForCadence(null, PLANS, 'year'), null);
  assert.equal(planForCadence('', PLANS, 'year'), null);
});
