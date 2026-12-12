// The 14-day refund from request to money, against a fake Stripe and a fake database that keep state between requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { subscriptionHandler } from '../lib/subscriptions/api.js';
import { checkCoolingOffRefund } from '../lib/subscriptions/refund.js';
import { ALERT_SOURCE, raiseSubscriptionAlert, retrySubscriptionAlerts, subscriptionAlert } from '../lib/subscriptions/alerts.js';

const ID = '0b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f';
const AUTH = randomUUID(), OTHER = randomUUID();
const quiet = async (run) => { const log = console.error; console.error = () => {}; try { return await run(); } finally { console.error = log; } };

function world({ billingReason = 'subscription_cycle', charge = {}, invoice = {}, refunds = [], refundStatus = 'succeeded', fail = () => false,
  take = null, read = null, mark = null, credits = 270, alert } = {}) {
  Object.assign(process.env, { SUBSCRIPTIONS_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x',
    PUBLIC_HOST: 'https://veyrnox.test', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test' });
  const s = { credits, row: 'active', stripe: 'active', refunds: [...refunds], log: [], alerts: [], posts: 0 };
  const row = { id: ID, plan_id: 'starter-monthly', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1' };
  const ids = { stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', invoice_id: 'in_1' };
  const rpcCall = async (fn, args) => {
    s.log.push(fn);
    if (fn === 'consume_account_read_request') return { ok: true };
    if (args.p_auth_id !== AUTH) return { ok: false, code: 'SUBSCRIPTION_NOT_FOUND' };
    if (fn === 'read_own_credit_subscription_by_id') return args.p_id === ID ? { ok: true, subscription: { ...row, status: s.row } } : { ok: false, code: 'SUBSCRIPTION_NOT_FOUND' };
    if (fn === 'read_credit_subscription_cooling_off' && read) return read(s);
    if (fn === 'read_credit_subscription_cooling_off') return s.row === 'active' && s.credits !== 270 ? { ok: false, code: 'CREDITS_SPENT' }
      : { ok: true, ...ids, state: s.row === 'ended' ? 'already_taken' : 'eligible' };
    if (fn === 'take_credit_subscription_cooling_off') {
      if (take) return take(s, args);
      if (args.p_expected_invoice_id !== 'in_1') return { ok: false, code: 'INVOICE_CHANGED' };
      const idempotent = s.row === 'ended';
      s.row = 'ended'; s.credits = 0;
      return { ok: true, idempotent, ...ids };
    }
    if (fn === 'mark_credit_subscription_cancelled' && mark) return mark(s);
    if (fn === 'mark_credit_subscription_cancelled') { s.renewal = 'stopped'; return { ok: true, current_period_end: '2027-01-01T00:00:00Z' }; }
    throw Error(`unexpected function ${fn}`);
  };
  const fetcher = async (url, init = {}) => {
    const path = new URL(url).pathname.replace('/v1/', ''), method = init.method || 'GET', call = `${method} ${path}`;
    s.log.push(call);
    if (fail(call, s)) return Response.json({}, { status: 500 });
    if (path === 'subscriptions/sub_1') {
      if (method === 'DELETE') { if (s.stripe === 'canceled') return Response.json({}, { status: 404 }); s.stripe = 'canceled'; }
      if (method === 'POST') { assert.equal(new URLSearchParams(init.body).get('cancel_at_period_end'), 'true'); s.atPeriodEnd = true; }
      return Response.json({ object: 'subscription', id: 'sub_1', customer: 'cus_1', livemode: false, status: s.stripe });
    }
    if (path === 'invoices/in_1') return Response.json({ object: 'invoice', id: 'in_1', customer: 'cus_1', livemode: false, subscription: 'sub_1',
      status: 'paid', currency: 'usd', billing_reason: billingReason, payment_intent: 'pi_1', amount_paid: 2090, ...invoice });
    if (path === 'payment_intents/pi_1') return Response.json({ object: 'payment_intent', id: 'pi_1', customer: 'cus_1', currency: 'usd', livemode: false,
      status: 'succeeded', amount_received: 2090, latest_charge: { object: 'charge', id: 'ch_1', customer: 'cus_1', currency: 'usd', livemode: false,
        payment_intent: 'pi_1', paid: true, captured: true, disputed: false, amount: 2090,
        amount_refunded: s.refunds.reduce((n, r) => n + r.amount, 0), ...(typeof charge === 'function' ? charge(s) : charge) } });
    if (path === 'refunds' && method === 'GET') return Response.json({ object: 'list', has_more: false, data: s.refunds });
    if (path === 'refunds') {
      const key = init.headers['Idempotency-Key'], known = s.refunds.find((r) => r.key === key);
      if (known) return Response.json(known);
      const f = new URLSearchParams(init.body);
      const made = { object: 'refund', id: `re_${++s.posts}`, key, amount: Number(f.get('amount')), currency: 'usd', payment_intent: 'pi_1', charge: 'ch_1', status: refundStatus,
        metadata: { credit_subscription_id: f.get('metadata[credit_subscription_id]'), invoice_id: f.get('metadata[invoice_id]') } };
      s.refunds.push(made);
      return Response.json(made);
    }
    throw Error(`unexpected request ${call}`);
  };
  const handler = subscriptionHandler({ action: 'cancel', rpcCall, fetcher, alert: alert || (async (_cfg, a) => { s.alerts.push(a); return true; }) });
  s.ask = async (body = {}, auth = AUTH) => {
    const r = await handler(new Request('https://veyrnox.test/api/v1/subscriptions/cancel', { method: 'POST',
      headers: { 'x-veyrnox-auth-id': auth, 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'cooling_off', subscription_id: ID, ...body }) }));
    return { status: r.status, ...(await r.json()) };
  };
  return s;
}
const untouched = (s) => {
  assert.deepEqual([s.credits, s.row, s.stripe, s.posts], [270, 'active', 'active', 0]);
  assert.ok(!s.log.some((c) => c.startsWith('take_') || c.startsWith('DELETE') || c.startsWith('POST')), s.log.join());
};

test('a first payment made after a free trial is refunded once in full and billing is stopped', async () => {
  for (const billingReason of ['subscription_cycle', 'subscription_create']) {
    const s = world({ billingReason }), r = await s.ask();
    assert.deepEqual([r.status, r.refunded, r.refund_usd_cents], [200, true, 2090]);
    assert.deepEqual([s.credits, s.row, s.stripe, s.posts], [0, 'ended', 'canceled', 1]);
    const again = await s.ask();
    assert.deepEqual([again.status, again.refunded, s.posts], [200, true, 1]);
  }
});

test('when the payment cannot be given back nothing is taken or refunded, and the plan never charges again', async () => {
  const cases = [{ charge: { disputed: true } }, { charge: { amount_refunded: 500 } }, { charge: { captured: false } }, { charge: { customer: 'cus_other' } },
    { refunds: [{ object: 'refund', id: 're_old', amount: 500, metadata: {} }] },
    { invoice: { status: 'open' } }, { invoice: { currency: 'eur' } }, { invoice: { customer: 'cus_other' } }, { invoice: { subscription: 'sub_other' } },
    { invoice: { amount_paid: 0 } }, { invoice: { billing_reason: 'manual' } }];
  for (const c of cases) {
    const s = world(c), r = await s.ask();
    assert.deepEqual([r.status, r.error, r.credits_removed], [409, 'refund_review_required', false], JSON.stringify(c));
    assert.deepEqual([s.credits, s.row, s.stripe, s.posts], [270, 'active', 'active', 0]);
    assert.ok(!s.log.some((l) => l.startsWith('take_') || l.startsWith('DELETE') || l === 'POST refunds'));
    assert.deepEqual([s.atPeriodEnd, s.renewal, r.renewal_stopped, r.current_period_end], [true, 'stopped', true, '2027-01-01T00:00:00Z']);
    assert.deepEqual(s.alerts, [{ eventId: `cooling_off_review_${ID}_in_1`, subscriptionId: 'sub_1', invoiceId: 'in_1', code: 'cooling_off_needs_review' }]);
    assert.ok(s.log.indexOf('POST subscriptions/sub_1') < s.log.indexOf('mark_credit_subscription_cancelled'), 'Stripe first, then our row');
    // Pressing again: the same answer, the same email id, still no refund.
    const again = await s.ask();
    assert.deepEqual({ ...again, request_id: 0 }, { ...r, request_id: 0 });
    assert.deepEqual([s.alerts.length, s.alerts[1], s.credits, s.posts], [2, s.alerts[0], 270, 0]);
    // Nothing internal reaches the customer.
    assert.doesNotMatch(JSON.stringify(r), /sub_1|in_1|cus_1|pi_1|ch_1/);
  }
});

test('a plan that cannot be stopped is reported, not called done, and the next request stops it', async () => {
  let broken = true;
  const s = world({ charge: { disputed: true }, fail: (call) => broken && call === 'POST subscriptions/sub_1' }), first = await s.ask();
  assert.deepEqual([first.status, first.error, first.credits_removed, first.retryable], [503, 'cancel_failed', false, true]);
  assert.deepEqual([s.credits, s.atPeriodEnd, s.alerts[0].code], [270, undefined, 'cancel_failed']);
  broken = false;
  assert.equal((await s.ask()).status, 409);
  assert.equal(s.atPeriodEnd, true);
  assert.equal(s.alerts.at(-1).code, 'cooling_off_needs_review');
});

test('a person is only promised once the email is accepted or stored', async () => {
  let up = false;
  const s = world({ charge: { disputed: true }, alert: async () => up }), first = await s.ask();
  assert.deepEqual([first.status, first.error, first.credits_removed, first.retryable], [503, 'temporarily_unavailable', false, true]);
  assert.deepEqual([s.atPeriodEnd, s.credits, s.posts], [true, 270, 0]);
  up = true;
  const second = await s.ask();
  assert.deepEqual([second.status, second.error], [409, 'refund_review_required']);
  // The same rule after the credits are gone.
  const late = world({ charge: (w) => ({ disputed: w.row === 'ended' }), alert: async () => false }), r = await late.ask();
  assert.deepEqual([r.status, r.error, r.credits_removed, late.stripe], [503, 'temporarily_unavailable', true, 'canceled']);
});

test('when our own row cannot be marked the email still goes out and the person can try again', async () => {
  for (const mark of [() => ({ ok: false, code: 'SUBSCRIPTION_NOT_LIVE' }), () => { throw Error('database down'); }]) {
    const s = world({ charge: { disputed: true }, mark }), r = await s.ask();
    assert.deepEqual([r.status, r.error, r.credits_removed, r.retryable], [503, 'temporarily_unavailable', false, true]);
    assert.deepEqual([s.alerts.length, s.credits, s.posts], [1, 270, 0]);
  }
});

test('a plan that was already set to end still reaches a person', async () => {
  const s = world({ charge: { disputed: true } });
  s.atPeriodEnd = true; s.renewal = 'stopped';
  assert.equal((await s.ask()).status, 409);
  assert.equal(s.alerts.length, 1);
});

test('when the database cannot prove the first paid invoice, a person gets it: nothing is taken and renewal stops', async () => {
  const review = () => ({ ok: false, code: 'REFUND_NEEDS_REVIEW' });
  for (const options of [{ read: review }, { take: review }]) {
    const s = world(options), r = await s.ask();
    assert.deepEqual([r.status, r.error, r.credits_removed, r.renewal_stopped], [409, 'refund_review_required', false, true]);
    assert.deepEqual([s.credits, s.row, s.stripe, s.posts, s.atPeriodEnd, s.renewal], [270, 'active', 'active', 0, true, 'stopped']);
    assert.deepEqual(s.alerts.map((a) => [a.eventId, a.code]), [[`cooling_off_review_${ID}${options.read ? '' : '_in_1'}`, 'cooling_off_needs_review']]);
    assert.ok(!s.log.some((l) => l.startsWith('DELETE') || l === 'POST refunds'));
  }
});

test('an answer from the database that the server does not know moves nothing', async () => {
  world();
  for (const state of [undefined, 'other']) {
    const calls = [], handler = subscriptionHandler({ action: 'cancel', fetcher: async () => { throw Error('no Stripe call expected'); },
      rpcCall: async (fn) => { calls.push(fn); return fn === 'read_own_credit_subscription_by_id' ? { ok: true, subscription: { id: ID, status: 'active', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1' } } : { ok: true, state, stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', invoice_id: 'in_1' }; } });
    const out = await handler(new Request('https://veyrnox.test/api/v1/subscriptions/cancel', { method: 'POST', headers: { 'x-veyrnox-auth-id': AUTH, 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'cooling_off', subscription_id: ID }) }));
    assert.equal(out.status, 503);
    assert.ok(!calls.some((c) => c.startsWith('take_')));
  }
});

test('when Stripe does not answer the check, nothing is taken and the person can try again', async () => {
  for (const path of ['GET invoices/in_1', 'GET payment_intents/pi_1', 'GET refunds']) {
    const s = world({ fail: (call) => call === path }), r = await s.ask();
    assert.deepEqual([r.status, r.error, r.credits_removed, r.retryable], [503, 'temporarily_unavailable', false, true]);
    untouched(s);
    assert.equal(s.alerts.length, 0);
  }
});

test('the check only reads', async () => {
  const calls = [];
  const out = await checkCoolingOffRefund({ subscription: { id: ID, stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1' }, invoiceId: 'in_1' },
    { apiKey: 'sk_test_x', fetch: async (_url, init = {}) => { calls.push(init.method || 'GET'); return Response.json({}, { status: 500 }); } });
  assert.deepEqual([out.ok, calls], [false, ['GET']]);
});

test('if the balance changed between the check and the taking, no money moves', async () => {
  const s = world({ take: () => ({ ok: false, code: 'CREDITS_SPENT' }) }), r = await s.ask();
  assert.deepEqual([r.status, s.credits, s.stripe, s.posts, s.alerts.length], [409, 270, 'active', 0, 0]);
});

test('if the invoice changed in between it is checked once more, and then a person decides', async () => {
  let takes = 0;
  const settled = world({ take: (w, args) => { if (++takes === 1) return { ok: false, code: 'INVOICE_CHANGED' }; w.row = 'ended'; w.credits = 0; return { ok: true, idempotent: false, invoice_id: args.p_expected_invoice_id }; } });
  const done = await settled.ask();
  assert.deepEqual([done.status, done.refunded, takes, settled.posts, settled.stripe], [200, true, 2, 1, 'canceled']);
  const s = world({ take: () => ({ ok: false, code: 'INVOICE_CHANGED' }) }), r = await s.ask();
  assert.deepEqual([r.status, r.error, r.credits_removed, r.renewal_stopped], [409, 'refund_review_required', false, true]);
  assert.equal(s.log.filter((l) => l.startsWith('take_')).length, 2);
  assert.deepEqual([s.credits, s.stripe, s.posts, s.alerts.length], [270, 'active', 0, 1]);
});

test('credits taken by the older server without a named invoice: billing stops and a person decides', async () => {
  const s = world({ read: () => ({ ok: true, state: 'already_taken', stripe_subscription_id: 'sub_1', stripe_customer_id: 'cus_1', invoice_id: null }) });
  s.row = 'ended';
  const r = await s.ask();
  assert.deepEqual([r.status, r.error, r.credits_removed, s.stripe, s.posts], [503, 'refund_review_required', true, 'canceled', 0]);
  assert.equal(s.alerts[0].eventId, `cooling_off_review_${ID}`);
});

test('if the database and Stripe records do not belong together nothing moves and a person gets it', async () => {
  for (const [state, removed] of [['eligible', false], ['already_taken', true]]) {
    const s = world({ read: () => ({ ok: true, state, stripe_subscription_id: 'sub_2', stripe_customer_id: 'cus_1', invoice_id: 'in_1' }) }), r = await s.ask();
    assert.deepEqual([r.status, r.error, r.credits_removed], [503, 'refund_review_required', removed]);
    untouched(s);
    assert.equal(s.alerts.length, 1);
  }
});

test('once the credits are taken billing always stops, also when the refund needs a person', async () => {
  // The dispute arrives between the check and the taking.
  const s = world({ charge: (w) => ({ disputed: w.row === 'ended' }) }), r = await s.ask();
  assert.deepEqual([r.status, r.error, r.credits_removed], [503, 'refund_review_required', true]);
  assert.deepEqual([s.stripe, s.posts], ['canceled', 0]);
  assert.deepEqual(s.alerts.map((a) => [a.eventId, a.code]), [[`cooling_off_review_${ID}_in_1`, 'cooling_off_needs_review']]);
});

test('a failure at any step after the credits are taken is finished by the next request with exactly one refund', async () => {
  for (const step of ['DELETE subscriptions/sub_1', 'GET subscriptions/sub_1', 'GET invoices/in_1', 'GET payment_intents/pi_1', 'GET refunds', 'POST refunds']) {
    let broken = true;
    const s = world({ fail: (call, w) => broken && w.row === 'ended' && call === step }), first = await s.ask();
    assert.deepEqual([first.status, first.credits_removed, first.retryable, s.posts], [503, true, true, 0], step);
    if (!step.includes('subscriptions')) assert.equal(s.stripe, 'canceled', step);
    assert.equal(s.alerts.length, 1);
    broken = false;
    const second = await s.ask();
    assert.deepEqual([second.status, second.refunded, s.posts, s.stripe], [200, true, 1, 'canceled'], step);
  }
});

test('a refund that was made while the answer got lost is found again, not repeated', async () => {
  let lost = true;
  const s = world();
  const real = s.refunds.push.bind(s.refunds);
  s.refunds.push = (r) => { real(r); if (lost) { lost = false; throw Error('connection lost'); } };
  assert.equal((await s.ask()).status, 503);
  assert.deepEqual([(await s.ask()).status, s.posts], [200, 1]);
});

test('a pending refund is reported as pending and never repeated', async () => {
  const s = world({ refundStatus: 'pending' });
  for (let i = 0; i < 2; i++) { const r = await s.ask(); assert.deepEqual([r.status, r.pending, r.refunded, s.posts], [200, true, false, 1]); }
});

test('two requests at the same moment end in one refund', async () => {
  const s = world(), both = await Promise.all([s.ask(), s.ask()]);
  assert.deepEqual([both.map((r) => r.status), s.refunds.length, s.credits], [[200, 200], 1, 0]);
});

test('another person cannot use this subscription, and nobody can name an invoice', async () => {
  const s = world();
  assert.equal((await s.ask({}, OTHER)).status, 404);
  assert.equal((await s.ask({ subscription_id: OTHER })).status, 404);
  assert.equal((await s.ask({ invoice_id: 'in_2' })).status, 400);
  untouched(s);
});

// ---- operator emails that cannot be sent ----
const alert = { eventId: `cooling_off_${ID}`, subscriptionId: 'sub_1', invoiceId: 'in_1', code: 'refund_failed' };

test('an operator email that fails is stored once, stays open, and is sent by the sweep', async () => {
  const rows = new Map(); let up = false; const mails = [];
  const send = async (a) => { if (up) mails.push(a); return up; };
  const store = async (_cfg, source, id, payload) => { assert.equal(source, ALERT_SOURCE); if (!rows.has(id)) rows.set(id, { external_id: id, payload, open: true }); };
  const sweep = () => retrySubscriptionAlerts({ env: {}, cfg: { supabaseUrl: 'https://db.test', serviceRoleKey: 'test' } }, { send,
    read: async (table, q) => { assert.equal(table, 'webhook_events'); assert.match(q.filter, /processed_at=is\.null/); return [...rows.values()].filter((r) => r.open); },
    done: async (_cfg, _source, id) => { rows.get(id).open = false; } });
  assert.equal(await raiseSubscriptionAlert({}, alert, { send, store }), true);
  assert.equal(await raiseSubscriptionAlert({}, alert, { send, store }), true);
  assert.equal(rows.size, 1);
  assert.deepEqual(await sweep(), { checked: 1, sent: 0 });
  assert.equal([...rows.values()][0].open, true);
  up = true;
  assert.deepEqual(await sweep(), { checked: 1, sent: 1 });
  assert.deepEqual(mails, [alert]);
  assert.deepEqual(await sweep(), { checked: 0, sent: 0 });
});

test('one email that keeps failing does not hold back the others', async () => {
  const done = [];
  const out = await retrySubscriptionAlerts({ env: {}, cfg: { supabaseUrl: 'https://db.test', serviceRoleKey: 'test' } }, {
    send: async (a) => a.eventId !== 'bad', done: async (_c, _s, id) => { done.push(id); },
    read: async () => [{ external_id: '1', payload: { eventId: 'bad' } }, { external_id: '2', payload: { eventId: 'good' } }] });
  assert.deepEqual([out, done], [{ checked: 2, sent: 1 }, ['2']]);
});

test('an email that can be neither sent nor stored is reported as not delivered', async () => {
  assert.equal(await quiet(() => raiseSubscriptionAlert({}, alert, { send: async () => false, store: async () => { throw Error('down'); } })), false);
});

test('two reasons for the same subscription are two emails', async () => {
  const previous = globalThis.fetch, keys = [];
  globalThis.fetch = async (_url, init) => { keys.push(init.headers['Idempotency-Key']); return Response.json({ id: 'mail' }); };
  const env = { RESEND_API_KEY: 'resend_test', VIOLATION_EMAIL_FROM: 'alerts@example.invalid', SUBSCRIPTION_ALERT_EMAIL: 'ops@example.invalid' };
  try { await quiet(async () => { for (const code of ['cancel_failed', 'refund_failed', 'refund_failed']) assert.equal(await subscriptionAlert({ ...alert, code }, env), true); }); }
  finally { globalThis.fetch = previous; }
  assert.notEqual(keys[0], keys[1]);
  assert.equal(keys[1], keys[2]);
});

test('the request path never drops a failed alert, and the five-minute job runs the resend', () => {
  const api = readFileSync(new URL('../lib/subscriptions/api.js', import.meta.url), 'utf8');
  assert.doesNotMatch(api, /subscriptionAlert\(/);
  const worker = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
  assert.match(worker.slice(worker.lastIndexOf("event.cron === '*/5 * * * *'")), /retrySubscriptionAlerts\(\{ env, cfg/);
});
