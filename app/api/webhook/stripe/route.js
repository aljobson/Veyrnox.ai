/**
 * POST /api/webhook/stripe — Credit Packs, Cinema Pass and Credit Subscriptions.
 *
 * Replaced the LemonSqueezy webhook (removed, ADR-0031):
 *
 *   1. Verify `Stripe-Signature` over the exact raw bytes. Invalid -> 401
 *      plus console.error. Nothing in the body is read before this.
 *   2. Checkout (completed, and async_payment_succeeded for a delayed payment
 *      method), refund/dispute, subscription lifecycle and invoice events are
 *      routed to their billing product; every other type -> 200 ignored.
 *   3. Dedupe in webhook_events(source 'billing:stripe') on the Stripe event
 *      id, which is already unique per delivery. Already processed -> 200.
 *   4. checkout.session.completed: a buyer cannot set metadata on a session we
 *      created, but a second integration could, so only a session carrying the
 *      top_up_sig our checkout signed is credited. The session is then re-read
 *      from Stripe — the webhook body is a pointer, not the truth — and its
 *      livemode must match the key we hold.
 *   5. credit_top_up locks the pending Top-up and grants to ITS user, once. A
 *      second paid order for a credited Top-up, or a mismatched amount, is
 *      flagged for an Operator refund and never granted.
 *      charge.refunded claws back the Top-up's share for the cumulative
 *      `amount_refunded` (#96) and Freezes the account if the user generated
 *      since that Top-up (#97). charge.dispute.created Freezes the order's
 *      owner; charge.dispute.closed only logs (ADR-0019).
 *   6. Transient Stripe or database failure -> 5xx so Stripe retries; the
 *      event row stays unprocessed.
 *
 * The signature carries a timestamp, so a captured delivery cannot be replayed
 * days later — the replay window ADR-0018 §replay could not have.
 * Response bodies stay generic; details go to server logs only.
 */

import { NextResponse } from 'next/server';
import { errorReason, resultReason } from '../../../../lib/logReasons.js';
import { verifyWebhookSignature, verifyTopUpMetadata, fetchSession, interpretSession, verifyPassMetadata, fetchSubscription, fetchCharge, interpretSubscription, invoiceSubscriptionId, cancelSubscriptionNow } from '../../../../packages/adapters/stripe.js';
import { rpc, envConfig } from '../../../../packages/db/supabase-client.js';
import { dedup, markProcessed } from '../../../../lib/providerCompletion.js';
import { handleCreditSubscriptionEvent, handleCreditSubscriptionCharge, handleCreditSubscriptionCheckout } from '../../../../lib/subscriptions/webhook.js';
import { invoiceForCharge, fetchCreditInvoice } from '../../../../packages/adapters/stripeCreditSubscriptions.js';
import { withDeliveryLog } from '../../../../lib/webhookDelivery.js';
import { limitRequestBody } from '../../../../lib/requestBodyLimit.js';
import { handlePublishPlanEvent, handlePublishPlanCharge } from '../../../../lib/social/publishPlanWebhook.js';
import { publishPlansEnabled } from '../../../../lib/social/publishFeature.js';

