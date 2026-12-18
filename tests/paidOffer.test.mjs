// PAYWALL-6PILLAR-WEB-01: the web paywall sells paid-only plans. One pure module decides which offers a
// surface may show, so a stale or trial-bearing catalog can never reach a checkout button.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPaidOnlyCatalog, isAllowedTrialCatalog, resolveOffers, defaultPlanId, planForCadence, planFamily, OFFER_SURFACES, offerSnapshot, checkoutRequest,
} from '../app/veyrnox/_lib/paidOffer.mjs';

const plan = (family, interval, cents, credits) => ({ id: `${family}-${interval}ly`, billing_interval: interval, price_usd_cents: cents, credits });
const PLANS = [
  plan('lite', 'month', 1000, 1050), plan('starter', 'month', 1900, 2000), plan('plus', 'month', 5900, 6200),
  plan('lite', 'year', 9699, 1050), plan('starter', 'year', 18299, 2000), plan('plus', 'year', 56900, 6200),
];
const catalog = (extra = {}) => ({ plans: PLANS, consent_version: 'm', consent_version_yearly: 'y', consent_version_trial: 't', trial_days: 0, ...extra });

test('only numeric integer trial_days of 0 counts as paid-only, while 0 or 3 is allowed for generation offers', () => {
  assert.equal(isPaidOnlyCatalog(catalog()), true);
  assert.equal(isPaidOnlyCatalog(catalog({ trial_days: 3 })), false);
  assert.equal(isAllowedTrialCatalog(catalog({ trial_days: 0 })), true);
  assert.equal(isAllowedTrialCatalog(catalog({ trial_days: 3 })), true);
  for (const trial_days of [7, 1, -1, 0.5, null, undefined, '0', '3', '', false, Number.NaN, Infinity]) {
    assert.equal(isPaidOnlyCatalog(catalog({ trial_days })), false, String(trial_days));
    assert.equal(isAllowedTrialCatalog(catalog({ trial_days })), false, String(trial_days));
  }
  const missing = catalog(); delete missing.trial_days;
  assert.equal(isPaidOnlyCatalog(missing), false, 'a missing field is never coerced to zero');
  assert.equal(isAllowedTrialCatalog(missing), false, 'a missing field is never coerced to zero');
  for (const value of [null, undefined, 'x', 3, []]) {
    assert.equal(isPaidOnlyCatalog(value), false);
    assert.equal(isAllowedTrialCatalog(value), false);
  }
});

