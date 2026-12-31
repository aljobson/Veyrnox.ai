#!/usr/bin/env node
// 0776 and 0783: weekly App Store and Google Play plans. A paid week grants its credits once, they end with the week, and a refund takes back
// what is left. The website's plan list leaves weekly out.
// Runs against the disposable full migration replay and rolls every fixture back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const WEEKLY = { lite: 250, starter: 460, plus: 1430 };
const MONTHLY_LITE = 1050;
const MONTHLY_STARTER = 2000;
const MAX_WEBSITE_PLANS = 10;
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
    const start = (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [id])).balance;
    return { id, customer, start, otx: `otx_${hex()}` };
}
/** `ends` is when the paid week ends and `occurred` when the event happened, both in days from now. */
const event = (u, plan, action, type, { ends = 6, occurred = -1, id = `evt_${hex()}`, period = 'weekly' } = {}) => rpc(
    'public.apply_store_generation_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [u.customer, 'ios', `ai.veyrnox.generation.${plan}.${period}`, u.otx, id, action, type, at(ends), at(occurred), null]);
const credits = async (u) => (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [u.id])).balance - u.start;
const grants = async (u) => (await one("SELECT count(*)::int n FROM public.ledger_entries WHERE user_id=$1 AND reason LIKE 'grant:subscription:%'", [u.id])).n;
const reconcile = async (...users) => {
    for (const fn of ['reconcile_subscription_credits', 'reconcile_free_credits', 'reconcile_balances']) {
        assert.deepEqual(await q(`SELECT * FROM public.${fn}() WHERE user_id = ANY($1)`, [users.map((u) => u.id)]), [], fn);
    }
};
async function weekly(plan = 'starter') {
    const u = await user();
    const first = await event(u, plan, 'activate', 'initial_purchase');
    assert.equal(first.ok, true, JSON.stringify(first));
    return u;
}

