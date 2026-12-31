import { retryAfterSeconds } from '../rateLimitHeaders.js';
import { rpc, envConfig } from '../../packages/db/supabase-client.js';
import * as stripeAdapter from '../../packages/adapters/stripe.js';
import { createCreditSubscriptionCheckout, verifyCreditSubscriptionMetadata, fetchCreditInvoice, creditInvoice, creditPaymentIsSettled, isTrialStartInvoice } from '../../packages/adapters/stripeCreditSubscriptions.js';
import { limitRequestBody } from '../requestBodyLimit.js';
import { checkCoolingOffRefund, finishCoolingOffRefund } from './refund.js';
import { raiseSubscriptionAlert } from './alerts.js';
import { SUBSCRIPTION_CONSENT_VERSION_TRIAL, isAllowedTrialDays, subscriptionTrialDays } from './trial.js';

export const SUBSCRIPTION_CONSENT_VERSION = 'credit-subscription-2026-10-17';
// A yearly plan is charged once a year and credited month by month, so its consent text is its own (0383). The database accepts at most 32 characters (0186).
export const SUBSCRIPTION_CONSENT_VERSION_YEARLY = 'credit-sub-yearly-2026-10-24';
// With a trial on offer the person agrees to the trial terms (free days, then the price) under their own version.
const consentVersionFor = (planId, trialDays = 0) => (trialDays > 0 ? SUBSCRIPTION_CONSENT_VERSION_TRIAL
  : String(planId).endsWith('-yearly') ? SUBSCRIPTION_CONSENT_VERSION_YEARLY : SUBSCRIPTION_CONSENT_VERSION);
const LAUNCH_PLANS = new Set(['lite-monthly', 'starter-monthly', 'plus-monthly',
  'lite-yearly', 'starter-yearly', 'plus-yearly']);
const LAUNCH_INTERVALS = new Set(['month', 'year']);
import { isUuidLoose } from '../validate.js';
import { b64url, fromB64url, hmac, equalSignature } from '../signedToken.js';
const allowed = { start: ['plan_id', 'idempotency_key', 'consent', 'consent_version', 'offer'], return: ['subscription_id', 'session_id'], cancel: ['mode', 'subscription_id'] };
const errors = { USER_NOT_FOUND: 409, ACCOUNT_FROZEN: 403, PLAN_NOT_FOUND: 404, IDEMPOTENCY_KEY_REUSED: 409,
  SUBSCRIPTION_ALREADY_ACTIVE: 409, SUBSCRIPTION_NOT_FOUND: 404, SESSION_MISMATCH: 409, SUBSCRIPTION_NOT_LIVE: 409,
  COOLING_OFF_OVER: 409, CREDITS_SPENT: 409, CONSENT_VERSION_REQUIRED: 400, IDEMPOTENCY_KEY_REQUIRED: 400 };

// A checkout page opened in one clock hour can be paid until the end of the next, so at most two hours.
// The margin covers a row written just before its page and small clock differences.
const HOUR_MS = 3600_000;
const CHECKOUT_WAIT_MS = 2 * HOUR_MS + 5 * 60_000;
const startedAt = (s) => (typeof s?.created_at === 'string' ? Date.parse(s.created_at) : NaN);

/** Seconds until an unfinished checkout can no longer be paid; null when that is unknown or does not apply. */
function checkoutWaitSeconds(s, now) {
  const until = startedAt(s) + CHECKOUT_WAIT_MS;
  return s.status === 'pending' && Number.isFinite(until) ? Math.max(0, Math.ceil((until - now) / 1000)) : null;
}

// The terms a person agreed to travel with the checkout as a short-lived server quote (PR-3275, CWE-367). The start
// checks the quote, then the live plan row, then the terms again under the plan-row lock before any row is written
// (0698), then the row it got back, and refuses with offer_changed before any Stripe call when one of them differs.
// Only the signed-in plans read issues quotes, and each one names the account and the sign-in session it was shown
// to (Pass 3, CWE-841): a quote replayed under another account or a replacement session asks for consent again.
export const OFFER_QUOTE_TTL_SECONDS = 30 * 60;
const QUOTE_DOMAIN = 'credit_subscription_quote.v1.';
const OFFER_KEYS = ['quote', 'billing_interval', 'currency', 'price_usd_cents', 'credits', 'trial_days'];
const TERM_KEYS = ['plan_id', 'billing_interval', 'currency', 'price_usd_cents', 'credits', 'trial_days', 'consent_version'];
const encoder = new TextEncoder();
const termsOf = (p, trialDays) => ({ plan_id: p.id ?? p.plan_id, billing_interval: p.billing_interval, currency: 'usd',
  price_usd_cents: p.price_usd_cents, credits: p.credits, trial_days: trialDays, consent_version: consentVersionFor(p.id ?? p.plan_id, trialDays) });
