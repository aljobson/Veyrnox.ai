// PR-3275 Pass 2 (CWE-367): a checkout starts only for the exact terms the person agreed to. A changed price or
// grant, an expired or forged quote, or a replayed older row is refused before any provider call. Pass 3: the terms
// are compared again under the plan-row lock before any row is written (0698), so a refused start leaves nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { subscriptionHandler, SUBSCRIPTION_CONSENT_VERSION, SUBSCRIPTION_CONSENT_VERSION_YEARLY, OFFER_QUOTE_TTL_SECONDS } from '../lib/subscriptions/api.js';
import { offerFor, signedIn, QUOTE_SESSION } from './helpers/creditOfferQuote.mjs';
import { b64url, hmac } from '../lib/signedToken.js';

const ID = '0b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';
const ACCOUNT = '1b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';
const NOW = Date.parse('2026-12-16T10:05:00Z');
const STARTER = { id: 'starter-monthly', billing_interval: 'month', price_usd_cents: 1900, credits: 270 };
const env = () => Object.assign(process.env, { SUBSCRIPTIONS_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_test_x',
  STRIPE_WEBHOOK_SECRET: 'whsec_credit_subscription_test', PUBLIC_HOST: 'https://veyrnox.test', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' });

const request = (body) => new Request('https://veyrnox.test/api/v1/subscriptions/checkout', { method: 'POST',
  headers: { 'content-type': 'application/json', ...signedIn(ACCOUNT) }, body: JSON.stringify(body) });

/**
 * A start handler over a fake database; it counts starts, rows written and Stripe pages asked for. `locked` is the
 * plan row the start reads under its lock (by default the listed one); `lockCompare: false` is the old 0186 start,
 * which writes whatever the plan row says.
 */
function harness({ live = [STARTER], locked, lockCompare = true, row = (plan) => ({ ...plan }), idempotent = false, at = NOW } = {}) {
  const seen = { starts: 0, rows: 0, pages: [], fns: [] };
  const handler = subscriptionHandler({ action: 'start', now: () => at,
    checkout: async (_input, cfg) => { seen.pages.push(cfg.idempotencyKey); return { ok: true, url: 'https://checkout.stripe.com/c/pay/q' }; },
    rpcCall: async (fn, args) => {
      seen.fns.push(fn);
      if (fn === 'consume_account_read_request') return { ok: true };
      if (fn === 'list_credit_subscription_plans') return live;
      if (fn === 'start_credit_subscription_at_terms') {
        seen.starts += 1;
        const plan = locked === undefined ? live.find((p) => p.id === 'starter-monthly') || STARTER : locked;
        const replay = idempotent || seen.rows > 0;
        if (!replay && !plan) return { ok: false, code: 'PLAN_NOT_FOUND' };
        if (!replay && lockCompare && (plan.billing_interval !== args.p_billing_interval
            || plan.price_usd_cents !== args.p_price_usd_cents || plan.credits !== args.p_credits)) return { ok: false, code: 'OFFER_CHANGED' };
        if (!replay) seen.rows += 1;
        const r = row(plan);
        return { ok: true, idempotent: replay, status: 'pending', subscription_id: ID, plan_id: r.id,
          billing_interval: r.billing_interval, price_usd_cents: r.price_usd_cents, credits: r.credits };
      }
      if (fn === 'read_own_credit_subscription') return { ok: true, subscription: { id: ID, status: 'pending', created_at: new Date(at).toISOString() } };
      throw new Error(`unexpected ${fn}`);
    } });
  return { handler, seen };
}
const body = async (extra = {}, quoteAt = NOW) => ({ plan_id: 'starter-monthly', idempotency_key: 'offer-quote-key-1', consent: true,
  consent_version: SUBSCRIPTION_CONSENT_VERSION, offer: await offerFor(STARTER, { now: () => quoteAt, auth: ACCOUNT }), ...extra });

test('the signed-in plans answer signs one short-lived quote per plan for this account and session; the public one none', async () => {
  env();
  const rows = [STARTER, { id: 'starter-yearly', billing_interval: 'year', price_usd_cents: 18299, credits: 270 }];
  const rpcCall = async (fn) => (fn === 'consume_account_read_request' ? { ok: true } : rows);
  const res = await subscriptionHandler({ action: 'plans', now: () => NOW, rpcCall })(
    new Request('https://veyrnox.test/api/v1/subscriptions/plans', { headers: signedIn(ACCOUNT) }));
  const listed = await res.json();
  assert.deepEqual(listed.plans[0], STARTER, 'plan rows keep their shape for older readers');
  assert.deepEqual(Object.keys(listed.quotes), ['starter-monthly', 'starter-yearly']);
  const terms = JSON.parse(Buffer.from(listed.quotes['starter-yearly'].split('.')[0], 'base64url'));
  assert.deepEqual({ ...terms }, { v: 1, plan_id: 'starter-yearly', billing_interval: 'year', currency: 'usd', price_usd_cents: 18299,
    credits: 270, trial_days: 0, consent_version: SUBSCRIPTION_CONSENT_VERSION_YEARLY, sub: ACCOUNT, sid: QUOTE_SESSION,
    iat: NOW / 1000, exp: NOW / 1000 + OFFER_QUOTE_TTL_SECONDS });
  assert.ok(OFFER_QUOTE_TTL_SECONDS <= 30 * 60, 'a quote lives minutes, not hours');
  const anonymous = await (await subscriptionHandler({ action: 'plans', authed: false, now: () => NOW, rpcCall: async () => rows })(
    new Request('https://veyrnox.test/api/credit-subscription-plans'))).json();
  assert.deepEqual(anonymous.plans, listed.plans);
  assert.equal('quotes' in anonymous, false, 'the public catalog names no person, so it quotes nothing');
  const sessionless = await (await subscriptionHandler({ action: 'plans', now: () => NOW, rpcCall })(
    new Request('https://veyrnox.test/api/v1/subscriptions/plans', { headers: signedIn(ACCOUNT, '') }))).json();
  assert.equal('quotes' in sessionless, false, 'a token without a session is quoted nothing');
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

test('a price change between the plans read and the row write is refused under the lock: no row, no page', async () => {
  env();
  for (const [name, change] of [['price', { price_usd_cents: 2100 }], ['grant', { credits: 250 }], ['interval', { billing_interval: 'year' }]]) {
    const { handler, seen } = harness({ locked: { ...STARTER, ...change } });
    const res = await handler(request(await body()));
    assert.equal(res.status, 409, name);
    assert.deepEqual(await res.json().then(({ request_id, ...rest }) => rest), { error: 'offer_changed' }, name);
    assert.equal(seen.starts, 1, `${name}: the start compared the agreed terms`);
    assert.equal(seen.rows, 0, `${name}: no unpaid row is left to hold the plans back`);
    assert.deepEqual(seen.pages, [], `${name}: Stripe is never asked`);
  }
  const { handler, seen } = harness({ locked: null });
  const withdrawn = await handler(request(await body()));
  assert.deepEqual([withdrawn.status, (await withdrawn.json()).error], [409, 'offer_changed'], 'a plan withdrawn at write time is a changed offer, not a 404');
  assert.deepEqual([seen.rows, seen.pages.length], [0, 0]);
});

test('the start sends the agreed terms to the locked comparison', async () => {
  env();
  const seen = [];
  const handler = subscriptionHandler({ action: 'start', now: () => NOW, checkout: async () => assert.fail('no page'),
    rpcCall: async (fn, args) => {
      if (fn === 'consume_account_read_request') return { ok: true };
      if (fn === 'list_credit_subscription_plans') return [STARTER];
      seen.push([fn, args]);
      return { ok: false, code: 'OFFER_CHANGED' };
    } });
  assert.equal((await handler(request(await body()))).status, 409);
  assert.deepEqual(seen, [['start_credit_subscription_at_terms', { p_auth_id: ACCOUNT, p_plan_id: 'starter-monthly',
    p_idempotency_key: 'offer-quote-key-1', p_consent_version: SUBSCRIPTION_CONSENT_VERSION, p_limit_per_window: 5,
    p_window_seconds: 600, p_billing_interval: 'month', p_price_usd_cents: 1900, p_credits: 270 }]]);
});

test('a row written at other terms by this call is named back as unpaid; a replayed older row is not', async () => {
  env();
  const drift = (p) => ({ ...p, price_usd_cents: 2100 });
  const fresh = harness({ lockCompare: false, row: drift });
  const res = await fresh.handler(request(await body()));
  assert.equal(res.status, 409);
  const answer = await res.json();
  assert.deepEqual([answer.error, answer.unpaid_subscription_id], ['offer_changed', ID]);
  assert.deepEqual(fresh.seen.pages, []);
  const replay = harness({ idempotent: true, row: drift });
  const old = await (await replay.handler(request(await body()))).json();
  assert.deepEqual([old.error, 'unpaid_subscription_id' in old], ['offer_changed', false], 'an existing attempt is never declared unpaid');
});

test('a genuine quote with an earlier consent version asks for consent again; any other version stays invalid', async () => {
  env();
  const earlier = 'credit-subscription-2026-01-01';
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ v: 1, plan_id: 'starter-monthly', billing_interval: 'month',
    currency: 'usd', price_usd_cents: 1900, credits: 270, trial_days: 0, consent_version: earlier, sub: ACCOUNT, sid: QUOTE_SESSION,
    iat: NOW / 1000, exp: NOW / 1000 + 60 })));
  const quote = `${payload}.${b64url(await hmac(new TextEncoder().encode('credit_subscription_quote.v1.' + payload), process.env.STRIPE_WEBHOOK_SECRET))}`;
  const { handler, seen } = harness();
  const sent = await body();
  const prior = await handler(request({ ...sent, consent_version: earlier, offer: { ...sent.offer, quote } }));
  assert.deepEqual([prior.status, (await prior.json()).error], [409, 'offer_changed']);
  const unquoted = await handler(request({ ...sent, consent_version: 'credit-subscription-2025-01-01', offer: { ...sent.offer, quote } }));
  assert.deepEqual([unquoted.status, (await unquoted.json()).error], [400, 'invalid_checkout_request']);
  assert.deepEqual([seen.starts, seen.pages.length], [0, 0]);
});