const SOURCE = 'billing:stripe';
const LOG = '[stripe-webhook]';
const EVENT_ID_RE = /^evt_[A-Za-z0-9_]{1,250}$/;
const PAYMENT_INTENT_RE = /^pi_[A-Za-z0-9_]{1,250}$/;
// Cinema Pass (ADR-0057 Phase 2): subscription lifecycle, plus charges on a
// subscription invoice, which belong to a Pass and never to a Top-up.
const PASS_TYPES = new Set(['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.trial_will_end', 'invoice.paid', 'invoice.payment_failed']);
const PASS_REFUSED = new Set(['PASS_NOT_FOUND', 'PASS_MISMATCH', 'INVALID_EVENT', 'INVALID_SUBSCRIPTION']);
const SUBSCRIPTION_RE = /^sub_[A-Za-z0-9_]{1,250}$/;
const INVOICE_RE = /^in_[A-Za-z0-9_]{1,250}$/;
const CHARGE_RE = /^ch_[A-Za-z0-9_]{1,250}$/;
// A delayed payment method completes the session before the money arrives:
// that checkout.session.completed carries payment_status "unpaid" and is
// recorded without a credit. The credit then follows
// checkout.session.async_payment_succeeded, re-read from Stripe like any
// completed session (ADR-0031, amendment 2026-10-10). async_payment_failed is
// recorded so the retry queue drains; the Top-up stays pending and expires.
const CHECKOUT_TYPES = new Set(['checkout.session.completed', 'checkout.session.async_payment_succeeded']);
const HANDLED = new Set([...CHECKOUT_TYPES, 'checkout.session.async_payment_failed', 'charge.refunded', 'charge.dispute.created', 'charge.dispute.closed', ...PASS_TYPES]);
// Paid orders we took money for but must not grant: an Operator refunds them.
const FLAGGED = new Set(['ALREADY_CREDITED', 'VARIANT_MISMATCH', 'AMOUNT_MISMATCH', 'CURRENCY_MISMATCH']);
// Final refusals a redelivery cannot change.
const REFUSED = new Set(['TOP_UP_NOT_FOUND', 'ORDER_ALREADY_USED', 'INVALID_ORDER_ID']);
const REFUND_REFUSED = new Set(['ORDER_NOT_FOUND', 'INVALID_ORDER_ID', 'INVALID_AMOUNT']);
const DISPUTE_REFUSED = new Set(['TOP_UP_NOT_FOUND', 'INVALID_ORDER_ID']);
// Stripe does not order deliveries: a dispute can arrive before the
// checkout.session.completed that credits the charge, and a dispute the Top-up
// is not credited for yet freezes nobody. A pre-credit Top-up dispute is now
// persisted by PaymentIntent (note_top_up_dispute) so credit_top_up Freezes
// when the credit lands (F-06); it is no longer dropped by event age. This
// window is still the "young" threshold the Pass and Publish-plan paths retry
// within while a binding is in flight.
const DISPUTE_RETRY_SECONDS = 3600;

