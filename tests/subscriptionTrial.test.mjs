import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isAllowedTrialDays, SUBSCRIPTION_CONSENT_VERSION_TRIAL, SUBSCRIPTION_TRIAL_DAYS, subscriptionTrialDays, TRIAL_REMINDER_DAYS } from '../lib/subscriptions/trial.js';
import { createCreditSubscriptionCheckout } from '../packages/adapters/stripeCreditSubscriptions.js';
import { subscriptionHandler, SUBSCRIPTION_CONSENT_VERSION } from '../lib/subscriptions/api.js';
import { offerFor, signedIn } from './helpers/creditOfferQuote.mjs';
import { sendTrialEndingReminder, shouldRemindTrialEnd } from '../lib/subscriptions/webhook.js';
import { renderTrialEnding } from '../lib/i18n/email.mjs';
import { hasIntroSteps, STEP_COUNT } from '../app/veyrnox/_lib/hardPaywall.mjs';

const ID = '0b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';
const CALLER_ID = '1b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';
const SECRET = 'whsec_trial_test';
const cfg = { apiKey: 'sk_test_x', signingSecret: SECRET, publicHost: 'https://veyrnox.test', idempotencyKey: 'checkout_trial' };
const checkoutInput = { subscriptionId: ID, planId: 'starter-monthly', interval: 'month', priceUsdCents: 1900, credits: 398 };
const request = (body) => new Request('https://veyrnox.test/api/v1/subscriptions', {
  method: body === undefined ? 'GET' : 'POST', headers: { ...signedIn(CALLER_ID), 'content-type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
const withEnv = async (vars, run) => {
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  Object.assign(process.env, { SUBSCRIPTIONS_ENABLED: 'true', STRIPE_SECRET_KEY: cfg.apiKey, STRIPE_WEBHOOK_SECRET: SECRET,
    PUBLIC_HOST: cfg.publicHost, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test', ...vars });
  try { return await run(); } finally { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
};

test('trial policy returns 3 days only when SUBSCRIPTION_TRIAL_ENABLED is explicitly true, and 0 otherwise', () => {
  assert.equal(SUBSCRIPTION_TRIAL_DAYS, 3);
  assert.equal(subscriptionTrialDays({ SUBSCRIPTION_TRIAL_ENABLED: 'true' }), 3);
  for (const value of [undefined, '', 'false', 'TRUE', '1']) {
    assert.equal(subscriptionTrialDays({ SUBSCRIPTION_TRIAL_ENABLED: value }), 0, String(value));
  }
  assert.equal(isAllowedTrialDays(0), true);
  assert.equal(isAllowedTrialDays(3), true);
  for (const bad of [-1, 1, 7, 30, 1.5, '0', '3', null, undefined, Number.NaN]) {
    assert.equal(isAllowedTrialDays(bad), false, String(bad));
  }
});

test('the trial flag is absent (off) in production and false in staging', () => {
  const text = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const hits = text.match(/^\s*"SUBSCRIPTION_TRIAL_ENABLED":\s*"([^"]*)"/gm) || [];
  assert.equal(hits.length, 1);
  assert.match(hits[0], /"false"$/);
  assert.ok(text.indexOf('"SUBSCRIPTION_TRIAL_ENABLED"') > text.indexOf('"env"'), 'the only explicit value is in staging');
});

test('checkout sends trial_period_days only when a trial is asked for, and refuses nonsense', async () => {
  const seen = [];
  const fetch = async (_url, req) => { seen.push(new URLSearchParams(req.body)); return Response.json({ object: 'checkout.session', id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/t' }); };
  assert.equal((await createCreditSubscriptionCheckout({ ...checkoutInput, trialDays: 7 }, { ...cfg, fetch })).ok, true);
  assert.equal(seen[0].get('subscription_data[trial_period_days]'), '7');
  assert.equal((await createCreditSubscriptionCheckout({ ...checkoutInput, trialDays: 0 }, { ...cfg, fetch })).ok, true);
  assert.equal(seen[1].has('subscription_data[trial_period_days]'), false);
  assert.equal((await createCreditSubscriptionCheckout(checkoutInput, { ...cfg, fetch })).ok, true);
  assert.equal(seen[2].has('subscription_data[trial_period_days]'), false);
  for (const trialDays of [-1, 31, 1.5, '7']) assert.equal((await createCreditSubscriptionCheckout({ ...checkoutInput, trialDays }, { ...cfg, fetch })).ok, false, String(trialDays));
});

test('plans and checkout support both 3-day trial and no-trial modes and refuse mismatches or unsupported trial lengths', async () => {
  const rows = [{ id: 'starter-monthly', billing_interval: 'month', price_usd_cents: 1900, credits: 398 }];
  const rpcCall = async (fn) => fn === 'consume_account_read_request' ? { ok: true }
    : fn === 'start_credit_subscription_at_terms' ? { ok: true, status: 'pending', subscription_id: ID, plan_id: 'starter-monthly', billing_interval: 'month', price_usd_cents: 1900, credits: 398 } : rows;
  const body = (consent_version, offer) => ({ plan_id: 'starter-monthly', idempotency_key: 'trial-key-0001', consent: true, consent_version, offer });

  // No-trial mode (default): behaves as before with trial_days: 0 and paid consent version.
  await withEnv({ SUBSCRIPTION_TRIAL_ENABLED: 'false' }, async () => {
    const listed = await (await subscriptionHandler({ action: 'plans', authed: false, rpcCall })(request())).json();
    assert.equal(listed.trial_days, 0);
    let input;
    const ok = await subscriptionHandler({ action: 'start', rpcCall, checkout: async (i) => { input = i; return { ok: true, url: 'https://checkout.stripe.com/c/pay/t' }; } })(
      request(body(SUBSCRIPTION_CONSENT_VERSION, await offerFor(rows[0], { auth: CALLER_ID }))));
    assert.equal(ok.status, 200);
    assert.equal(input.trialDays, 0);
  });

  // 3-day trial mode: reports trial_days: 3, requires trial consent version, and passes trialDays: 3 to checkout.
  await withEnv({ SUBSCRIPTION_TRIAL_ENABLED: 'true' }, async () => {
    const listed = await (await subscriptionHandler({ action: 'plans', authed: false, rpcCall })(request())).json();
    assert.equal(listed.trial_days, 3);
    const trialOffer = await offerFor(rows[0], { auth: CALLER_ID });
    assert.equal(trialOffer.trial_days, 3);
    let input;
    const ok = await subscriptionHandler({ action: 'start', rpcCall, checkout: async (i) => { input = i; return { ok: true, url: 'https://checkout.stripe.com/c/pay/t' }; } })(
      request(body(SUBSCRIPTION_CONSENT_VERSION_TRIAL, trialOffer)));
    assert.equal(ok.status, 200);
    assert.equal(input.trialDays, 3);

    // Unsupported trial length (e.g. 7) is rejected before quote check or DB writes.
    const badLength = await subscriptionHandler({ action: 'start', rpcCall })(
      request(body(SUBSCRIPTION_CONSENT_VERSION_TRIAL, { ...trialOffer, trial_days: 7 })));
    assert.equal(badLength.status, 400);
  });

  // A quote issued under no-trial (0) is rejected with 409 offer_changed after trial mode turns on.
  let paidOffer;
  await withEnv({ SUBSCRIPTION_TRIAL_ENABLED: 'false' }, async () => {
    paidOffer = await offerFor(rows[0], { auth: CALLER_ID });
  });
  await withEnv({ SUBSCRIPTION_TRIAL_ENABLED: 'true' }, async () => {
    const stale = await subscriptionHandler({ action: 'start', rpcCall })(
      request(body(SUBSCRIPTION_CONSENT_VERSION, paidOffer)));
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).error, 'offer_changed');
  });
});

test('the trial-ending email names the date, the price and how to avoid the charge', () => {
  const { subject, text } = renderTrialEnding({ endsAt: '2026-11-08T10:00:00.000Z', priceUsdCents: 1900, interval: 'month' }, 'en');
  assert.match(subject, /2026-11-08/);
  assert.match(text, /\$19\.00/);
  assert.match(text, /month/);
  assert.match(text, /cancel before 2026-11-08/);
  assert.match(text, /https:\/\/veyrnox\.ai\/app\/credits/);
  assert.equal(TRIAL_REMINDER_DAYS, 3);
  const fr = renderTrialEnding({ endsAt: '2026-11-08T10:00:00.000Z', priceUsdCents: 1900, interval: 'month' }, 'fr');
  assert.match(fr.text, /2026-11-08/);
  assert.match(fr.text, /mois/);
});

test('the reminder is sent once per subscription and a failed send is retried, not dropped', async () => {
  const env = { RESEND_API_KEY: 'resend-fixture', VIOLATION_EMAIL_FROM: 'Veyrnox <support@veyrnox.ai>' };
  const binding = { price_usd_cents: 1900, billing_interval: 'month' };
  const s = { id: 'sub_1', periodEnd: '2026-11-08T10:00:00.000Z', trialing: true };
  const select = async (table) => table === 'credit_subscriptions' ? [{ user_id: CALLER_ID }] : [{ email: 'a@example.com', preferred_locale: null }];
  const sent = [];
  const ok = await sendTrialEndingReminder({}, { binding, s }, env, { select, sendEmail: async (_c, mail) => { sent.push(mail); return { ok: true }; } });
  assert.equal(ok, 'sent');
  assert.equal(sent[0].to, 'a@example.com');
  assert.equal(sent[0].idempotencyKey, 'trial-end-sub_1');
  assert.equal(await sendTrialEndingReminder({}, { binding, s }, env, { select, sendEmail: async () => ({ ok: false, error: 'http_500' }) }), 'failed');
  assert.equal(shouldRemindTrialEnd(binding, s), true);
  assert.equal(shouldRemindTrialEnd(binding, { ...s, cancelAtPeriodEnd: true }), false, 'a trial set to cancel is never charged');
  assert.equal(shouldRemindTrialEnd(binding, { ...s, trialing: false }), false);
  assert.equal(shouldRemindTrialEnd(null, s), false);
  assert.equal(await sendTrialEndingReminder({}, { binding, s }, {}, { select, sendEmail: async () => assert.fail('sender not configured') }), 'skipped');
  assert.equal(await sendTrialEndingReminder({}, { binding, s }, env, { select: async () => [], sendEmail: async () => assert.fail('no address') }), 'skipped');
});

test('the introduction screens show only while there is a trial and the plans are not yet reached', () => {
  assert.equal(STEP_COUNT, 3);
  assert.equal(hasIntroSteps(7, 1), true);
  assert.equal(hasIntroSteps(7, 2), true);
  assert.equal(hasIntroSteps(7, 3), false);
  for (const days of [0, undefined, -1, 1.5]) assert.equal(hasIntroSteps(days, 1), false, String(days));
});