test('a generation catalog accepts 0 or 3 trial days and refuses unsupported trial values', () => {
  assert.equal(resolveOffers('generation', catalog({ trial_days: 0 })).status, 'open');
  assert.equal(resolveOffers('generation', catalog({ trial_days: 3 })).status, 'open');
  for (const trial_days of [7, 1, -1, null, '0', '3']) {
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

test('unknown tiers, mismatched cadence names, duplicates and non-positive grants or prices are never offered', () => {
  const rows = [...PLANS, plan('gold', 'month', 900, 100), { ...plan('lite', 'month', 1000, 1050), billing_interval: 'year' },
    plan('starter', 'month', 1900, 2000), plan('plus', 'year', 0, 6200), plan('lite', 'year', 9699, -5)];
  const ids = resolveOffers('generation', catalog({ plans: rows })).offers.map((p) => p.id);
  assert.ok(!ids.includes('gold-monthly'), 'unknown tier');
  assert.ok(!ids.includes('starter-monthly'), 'a duplicated tier and cadence is dropped, not guessed');
  assert.deepEqual(ids.filter((id) => id === 'lite-monthly'), ['lite-monthly'], 'a row named monthly but billed yearly is dropped');
  assert.equal(ids.filter((id) => id === 'plus-yearly' || id === 'lite-yearly').length, 2, 'the zero-price and negative-grant copies are dropped');
});

// PR-3275 Pass 2, CWE-841: consent belongs to one account and one exact set of terms.
const ACCOUNT = 'acct-1';
const quoted = (extra = {}) => catalog({ quotes: Object.fromEntries(PLANS.map((p) => [p.id, `q-${p.id}-${p.price_usd_cents}`])), ...extra });
const starter = (c) => c.plans.find((p) => p.id === 'starter-monthly');

test('the consent key names account, tier, plan, cadence, currency, price, grant, trial days (0 or 3) and terms version', () => {
  const key = JSON.parse(offerSnapshot(ACCOUNT, starter(quoted()), quoted()));
  assert.deepEqual(key, { account: ACCOUNT, family: 'starter', plan_id: 'starter-monthly', billing_interval: 'month', currency: 'usd',
    price_usd_cents: 1900, credits: 2000, trial_days: 0, consent_version: 'm' });
  const trialKey = JSON.parse(offerSnapshot(ACCOUNT, starter(quoted({ trial_days: 3 })), quoted({ trial_days: 3 })));
  assert.deepEqual(trialKey, { account: ACCOUNT, family: 'starter', plan_id: 'starter-monthly', billing_interval: 'month', currency: 'usd',
    price_usd_cents: 1900, credits: 2000, trial_days: 3, consent_version: 't' });
  assert.equal(offerSnapshot(ACCOUNT, starter(quoted({ trial_days: 3, consent_version_trial: '' })), quoted({ trial_days: 3, consent_version_trial: '' })), null, 'trial catalog requires trial consent version');
  assert.equal(offerSnapshot('', starter(quoted()), quoted()), null, 'no account, nothing to agree to');
  assert.equal(offerSnapshot(ACCOUNT, starter(quoted()), quoted({ trial_days: 7 })), null, 'an unsupported trial length is never agreed to');
  const base = offerSnapshot(ACCOUNT, starter(quoted()), quoted());
  assert.notEqual(offerSnapshot(ACCOUNT, starter(quoted({ trial_days: 3 })), quoted({ trial_days: 3 })), base, 'trial vs paid-only is a distinct consent key');
  for (const [name, next] of [['price', { price_usd_cents: 2100 }], ['grant', { credits: 1900 }]]) {
    const changed = { ...starter(quoted()), ...next };
    assert.notEqual(offerSnapshot(ACCOUNT, changed, quoted()), base, name);
  }
  assert.notEqual(offerSnapshot('acct-2', starter(quoted()), quoted()), base, 'another account');
  assert.notEqual(offerSnapshot(ACCOUNT, starter(quoted()), quoted({ consent_version: 'm2' })), base, 'new terms text');
});

test('after an offer is replaced no checkout starts until fresh consent; unchanged terms keep the retry identity', () => {
  let keys = 0;
  const newKey = () => `key-${++keys}`;
  const before = quoted();
  const agreed = offerSnapshot(ACCOUNT, starter(before), before);
  const first = checkoutRequest({ account: ACCOUNT, plan: starter(before), catalog: before, agreed, attempt: null, newKey });
  assert.ok(first, 'consent for these terms starts a checkout');
  assert.deepEqual(first.base.offer, { quote: 'q-starter-monthly-1900', billing_interval: 'month', currency: 'usd', price_usd_cents: 1900, credits: 2000, trial_days: 0 });

  // A catalog refresh with the same terms and a new quote: the same attempt, so the server sees one idempotency key.
  const refreshed = quoted({ quotes: { 'starter-monthly': 'q-new' } });
  const retry = checkoutRequest({ account: ACCOUNT, plan: starter(refreshed), catalog: refreshed, agreed, attempt: first.attempt, newKey });
  assert.equal(retry.attempt, first.attempt);
  assert.equal(retry.base.offer.quote, 'q-new');

  // The offer is replaced (a new price, a new grant, or Starter gone so another plan is preselected).
  const replaced = [
    quoted({ plans: PLANS.map((p) => (p.id === 'starter-monthly' ? { ...p, price_usd_cents: 2100 } : p)) }),
    quoted({ plans: PLANS.map((p) => (p.id === 'starter-monthly' ? { ...p, credits: 1500 } : p)) }),
  ];
  const withoutStarter = quoted({ plans: PLANS.filter((p) => p.id !== 'starter-monthly') });
  const substitute = withoutStarter.plans.find((p) => p.id === defaultPlanId(withoutStarter.plans, 'month'));
  let starts = 0;
  for (const next of replaced) if (checkoutRequest({ account: ACCOUNT, plan: starter(next), catalog: next, agreed, attempt: first.attempt, newKey })) starts += 1;
  if (checkoutRequest({ account: ACCOUNT, plan: substitute, catalog: withoutStarter, agreed, attempt: first.attempt, newKey })) starts += 1;
  if (checkoutRequest({ account: 'acct-2', plan: starter(before), catalog: before, agreed, attempt: first.attempt, newKey })) starts += 1;
  assert.equal(starts, 0, 'zero checkout starts on stale consent');

  // Fresh consent for the new terms starts again, under a new attempt.
  const next = replaced[0];
  const fresh = checkoutRequest({ account: ACCOUNT, plan: starter(next), catalog: next, agreed: offerSnapshot(ACCOUNT, starter(next), next), attempt: first.attempt, newKey });
  assert.ok(fresh);
  assert.notEqual(fresh.attempt.key, first.attempt.key);
  assert.equal(fresh.base.offer.price_usd_cents, 2100);
  assert.equal(checkoutRequest({ account: ACCOUNT, plan: starter(before), catalog: catalog(), agreed, attempt: null, newKey }), null, 'no quote, no checkout');
});
