#!/usr/bin/env node
// 0773: a yearly store plan is paid once and credited month by month (0383). A refund takes back the month that is
// running, and the paid year's schedule ends with the refund or with a payment for a monthly plan.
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
    'SELECT user_id, status, cycles_granted, cycle_anchor, cycle_key_base FROM public.credit_subscriptions WHERE store_original_transaction_id=$1', [otx]);
const credits = async (u) => (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [u.id])).balance - u.start;
const grants = async (u) => (await one("SELECT count(*)::int n FROM public.ledger_entries WHERE user_id=$1 AND reason LIKE 'grant:subscription:%'", [u.id])).n;
const sweep = () => rpc('public.grant_due_yearly_cycles()');
/** Move the plan `months` on: its anchor falls back, and the month that was running has ended. */
async function later(u, otx, months) {
    await q('UPDATE public.credit_subscriptions SET cycle_anchor = cycle_anchor - make_interval(months => $2) WHERE store_original_transaction_id=$1', [otx, months]);
    await q("UPDATE public.credit_balances SET subscription_expires_at = now() - interval '1 hour' WHERE user_id=$1", [u.id]);
}
const spend = async (u, n) => assert.equal((await rpc(
    "public.ledger_debit($1, $2, $3, 'debit:generation', 'seedance-2.0-fast', '{}'::jsonb)", [u.id, randomUUID(), n])).ok, true);
const reconcile = async (...users) => {
    for (const fn of ['reconcile_subscription_credits', 'reconcile_free_credits', 'reconcile_balances']) {
        assert.deepEqual(await q(`SELECT * FROM public.${fn}() WHERE user_id = ANY($1)`, [users.map((u) => u.id)]), [], fn);
    }
};
/** The sweep needs all three; a refund or a monthly payment leaves none. */
async function scheduleIsClear(otx) {
    const s = await sub(otx);
    assert.deepEqual([s.cycles_granted, s.cycle_anchor, s.cycle_key_base], [0, null, null]);
}
async function yearly(plan = 'starter') {
    const u = await user(); const otx = `otx_${hex()}`;
    const first = await event(u, otx, 'activate', 'initial_purchase', 1, { plan });
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal((await sub(otx)).cycles_granted, 1);
    return { u, otx };
}