async function handler(req) {
    const cfg = envConfig();
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    const apiKey = process.env.STRIPE_SECRET_KEY;
    if (!cfg.supabaseUrl || !cfg.serviceRoleKey || !secret || !apiKey) {
        return NextResponse.json({ error: 'not_configured' }, { status: 503 });
    }

    const limited = await limitRequestBody(req);
    if (limited.response) return limited.response;
    const raw = new Uint8Array(await limited.request.arrayBuffer());
    let verified;
    try {
        verified = await verifyWebhookSignature(raw, req.headers.get('stripe-signature'), secret);
    } catch (err) {
        console.error(LOG, 'verify threw:', err && err.name);
        return NextResponse.json({ error: 'internal' }, { status: 500 });
    }
    if (!verified) {
        console.error(LOG, 'invalid signature');
        return NextResponse.json({ error: 'invalid_signature' }, { status: 401 });
    }

    let event;
    try {
        event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
    } catch {
        return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
    }
    const type = event && event.type;
    if (!HANDLED.has(type)) return NextResponse.json({ ok: true, ignored: true });

    const eventId = String((event && event.id) ?? '');
    const object = event.data && event.data.object;
    if (!EVENT_ID_RE.test(eventId) || !object || typeof object !== 'object') {
        console.error(LOG, 'signed event without a usable id or object:', type);
        return NextResponse.json({ error: 'invalid_event' }, { status: 400 });
    }
    // The key we hold decides which world this event may come from: a test
    // delivery can never credit a live account, or the other way round.
    const expectLiveMode = apiKey.startsWith('sk_live_');
    if (Boolean(event.livemode) !== expectLiveMode) {
        console.error(LOG, 'event mode mismatch, ignored:', type, eventId);
        return NextResponse.json({ ok: true, ignored: true });
    }

    try {
        const seen = await dedup(cfg, SOURCE, eventId, { type });
        if (seen === 'duplicate') return NextResponse.json({ ok: true, duplicate: true });

        if (PASS_TYPES.has(type)) {
            return await handlePassEvent(cfg, { object, eventId, type, secret, apiKey, expectLiveMode, eventCreated: event.created });
        }
        // A refunded charge on a subscription invoice is a Pass charge. A Dispute
        // names only its charge; handleDispute re-reads it only when no Top-up
        // claims the PaymentIntent, so Top-up disputes never wait on Stripe.
        const refundInvoiceId = typeof object.invoice === 'string' ? object.invoice : object.invoice?.id;
        if (type === 'charge.refunded' && INVOICE_RE.test(String(refundInvoiceId ?? ''))) {
            return await handlePassCharge(cfg, { invoiceId: refundInvoiceId, object, eventId, type, apiKey, expectLiveMode, eventCreated: event.created });
        }
        if (CHECKOUT_TYPES.has(type)) {
            return await handleCheckout(cfg, { object, eventId, secret, apiKey, expectLiveMode });
        }
        if (type === 'checkout.session.async_payment_failed') {
            console.error(LOG, 'delayed payment failed, Top-up stays pending:', object.id);
            await markProcessed(cfg, SOURCE, eventId);
            return NextResponse.json({ ok: true, warn: 'payment_failed' });
        }
        if (type === 'charge.refunded') return await handleRefund(cfg, { object, eventId, secret, apiKey, expectLiveMode, eventCreated: event.created });
        return await handleDispute(cfg, { object, eventId, type, apiKey, expectLiveMode, eventCreated: event.created });
    } catch (err) {
        console.error(LOG, 'processing failed:', eventId, errorReason(err));
        return NextResponse.json({ error: 'internal' }, { status: 500 });
    }
}

// checkout.session.completed: credit the Top-up the session was signed for.
async function handleCheckout(cfg, { object, eventId, secret, apiKey, expectLiveMode }) {
    if (object.metadata?.kind === 'credit_subscription') {
        return await handleCreditSubscriptionCheckout(cfg, { object, eventId, secret, apiKey, expectLiveMode, eventCreated: object.created });
    }
    if (!(await verifyTopUpMetadata(object.metadata, secret))) {
        console.error(LOG, 'session without our Top-up signature, not credited:', object.id);
        await markProcessed(cfg, SOURCE, eventId);
        return NextResponse.json({ ok: true, warn: 'session_not_creditable' });
    }

    const fetched = await fetchSession(object.id, { fetch: fetch.bind(globalThis), apiKey });
    if (!fetched.ok) {
        console.error(LOG, 'session re-fetch failed:', object.id, resultReason(fetched.error));
        return NextResponse.json({ error: 'session_fetch_failed' }, { status: 503 });
    }
    const interp = interpretSession(fetched.session, { expectLiveMode });
    if (!interp.ok) {
        // Not ours, wrong mode, or never paid: nothing to credit, ever.
        console.error(LOG, 'session not creditable:', object.id, resultReason(interp.error));
        await markProcessed(cfg, SOURCE, eventId);
        return NextResponse.json({ ok: true, warn: 'session_not_creditable' });
    }
    const o = interp.order;

    const res = await rpc('credit_top_up', {
        p_top_up_id: o.topUpId,
        p_order_id: o.orderId,
        p_paid_usd_cents: o.paidCents,
        // credit_top_up compares against the literal 'USD'; Stripe reports 'usd'.
        p_currency: o.currency.toUpperCase(),
        // Stripe prices the session from the Top-up row itself, so there is no
        // variant to match. Left null until a migration drops the check (ADR-0031).
        p_variant_id: null,
    }, cfg);
    if (!res || typeof res.ok !== 'boolean' || (res.ok === false && !FLAGGED.has(res.code) && !REFUSED.has(res.code))) {
        console.error(LOG, 'credit_top_up gave no usable verdict:', o.orderId, res && res.code);
        return NextResponse.json({ error: 'internal' }, { status: 500 });
    }
    if (res.ok === false) {
        const why = FLAGGED.has(res.code) ? 'paid order flagged for Operator refund' : 'order refused';
        console.error(LOG, `${why}:`, res.code, 'order', o.orderId, 'top_up', o.topUpId);
    }
    await markProcessed(cfg, SOURCE, eventId);
    return NextResponse.json({ ok: true });
}

