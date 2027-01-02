import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { yearlySaving } from '../app/veyrnox/_lib/subscriptionPlans.js';
import { createCreditSubscriptionCheckout, creditInvoice } from '../packages/adapters/stripeCreditSubscriptions.js';
import { subscriptionHandler, SUBSCRIPTION_CONSENT_VERSION, SUBSCRIPTION_CONSENT_VERSION_YEARLY } from '../lib/subscriptions/api.js';
import { offerFor, signedIn } from './helpers/creditOfferQuote.mjs';
import { SUBSCRIPTION_CONSENT_VERSION_TRIAL } from '../lib/subscriptions/trial.js';
import { visibleText } from './helpers/visibleText.mjs';

const ID = '0b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';
const CALLER_ID = '1b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';
const NOW = Math.floor(Date.now() / 1000);
const SECRET = 'whsec_credit_subscription_test';
const cfg = { apiKey: 'sk_test_x', signingSecret: SECRET, publicHost: 'https://veyrnox.test', idempotencyKey: 'checkout_test' };
const binding = { id: ID, plan_id: 'starter-yearly', billing_interval: 'year', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', price_usd_cents: 20520, credits: 398 };
const invoice = (days = 365) => ({ id: 'in_1', object: 'invoice', subscription: 'sub_1', customer: 'cus_1', livemode: false, status: 'paid', currency: 'usd',
  billing_reason: 'subscription_create', amount_paid: 20520, discounts: [], lines: { has_more: false, data: [{ subscription: 'sub_1', quantity: 1,
    amount: 20520, currency: 'usd', proration: false, period: { start: NOW - 60, end: NOW - 60 + days * 86400 },
    price: { unit_amount: 20520, currency: 'usd', recurring: { interval: 'year', interval_count: 1 } }, discount_amounts: [] }] } });
const request = (body, auth = CALLER_ID) => new Request('https://veyrnox.test/api/v1/subscriptions', {
  method: body === undefined ? 'GET' : 'POST', headers: { ...(auth ? signedIn(auth) : {}), 'content-type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const env = () => Object.assign(process.env, { SUBSCRIPTIONS_ENABLED: 'true', STRIPE_SECRET_KEY: cfg.apiKey,
  STRIPE_WEBHOOK_SECRET: SECRET, PUBLIC_HOST: cfg.publicHost, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test' });

test('a yearly checkout bills once a year at the yearly price and says credits come monthly', async () => {
  let fields;
  const result = await createCreditSubscriptionCheckout({ subscriptionId: ID, planId: 'starter-yearly', interval: 'year', priceUsdCents: 20520, credits: 398 }, {
    ...cfg, fetch: async (_url, req) => { fields = new URLSearchParams(req.body); return Response.json({ object: 'checkout.session', id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/y' }); },
  });
  assert.equal(result.ok, true);
  assert.equal(fields.get('line_items[0][price_data][recurring][interval]'), 'year');
  assert.equal(fields.get('line_items[0][price_data][unit_amount]'), '20520');
  assert.match(fields.get('line_items[0][price_data][product_data][name]'), /398 Credits each month, billed yearly/);
  assert.equal((await createCreditSubscriptionCheckout({ subscriptionId: ID, planId: 'starter-yearly', interval: 'decade', priceUsdCents: 20520, credits: 398 }, cfg)).ok, false);
});

test('a yearly invoice must cover about a year; a month or two years is refused', () => {
  assert.equal(creditInvoice(invoice(365), binding, false).ok, true);
  assert.equal(creditInvoice(invoice(366), binding, false).ok, true);
  assert.equal(creditInvoice(invoice(30), binding, false).ok, false);
  assert.equal(creditInvoice(invoice(400), binding, false).ok, false);
  assert.equal(creditInvoice(invoice(365), { ...binding, billing_interval: 'month' }, false).ok, false, 'a monthly plan never accepts a yearly period');
});

test('plans lists the yearly plans, and checkout needs the yearly consent version for them', async () => {
  env(); let supplied;
  const rows = [
    { id: 'starter-monthly', billing_interval: 'month', price_usd_cents: 1900, credits: 398 },
    { id: 'starter-yearly', billing_interval: 'year', price_usd_cents: 20520, credits: 398 },
    { id: 'starter-weekly', billing_interval: 'week', price_usd_cents: 499, credits: 60 },
  ];
  const plans = subscriptionHandler({ action: 'plans', authed: false, rpcCall: async () => rows });
  const listed = await (await plans(request(undefined, null))).json();
  assert.deepEqual(listed.plans.map((p) => p.id), ['starter-monthly', 'starter-yearly']);
  assert.equal(listed.consent_version, SUBSCRIPTION_CONSENT_VERSION);
  assert.equal(listed.consent_version_yearly, SUBSCRIPTION_CONSENT_VERSION_YEARLY);

  const start = subscriptionHandler({ action: 'start', rpcCall: async (fn) => fn === 'consume_account_read_request' ? { ok: true }
    : fn === 'list_credit_subscription_plans' ? rows : { ok: true, subscription_id: ID, status: 'pending', plan_id: 'starter-yearly', billing_interval: 'year', price_usd_cents: 20520, credits: 398 },
  checkout: async (input) => { supplied = input; return { ok: true, url: 'https://checkout.stripe.com/test' }; } });
  const body = { plan_id: 'starter-yearly', idempotency_key: 'checkout-key-yearly', consent: true, offer: await offerFor(rows[1], { auth: CALLER_ID }) };
  const wrong = await start(request({ ...body, consent_version: SUBSCRIPTION_CONSENT_VERSION }));
  assert.equal(wrong.status, 400, 'the monthly consent text does not cover a yearly plan');
  assert.equal((await wrong.json()).consent_version, SUBSCRIPTION_CONSENT_VERSION_YEARLY);
  assert.equal((await start(request({ ...body, consent_version: SUBSCRIPTION_CONSENT_VERSION_YEARLY }))).status, 200);
  assert.deepEqual([supplied.interval, supplied.priceUsdCents, supplied.credits], ['year', 20520, 398]);
});

// The other tests fake the database, so only this one sees a label that Postgres refuses.
test('every consent version fits the rule the database applies to it', () => {
  const sql = readFileSync(new URL('../packages/db/schema/supabase/0186_credit_subscriptions.sql', import.meta.url), 'utf8');
  const rules = [...sql.matchAll(/consent_version !?~ '(\^[^']+\$)'/g)].map((match) => new RegExp(match[1]));
  assert.equal(rules.length, 2, 'the column check and the start function each carry the rule');
  for (const [name, version] of Object.entries({ monthly: SUBSCRIPTION_CONSENT_VERSION, yearly: SUBSCRIPTION_CONSENT_VERSION_YEARLY, trial: SUBSCRIPTION_CONSENT_VERSION_TRIAL })) {
    for (const rule of rules) assert.match(version, rule, `${name} (${version.length} characters)`);
  }
});

test('the yearly saving is computed from the plan rows against twelve monthly payments', () => {
  const plans = [{ id: 'starter-monthly', billing_interval: 'month', price_usd_cents: 1900 }, { id: 'starter-yearly', billing_interval: 'year', price_usd_cents: 20520 },
    { id: 'plus-monthly', billing_interval: 'month', price_usd_cents: 5900 }, { id: 'plus-yearly', billing_interval: 'year', price_usd_cents: 60180 }];
  assert.deepEqual(yearlySaving(plans[1], plans), { amountCents: 2280, pct: 10 });
  assert.deepEqual(yearlySaving(plans[3], plans), { amountCents: 10620, pct: 15 });
  assert.equal(yearlySaving(plans[0], plans), null);
  assert.equal(yearlySaving({ id: 'x-yearly', billing_interval: 'year', price_usd_cents: 100 }, plans), null, 'no monthly twin, no claim');
});

test('the plan cards show a Monthly/Yearly choice, the yearly price, a monthly equivalent and the real saving', () => {
  const PLANS = [
    { id: 'starter-monthly', billing_interval: 'month', price_usd_cents: 1900, credits: 398 },
    { id: 'starter-yearly', billing_interval: 'year', price_usd_cents: 20520, credits: 398 },
  ];
  const f = fixture('en', '/pricing');
  const { Plans } = f.load('app/veyrnox/_components/CreditSubscriptions.js');
  const opening = f.render(React.createElement(Plans, { plans: PLANS, packs: [], publicOnly: true }));
  assert.match(opening, /type="radio"[^>]*checked=""[^>]*\/>Yearly/, 'yearly is the opening period');
  const monthly = f.render(React.createElement(Plans, { plans: PLANS, packs: [], publicOnly: true, initialCadence: 'month' }));
  assert.match(monthly, /type="radio"[^>]*checked=""[^>]*\/>Monthly</);
  assert.match(visibleText(monthly), /\$19 \/ month/);
  assert.doesNotMatch(monthly, /billed yearly/);
  const yearly = f.render(React.createElement(Plans, { plans: PLANS, packs: [], publicOnly: true, initialCadence: 'year' }));
  assert.match(visibleText(yearly), /\$205\.20 \/ year/);
  assert.match(yearly, /\$17\.10 a month, billed yearly/);
  assert.match(yearly, /Save \$22\.80 a year \(10%\)/);
  assert.match(yearly, /398 Credits a month, granted monthly/);
  assert.match(yearly, /<h3[^>]*>Starter<\/h3>/, 'the card carries the plan name, not its id');
  assert.match(yearly, /Choose Starter/);
  assert.match(yearly, /href="\/app\/credits\?plan=starter-yearly#credit-subscriptions"/, 'the link keeps the plan the visitor picked');
  assert.match(monthly, /href="\/app\/credits\?plan=starter-monthly#credit-subscriptions"/);
  assert.doesNotMatch(yearly.replace(/href="[^"]*"/g, ''), /starter-yearly/, 'a raw plan id must never reach the page as text');
  assert.doesNotMatch(yearly, /<s[ >]|<del[ >]|line-through/, 'no struck-through list price');
  const onlyMonthly = f.render(React.createElement(Plans, { plans: [PLANS[0]], packs: [], publicOnly: true }));
  assert.doesNotMatch(onlyMonthly, /Yearly/, 'no toggle when there is no yearly plan');
});

test('the hourly sweep is scheduled and the yearly plans stay inactive in this change', () => {
  const sql = readFileSync('packages/db/schema/supabase/0384_yearly_cycle_sweep_cron.sql', 'utf8');
  assert.match(sql, /'veyrnox-grant-yearly-cycles'/);
  assert.match(sql, /'12 \* \* \* \*'/);
  assert.match(sql, /grant_due_yearly_cycles\(\)/);
  assert.doesNotMatch(sql, /UPDATE public\.credit_subscription_plans/i, 'activation is a separate, deliberate step');
});

test('Vey peeks over the chosen card only: head and paws, cropped at the card edge, decoration only', () => {
  const f = fixture('en', '/app/credits');
  const { VeyCardPeek } = f.load('app/veyrnox/_components/VeyCardPeek.jsx');
  const html = f.render(React.createElement(VeyCardPeek));
  assert.match(html, /data-testid="paywall-vey"/);
  assert.match(html, /bottom-full/, 'sits on the top edge of the card it is rendered in');
  assert.match(html, /clip-path:inset\(-100% -50% 0 -50%\)/, 'only the card edge crops Vey');
  assert.match(html, /aria-hidden="true"/, 'decoration only');
  assert.match(html, /pointer-events-none/);
});

test('the plans and the credit packs show Vey on the chosen card and nowhere else', () => {
  const plans = readFileSync('app/veyrnox/_components/CreditSubscriptions.js', 'utf8');
  assert.match(plans, /selected === p\.id && <VeyCardPeek \/>/);
  assert.equal((plans.match(/<VeyCardPeek/g) || []).length, 1);
  const packs = readFileSync('app/veyrnox/_components/TopUpPacks.js', 'utf8');
  assert.match(packs, /\{on && <VeyCardPeek \/>\}/);
  assert.equal((packs.match(/<VeyCardPeek/g) || []).length, 1);
  const publish = readFileSync('app/veyrnox/app/publish/plan/PublishPlanPanel.js', 'utf8');
  assert.match(publish, /\{on && <VeyCardPeek \/>\}/);
  assert.equal((publish.match(/<VeyCardPeek/g) || []).length, 1);
  for (const src of [plans, packs]) assert.doesNotMatch(src, /notify\(|useVeyPaywallMood|VeyPaywallBuddy/);
});
