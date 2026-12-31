#!/usr/bin/env node
// 0785: a store payment that reaches us after a newer notice about the same plan is still credited, once.
// Runs against the disposable full migration replay and rolls every fixture back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const STARTER_WEEK = 460;
const PLUS_WEEK = 1430;
const STARTER_MONTH = 2000;
const DAY_MS = 86400000;
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const rpc = async (sql, args = []) => (await one(`SELECT ${sql} AS r`, args)).r;
const hex = () => randomUUID().replaceAll('-', '');
const NOW = Date.now();
const at = (days) => new Date(NOW + days * DAY_MS).toISOString();

async function user() {
    const auth = randomUUID();
    await q('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@example.invalid`]);
    const id = (await one('SELECT id FROM public.users WHERE auth_id=$1', [auth])).id;
    const customer = (await rpc('public.get_or_create_store_customer($1)', [auth])).rc_customer_id;
    // Sign-up credits are not under test: measure every balance from here.
    const start = (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [id])).balance;
    return { id, customer, start };
}
/** `occurred` is when the store event happened and `ends` when its period ends, both in days from now. */
const event = (u, otx, action, type, { occurred, ends, id = `evt_${hex()}`, plan = 'starter', period = 'weekly' }) => rpc(
    'public.apply_store_generation_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [u.customer, 'ios', `ai.veyrnox.generation.${plan}.${period}`, otx, id, action, type, at(ends), at(occurred), null]);
const sub = (otx) => one(
    'SELECT user_id, plan_id, status, cancel_at_period_end, current_period_end FROM public.credit_subscriptions WHERE store_original_transaction_id=$1', [otx]);
const credits = async (u) => (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [u.id])).balance - u.start;
const grants = async (u) => (await one("SELECT count(*)::int n FROM public.ledger_entries WHERE user_id=$1 AND reason LIKE 'grant:subscription:%'", [u.id])).n;
const reconcile = async (...users) => {
    for (const fn of ['reconcile_subscription_credits', 'reconcile_free_credits', 'reconcile_balances']) {
        assert.deepEqual(await q(`SELECT * FROM public.${fn}() WHERE user_id = ANY($1)`, [users.map((u) => u.id)]), [], fn);
    }
};

const NEW_END = 6.9;
const RENEWED = { occurred: -0.1, ends: NEW_END };
const AFTER = { occurred: -0.05, ends: NEW_END };
/** A paid week that has just ended, with 100 of its credits spent. The next payment is RENEWED. */
async function weekPaid(plan = 'starter') {
    const u = await user(); const otx = `otx_${hex()}`;
    assert.equal((await event(u, otx, 'activate', 'initial_purchase', { occurred: -7.1, ends: 0.01, plan })).ok, true);
    const spent = await rpc("public.ledger_debit($1, $2, $3, 'debit:generation', 'seedance-2.0-fast', '{}'::jsonb)", [u.id, randomUUID(), 100]);
    assert.equal(spent.ok, true);
    return { u, otx };
}

