#!/usr/bin/env node
// 0774: a plan change notice (PRODUCT_CHANGE) changes no plan until the payment for it arrives, Generation or Publish.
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
const NOW = Date.now();
const at = (days) => new Date(NOW + days * 86400000).toISOString();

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
        at(day - 20 + (period === 'annual' ? 365 : 31)), at(day - 20), null]);
const sub = (otx) => one(
    'SELECT user_id, plan_id, price_usd_cents, credits, status, current_period_end, cancel_at_period_end FROM public.credit_subscriptions WHERE store_original_transaction_id=$1', [otx]);
const PUBLISH_DAYS = { weekly: 7, monthly: 31, annual: 365 };
const publish = (u, otx, action, type, day, { id = `evt_${hex()}`, period = 'weekly', ends = PUBLISH_DAYS[period] } = {}) => rpc(
    'public.apply_store_publish_event($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [u.customer, 'ios', `ai.veyrnox.publish.${period}`, otx, id, action, type, at(day - 20 + ends), at(day - 20)]);
const publishSub = (otx) => one(
    'SELECT user_id, plan_id, price_usd_cents, status, current_period_end, cancel_at_period_end FROM public.social_publish_subscriptions WHERE store_original_transaction_id=$1', [otx]);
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
    async 'a notice does not bring an ended plan back, and the payment that follows is credited'() {
        const { u, otx } = await yearly('starter');
        await event(u, otx, 'expire', 'expiration', 2);
        assert.equal((await event(u, otx, 'activate', 'product_change', 3.01, { plan: 'plus' })).status, 'ended');
        await later(u, otx, 1);
        await sweep();
        assert.equal(await credits(u), STARTER, 'nothing new: the first month is only waiting for its expiry');
        assert.equal((await event(u, otx, 'activate', 'renewal', 3, { plan: 'plus' })).granted, PLUS);
        assert.equal((await sub(otx)).status, 'active');
        await reconcile(u);
    },
    async 'a notice that arrives before its purchase is asked for again'() {
        const u = await user(); const otx = `otx_${hex()}`; const id = `evt_${hex()}`;
        const early = () => event(u, otx, 'activate', 'product_change', 3.01, { plan: 'plus', id });
        assert.equal((await early()).code, 'SUBSCRIPTION_NOT_FOUND');
        assert.equal(await sub(otx), undefined);
        assert.equal((await event(u, otx, 'activate', 'initial_purchase', 3, { plan: 'plus' })).granted, PLUS);
        assert.equal((await early()).ok, true);
        assert.equal((await early()).idempotent, true);
        assert.equal(await credits(u), PLUS);
        await reconcile(u);
    },
    async 'renewal turned off before the change does not count once the change is known'() {
        const { u, otx } = await yearly('plus');
        await event(u, otx, 'activate', 'product_change', 3, { plan: 'starter' });
        assert.equal((await event(u, otx, 'cancel_at_period_end', 'cancellation', 2)).stale, true);
        assert.equal((await sub(otx)).cancel_at_period_end, false);
        assert.equal((await event(u, otx, 'cancel_at_period_end', 'cancellation', 4)).stale, false);
        assert.equal((await sub(otx)).cancel_at_period_end, true, 'turned off afterwards');
        await event(u, otx, 'activate', 'product_change', 3.5, { plan: 'starter' });
        assert.equal((await sub(otx)).cancel_at_period_end, true, 'an older notice does not turn it back on');
    },
    async 'another customer changing plan does not touch this one turning renewal off'() {
        const { u, otx } = await yearly('plus'); const other = await yearly('plus');
        await event(other.u, other.otx, 'activate', 'product_change', 3, { plan: 'starter' });
        assert.equal((await event(u, otx, 'cancel_at_period_end', 'cancellation', 2)).stale, false);
        assert.equal((await sub(otx)).cancel_at_period_end, true);
        const [a, b] = [await user(), await user()]; const [mine, theirs] = [`otx_${hex()}`, `otx_${hex()}`];
        await publish(a, mine, 'activate', 'initial_purchase', 1);
        await publish(b, theirs, 'activate', 'initial_purchase', 1);
        await publish(b, theirs, 'activate', 'product_change', 3, { period: 'annual' });
        assert.equal((await publish(a, mine, 'cancel_at_period_end', 'cancellation', 2)).stale, false);
        assert.equal((await publishSub(mine)).cancel_at_period_end, true);
    },
    async 'a notice naming a second account leaves the plan where it is'() {
        const { u, otx } = await yearly('starter'); const other = await user();
        const change = await event(other, otx, 'activate', 'product_change', 2, { plan: 'plus' });
        assert.deepEqual([change.ok, change.moved, (await sub(otx)).user_id], [true, false, u.id]);
        assert.deepEqual([await credits(u), await credits(other)], [STARTER, 0]);
    },
    async 'Publish: a year that was just paid for keeps its end date, whichever event comes first'() {
        for (const [change, renewal, changeFirst] of [[2, 2.01, true], [2.01, 2, true], [2, 2.01, false], [2.01, 2, false]]) {
            const u = await user(); const otx = `otx_${hex()}`;
            await publish(u, otx, 'activate', 'initial_purchase', 1);
            const send = [
                // The notice carries the end date of the weekly plan it replaces.
                () => publish(u, otx, 'activate', 'product_change', change, { period: 'annual', ends: 6 }),
                () => publish(u, otx, 'activate', 'renewal', renewal, { period: 'annual' }),
            ];
            for (const f of changeFirst ? send : send.reverse()) assert.deepEqual([(await f()).status], ['active']);
            const s = await publishSub(otx);
            assert.deepEqual([s.plan_id, s.current_period_end.toISOString()], ['publish-annual', at(renewal - 20 + 365)]);
        }
    },
    async 'Publish: a scheduled change keeps the paid plan and its price'() {
        const u = await user(); const otx = `otx_${hex()}`;
        await publish(u, otx, 'activate', 'initial_purchase', 1, { period: 'annual' });
        await publish(u, otx, 'cancel_at_period_end', 'cancellation', 2, { period: 'annual' });
        const before = await publishSub(otx);
        assert.equal((await publish(u, otx, 'activate', 'product_change', 4)).stale, false);
        assert.deepEqual(await publishSub(otx), { ...before, cancel_at_period_end: false });
        assert.equal((await publish(u, otx, 'cancel_at_period_end', 'cancellation', 3, { period: 'annual' })).stale, true);
        assert.equal((await publishSub(otx)).cancel_at_period_end, false);
        await publish(u, otx, 'cancel_at_period_end', 'cancellation', 5, { period: 'annual' });
        await publish(u, otx, 'activate', 'product_change', 4.5);
        assert.equal((await publishSub(otx)).cancel_at_period_end, true);
    },
    async 'Publish: a notice does not start, revive or settle a plan'() {
        const u = await user(); const otx = `otx_${hex()}`;
        assert.equal((await publish(u, otx, 'activate', 'product_change', 1)).code, 'SUBSCRIPTION_NOT_FOUND');
        await publish(u, otx, 'activate', 'initial_purchase', 1);
        await publish(u, otx, 'past_due', 'billing_issue', 2);
        assert.equal((await publish(u, otx, 'activate', 'product_change', 3)).status, 'past_due');
        await publish(u, otx, 'expire', 'expiration', 4);
        assert.equal((await publish(u, otx, 'activate', 'product_change', 5.01, { period: 'annual' })).status, 'ended');
        assert.equal((await publishSub(otx)).status, 'ended');
        assert.equal((await publish(u, otx, 'activate', 'renewal', 5, { period: 'annual' })).status, 'active');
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