// charge.refunded: claw back the Top-up's share of the CUMULATIVE amount
// refunded so far. The Top-up is found by the charge's PaymentIntent, which is
// what credit_top_up recorded; no user is taken from the payload.
async function handleRefund(cfg, { object, eventId, secret, apiKey, expectLiveMode, eventCreated }) {
    const orderId = String(object.payment_intent ?? '');
    if (!PAYMENT_INTENT_RE.test(orderId)) {
        console.error(LOG, 'charge.refunded without a usable payment intent:', eventId);
        await markProcessed(cfg, SOURCE, eventId);
        return NextResponse.json({ ok: true, warn: 'no_order_id' });
    }
    // Only a hint for the NOT_CREDITED_YET probe below, so it must be ours.
    const topUpId = (await verifyTopUpMetadata(object.metadata, secret)) ? object.metadata.top_up_id : null;

    const res = await rpc('apply_top_up_refund', {
        p_order_id: orderId,
        p_refunded_cents: object.amount_refunded,
        p_total_cents: object.amount,
        p_top_up_id: topUpId,
    }, cfg);
    if (res && res.code === 'NOT_CREDITED_YET') {
        // checkout.session.completed hasn't credited it yet; retry until it has.
        return NextResponse.json({ error: 'not_credited_yet' }, { status: 503 });
    }
    if (res?.code === 'ORDER_NOT_FOUND' && CHARGE_RE.test(String(object.id || ''))) {
        const charge = await fetchCharge(object.id, { fetch: fetch.bind(globalThis), apiKey });
        if (!charge.ok) return NextResponse.json({ error: 'charge_fetch_failed' }, { status: 503 });
        const invoiceId = await invoiceForCharge(charge.charge, { fetch: fetch.bind(globalThis), apiKey });
        if (invoiceId) return await handlePassCharge(cfg, { invoiceId, object, eventId, type: 'charge.refunded', apiKey, expectLiveMode, eventCreated });
    }
    if (!refundVerdict(orderId, res)) return NextResponse.json({ error: 'internal' }, { status: 500 });
    await markProcessed(cfg, SOURCE, eventId);
    return NextResponse.json({ ok: true });
}

// Logs the outcome. False when the result is unusable and the event must be retried.
function refundVerdict(orderId, res) {
    if (!res || typeof res.ok !== 'boolean' || (res.ok === false && !REFUND_REFUSED.has(res.code))) {
        console.error(LOG, 'apply_top_up_refund gave no usable verdict:', orderId, res && res.code);
        return false;
    }
    if (res.ok === false) {
        console.error(LOG, 'refund not applied:', res.code, 'order', orderId);
        return true;
    }
    if (res.shortfall > 0) {
        console.error(LOG, 'refund clawback short:', 'order', orderId, 'taken', res.taken, 'shortfall', res.shortfall);
    }
    if (res.frozen) console.error(LOG, 'account Frozen on refund after generating:', 'order', orderId, 'user', res.user_id);
    return true;
}