test('the public plan list names store trial credits, and reads anything it cannot trust as none', async () => {
  const listed = async (credits) => (await subscriptionHandler({ action: 'plans', authed: false, now: () => NOW,
    rpcCall: async (name) => { if (name !== 'store_trial_credits') return [STARTER]; if (credits instanceof Error) throw credits; return credits; },
  })(new Request('https://veyrnox.ai/api/credit-subscription-plans'))).json();
  assert.equal((await listed(50)).store_trial_credits, 50);
  for (const bad of [new Error('function missing'), '50', -1, 101, null]) assert.equal((await listed(bad)).store_trial_credits, 0);
});

test('weekly app plans travel beside the website list, only on the public read, and a failed read hides them', async () => {
  env();
  const WEEKLY = { id: 'starter-weekly', billing_interval: 'week', price_usd_cents: 699, credits: 460 };
  const listed = async (weekly, authed = false) => (await subscriptionHandler({ action: 'plans', authed, now: () => NOW,
    rpcCall: async (name) => {
      if (name === 'consume_account_read_request') return { ok: true };
      if (name === 'store_trial_credits') return 0;
      if (name !== 'list_store_weekly_plans') return [STARTER];
      if (weekly instanceof Error) throw weekly;
      return weekly;
    } })(new Request('https://veyrnox.test/api/credit-subscription-plans', authed ? { headers: signedIn(ACCOUNT) } : {}))).json();
  const open = await listed([{ ...WEEKLY, active: true }]);
  assert.deepEqual(open.plans, [STARTER], 'the website list is unchanged');
  assert.deepEqual(open.store_plans, [WEEKLY], 'only the public plan fields are sent');
  assert.equal('store_plans' in await listed([WEEKLY], true), false, 'the website plans page never receives weekly');
  for (const bad of [new Error('function missing'), null, [], [{ ...WEEKLY, credits: 0 }], [{ ...WEEKLY, billing_interval: 'month' }], [{ ...WEEKLY, id: 'starter-monthly' }]]) {
    const body = await listed(bad);
    assert.deepEqual(body.plans, [STARTER]);
    assert.equal('store_plans' in body, false);
  }
});