const sameTerms = (a, b) => TERM_KEYS.every((k) => a?.[k] === b?.[k]);

async function signOfferQuote(terms, holder, nowSeconds, secret) {
  const payload = b64url(encoder.encode(JSON.stringify({ v: 1, ...terms, sub: holder.auth, sid: holder.session,
    iat: nowSeconds, exp: nowSeconds + OFFER_QUOTE_TTL_SECONDS })));
  return `${payload}.${b64url(await hmac(encoder.encode(QUOTE_DOMAIN + payload), secret))}`;
}

/** The signed terms of a quote, or null when it is malformed or not ours. Expiry is the caller's check. */
async function readOfferQuote(token, secret) {
  if (typeof token !== 'string' || token.length > 1024 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const [payload, signature] = token.split('.');
  if (!equalSignature(b64url(await hmac(encoder.encode(QUOTE_DOMAIN + payload), secret)), signature)) return null;
  try {
    const q = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    return q?.v === 1 && Number.isSafeInteger(q.exp) ? q : null;
  } catch { return null; }
}

const validOffer = (o) => Boolean(o) && typeof o === 'object' && !Array.isArray(o)
  && Object.keys(o).length === OFFER_KEYS.length && OFFER_KEYS.every((k) => k in o)
  && typeof o.quote === 'string' && LAUNCH_INTERVALS.has(o.billing_interval) && o.currency === 'usd'
  && Number.isSafeInteger(o.price_usd_cents) && o.price_usd_cents > 0
  && Number.isSafeInteger(o.credits) && o.credits > 0
  && isAllowedTrialDays(o.trial_days);

// Our own cancel route can end only a plan with a Stripe subscription. A live one without it was bought in the App Store
// or Google Play, and only the store can change it.
const billedBy = (s) => (s.stripe_subscription_id ? 'web' : ['active', 'past_due'].includes(s.status) ? 'store' : null);

export function subscriptionProjection(s, now = Date.now()) {
  if (!s) return null;
  return { ...Object.fromEntries(['id', 'plan_id', 'billing_interval', 'status', 'price_usd_cents', 'credits', 'current_period_end',
    'cancel_at_period_end', 'started_at', 'ended_at', 'end_reason'].map((k) => [k, s[k] ?? null])),
    billed_by: billedBy(s), checkout_wait_seconds: checkoutWaitSeconds(s, now) };
}

// What an App Store or Google Play trial carries (0734), for the app's paywall. Unknown reads as 0: the paywall may
// leave credits out, but never promises credits the database would not grant.
async function readStoreTrialCredits(rpcCall, db) {
  try {
    const credits = await rpcCall('store_trial_credits', {}, db);
    return Number.isSafeInteger(credits) && credits >= 0 && credits <= 100 ? credits : 0;
  } catch (error) {
    console.error('[subscriptions] store trial credits unavailable', error?.message);
    return 0;
  }
}

const publicPlan = (p) => ({ id: p.id, billing_interval: p.billing_interval, price_usd_cents: p.price_usd_cents, credits: p.credits });

// Weekly plans are sold in the app only, so they travel beside the website's list, never in it. A failed read hides
// weekly in the app and leaves the other plans alone.
async function readStoreWeeklyPlans(rpcCall, db) {
  try {
    const plans = await rpcCall('list_store_weekly_plans', {}, db);
    const valid = Array.isArray(plans) && plans.length <= 10 && plans.every((p) => /^[a-z]{1,24}-weekly$/.test(p?.id) && p.billing_interval === 'week'
      && Number.isSafeInteger(p.price_usd_cents) && p.price_usd_cents >= 100 && p.price_usd_cents <= 9999999
      && Number.isSafeInteger(p.credits) && p.credits > 0 && p.credits <= 100000);
    if (!valid) throw new Error('invalid weekly plan list');
    return plans.map(publicPlan);
  } catch (error) {
    console.error('[subscriptions] store weekly plans unavailable', error?.message);
    return [];
  }
}

export function subscriptionHandler({ action = 'read', authed = true, rpcCall = rpc, stripe = stripeAdapter,
  checkout = createCreditSubscriptionCheckout, refundCheck = checkCoolingOffRefund, refund = finishCoolingOffRefund,
  alert = raiseSubscriptionAlert,
  now = () => Date.now(), fetcher } = {}) {
  if (!['read', 'plans', 'start', 'return', 'cancel'].includes(action)) throw new Error('Invalid subscription action');
  if (!authed && action !== 'plans') throw new Error('Only plan discovery is public');
  return async (req) => {
    const requestId = crypto.randomUUID();
    const auth = authed ? req.headers.get('x-veyrnox-auth-id') : null;
    // The verified sign-in session (middleware); '' when the token carried none, and then nothing is quoted or started.
    const session = authed ? req.headers.get('x-veyrnox-auth-session-id') || '' : '';
    const reply = (body, status = 200) => Response.json({ ...body, request_id: requestId }, {
      status, headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId,
        ...(status === 429 ? { 'Retry-After': String(body.retry_after_seconds || 60) } : {}) },
    });
    const verdict = (r) => reply({ error: errors[r?.code] ? r.code.toLowerCase() : 'temporarily_unavailable' }, errors[r?.code] || 503);
    if (authed && !isUuidLoose(auth || '')) return reply({ error: 'not_authenticated' }, 401);
    // Closing sales must preserve ownership-checked reads, cancellation and paid checkout recovery.
    if (['plans', 'start'].includes(action) && process.env.SUBSCRIPTIONS_ENABLED !== 'true') return reply({ error: 'subscriptions_not_open' }, 503);
    try {
      if (new URL(req.url).searchParams.size) return reply({ error: 'invalid_request' }, 400);
      const db = envConfig(), apiKey = process.env.STRIPE_SECRET_KEY;
      const scfg = { fetch: fetcher || fetch.bind(globalThis), apiKey, publicHost: process.env.PUBLIC_HOST,
        signingSecret: process.env.STRIPE_WEBHOOK_SECRET };
      const write = Boolean(allowed[action]);
      if (write && (!apiKey || !scfg.publicHost || !scfg.signingSecret)) return reply({ error: 'subscriptions_not_configured' }, 503);
      let body = {};
      if (write) {
        if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return reply({ error: 'invalid_content_type' }, 415);
        const limited = await limitRequestBody(req);
        if (limited.response) return reply({ error: 'invalid_body' }, limited.response.status);
        try { body = await limited.request.json(); } catch { return reply({ error: 'invalid_body' }, 400); }
        if (!body || Array.isArray(body) || typeof body !== 'object' || Object.keys(body).some((k) => !allowed[action].includes(k))) return reply({ error: 'invalid_request' }, 400);
      }
      let offered = null;
      if (action === 'start') {
        const currentVersion = consentVersionFor(body.plan_id, subscriptionTrialDays());
        if (typeof body.plan_id !== 'string' || !/^[a-z0-9-]{1,32}$/.test(body.plan_id) || !LAUNCH_PLANS.has(body.plan_id)
            || typeof body.idempotency_key !== 'string' || !/^[A-Za-z0-9._-]{8,128}$/.test(body.idempotency_key)
            || body.consent !== true || typeof body.consent_version !== 'string') return reply({ error: 'invalid_checkout_request', consent_version: currentVersion }, 400);
        if (!validOffer(body.offer)) return reply({ error: 'invalid_checkout_request' }, 400);
        const quote = await readOfferQuote(body.offer.quote, scfg.signingSecret);
        if (!quote) return reply({ error: 'invalid_checkout_request' }, 400);
        offered = { plan_id: body.plan_id, consent_version: body.consent_version, ...body.offer };
        // A genuine quote for terms the person did see, but older terms text: the offer changed, so ask again.
        if (body.consent_version !== currentVersion) {
          return quote.consent_version === body.consent_version && sameTerms(quote, offered)
            ? reply({ error: 'offer_changed' }, 409)
            : reply({ error: 'invalid_checkout_request', consent_version: currentVersion }, 400);
        }
        // Consent belongs to the account and sign-in session it was given in; anywhere else it is asked for afresh.
        if (quote.exp * 1000 <= now() || !sameTerms(quote, offered)
            || !session || quote.sub !== auth || quote.sid !== session) return reply({ error: 'offer_changed' }, 409);
      }
      if (action === 'return' && (!isUuidLoose(body.subscription_id || '') || typeof body.session_id !== 'string'
          || !/^cs_[A-Za-z0-9_]{1,251}$/.test(body.session_id))) return reply({ error: 'invalid_request' }, 400);
      if (action === 'cancel' && (!['period_end', 'cooling_off'].includes(body.mode) || !isUuidLoose(body.subscription_id || ''))) return reply({ error: 'invalid_cancellation_request' }, 400);
      if (authed) {
        const rate = await rpcCall('consume_account_read_request', { p_auth_id: auth }, db);
        if (rate?.code === 'RATE_LIMITED') return reply({ error: 'rate_limited', retry_after_seconds: rate.retry_after_seconds }, 429);
        if (rate?.ok !== true) return reply({ error: 'temporarily_unavailable' }, 503);
      }
      if (action === 'plans') {
        const plans = await rpcCall('list_credit_subscription_plans', {}, db);
        if (!Array.isArray(plans) || plans.length > 10 || plans.some(p => typeof p.id !== 'string' || !/^[a-z0-9-]{1,32}$/.test(p.id) || !['week', 'month', 'year'].includes(p.billing_interval) || !Number.isSafeInteger(p.price_usd_cents) || p.price_usd_cents < 100 || p.price_usd_cents > 9999999 || !Number.isSafeInteger(p.credits) || p.credits <= 0 || p.credits > 100000)) return reply({ error: 'temporarily_unavailable' }, 503);
        const visiblePlans = plans.filter((p) => LAUNCH_PLANS.has(p.id) && LAUNCH_INTERVALS.has(p.billing_interval));
        const [storeTrialCredits, storePlans] = authed ? [null, []]
          : await Promise.all([readStoreTrialCredits(rpcCall, db), readStoreWeeklyPlans(rpcCall, db)]);
        const trialDays = subscriptionTrialDays(), issuedAt = Math.floor(now() / 1000);
        // Additive, and only on the signed-in read: the public catalog names no person, so it quotes nothing. Without
        // the signing secret or a verified session no quote is made and no checkout can start.
        const quotes = authed && session && scfg.signingSecret ? Object.fromEntries(await Promise.all(visiblePlans.map(async (p) =>
          [p.id, await signOfferQuote(termsOf(p, trialDays), { auth, session }, issuedAt, scfg.signingSecret)]))) : null;
        return reply({ plans: visiblePlans.map(publicPlan), ...(storePlans.length ? { store_plans: storePlans } : {}),
          consent_version: SUBSCRIPTION_CONSENT_VERSION, consent_version_yearly: SUBSCRIPTION_CONSENT_VERSION_YEARLY,
          consent_version_trial: SUBSCRIPTION_CONSENT_VERSION_TRIAL, trial_days: trialDays, cooling_off_days: 14, ...(storeTrialCredits === null ? {} : { store_trial_credits: storeTrialCredits }), ...(quotes ? { quotes } : {}) });
      }
      if (action === 'start') {
        // Live terms first, so a changed offer writes no row and reaches no provider.
        const live = await rpcCall('list_credit_subscription_plans', {}, db);
        if (!Array.isArray(live)) return reply({ error: 'temporarily_unavailable' }, 503);
        const row = live.find((p) => p?.id === body.plan_id);
        if (!row || !sameTerms(termsOf(row, subscriptionTrialDays()), offered)) return reply({ error: 'offer_changed' }, 409);
        // The terms are compared again inside the start, under the plan-row lock and before any row is written
        // (0698), so a price change between this read and the write leaves no unpaid row behind to block the plans.
        const r = await rpcCall('start_credit_subscription_at_terms', { p_auth_id: auth, p_plan_id: body.plan_id,
          p_idempotency_key: body.idempotency_key, p_consent_version: body.consent_version,
          p_limit_per_window: 5, p_window_seconds: 600, p_billing_interval: offered.billing_interval,
          p_price_usd_cents: offered.price_usd_cents, p_credits: offered.credits }, db);
        if (r?.code === 'RATE_LIMITED') return reply({ error: 'rate_limited', retry_after_seconds: retryAfterSeconds(r.retry_after_seconds, { max: 600, fallback: 600 }) }, 429);
        if (['OFFER_CHANGED', 'PLAN_NOT_FOUND'].includes(r?.code)) return reply({ error: 'offer_changed' }, 409);
        if (r?.ok !== true) return verdict(r);
        if (r.status !== 'pending') return reply({ subscription_id: r.subscription_id, status: r.status, idempotent: true });
        // The row is what Stripe will charge: a replay of an older row with other terms opens no page. A row written
        // by this very call never had a page, so it is named back and the page does not wait on it as a checkout.
        if (!sameTerms(termsOf(r, subscriptionTrialDays()), offered)) {
          return reply({ error: 'offer_changed', ...(r.idempotent === true ? {} : { unpaid_subscription_id: r.subscription_id }) }, 409);
        }
        // One hour value for the check and the page, so it cannot change between them.
        const bucket = Math.floor(now() / HOUR_MS);
        if (r.idempotent === true) {
          // Within the row's own hour Stripe returns the same page. Later it would make a newer one, which stays
          // payable after the plans return, so nothing is created.
          const own = await rpcCall('read_own_credit_subscription', { p_auth_id: auth }, db);
          if (own?.ok !== true) return verdict(own);
          if (own.subscription?.id !== r.subscription_id
              || Math.floor(startedAt(own.subscription) / HOUR_MS) !== bucket) return reply({ error: 'checkout_expired_attempt' }, 409);
        }
        const session = await checkout({ subscriptionId: r.subscription_id, planId: r.plan_id, interval: r.billing_interval,
          priceUsdCents: r.price_usd_cents, credits: r.credits, trialDays: subscriptionTrialDays(), email: req.headers.get('x-veyrnox-auth-email') || undefined,
          expiresAt: (bucket + 2) * 3600 }, { ...scfg, idempotencyKey: `credit_subscription:${r.subscription_id}:${bucket}` });
        if (!session.ok) return reply({ error: 'checkout_failed' }, 502);
        return reply({ subscription_id: r.subscription_id, checkout_url: session.url, idempotent: r.idempotent === true });
      }
      if (action === 'return') return await recover();
      const own = action === 'cancel'
        ? await rpcCall('read_own_credit_subscription_by_id', { p_auth_id: auth, p_id: body.subscription_id }, db)
        : await rpcCall('read_own_credit_subscription', { p_auth_id: auth }, db);
      if (!own && action === 'cancel') return reply({ error: 'subscription_not_found' }, 404);
      if (own?.ok !== true) return verdict(own);
      if (action === 'read') return reply({ subscription: subscriptionProjection(own.subscription, now()) });
      const sub = own.subscription;
      if (!sub?.stripe_subscription_id) return reply({ error: 'no_live_subscription' }, 404);
      if (body.mode === 'period_end') {
        if (!['active', 'past_due'].includes(sub.status)) return reply({ error: 'no_live_subscription' }, 409);
        const stopped = await stripe.cancelSubscriptionAtPeriodEnd(sub.stripe_subscription_id, scfg);
        if (!stopped.ok) return reply({ error: 'cancel_failed' }, 502);
        const r = await rpcCall('mark_credit_subscription_cancelled', { p_auth_id: auth, p_subscription_id: sub.id }, db);
        return r?.ok === true ? reply({ ok: true, mode: 'period_end', current_period_end: r.current_period_end }) : verdict(r);
      }
      // Check first, take later: the database names the invoice, Stripe says whether it can be given back in full, and
      // only then are the credits taken, for that same invoice. A repeat after the credits are gone only finishes the work.
      let due, target, taken;
      for (let attempt = 1; !taken; attempt += 1) {
        due = await rpcCall('read_credit_subscription_cooling_off', { p_auth_id: auth, p_subscription_id: sub.id }, db);
        if (due?.code === 'REFUND_NEEDS_REVIEW') return await leaveToPerson();
        if (due?.ok !== true || !['eligible', 'already_taken'].includes(due.state)) return verdict(due);
        if (due.stripe_subscription_id !== sub.stripe_subscription_id || due.stripe_customer_id !== sub.stripe_customer_id) {
          return await handOver({ credits_removed: due.state === 'already_taken', retryable: true }, 503);
        }
        target = { subscription: sub, invoiceId: due.invoice_id };
        if (due.state === 'already_taken') break;
        const check = await refundCheck(target, scfg);
        if (check.error === 'refund_review_required') return await leaveToPerson();
        if (!check.ok) return reply({ error: 'temporarily_unavailable', credits_removed: false, retryable: true }, 503);
        const r = await rpcCall('take_credit_subscription_cooling_off', { p_auth_id: auth, p_subscription_id: sub.id, p_expected_invoice_id: due.invoice_id }, db);
        if (r?.ok === true) taken = r;
        // A new payment came in between: look once more, then a person decides.
        else if (r?.code === 'REFUND_NEEDS_REVIEW' || (r?.code === 'INVOICE_CHANGED' && attempt > 1)) return await leaveToPerson();
        else if (r?.code !== 'INVOICE_CHANGED') return verdict(r);
      }
      const result = await refund(target, scfg);
      if (result.error === 'refund_review_required') return await handOver({ credits_removed: true, retryable: true }, 503);
      if (!result.ok) {
        await alert(db, { eventId: `cooling_off_${sub.id}`, subscriptionId: sub.stripe_subscription_id, invoiceId: due.invoice_id, code: result.error });
        return reply({ error: result.error, credits_removed: true, retryable: true }, 503);
      }
      return reply({ ok: true, mode: 'cooling_off', refunded: !result.pending, pending: result.pending === true, refund_usd_cents: result.amountCents });

      /** One email per subscription and invoice, however often the button is pressed. */
      function tellReview(code = 'cooling_off_needs_review') {
        return alert(db, { eventId: `cooling_off_review_${sub.id}${due.invoice_id ? `_${due.invoice_id}` : ''}`,
          subscriptionId: sub.stripe_subscription_id, invoiceId: due.invoice_id, code });
      }

      /** "A person looks at it" is only said once the email is accepted or safely stored. */
      async function handOver(fields, status) {
        if (!(await tellReview())) return reply({ error: 'temporarily_unavailable', credits_removed: fields.credits_removed, retryable: true }, 503);
        return reply({ error: 'refund_review_required', ...fields }, status);
      }

      // A person decides about the money. Until then nothing is taken, and the plan is stopped so it never charges again.
      async function leaveToPerson() {
        const stopped = await stripe.cancelSubscriptionAtPeriodEnd(sub.stripe_subscription_id, scfg);
        if (!stopped.ok) {
          await tellReview('cancel_failed');
          return reply({ error: 'cancel_failed', credits_removed: false, retryable: true }, 503);
        }
        const marked = await rpcCall('mark_credit_subscription_cancelled', { p_auth_id: auth, p_subscription_id: sub.id }, db).catch(() => null);
        if (marked?.ok !== true) {
          await tellReview();
          return reply({ error: 'temporarily_unavailable', credits_removed: false, retryable: true }, 503);
        }
        return await handOver({ credits_removed: false, renewal_stopped: true, current_period_end: marked.current_period_end }, 409);
      }

      async function stopUnboundDuplicate(sid, failure) {
        const bound = await rpcCall('read_credit_subscription_binding', { p_stripe_subscription_id: sid }, db);
        if (bound) return verdict(failure);
        const stopped = await stripe.cancelSubscriptionNow(sid, scfg);
        if (!stopped.ok) return reply({ error: 'cancel_failed' }, 503);
        const alerted = await alert(db, { eventId: body.session_id, subscriptionId: sid, code: 'duplicate_paid_subscription' });
        return alerted ? reply({ error: 'duplicate_paid_subscription', cancelled: true }, 409) : reply({ error: 'operator_alert_failed' }, 503);
      }

      async function recover() {
        const fetched = await stripe.fetchSession(body.session_id, scfg);
        if (!fetched.ok) return reply({ error: 'session_fetch_failed' }, 503);
        const session = fetched.session, live = apiKey.startsWith('sk_live_');
        if (session.id !== body.session_id || session.mode !== 'subscription' || session.livemode !== live
            || !(await verifyCreditSubscriptionMetadata(session.metadata, scfg.signingSecret))
            || session.metadata.credit_subscription_id !== body.subscription_id) return reply({ error: 'session_mismatch' }, 409);
        // Ownership is checked before applying the verified Stripe binding.
        const rec = await rpcCall('record_credit_subscription_session', { p_auth_id: auth,
          p_subscription_id: body.subscription_id, p_session_id: body.session_id }, db);
        if (rec?.ok !== true && rec?.code !== 'SESSION_MISMATCH') return verdict(rec);
        const sid = typeof session.subscription === 'string' ? session.subscription : session.subscription?.id;
        if (!sid) return rec?.ok === true ? reply({ ok: true, recovered: false, status: rec.status }) : verdict(rec);
        if (rec?.code === 'SESSION_MISMATCH') return await stopUnboundDuplicate(sid, rec);
        const fetchedSub = await stripe.fetchSubscription(sid, scfg);
        const parsed = fetchedSub.ok && stripe.interpretSubscription(fetchedSub.subscription, { expectLiveMode: live });
        if (!parsed?.ok) return reply({ error: 'subscription_fetch_failed' }, 503);
        const s = parsed.subscription;
        const applied = await rpcCall('apply_credit_subscription_event', { p_event_id: body.session_id,
          p_type: 'checkout.return', p_id: body.subscription_id, p_stripe_subscription_id: s.id, p_customer_id: s.customerId,
          p_status: s.status, p_period_end: s.periodEnd, p_cancel_at_period_end: s.cancelAtPeriodEnd,
          p_occurred_at: new Date(now()).toISOString() }, db);
        if (applied?.ok !== true) return applied?.code === 'SUBSCRIPTION_MISMATCH'
          ? await stopUnboundDuplicate(s.id, applied) : verdict(applied);
        if (applied.flagged) {
          const stop = await stripe.cancelSubscriptionNow(s.id, scfg);
          if (!stop.ok) return reply({ error: 'cancel_failed' }, 503);
          const alerted = await alert(db, { eventId: body.session_id, subscriptionId: s.id, code: 'duplicate_paid_subscription' });
          return alerted ? reply({ ok: true, status: 'flagged', credited: false }) : reply({ error: 'operator_alert_failed' }, 503);
        }
        // The owned, verified binding is terminal even if Stripe's latest
        // invoice still says paid after its refund. There is nothing to recover.
        if (applied.status === 'ended') return reply({ ok: true, recovered: true, status: 'ended', credited: false });
        if (s.trialing === true && applied.status === 'active') {
          // A free trial carries the starter credits; the RPC is replay-safe and does nothing while its switch is off.
          const starter = await rpcCall('grant_trial_starter_credits', { p_stripe_subscription_id: s.id }, db);
          if (starter?.ok !== true) return reply({ error: 'trial_starter_failed' }, 503);
        }
        let credited = false;
        if (s.latestInvoiceId) {
          const binding = await rpcCall('read_credit_subscription_binding', { p_stripe_subscription_id: s.id }, db);
          const invoice = await fetchCreditInvoice(s.latestInvoiceId, scfg);
          if (!invoice) return reply({ error: 'invoice_fetch_failed' }, 503);
          if (invoice.status === 'paid' && !isTrialStartInvoice(invoice, binding, live)) {
            const payment = creditInvoice(invoice, binding, live, Math.floor(now() / 1000));
            const settled = payment.ok && await creditPaymentIsSettled(invoice, scfg);
            if (!payment.ok || !settled.ok) {
              if (!settled?.retry) await alert(db, { eventId: `cs_recovery_${invoice.id}`, subscriptionId: s.id, invoiceId: invoice.id, code: payment.error || settled.error });
              return reply({ error: 'invoice_review_required' }, 503);
            }
            // Separate namespace: the session id used above cannot also grant.
            const eventId = `cs_recovery_${payment.invoiceId}`;
            const granted = await rpcCall('grant_credit_subscription_invoice', { p_stripe_subscription_id: s.id,
              p_invoice_id: payment.invoiceId, p_event_id: eventId, p_paid_cents: payment.paidCents,
              p_period_end: payment.periodEnd, p_occurred_at: new Date(now()).toISOString() }, db);
            if (granted?.ok !== true) {
              if (granted?.refused) await alert(db, { eventId, subscriptionId: s.id, invoiceId: payment.invoiceId, code: granted.code });
              return reply({ error: 'subscription_grant_failed' }, 503);
            }
            credited = true;
          }
        }
        return reply({ ok: true, recovered: true, status: applied.status, credited });
      }
    } catch (err) {
      console.error('[credit-subscription] request failed:', requestId, err?.name);
      return reply({ error: 'temporarily_unavailable' }, 503);
    }
  };
}