const cases = {
    async 'a refund in the first month takes that month back'() {
        const { u, otx } = await yearly();
        assert.equal((await event(u, otx, 'refund', 'cancellation', 2)).status, 'ended');
        assert.equal(await credits(u), 0);
        await reconcile(u);
    },
    async 'a refund in a later month takes back what is left of the running month, once'() {
        const { u, otx } = await yearly();
        await later(u, otx, 3);
        await sweep();
        assert.equal((await sub(otx)).cycles_granted, 4);
        assert.equal(await credits(u), STARTER);
        // Subscription Credits are spent first, so this comes out of the month.
        await spend(u, 100);
        const id = `evt_${hex()}`;
        assert.equal((await event(u, otx, 'refund', 'cancellation', 2, { id })).status, 'ended');
        assert.equal(await credits(u), 0, 'the rest of month 4 goes; other credits stay');
        assert.equal((await event(u, otx, 'refund', 'cancellation', 2, { id })).idempotent, true);
        assert.equal(await credits(u), 0, 'a replay changes nothing');
        await scheduleIsClear(otx);
        await later(u, otx, 1);
        await sweep();
        assert.equal(await credits(u), 0, 'no month follows a refund');
        await reconcile(u);
    },
    async 'a refund with renewal already turned off still takes the running month back'() {
        const { u, otx } = await yearly();
        await event(u, otx, 'cancel_at_period_end', 'cancellation', 2);
        await later(u, otx, 1);
        await sweep();
        assert.equal((await sub(otx)).cycles_granted, 2, 'the paid year goes on');
        await event(u, otx, 'refund', 'cancellation', 3);
        assert.equal(await credits(u), 0);
        await reconcile(u);
    },
    async 'a refund in the last month takes it back'() {
        const { u, otx } = await yearly('plus');
        await later(u, otx, 11);
        await sweep();
        assert.equal((await sub(otx)).cycles_granted, 12);
        assert.equal(await credits(u), PLUS);
        await event(u, otx, 'refund', 'cancellation', 2, { plan: 'plus' });
        assert.equal(await credits(u), 0);
        await reconcile(u);
    },
    async 'a refund naming a second account takes the running month from the account that holds the plan'() {
        const { u, otx } = await yearly(); const other = await user();
        await later(u, otx, 1);
        await sweep();
        await event(other, otx, 'refund', 'cancellation', 2);
        assert.deepEqual([await credits(u), await credits(other)], [0, 0]);
        await reconcile(u, other);
    },
    async 'a monthly plan bought after the refund gets only the month that was paid for'() {
        const { u, otx } = await yearly();
        await event(u, otx, 'refund', 'cancellation', 2);
        await event(u, otx, 'activate', 'renewal', 3, { period: 'monthly' });
        assert.equal(await credits(u), STARTER);
        await later(u, otx, 1);
        await sweep();
        assert.equal(await grants(u), 2, 'one grant for each payment');
        await reconcile(u);
    },
    async 'an event that is not a payment does not restart a refunded year'() {
        const { u, otx } = await yearly();
        await event(u, otx, 'refund', 'cancellation', 2);
        await event(u, otx, 'activate', 'uncancellation', 3);
        await later(u, otx, 1);
        await sweep();
        assert.deepEqual([await credits(u), await grants(u)], [0, 1]);
        await reconcile(u);
    },
    async 'a refund that arrives after the expiry it caused still takes the running month back'() {
        for (const [expired, refunded] of [[2, 3], [3, 2]]) {
            const { u, otx } = await yearly();
            await later(u, otx, 3);
            await sweep();
            await event(u, otx, 'expire', 'expiration', expired);
            assert.equal((await event(u, otx, 'refund', 'cancellation', refunded)).status, 'ended');
            assert.equal(await credits(u), 0);
            await scheduleIsClear(otx);
            await event(u, otx, 'activate', 'uncancellation', 4);
            await later(u, otx, 1);
            await sweep();
            assert.equal(await credits(u), 0, 'a refunded year never starts again');
            await reconcile(u);
        }
    },
    async 'a refund of a monthly plan that arrives after its expiry takes the credits back'() {
        const u = await user(); const otx = `otx_${hex()}`;
        await event(u, otx, 'activate', 'initial_purchase', 1, { period: 'monthly' });
        await event(u, otx, 'expire', 'expiration', 2, { period: 'monthly' });
        await event(u, otx, 'refund', 'cancellation', 2, { period: 'monthly' });
        assert.equal(await credits(u), 0);
        await reconcile(u);
    },
    async 'a refund older than a later event that is not a payment still ends the plan'() {
        const { u, otx } = await yearly();
        await later(u, otx, 3);
        await sweep();
        await event(u, otx, 'cancel_at_period_end', 'cancellation', 4);
        const id = `evt_${hex()}`;
        const refund = await event(u, otx, 'refund', 'cancellation', 2, { id });
        assert.deepEqual([refund.stale, refund.status], [false, 'ended']);
        assert.equal(await credits(u), 0);
        assert.equal((await event(u, otx, 'refund', 'cancellation', 2, { id })).idempotent, true);
        assert.equal((await event(u, otx, 'activate', 'uncancellation', 3)).stale, true, 'events still apply in time order');
        await later(u, otx, 1);
        await sweep();
        assert.equal(await credits(u), 0);
        await reconcile(u);
    },
    async 'a refund older than a newer payment takes nothing from that payment'() {
        const { u, otx } = await yearly();
        await event(u, otx, 'activate', 'renewal', 3);
        const refund = await event(u, otx, 'refund', 'cancellation', 2);
        assert.deepEqual([refund.stale, refund.status], [true, 'active']);
        assert.equal(await credits(u), STARTER);
        await later(u, otx, 1);
        await sweep();
        assert.equal((await sub(otx)).cycles_granted, 2, 'the newer year goes on');
        await reconcile(u);
    },
    async 'a second refund event for the same payment is accepted and takes nothing more'() {
        const { u, otx } = await yearly();
        await later(u, otx, 3);
        await sweep();
        for (const day of [2, 3]) {
            const refund = await event(u, otx, 'refund', 'cancellation', day);
            assert.deepEqual([refund.ok, refund.idempotent, refund.status], [true, false, 'ended']);
            assert.equal(await credits(u), 0);
        }
        await reconcile(u);
    },
    async 'a refund stamped at the same moment as its payment still counts'() {
        const { u, otx } = await yearly();
        await event(u, otx, 'cancel_at_period_end', 'cancellation', 2);
        assert.equal((await event(u, otx, 'refund', 'cancellation', 1)).status, 'ended');
        assert.equal(await credits(u), 0);
        await reconcile(u);
    },
    async 'a refund older than a failed payment still ends the plan'() {
        const { u, otx } = await yearly();
        assert.equal((await event(u, otx, 'past_due', 'billing_issue', 3)).status, 'past_due');
        const refund = await event(u, otx, 'refund', 'cancellation', 2);
        assert.deepEqual([refund.stale, refund.status], [false, 'ended']);
        assert.equal(await credits(u), 0);
        await reconcile(u);
    },
    async 'a refund leaves a flagged plan for an operator'() {
        const { u, otx } = await yearly();
        await q("UPDATE public.credit_subscriptions SET status='flagged' WHERE store_original_transaction_id=$1", [otx]);
        const refund = await event(u, otx, 'refund', 'cancellation', 2);
        assert.deepEqual([refund.stale, refund.status, refund.flagged], [true, 'flagged', true]);
        assert.equal(await credits(u), STARTER);
        await reconcile(u);
    },
    async 'a move from yearly to monthly ends the yearly schedule'() {
        const { u, otx } = await yearly();
        assert.equal((await event(u, otx, 'activate', 'renewal', 2, { period: 'monthly', plan: 'plus' })).granted, PLUS);
        await scheduleIsClear(otx);
        await later(u, otx, 1);
        await sweep();
        assert.equal(await grants(u), 2, 'one grant for each payment');
        await event(u, otx, 'refund', 'cancellation', 3, { period: 'monthly', plan: 'plus' });
        assert.equal(await credits(u), 0);
        await reconcile(u);
    },
    async 'a move from monthly to yearly, and a second paid year, start a new schedule'() {
        const u = await user(); const otx = `otx_${hex()}`;
        await event(u, otx, 'activate', 'initial_purchase', 1, { period: 'monthly' });
        assert.deepEqual([(await sub(otx)).cycles_granted, (await sub(otx)).cycle_anchor], [0, null]);
        await event(u, otx, 'activate', 'renewal', 2);
        await later(u, otx, 1);
        await sweep();
        assert.equal((await sub(otx)).cycles_granted, 2);
        const firstYear = (await sub(otx)).cycle_key_base;
        await event(u, otx, 'activate', 'renewal', 3);
        const second = await sub(otx);
        assert.equal(second.cycles_granted, 1);
        assert.notEqual(second.cycle_key_base, firstYear);
        assert.equal(await credits(u), STARTER, 'no rollover');
        await later(u, otx, 1);
        await sweep();
        await event(u, otx, 'refund', 'cancellation', 4);
        assert.equal(await credits(u), 0);
        await reconcile(u);
    },
    async 'a yearly plan that moves to a second account leaves nothing behind and refunds there'() {
        const { u, otx } = await yearly(); const other = await user();
        await later(u, otx, 2);
        await sweep();
        assert.equal((await event(other, otx, 'activate', 'renewal', 2)).moved, true);
        assert.deepEqual([await credits(u), await credits(other)], [0, STARTER]);
        await later(other, otx, 1);
        await sweep();
        assert.deepEqual([await credits(u), await credits(other)], [0, STARTER]);
        await event(other, otx, 'refund', 'cancellation', 3);
        assert.deepEqual([await credits(u), await credits(other)], [0, 0]);
        await reconcile(u, other);
    },
    async 'credits from another plan bought since are not touched'() {
        const { u, otx } = await yearly();
        await later(u, otx, 1);
        await sweep();
        // The yearly plan's month 2 is replaced by another paid cycle on the same balance.
        await q("UPDATE public.credit_balances SET subscription_expires_at = now() - interval '1 hour' WHERE user_id=$1", [u.id]);
        assert.equal((await rpc('public.subscription_grant($1,$2,$3,$4)', [u.id, 500, at(30), `other_${hex()}`])).ok, true);
        await event(u, otx, 'refund', 'cancellation', 2);
        assert.equal(await credits(u), 500);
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
console.log(`yearly store refunds: ${Object.keys(cases).length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