const cases = {
    async 'each weekly plan grants its own credits, and they end with the week'() {
        for (const [plan, expected] of Object.entries(WEEKLY)) {
            const u = await weekly(plan);
            assert.equal(await credits(u), expected, plan);
            const { subscription_expires_at: ends } = await one('SELECT subscription_expires_at FROM public.credit_balances WHERE user_id=$1', [u.id]);
            assert.ok(ends.getTime() <= NOW + 7 * DAY_MS, `${plan} credits end within the week, not ${ends.toISOString()}`);
            await reconcile(u);
        }
    },
    async 'the same event twice grants once'() {
        const u = await user(); const id = `evt_${hex()}`;
        await event(u, 'starter', 'activate', 'initial_purchase', { id });
        await event(u, 'starter', 'activate', 'initial_purchase', { id });
        assert.deepEqual([await credits(u), await grants(u)], [WEEKLY.starter, 1]);
        await reconcile(u);
    },
    async 'a renewal grants the new week and last week does not roll over'() {
        const u = await weekly('lite');
        await event(u, 'lite', 'activate', 'renewal', { occurred: 0, ends: 13 });
        assert.deepEqual([await credits(u), await grants(u)], [WEEKLY.lite, 2]);
        await reconcile(u);
    },
    async 'a free trial grants no plan credits'() {
        const u = await user();
        const trial = await event(u, 'plus', 'activate', 'initial_purchase_trial', { ends: 2 });
        assert.deepEqual([trial.ok, trial.granted, await grants(u)], [true, 0, 0]);
        await reconcile(u);
    },
    async 'a refund takes back what is left of the week, once'() {
        const u = await weekly('starter');
        const spent = await rpc("public.ledger_debit($1, $2, $3, 'debit:generation', 'seedance-2.0-fast', '{}'::jsonb)", [u.id, randomUUID(), 100]);
        assert.equal(spent.ok, true);
        const refund = { occurred: 0, id: `evt_${hex()}` };
        await event(u, 'starter', 'refund', 'cancellation', refund);
        assert.equal(await credits(u), 0, 'what was left goes back');
        await event(u, 'starter', 'refund', 'cancellation', refund);
        assert.equal(await credits(u), 0, 'a second delivery takes nothing more');
        await reconcile(u);
    },
    // Apple applies an upgrade at once, so the paid week can end before the credits of the plan it replaces.
    async 'an upgrade to a weekly plan is credited, though its week ends before the old month or year'() {
        for (const [period, ends] of [['monthly', 28], ['annual', 363]]) {
            const u = await user();
            await event(u, 'lite', 'activate', 'initial_purchase', { period, ends, occurred: -2 });
            const upgrade = await event(u, 'plus', 'activate', 'renewal', { occurred: 0, ends: 7 });
            assert.deepEqual([upgrade.ok, upgrade.granted, await credits(u)], [true, WEEKLY.plus, WEEKLY.plus], period);
            const plan = await one('SELECT plan_id, cycle_anchor FROM public.credit_subscriptions WHERE store_original_transaction_id=$1', [u.otx]);
            assert.deepEqual(plan, { plan_id: 'plus-weekly', cycle_anchor: null }, period);
            await event(u, 'plus', 'refund', 'cancellation', { occurred: 0.001 });
            assert.equal(await credits(u), 0, `${period}: a refund of the week leaves nothing of either plan`);
            await reconcile(u);
        }
    },
    async 'an upgrade from a yearly plan that is months in ends its running month too'() {
        const u = await user();
        await event(u, 'lite', 'activate', 'initial_purchase', { period: 'annual', ends: 363, occurred: -2 });
        // Three months on: the anchor falls back and the first month has ended, so the sweep credits the running one.
        await q("UPDATE public.credit_subscriptions SET cycle_anchor = cycle_anchor - interval '3 months' WHERE store_original_transaction_id=$1", [u.otx]);
        await q("UPDATE public.credit_balances SET subscription_expires_at = now() - interval '1 hour' WHERE user_id=$1", [u.id]);
        await rpc('public.grant_due_yearly_cycles()');
        assert.equal(await credits(u), MONTHLY_LITE, 'the running month is credited');
        const upgrade = await event(u, 'plus', 'activate', 'renewal', { occurred: 0, ends: 7 });
        assert.deepEqual([upgrade.granted, await credits(u)], [WEEKLY.plus, WEEKLY.plus]);
        await rpc('public.grant_due_yearly_cycles()');
        assert.equal(await credits(u), WEEKLY.plus, 'the old year adds nothing more');
        await reconcile(u);
    },
    async 'a weekly plan changed to monthly takes the monthly credits'() {
        const u = await weekly('starter');
        const change = await event(u, 'starter', 'activate', 'renewal', { period: 'monthly', occurred: 0, ends: 36 });
        assert.deepEqual([change.ok, change.granted, await credits(u)], [true, MONTHLY_STARTER, MONTHLY_STARTER]);
        await reconcile(u);
    },
    async 'the same plan cannot be credited again for a period that is not newer'() {
        const u = await weekly('starter');
        await q('SAVEPOINT repeat');
        await assert.rejects(event(u, 'starter', 'activate', 'renewal', { occurred: 0, ends: 6 }), /PERIOD_NOT_NEWER/);
        await q('ROLLBACK TO SAVEPOINT repeat');
        assert.deepEqual([await credits(u), await grants(u)], [WEEKLY.starter, 1]);
    },
    async 'a weekly plan bought on Google Play is credited once, renewed and refunded like an App Store one'() {
        for (const [plan, expected] of Object.entries(WEEKLY)) {
            const u = await user();
            const play = (id, action, type, ends, occurred) => rpc('public.apply_store_generation_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
                [u.customer, 'android', `ai.veyrnox.generation.${plan}.weekly:weekly`, u.otx, id, action, type, at(ends), at(occurred), null]);
            const id = `evt_${hex()}`;
            assert.equal((await play(id, 'activate', 'initial_purchase', 1, -6)).ok, true, plan);
            assert.equal((await play(id, 'activate', 'initial_purchase', 1, -6)).idempotent, true, plan);
            assert.deepEqual([await credits(u), await grants(u)], [expected, 1], plan);
            assert.equal((await play(`evt_${hex()}`, 'activate', 'renewal', 7, -1)).ok, true, plan);
            assert.deepEqual([await credits(u), await grants(u)], [expected, 2], `${plan} does not roll over`);
            assert.equal((await play(`evt_${hex()}`, 'refund', 'refund', 7, 0)).ok, true, plan);
            assert.equal(await credits(u), 0, plan);
            await reconcile(u);
        }
    },
    async 'a Google Play identifier without its base plan is not mapped, so it credits nobody'() {
        const u = await user();
        const r = await rpc('public.apply_store_generation_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [u.customer, 'android',
            'ai.veyrnox.generation.starter.weekly', u.otx, `evt_${hex()}`, 'activate', 'initial_purchase', at(6), at(-1), null]);
        assert.deepEqual([r.ok, r.code, await credits(u)], [false, 'PLAN_NOT_FOUND', 0]);
    },
    async 'a weekly plan has no monthly schedule, so the yearly sweep never credits it'() {
        const u = await weekly('starter');
        const plan = await one('SELECT cycle_anchor FROM public.credit_subscriptions WHERE store_original_transaction_id=$1', [u.otx]);
        assert.equal(plan.cycle_anchor, null);
        await rpc('public.grant_due_yearly_cycles()');
        assert.deepEqual([await credits(u), await grants(u)], [WEEKLY.starter, 1]);
    },
    async 'the website list leaves weekly out and stays short enough for its reader'() {
        const plans = await rpc('public.list_credit_subscription_plans()');
        assert.ok(plans.length > 0 && plans.length <= MAX_WEBSITE_PLANS, `${plans.length} plans`);
        assert.deepEqual(plans.filter((p) => p.billing_interval === 'week'), []);
    },
    async 'the app list holds only active weekly plans that have a store product'() {
        const listed = async () => (await rpc('public.list_store_weekly_plans()')).map((p) => [p.id, p.billing_interval, p.price_usd_cents, p.credits]);
        assert.deepEqual(await listed(), [['lite-weekly', 'week', 399, WEEKLY.lite], ['starter-weekly', 'week', 699, WEEKLY.starter], ['plus-weekly', 'week', 1999, WEEKLY.plus]]);
        await q("UPDATE public.credit_subscription_plans SET active=false WHERE id='lite-weekly'");
        await q("DELETE FROM public.credit_subscription_store_products WHERE plan_id='plus-weekly'");
        assert.deepEqual((await listed()).map(([id]) => id), ['starter-weekly']);
    },
    async 'a browser role cannot read the app list'() {
        for (const role of ['anon', 'authenticated']) {
            assert.equal(await rpc("has_function_privilege($1,'public.list_store_weekly_plans()','EXECUTE')", [role]), false, role);
        }
    },
};

