import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { defaultCadence, isRecommendedPlan, isRecommendedTier, linkedPlanId, saleablePlans, selectionAfterRead, ownedSubscriptionInterval } from '../app/veyrnox/_lib/subscriptionPlans.js';

const ids = ['lite', 'starter', 'plus'].flatMap((f) => [`${f}-monthly`, `${f}-yearly`]);

test('yearly Starter is the only recommended plan, and Starter stays the recommended tier on every period', () => {
  assert.deepEqual(ids.filter((id) => isRecommendedPlan({ id })), ['starter-yearly']);
  assert.deepEqual(ids.filter((id) => isRecommendedTier({ id })), ['starter-monthly', 'starter-yearly']);
  for (const bad of [null, undefined, {}, { id: 5 }, { id: 'starterpack-monthly' }, { id: 'starterpack-yearly' }]) {
    assert.equal(isRecommendedPlan(bad), false);
    assert.equal(isRecommendedTier(bad), false);
  }
});

test('plans open on yearly, then monthly, then weekly, by what is sold', () => {
  const sold = (...periods) => defaultCadence(periods.map((billing_interval) => ({ billing_interval })));
  assert.equal(sold('week', 'month', 'year'), 'year');
  assert.equal(sold('week', 'month'), 'month');
  assert.equal(sold('week'), 'week');
  for (const nothing of [[], null, undefined]) assert.equal(defaultCadence(nothing), 'year');
});

test('a linked plan that is not sold opens the default; one chosen here and then withdrawn is unchosen', () => {
  const ids = ['starter-monthly', 'starter-yearly'];
  assert.equal(selectionAfterRead('starter-monthly', ids, true), 'starter-monthly');
  assert.equal(selectionAfterRead('lite-monthly', ids, true), '');
  assert.equal(selectionAfterRead('lite-monthly', ids, false), null);
  assert.equal(selectionAfterRead('lite-monthly', null, true), 'lite-monthly', 'a failed first read keeps the link for the retry');
  for (const untouched of ['', null]) assert.equal(selectionAfterRead(untouched, ids, false), untouched);
});

test('a "Choose" link carries the plan the visitor picked, and nothing else counts as one', () => {
  assert.equal(linkedPlanId('?plan=lite-monthly'), 'lite-monthly');
  assert.equal(linkedPlanId('?x=1&plan=starter-yearly'), 'starter-yearly');
  for (const other of ['', '?plan=', '?plan=ultra-yearly', '?plan=lite-weekly', '?plan=publish-annual', '?plan=lite-monthly%20', '?plan=%3Cscript%3E']) assert.equal(linkedPlanId(other), '', other);
});

test('the plan card shows the badge from the helper and every locale has the label', () => {
  const card = readFileSync('app/veyrnox/_components/CreditSubscriptions.js', 'utf8');
  assert.match(card, /isRecommendedPlan\(p\) && \([\s\S]{0,400}t\('pricing\.subs\.recommended'\)/);
  const dir = 'lib/i18n/messages';
  const locales = readdirSync(dir).filter((f) => /^[a-z]{2}\.mjs$/.test(f));
  assert.equal(locales.length, 11);
  for (const f of locales) assert.match(readFileSync(`${dir}/${f}`, 'utf8'), /'pricing\.subs\.recommended': '[^']+'/, f);
});

test('stale catalogs hide retired plans and retain Starter recommendation', () => {
  const plans = saleablePlans([...ids, 'ultra-monthly', 'ultra-yearly', 'ultra-weekly'].map(id => ({ id })));
  assert.deepEqual(plans.map(p => p.id), ids);
  assert.deepEqual(plans.filter(isRecommendedPlan).map(p => p.id), ['starter-yearly']);
});

test('owned Ultra yearly uses its interval even without a public catalog row', () => {
  const sub = { plan_id: 'ultra-yearly', price_usd_cents: 123840, billing_interval: 'year' };
  const plans = saleablePlans(ids.map(id => ({ id })));
  const interval = ownedSubscriptionInterval(sub, plans.find(p => p.id === sub.plan_id));
  assert.equal(`${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(sub.price_usd_cents / 100)} / ${interval}`, '$1,238.40 / year');
  assert.equal(ownedSubscriptionInterval({ plan_id: 'ultra-yearly' }), 'year');
});
