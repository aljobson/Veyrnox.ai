import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { register } from 'node:module';
import { observeRecovery } from '../lib/recoveryHealth.js';
import { runScheduledBackfill } from '../lib/scheduledBackfill.js';
register('data:text/javascript,' + encodeURIComponent(
    `export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }`,
));
const { POST } = await import('../app/api/admin/top-up-backfill/route.js');

// The cron path as worker.js runs it: observeRecovery -> runScheduledBackfill -> the real route. Only the network is faked.
const SECRET = 'whsec_test_only';
const env = { RECOVERY_HEALTH_ENABLED: 'true', PUBLIC_HOST: 'https://veyrnox.test', TOP_UP_BACKFILL_TOKEN: 'cron-test-only' };
Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-only',
    STRIPE_SECRET_KEY: 'sk_test_only', STRIPE_WEBHOOK_SECRET: SECRET, TOP_UP_BACKFILL_TOKEN: env.TOP_UP_BACKFILL_TOKEN });

const ROWS = ['0b6f3c1e-8d2a-4f5b-9c7e-1a2b3c4d5e6f', '1c7a4d2f-9e3b-4a6c-8d8f-2b3c4d5e6f70']
    .map((id, i) => ({ top_up_id: id, order_id: 'cs_test_' + String(i).repeat(40), order_identifier: null }));
const down = () => Response.json({ message: 'unavailable' }, { status: 500 });
const signature = (id, secret) => createHmac('sha256', secret).update(`top_up:${id}`).digest('hex');

function stripeSession(row, over = {}, secret = SECRET) {
    return { id: row.order_id, object: 'checkout.session', mode: 'payment', livemode: false, client_reference_id: row.top_up_id,
        metadata: { top_up_id: row.top_up_id, top_up_sig: signature(row.top_up_id, secret) },
        payment_status: 'paid', payment_intent: 'pi_' + row.top_up_id.slice(0, 8), amount_subtotal: 2500, amount_total: 3000,
        currency: 'usd', ...over };
}

async function cronRun({ rows = ROWS, session = stripeSession, stripe, credit, close } = {}) {
    const reports = [], original = { fetch: globalThis.fetch, error: console.error };
    const ok = () => Response.json({ ok: true });
    globalThis.fetch = async (url) => {
        const path = new URL(url).pathname;
        if (path.endsWith('/next_top_up_backfill_batch')) return Response.json(rows);
        if (path.endsWith('/credit_top_up')) return (credit ?? ok)();
        if (path.endsWith('/close_top_up_return')) return (close ?? ok)();
        const row = rows.find((r) => path === '/v1/checkout/sessions/' + r.order_id);
        if (!row) throw new Error('unexpected call: ' + path);
        return stripe ? stripe() : Response.json(session(row));
    };
    console.error = () => {};
    let body;
    const app = async (req) => { const res = await POST(req); body = await res.clone().json(); return res; };
    try {
        await observeRecovery('top_up_backfill', () => runScheduledBackfill(app, env, {}), env, async (_rpc, args) => reports.push(args));
    } finally { globalThis.fetch = original.fetch; console.error = original.error; }
    assert.equal(reports.length, 1);
    assert.equal(reports[0].p_task, 'top_up_backfill');
    return { healthy: reports[0].p_ok, body };
}

test('a run where every credit_top_up call throws reports the backfill unhealthy', async () => {
    const { healthy, body } = await cronRun({ credit: down });
    assert.equal(body.checked, 2);
    assert.equal(body.credited, 0);
    assert.equal(healthy, false);
});

test('one failed credit is unhealthy even when the rest of the batch is credited', async () => {
    let calls = 0;
    const { healthy, body } = await cronRun({ credit: () => (calls++ ? Response.json({ ok: true }) : down()) });
    assert.equal(body.credited, 1);
    assert.equal(healthy, false);
});

test('a failed Stripe read, an unusable credit answer and a failed close are unhealthy', async () => {
    const rows = ROWS.slice(0, 1);
    for (const [name, fault] of Object.entries({
        'Stripe key refused': { stripe: () => Response.json({ error: {} }, { status: 401 }) },
        'Stripe down': { stripe: down },
        'Stripe rate limit': { stripe: () => Response.json({ error: {} }, { status: 429 }) },
        'Stripe unreachable': { stripe: () => { throw new Error('offline'); } },
        'credit without a verdict': { credit: () => Response.json(null) },
        'close without a verdict': { close: () => Response.json(null) },
        'close down': { close: down },
    })) assert.equal((await cronRun({ rows, ...fault })).healthy, false, name);
});

test('a paid session our own settings cannot accept is unhealthy', async () => {
    const rows = ROWS.slice(0, 1);
    for (const [name, session] of Object.entries({
        'signing secret changed': (row) => stripeSession(row, {}, 'whsec_previous'),
        'test and live mode mixed up': (row) => stripeSession(row, { livemode: true }),
        'no payment intent': (row) => stripeSession(row, { payment_intent: null }),
        'no amount': (row) => stripeSession(row, { amount_subtotal: null }),
    })) assert.equal((await cronRun({ rows, session })).healthy, false, name);
});

test('normal waiting and normal work stay healthy', async () => {
    const rows = ROWS.slice(0, 1);
    for (const [name, run] of Object.entries({
        'nothing due': { rows: [] },
        'credited': { rows },
        'not paid yet': { rows, session: (row) => stripeSession(row, { payment_status: 'unpaid', payment_intent: null }) },
        'not paid, signed with an earlier secret': { rows, session: (row) => stripeSession(row, { payment_status: 'unpaid' }, 'whsec_previous') },
        // A buyer can record any session id against their own Top-up, so this must not be able to raise the alarm.
        'a paid subscription session, never a Top-up': { rows, session: (row) => stripeSession(row, { mode: 'subscription' }) },
        'session unknown to Stripe': { rows, stripe: () => Response.json({ error: {} }, { status: 404 }) },
        // The buyer came back again between the batch read and the close; the newer return is queued on its own.
        'return replaced before the close': { rows, close: () => Response.json({ ok: false, code: 'NOT_CURRENT' }) },
        'flagged for an operator refund': { rows, credit: () => Response.json({ ok: false, code: 'AMOUNT_MISMATCH', flagged: true }) },
    })) assert.equal((await cronRun(run)).healthy, true, name);
});

test('a session that is not paid yet is still counted in retry and the response keeps its fields', async () => {
    const { body } = await cronRun({ rows: ROWS.slice(0, 1), session: (row) => stripeSession(row, { payment_status: 'unpaid' }) });
    const { errors, ...existing } = body;
    assert.deepEqual(existing, { checked: 1, credited: 0, idempotent: 0, flagged: 0, refused: 0, skipped: 0, retry: 1, stopped: null, sweep: null });
    assert.equal(errors, 0);
});
