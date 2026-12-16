// PR-3275 Pass 2 (CWE-367): a checkout starts only for the exact terms the person agreed to. A changed price or
// grant, an expired or forged quote, or a replayed older row is refused before any provider call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { subscriptionHandler, SUBSCRIPTION_CONSENT_VERSION, SUBSCRIPTION_CONSENT_VERSION_YEARLY, OFFER_QUOTE_TTL_SECONDS } from '../lib/subscriptions/api.js';
import { offerFor } from './helpers/creditOfferQuote.mjs';

const ID = '0b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';
const ACCOUNT = '1b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';
const NOW = Date.parse('2026-12-16T10:05:00Z');
const STARTER = { id: 'starter-monthly', billing_interval: 'month', price_usd_cents: 1900, credits: 270 };
const env = () => Object.assign(process.env, { SUBSCRIPTIONS_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_test_x',
  STRIPE_WEBHOOK_SECRET: 'whsec_credit_subscription_test', PUBLIC_HOST: 'https://veyrnox.test', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' });

const request = (body) => new Request('https://veyrnox.test/api/v1/subscriptions/checkout', { method: 'POST',
  headers: { 'content-type': 'application/json', 'x-veyrnox-auth-id': ACCOUNT }, body: JSON.stringify(body) });

/** A start handler over a fake database; it counts rows written and Stripe pages asked for. */
function harness({ live = [STARTER], row = (plan) => ({ ...plan }), idempotent = false, at = NOW } = {}) {
  const seen = { starts: 0, pages: [], fns: [] };
  const handler = subscriptionHandler({ action: 'start', now: () => at,
    checkout: async (_input, cfg) => { seen.pages.push(cfg.idempotencyKey); return { ok: true, url: 'https://checkout.stripe.com/c/pay/q' }; },
    rpcCall: async (fn) => {
      seen.fns.push(fn);
      if (fn === 'consume_account_read_request') return { ok: true };
      if (fn === 'list_credit_subscription_plans') return live;
      if (fn === 'start_credit_subscription') {
        seen.starts += 1;
        const r = row(live.find((p) => p.id === 'starter-monthly') || STARTER);
        return { ok: true, idempotent: idempotent || seen.starts > 1, status: 'pending', subscription_id: ID, plan_id: r.id,
          billing_interval: r.billing_interval, price_usd_cents: r.price_usd_cents, credits: r.credits };
      }
      if (fn === 'read_own_credit_subscription') return { ok: true, subscription: { id: ID, status: 'pending', created_at: new Date(at).toISOString() } };
      throw new Error(`unexpected ${fn}`);
    } });
  return { handler, seen };
}
const body = async (extra = {}, quoteAt = NOW) => ({ plan_id: 'starter-monthly', idempotency_key: 'offer-quote-key-1', consent: true,
  consent_version: SUBSCRIPTION_CONSENT_VERSION, offer: await offerFor(STARTER, { now: () => quoteAt }), ...extra });

test('the plans answer signs one short-lived quote per plan, additively', async () => {
  env();
  const res = await subscriptionHandler({ action: 'plans', authed: false, now: () => NOW,
    rpcCall: async () => [STARTER, { id: 'starter-yearly', billing_interval: 'year', price_usd_cents: 18299, credits: 270 }] })(
    new Request('https://veyrnox.test/api/credit-subscription-plans'));
  const listed = await res.json();
  assert.deepEqual(listed.plans[0], STARTER, 'plan rows keep their shape for older readers');
  assert.deepEqual(Object.keys(listed.quotes), ['starter-monthly', 'starter-yearly']);
  const terms = JSON.parse(Buffer.from(listed.quotes['starter-yearly'].split('.')[0], 'base64url'));
  assert.deepEqual({ ...terms }, { v: 1, plan_id: 'starter-yearly', billing_interval: 'year', currency: 'usd', price_usd_cents: 18299,
    credits: 270, trial_days: 0, consent_version: SUBSCRIPTION_CONSENT_VERSION_YEARLY, iat: NOW / 1000, exp: NOW / 1000 + OFFER_QUOTE_TTL_SECONDS });
  assert.ok(OFFER_QUOTE_TTL_SECONDS <= 30 * 60, 'a quote lives minutes, not hours');
});

test('unchanged terms open one page; a replay with the same key never starts a second checkout', async () => {
  env();
  const { handler, seen } = harness();
  const sent = await body();
  const first = await handler(request(sent));
  assert.equal(first.status, 200);
  const again = await handler(request(sent));
  assert.equal(again.status, 200);
  assert.equal((await again.json()).idempotent, true);
  assert.equal(new Set(seen.pages).size, 1, 'the replay asks Stripe for the same page, not a new one');
});

test('a changed price or credit grant is refused with offer_changed before any row or provider call', async () => {
  env();
  for (const [name, change] of [['price', { price_usd_cents: 2100 }], ['grant', { credits: 250 }], ['interval', { billing_interval: 'year' }]]) {
    const { handler, seen } = harness({ live: [{ ...STARTER, ...change }] });
    const res = await handler(request(await body()));
    assert.equal(res.status, 409, name);
    assert.equal((await res.json()).error, 'offer_changed', name);
    assert.equal(seen.starts, 0, `${name}: no subscription row is written`);
    assert.deepEqual(seen.pages, [], `${name}: Stripe is never asked`);
  }
  const { handler, seen } = harness({ live: [] });
  assert.equal((await handler(request(await body()))).status, 409, 'a withdrawn plan is a changed offer');
  assert.equal(seen.starts, 0);
});

test('a replayed older row with other terms opens no page', async () => {
  env();
  const { handler, seen } = harness({ idempotent: true, row: (p) => ({ ...p, price_usd_cents: 1500 }) });
  const res = await handler(request(await body()));
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error, 'offer_changed');
  assert.deepEqual(seen.pages, []);
});

test('an expired quote is a changed offer; a forged or altered quote is an invalid request', async () => {
  env();
  const { handler, seen } = harness();
  const expired = await handler(request(await body({}, NOW - (OFFER_QUOTE_TTL_SECONDS * 1000) - 1)));
  assert.equal(expired.status, 409);
  assert.equal((await expired.json()).error, 'offer_changed');
  const sent = await body();
  // The client says a lower price than the quote it carries.
  const lowered = await handler(request({ ...sent, offer: { ...sent.offer, price_usd_cents: 100 } }));
  assert.equal(lowered.status, 409);
  const [payload, sig] = sent.offer.quote.split('.');
  const forgedTerms = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url')), price_usd_cents: 100 })).toString('base64url');
  for (const quote of [`${forgedTerms}.${sig}`, `${payload}.${'A'.repeat(43)}`, 'x', '', `${payload}.${sig}.x`]) {
    const res = await handler(request({ ...sent, offer: { ...sent.offer, quote } }));
    assert.equal(res.status, 400, quote.slice(0, 12));
  }
  assert.equal(seen.starts, 0);
  assert.deepEqual(seen.pages, []);
});

test('the offer object is strict: missing, extra, trial-bearing or non-dollar terms never start', async () => {
  env();
  const { handler, seen } = harness();
  const sent = await body();
  const { offer, ...noOffer } = sent;
  for (const [name, bad] of [['no offer', noOffer], ['extra key', { ...sent, offer: { ...offer, discount: 1 } }],
    ['trial', { ...sent, offer: { ...offer, trial_days: 7 } }], ['currency', { ...sent, offer: { ...offer, currency: 'eur' } }],
    ['zero grant', { ...sent, offer: { ...offer, credits: 0 } }], ['array', { ...sent, offer: [offer] }]]) {
    const res = await handler(request(bad));
    assert.equal(res.status, 400, name);
  }
  assert.equal(seen.starts, 0);
  assert.ok(!seen.fns.includes('list_credit_subscription_plans'), 'bad requests stop before the database');
});