/** The migration commits its own transaction, so its replay is checked outside the rolled-back cases. */
async function replayChangesNothing() {
    const read = () => q("SELECT id, price_usd_cents, credits, active FROM public.credit_subscription_plans WHERE billing_interval='week' ORDER BY id");
    const before = await read();
    // 0793 goes last: it holds the current store function, which 0776 would otherwise put back for the suites after this one.
    for (const name of ['0776_weekly_store_plans', '0783_weekly_play_store_plans', '0785_late_store_renewal', '0793_expired_store_plan']) {
        await c.query(await readFile(new URL(`../packages/db/schema/supabase/${name}.sql`, import.meta.url), 'utf8'));
    }
    assert.deepEqual(await read(), before);
    assert.deepEqual(before.filter((p) => p.active).map((p) => [p.id, p.credits]),
        [['lite-weekly', WEEKLY.lite], ['plus-weekly', WEEKLY.plus], ['starter-weekly', WEEKLY.starter]]);
}

let failed = 0;
const report = async (name, run) => {
    try {
        await run();
        console.log(`ok   ${name}`);
    } catch (err) {
        failed += 1;
        console.error(`FAIL ${name}\n     ${String(err.message).split('\n').slice(0, 12).join('\n     ')}`);
    }
};
try {
    for (const [name, run] of Object.entries(cases)) {
        await c.query('BEGIN');
        await report(name, run);
        await c.query('ROLLBACK');
    }
    await report('replaying the migration changes nothing', replayChangesNothing);
} finally {
    await c.end();
}
console.log(`weekly store plans: ${Object.keys(cases).length + 1 - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