// charge.dispute.created Freezes the order's owner; charge.dispute.closed only
// logs (ADR-0019 dispute_resolved). Only the PaymentIntent is taken from the
// payload; the user is the credited Top-up's owner.
async function handleDispute(cfg, { object, eventId, type, apiKey, expectLiveMode, eventCreated }) {
    const orderId = String(object.payment_intent ?? '');
    const reference = String(object.id ?? '').slice(0, 64);
    if (!PAYMENT_INTENT_RE.test(orderId)) {
        console.error(LOG, `${type} without a usable payment intent, not applied:`, reference);
        await markProcessed(cfg, SOURCE, eventId);
        return NextResponse.json({ ok: true, warn: 'no_order_id' });
    }
    if (type === 'charge.dispute.closed') {
        console.error(LOG, 'dispute closed:', 'order', orderId, 'dispute', reference, 'status', String(object.status ?? '').slice(0, 32));
        await markProcessed(cfg, SOURCE, eventId);
        return NextResponse.json({ ok: true });
    }

    const res = await rpc('apply_dispute_event', {
        p_order_id: orderId,
        p_event: 'created',
        p_reference: reference,
    }, cfg);
    if (!res || typeof res.ok !== 'boolean' || (res.ok === false && !DISPUTE_REFUSED.has(res.code))) {
        console.error(LOG, 'apply_dispute_event gave no usable verdict:', orderId, res && res.code);
        return NextResponse.json({ error: 'internal' }, { status: 500 });
    }
    if (res.ok === false && res.code === 'TOP_UP_NOT_FOUND') {
        // No credited Top-up claims this charge. On a subscription invoice it
        // is a Cinema Pass dispute (ADR-0057); a failed re-read throws so
        // Stripe retries.
        const invoiceId = await disputeInvoice(object, apiKey);
        if (invoiceId) return await handlePassCharge(cfg, { invoiceId, object, eventId, type, apiKey, expectLiveMode, eventCreated });
        // Not a Pass charge: a Top-up dispute that arrived before its credit.
        // Persist it by PaymentIntent so the credit, whenever it lands, Freezes
        // the account (F-06). The durable note, not event age, carries the
        // dispute to the credit, so a delayed-settlement payment can no longer
        // credit a disputed charge unflagged.
        const noted = await rpc('note_top_up_dispute', { p_order_id: orderId, p_reference: reference }, cfg);
        if (!noted || noted.ok !== true) {
            console.error(LOG, 'could not persist a pre-credit dispute, retrying:', orderId, noted && noted.code);
            return NextResponse.json({ error: 'dispute_persist_failed' }, { status: 503 });
        }
        console.error(LOG, 'dispute ahead of its credit, persisted for the credit to apply:', 'order', orderId, 'dispute', reference);
        await markProcessed(cfg, SOURCE, eventId);
        return NextResponse.json({ ok: true, pending: true });
    }
    if (res.ok === false) {
        console.error(LOG, `${type} not applied:`, res.code, 'order', orderId);
    } else {
        console.error(LOG, 'account Frozen on dispute:', 'order', orderId, 'user', res.user_id);
    }
    await markProcessed(cfg, SOURCE, eventId);
    return NextResponse.json({ ok: true });
}

// Whether a dispute may still be racing the credit it belongs to. An event
// without a usable timestamp is treated as young: one more retry costs
// nothing, granting credits on a disputed charge costs the pack.
function isYoung(eventCreated, nowSeconds = Math.floor(Date.now() / 1000)) {
    if (!Number.isSafeInteger(eventCreated)) return true;
    return nowSeconds - eventCreated < DISPUTE_RETRY_SECONDS;
}

// ── Cinema Pass (ADR-0057 Phase 2) ──────────────────────────────────────────