const cases = {
    async 'a renewal that arrives after "renewal off" is credited, and the plan still ends'() {
        const { u, otx } = await weekPaid();
        await event(u, otx, 'cancel_at_period_end', 'cancellation', AFTER);
        const renewal = await event(u, otx, 'activate', 'renewal', RENEWED);
        assert.deepEqual([renewal.stale, renewal.granted, renewal.status], [false, STARTER_WEEK, 'active']);
        assert.deepEqual([await credits(u), await grants(u)], [STARTER_WEEK, 2], 'last week does not roll over');
        const s = await sub(otx);
        assert.deepEqual([s.status, s.cancel_at_period_end, s.current_period_end.toISOString()], ['active', true, at(NEW_END)]);
        await reconcile(u);
    },
    async 'both orders end the same'() {
        const results = [];
        for (const late of [false, true]) {
            const { u, otx } = await weekPaid();
            const send = [
                () => event(u, otx, 'activate', 'renewal', RENEWED),
                () => event(u, otx, 'cancel_at_period_end', 'cancellation', AFTER),
            ];
            for (const f of late ? send.reverse() : send) await f();
            const { user_id: _, ...plan } = await sub(otx);
            results.push({ plan, credits: await credits(u), grants: await grants(u) });
        }
        assert.deepEqual(results[1], results[0]);
    },
    async 'the same late renewal delivered twice is credited once'() {
        const { u, otx } = await weekPaid(); const id = `evt_${hex()}`;
        await event(u, otx, 'cancel_at_period_end', 'cancellation', AFTER);
        await event(u, otx, 'activate', 'renewal', { ...RENEWED, id });
        assert.equal((await event(u, otx, 'activate', 'renewal', { ...RENEWED, id })).idempotent, true);
        assert.deepEqual([await credits(u), await grants(u)], [STARTER_WEEK, 2]);
        await reconcile(u);
    },
    async 'a renewal that arrives after renewal went off and on again is credited, and the plan goes on'() {
        const { u, otx } = await weekPaid();
        await event(u, otx, 'cancel_at_period_end', 'cancellation', AFTER);
        await event(u, otx, 'activate', 'uncancellation', { ...AFTER, occurred: -0.02 });
        assert.equal((await event(u, otx, 'activate', 'renewal', RENEWED)).granted, STARTER_WEEK);
        assert.deepEqual([await credits(u), (await sub(otx)).cancel_at_period_end], [STARTER_WEEK, false]);
        await reconcile(u);
    },
    async 'a late upgrade payment takes the new plan and its credits'() {
        const { u, otx } = await weekPaid();
        await event(u, otx, 'cancel_at_period_end', 'cancellation', { ...AFTER, plan: 'plus' });
        assert.equal((await event(u, otx, 'activate', 'renewal', { ...RENEWED, plan: 'plus' })).granted, PLUS_WEEK);
        const s = await sub(otx);
        assert.deepEqual([await credits(u), s.plan_id, s.cancel_at_period_end], [PLUS_WEEK, 'plus-weekly', true]);
        await reconcile(u);
    },
    async 'a late upgrade payment is credited, though a newer notice already named the new plan'() {
        for (const [period, ends] of [['monthly', 27], ['annual', 362]]) {
            const u = await user(); const otx = `otx_${hex()}`;
            await event(u, otx, 'activate', 'initial_purchase', { occurred: -3, ends, period });
            await event(u, otx, 'activate', 'uncancellation', { ...AFTER, plan: 'plus' });
            assert.equal((await event(u, otx, 'activate', 'renewal', { ...RENEWED, plan: 'plus' })).granted, PLUS_WEEK, period);
            await rpc('public.grant_due_yearly_cycles()');
            assert.deepEqual([await credits(u), await grants(u), (await sub(otx)).plan_id], [PLUS_WEEK, 2, 'plus-weekly'], period);
            await reconcile(u);
        }
    },
    async 'a "renewal off" stamped at the same moment as the payment stands, whichever comes first'() {
        for (const late of [false, true]) {
            const { u, otx } = await weekPaid();
            const send = [
                () => event(u, otx, 'activate', 'renewal', RENEWED),
                () => event(u, otx, 'cancel_at_period_end', 'cancellation', RENEWED),
            ];
            for (const f of late ? send.reverse() : send) await f();
            assert.deepEqual([await credits(u), await grants(u), (await sub(otx)).cancel_at_period_end], [STARTER_WEEK, 2, true]);
            await reconcile(u);
        }
    },
    async 'a late payment for a plan that had lapsed brings it back, still set to end'() {
        const { u, otx } = await weekPaid();
        await event(u, otx, 'expire', 'expiration', { occurred: -0.2, ends: -0.2 });
        await event(u, otx, 'cancel_at_period_end', 'cancellation', AFTER);
        assert.equal((await event(u, otx, 'activate', 'renewal', RENEWED)).granted, STARTER_WEEK);
        const s = await sub(otx);
        assert.deepEqual([await credits(u), s.status, s.cancel_at_period_end], [STARTER_WEEK, 'active', true]);
        await reconcile(u);
    },
    // A notice settled while the plan was lapsed is recorded with status 'ended', but it is no expiry.
    async 'a notice recorded while the plan was lapsed does not block the late payment'() {
        const { u, otx } = await weekPaid();
        await event(u, otx, 'expire', 'expiration', { occurred: -0.2, ends: -0.2 });
        await event(u, otx, 'cancel_at_period_end', 'cancellation', AFTER);
        await event(u, otx, 'activate', 'uncancellation', { ...AFTER, occurred: -0.02 });
        assert.equal((await event(u, otx, 'activate', 'renewal', RENEWED)).granted, STARTER_WEEK);
        assert.deepEqual([await credits(u), (await sub(otx)).cancel_at_period_end], [STARTER_WEEK, false]);
        await reconcile(u);
    },
    async 'a late yearly renewal starts its new year once'() {
        const u = await user(); const otx = `otx_${hex()}`; const year = { period: 'annual' };
        await event(u, otx, 'activate', 'initial_purchase', { ...year, occurred: -5, ends: 360 });
        // A year on: the first year's last month has ended.
        await q("UPDATE public.credit_balances SET subscription_expires_at = now() - interval '1 hour' WHERE user_id=$1", [u.id]);
        await event(u, otx, 'cancel_at_period_end', 'cancellation', { ...year, occurred: AFTER.occurred, ends: 365 });
        assert.equal((await event(u, otx, 'activate', 'renewal', { ...year, occurred: RENEWED.occurred, ends: 365 })).granted, STARTER_MONTH);
        await rpc('public.grant_due_yearly_cycles()');
        assert.deepEqual([await credits(u), await grants(u), (await sub(otx)).cancel_at_period_end], [STARTER_MONTH, 2, true]);
        await reconcile(u);
    },
    async 'a payment refunded before it arrives is not credited'() {
        const { u, otx } = await weekPaid();
        await event(u, otx, 'refund', 'cancellation', AFTER);
        const before = await credits(u);
        const renewal = await event(u, otx, 'activate', 'renewal', RENEWED);
        assert.deepEqual([renewal.stale, renewal.granted, await credits(u), (await sub(otx)).status], [true, 0, before, 'ended']);
        await reconcile(u);
    },
    async 'a payment the store has already ended is not credited'() {
        const { u, otx } = await weekPaid();
        await event(u, otx, 'expire', 'expiration', { occurred: -0.05, ends: -0.05 });
        const renewal = await event(u, otx, 'activate', 'renewal', RENEWED);
        assert.deepEqual([renewal.stale, renewal.granted, await grants(u), (await sub(otx)).status], [true, 0, 1, 'ended']);
        await reconcile(u);
    },
    async 'an older payment does not replace a newer one'() {
        const { u, otx } = await weekPaid();
        await event(u, otx, 'activate', 'renewal', { occurred: -0.05, ends: 30, period: 'monthly' });
        const older = await event(u, otx, 'activate', 'renewal', RENEWED);
        assert.deepEqual([older.stale, older.granted, await credits(u), (await sub(otx)).plan_id], [true, 0, STARTER_MONTH, 'starter-monthly']);
        await reconcile(u);
    },
    async 'a payment whose period is already over adds nothing'() {
        const u = await user(); const otx = `otx_${hex()}`;
        await event(u, otx, 'activate', 'initial_purchase', { occurred: -9, ends: 0.01 });
        await event(u, otx, 'cancel_at_period_end', 'cancellation', { occurred: -1, ends: -0.5 });
        const renewal = await event(u, otx, 'activate', 'renewal', { occurred: -2, ends: -0.5 });
        assert.deepEqual([renewal.stale, renewal.granted, await grants(u)], [true, 0, 1]);
        await reconcile(u);
    },
    async 'a late free trial or change notice still adds nothing'() {
        const { u, otx } = await weekPaid();
        await event(u, otx, 'cancel_at_period_end', 'cancellation', AFTER);
        for (const type of ['initial_purchase_trial', 'uncancellation', 'product_change']) {
            assert.equal((await event(u, otx, 'activate', type, RENEWED)).granted, 0, type);
        }
        assert.deepEqual([await grants(u), (await sub(otx)).cancel_at_period_end], [1, true]);
        await reconcile(u);
    },
    async 'a late renewal named to a second account moves the plan and is credited there once'() {
        const { u, otx } = await weekPaid(); const second = await user();
        await event(second, otx, 'cancel_at_period_end', 'cancellation', AFTER);
        const renewal = await event(second, otx, 'activate', 'renewal', RENEWED);
        assert.deepEqual([renewal.moved, renewal.granted], [true, STARTER_WEEK]);
        const s = await sub(otx);
        assert.deepEqual([s.user_id, s.cancel_at_period_end, await credits(second), await grants(u)], [second.id, true, STARTER_WEEK, 1]);
        await reconcile(u, second);
    },
    async 'a refund after a late renewal takes back that week'() {
        const { u, otx } = await weekPaid();
        await event(u, otx, 'cancel_at_period_end', 'cancellation', AFTER);
        await event(u, otx, 'activate', 'renewal', RENEWED);
        assert.equal(await credits(u), STARTER_WEEK);
        await event(u, otx, 'refund', 'cancellation', { ...AFTER, occurred: 0 });
        assert.deepEqual([await credits(u), (await sub(otx)).status], [0, 'ended']);
        await reconcile(u);
    },
    async 'Publish keeps the period the late renewal paid for, because the newer notice carries it'() {
        const u = await user(); const otx = `otx_${hex()}`;
        const publish = (action, type, occurred, ends) => rpc('public.apply_store_publish_event($1,$2,$3,$4,$5,$6,$7,$8,$9)',
            [u.customer, 'ios', 'ai.veyrnox.publish.weekly', otx, `evt_${hex()}`, action, type, at(ends), at(occurred)]);
        await publish('activate', 'initial_purchase', -7.1, 0.01);
        await publish('cancel_at_period_end', 'cancellation', AFTER.occurred, NEW_END);
        await publish('activate', 'renewal', RENEWED.occurred, NEW_END);
        const s = await one('SELECT status, current_period_end, cancel_at_period_end FROM public.social_publish_subscriptions WHERE store_original_transaction_id=$1', [otx]);
        assert.deepEqual([s.status, s.current_period_end.toISOString(), s.cancel_at_period_end], ['active', at(NEW_END), true]);
    },
    async 'a browser role cannot apply store events'() {
        const fn = 'public.apply_store_generation_event(text,text,text,text,text,text,text,timestamptz,timestamptz,timestamptz)';
        for (const role of ['anon', 'authenticated']) {
            assert.equal(await rpc("has_function_privilege($1,$2,'EXECUTE')", [role, fn]), false, role);
        }
        assert.equal(await rpc("has_function_privilege('service_role',$1,'EXECUTE')", [fn]), true);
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
console.log(`late store renewals: ${Object.keys(cases).length - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
