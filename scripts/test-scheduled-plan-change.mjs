#!/usr/bin/env node
// 0774: a plan change that is only scheduled (PRODUCT_CHANGE) changes nothing until the payment for it arrives.
// Runs against the disposable full migration replay and rolls every fixture back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const STARTER = 2000;
const PLUS = 6200;
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const rpc = async (sql, args = []) => (await one(`SELECT ${sql} AS r`, args)).r;
const hex = () => randomUUID().replaceAll('-', '');
const at = (days) => new Date(Date.now() + days * 86400000).toISOString();

async function user() {
    const auth = randomUUID();
    await q('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@example.invalid`]);
    const id = (await one('SELECT id FROM public.users WHERE auth_id=$1', [auth])).id;
    const customer = (await rpc('public.get_or_create_store_customer($1)', [auth])).rc_customer_id;
    // Sign-up credits are not under test: measure every balance from here.
    const start = (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [id])).balance;
    return { id, customer, start };
}
// `day` orders the events; they all lie in the past so none is refused as a future event.
const event = (u, otx, action, type, day, { id = `evt_${hex()}`, period = 'annual', plan = 'starter' } = {}) => rpc(
    'public.apply_store_generation_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [u.customer, 'ios', `ai.veyrnox.generation.${plan}.${period}`, otx, id, action, type,
        at(day - 20 + (period === 'annual' ? 365 : 30)), at(day - 20), null]);
const sub = (otx) => one(
    'SELECT plan_id, price_usd_cents, credits, status, current_period_end, cancel_at_period_end FROM public.credit_subscriptions WHERE store_original_transaction_id=$1', [otx]);
const credits = async (u) => (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [u.id])).balance - u.start;
const sweep = () => rpc('public.grant_due_yearly_cycles()');
/** Move the plan `months` on: its anchor falls back, and the month that was running has ended. */
async function later(u, otx, months) {
    await q('UPDATE public.credit_subscriptions SET cycle_anchor = cycle_anchor - make_interval(months => $2) WHERE store_original_transaction_id=$1', [otx, months]);
    await q("UPDATE public.credit_balances SET subscription_expires_at = now() - interval '1 hour' WHERE user_id=$1", [u.id]);
}
const reconcile = async (...users) => {
    for (const fn of ['reconcile_subscription_credits', 'reconcile_free_credits', 'reconcile_balances']) {
        assert.deepEqual(await q(`SELECT * FROM public.${fn}() WHERE user_id = ANY($1)`, [users.map((u) => u.id)]), [], fn);
    }
};
async function yearly(plan = 'starter') {
    const u = await user(); const otx = `otx_${hex()}`;
    const first = await event(u, otx, 'activate', 'initial_purchase', 1, { plan });
    assert.equal(first.ok, true, JSON.stringify(first));
    return { u, otx };
}

const paid = ({ plan_id, price_usd_cents, credits: n, current_period_end }) => ({ plan_id, price_usd_cents, credits: n, end: current_period_end.toISOString() });

const cases = {
    async 'a lower plan scheduled for next year leaves the paid year as it is'() {
        const { u, otx } = await yearly('plus');
        const before = paid(await sub(otx));
        const change = await event(u, otx, 'activate', 'product_change', 2, { plan: 'starter' });
        assert.deepEqual([change.ok, change.status, change.granted], [true, 'active', 0]);
        assert.deepEqual(paid(await sub(otx)), before);
        await later(u, otx, 1);
        await sweep();
        assert.equal(await credits(u), PLUS, 'the month was paid for at the Plus rate');
        await reconcile(u);
    },
    async 'a higher plan that is only scheduled grants nothing extra'() {
        const { u, otx } = await yearly('starter');
        await event(u, otx, 'activate', 'product_change', 2, { plan: 'plus' });
        await later(u, otx, 1);
        await sweep();
        assert.equal(await credits(u), STARTER);
        await reconcile(u);
    },
    async 'a change from yearly to monthly waits for its payment'() {
        const { u, otx } = await yearly('plus');
        await event(u, otx, 'activate', 'product_change', 2, { plan: 'starter', period: 'monthly' });
        await later(u, otx, 1);
        await sweep();
        assert.equal(await credits(u), PLUS);
        const renewal = await event(u, otx, 'activate', 'renewal', 19, { plan: 'starter', period: 'monthly' });
        assert.deepEqual([renewal.granted, (await sub(otx)).plan_id], [STARTER, 'starter-monthly']);
        assert.equal(await credits(u), STARTER, 'no rollover');
        await reconcile(u);
    },
    async 'an immediate upgrade is credited once, whichever of its two events comes first'() {
        for (const [change, renewal, changeFirst] of [[2, 2.01, true], [2.01, 2, true], [2, 2.01, false], [2.01, 2, false]]) {
            const { u, otx } = await yearly('starter');
            const send = [
                () => event(u, otx, 'activate', 'product_change', change, { plan: 'plus' }),
                () => event(u, otx, 'activate', 'renewal', renewal, { plan: 'plus' }),
            ];
            for (const f of changeFirst ? send : send.reverse()) assert.equal((await f()).ok, true);
            const s = await sub(otx);
            assert.deepEqual([s.plan_id, await credits(u)], ['plus-yearly', PLUS]);
            await reconcile(u);
        }
    },
    async 'a change notice does not shorten the period that was just paid for'() {
        const { u, otx } = await yearly('starter');
        await event(u, otx, 'activate', 'renewal', 2, { plan: 'plus' });
        const before = paid(await sub(otx));
        // Its expiry is the old plan's, so it is earlier than the new one.
        await event(u, otx, 'activate', 'product_change', 3, { plan: 'plus', period: 'monthly' });
        assert.deepEqual(paid(await sub(otx)), before);
    },
    async 'a change notice does not make an unpaid plan active'() {
        const { u, otx } = await yearly('plus');
        await event(u, otx, 'past_due', 'billing_issue', 2, { plan: 'plus' });
        assert.equal((await event(u, otx, 'activate', 'product_change', 3, { plan: 'starter' })).status, 'past_due');
        assert.equal((await sub(otx)).status, 'past_due');
    },
    async 'a scheduled change turns renewal back on, because the plan will renew'() {
        const { u, otx } = await yearly('plus');
        await event(u, otx, 'cancel_at_period_end', 'cancellation', 2);
        await event(u, otx, 'activate', 'product_change', 3, { plan: 'starter' });
        assert.equal((await sub(otx)).cancel_at_period_end, false);
    },
    async 'a refund after a scheduled change takes back the paid plan'() {
        const { u, otx } = await yearly('plus');
        await event(u, otx, 'activate', 'product_change', 2, { plan: 'starter' });
        await later(u, otx, 1);
        await sweep();
        await event(u, otx, 'refund', 'cancellation', 3, { plan: 'plus' });
        assert.equal(await credits(u), 0);
        await reconcile(u);
    },
};

let failed = 0;
try {
    for (const [name, run] of Object.entries(cases)) {
        await c.query('BEGIN');
        try {
            await run();
            console.log(`ok   ${name}`);
        } catch (err) {
            failed += 1;
            console.error(`FAIL ${name}\n     ${String(err.message).split('\n').slice(0, 12).join('\n     ')}`);
        } finally {
            await c.query('ROLLBACK');
        }
    }
} finally {
    await c.end();
}
console.log(`scheduled plan changes: ${Object.keys(cases).length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