// customer.subscription.* and invoice.*: re-read the subscription (the body is
// a pointer), then apply its state to the Pass it names. Only a subscription
// our checkout signed may bind a pending Pass; an unsigned one can still
// update a Pass already bound to it, and an unknown unsigned one is not ours.
async function handlePassEvent(cfg, { object, eventId, type, secret, apiKey, expectLiveMode, eventCreated }) {
    const subscriptionId = type.startsWith('invoice.') ? invoiceSubscriptionId(object)
        : (SUBSCRIPTION_RE.test(String(object.id)) && object.object === 'subscription' ? object.id : null);
    if (!subscriptionId) {
        console.error(LOG, `${type} without a subscription, ignored:`, eventId);
        await markProcessed(cfg, SOURCE, eventId);
        return NextResponse.json({ ok: true, warn: 'no_subscription' });
    }
    const fetched = await fetchSubscription(subscriptionId, { fetch: fetch.bind(globalThis), apiKey });
    if (!fetched.ok) {
        console.error(LOG, 'subscription re-fetch failed:', subscriptionId, resultReason(fetched.error));
        return NextResponse.json({ error: 'subscription_fetch_failed' }, { status: 503 });
    }
    const interp = interpretSubscription(fetched.subscription, { expectLiveMode });
    if (!interp.ok) {
        console.error(LOG, 'subscription not applicable:', subscriptionId, resultReason(interp.error));
        await markProcessed(cfg, SOURCE, eventId);
        return NextResponse.json({ ok: true, warn: 'subscription_not_applicable' });
    }
    const s = interp.subscription;
    const credit = await handleCreditSubscriptionEvent(cfg, { s, object, eventId, type, secret, apiKey, expectLiveMode, eventCreated });
    if (credit) return credit;
    // The trial-ending reminder belongs to the generation plans (ADR-0316); for any other product it is not an event to apply.
    if (type === 'customer.subscription.trial_will_end') {
        await markProcessed(cfg, SOURCE, eventId);
        return NextResponse.json({ ok: true, ignored: true });
    }
    const publish = publishPlansEnabled() ? await handlePublishPlanEvent({
        rpcCall: rpc, cancelSubscriptionNow, cfg,
        stripeConfig: { fetch: fetch.bind(globalThis), apiKey }, subscription: s,
        eventId, type, signingSecret: secret, eventCreated, isYoung,
    }) : null;
    if (publish) { if (publish.ok) await markProcessed(cfg, SOURCE, eventId); return publish; }
    const isPass = await verifyPassMetadata(s.metadata, secret);
    const passId = isPass ? s.metadata.cinema_pass_id : null;
    const res = await rpc('apply_cinema_pass_event', {
        p_event_id: eventId,
        p_type: type,
        p_pass_id: passId,
        p_subscription_id: s.id,
        p_customer_id: s.customerId,
        p_status: s.status,
        p_period_end: s.periodEnd,
        p_cancel_at_period_end: s.cancelAtPeriodEnd,
        p_occurred_at: occurredAt(eventCreated),
    }, cfg);
    if (!res || typeof res.ok !== 'boolean' || (res.ok === false && !PASS_REFUSED.has(res.code))) {
        console.error(LOG, 'apply_cinema_pass_event gave no usable verdict:', subscriptionId, res && res.code);
        return NextResponse.json({ error: 'internal' }, { status: 500 });
    }
    if (res.ok === false && res.code === 'PASS_NOT_FOUND' && passId && isYoung(eventCreated)) {
        // The pending Pass row is written before checkout, so this is a race
        // with a binding in flight, not a missing row. Retry while young.
        console.error(LOG, 'pass event ahead of its binding, retrying:', subscriptionId, passId);
        return NextResponse.json({ error: 'pass_not_bound_yet' }, { status: 503 });
    }
    if (res.ok === false) {
        console.error(LOG, `${type} not applied:`, res.code, 'subscription', subscriptionId);
    } else if (res.flagged) {
        // A second Pass paid while one was live never entitles, so its
        // subscription must stop billing now; the charge itself is an Operator
        // refund. A failed cancel is retried with the event.
        const stop = await cancelSubscriptionNow(s.id, { fetch: fetch.bind(globalThis), apiKey });
        if (!stop.ok) {
            console.error(LOG, 'flagged Pass subscription cancel failed, retrying:', subscriptionId, resultReason(stop.error));
            return NextResponse.json({ error: 'flagged_cancel_failed' }, { status: 503 });
        }
        console.error(LOG, 'second Pass paid while one was live, subscription cancelled, flagged for Operator refund:', 'subscription', subscriptionId, 'pass', res.pass_id);
    }
    await markProcessed(cfg, SOURCE, eventId);
    return NextResponse.json({ ok: true });
}

// The invoice a Dispute's charge was for, or null when the charge is not on
// an invoice (a Top-up). A re-read that fails throws, so Stripe retries.
async function disputeInvoice(object, apiKey) {
    if (!CHARGE_RE.test(String(object.charge ?? ''))) return null;
    const fetched = await fetchCharge(object.charge, { fetch: fetch.bind(globalThis), apiKey });
    if (!fetched.ok) throw new Error(`charge re-fetch failed: ${fetched.error}`);
    return invoiceForCharge(fetched.charge, { fetch: fetch.bind(globalThis), apiKey });
}

// charge.refunded on a Pass invoice ends the Pass; charge.dispute.created
// ends it and Freezes the account (ADR-0019); charge.dispute.closed only logs.
async function handlePassCharge(cfg, { invoiceId, object, eventId, type, apiKey, expectLiveMode, eventCreated }) {
    const reference = String(object.id ?? '').slice(0, 64);
    if (type === 'charge.dispute.closed') {
        console.error(LOG, 'pass dispute closed:', 'invoice', invoiceId, 'dispute', reference, 'status', String(object.status ?? '').slice(0, 32));
        await markProcessed(cfg, SOURCE, eventId);
        return NextResponse.json({ ok: true });
    }
    const invoice = await fetchCreditInvoice(invoiceId, { fetch: fetch.bind(globalThis), apiKey });
    if (!invoice) {
        console.error(LOG, 'invoice re-fetch failed:', invoiceId);
        return NextResponse.json({ error: 'invoice_fetch_failed' }, { status: 503 });
    }
    const subscriptionId = invoiceSubscriptionId(invoice);
    if (!subscriptionId) {
        console.error(LOG, `${type} on an invoice without a subscription, ignored:`, invoiceId);
        await markProcessed(cfg, SOURCE, eventId);
        return NextResponse.json({ ok: true, warn: 'no_subscription' });
    }
    const credit = await handleCreditSubscriptionCharge(cfg, { invoice, object, eventId, type, apiKey, expectLiveMode, eventCreated });
    if (credit) return credit;
    const publish = publishPlansEnabled() ? await handlePublishPlanCharge({
        rpcCall: rpc, cfg, stripeSubscriptionId: subscriptionId, eventId, type,
        reference, eventCreated,
    }) : null;
    if (publish) { if (publish.ok) await markProcessed(cfg, SOURCE, eventId); return publish; }
    const res = await rpc('end_cinema_pass', {
        p_subscription_id: subscriptionId,
        p_event_id: eventId,
        p_reason: type === 'charge.refunded' ? 'refunded' : 'disputed',
        p_reference: reference,
        p_occurred_at: occurredAt(eventCreated),
    }, cfg);
    if (!res || typeof res.ok !== 'boolean' || (res.ok === false && !PASS_REFUSED.has(res.code))) {
        console.error(LOG, 'end_cinema_pass gave no usable verdict:', subscriptionId, res && res.code);
        return NextResponse.json({ error: 'internal' }, { status: 500 });
    }
    if (res.ok === false && res.code === 'PASS_NOT_FOUND' && isYoung(eventCreated)) {
        return NextResponse.json({ error: 'pass_not_bound_yet' }, { status: 503 });
    }
    if (res.ok === false) {
        console.error(LOG, `${type} not applied to a Pass:`, res.code, 'subscription', subscriptionId);
    } else if (res.frozen) {
        console.error(LOG, 'account Frozen on Pass dispute:', 'subscription', subscriptionId, 'user', res.user_id);
    }
    await markProcessed(cfg, SOURCE, eventId);
    return NextResponse.json({ ok: true });
}

function occurredAt(eventCreated) {
    return new Date(Number.isSafeInteger(eventCreated) && eventCreated > 0 ? eventCreated * 1000 : Date.now()).toISOString();
}

// Every delivery and its answer is logged for /app/admin/webhooks (ADR-0083).
export const POST = withDeliveryLog('stripe', handler);
