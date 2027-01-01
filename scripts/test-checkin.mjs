#!/usr/bin/env node
// Host-only Postgres acceptance. Transaction fixtures roll back; concurrency uses
// an isolated disposable database so no append-only test grants are left behind.
// Each run requires CREATE DATABASE and permission to replay migrations in it.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { checkinConcurrency } from './lib/test-checkin-concurrency.mjs';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const call = async (fn, auth) => (await one(`SELECT public.${fn}($1) AS r`, [auth])).r;
// A paid AI Generation plan: live, in its period, with a payment that granted Credits (0186).
async function plan(id, { status = 'active', ends = '20 days', granted = true } = {}) {
    const { id: sub } = await one(`INSERT INTO public.credit_subscriptions
        (user_id,plan_id,idempotency_key,price_usd_cents,credits,consent_version,status,current_period_end,ended_at)
        SELECT $1,p.id,$2,p.price_usd_cents,p.credits,'terms-v1',$3,now()+$4::interval,CASE WHEN $3='ended' THEN now() END
        FROM public.credit_subscription_plans p ORDER BY p.id LIMIT 1 RETURNING id`, [id, randomUUID(), status, ends]);
    if (granted) await paid(sub);
    return sub;
}
const event = (sub, type, state, ago) => q(`INSERT INTO public.credit_subscription_events(subscription_id,stripe_event_id,type,status,occurred_at)
    VALUES($1,$2,$3,$4,now()-$5::interval)`, [sub, `evt_${randomUUID().replaceAll('-', '')}`, type, state, ago]);
const paid = (sub, ago = '0') => event(sub, 'invoice.paid', 'granted', ago);
const publishPlan = async (id, { ends = '20 days', comp = null } = {}) => (await one(`INSERT INTO public.social_publish_subscriptions
    (user_id,plan_id,idempotency_key,price_usd_cents,consent_version,status,current_period_end,comp_reason,comp_days)
    SELECT $1,p.id,$2,p.price_usd_cents,'terms-v1','active',now()+$3::interval,$4::text,CASE WHEN $4::text IS NULL THEN NULL ELSE 7 END
    FROM public.social_publish_plans p ORDER BY p.id LIMIT 1 RETURNING id`, [id, randomUUID(), ends, comp])).id;
// A plan bought in a store, through the function the webhook calls. Each event is [action, type, days ago, days left of its period].
const STORE = {
    generation: ['apply_store_generation_event', "SELECT store_product_id p FROM public.credit_subscription_store_products WHERE channel='ios' AND store_product_id LIKE '%.monthly' ORDER BY 1 LIMIT 1", ',NULL'],
    publish: ['apply_store_publish_event', "SELECT store_product_id p FROM public.social_publish_store_products WHERE channel='ios' ORDER BY 1 LIMIT 1", ''],
};
async function store(u, family, events, otx = `otx_${randomUUID().replaceAll('-', '')}`) {
    const [fn, product, last] = STORE[family]; const day = n => new Date(Date.now() + n * 86400000);
    const customer = (await call('get_or_create_store_customer', u.auth)).rc_customer_id;
    for (const [action, type, ago, left = 20] of events) {
        const { r } = await one(`SELECT public.${fn}($1,'ios',$2,$3,$4,$5,$6,$7,$8${last}) AS r`,
            [customer, (await one(product)).p, otx, `evt_${randomUUID().replaceAll('-', '')}`, action, type, day(left), day(-ago)]);
        assert.equal(r.ok, true, `${family} ${type}: ${r.code}`);
    }
    return otx;
}
async function user(confirmed = true, member = true) {
    const auth = randomUUID();
    await q('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,$3)', [auth, `${auth}@example.invalid`, confirmed ? new Date() : null]);
    const { id } = await one('SELECT id FROM public.users WHERE auth_id=$1', [auth]);
    assert.notEqual(id, auth, 'exercise Auth UUID versus internal id');
    if (member) await plan(id);
    return { id, auth };
}
const claim = u => call('daily_checkin', u.auth);
const status = u => call('read_checkin_status', u.auth);
const balance = async u => (await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [u.id])).balance;
const seed = (u, streak, days) => q(`INSERT INTO public.checkin_streaks(user_id,streak,last_checkin_date)
    VALUES($1,$2,(now() AT TIME ZONE 'utc')::date - $3::integer)
    ON CONFLICT(user_id) DO UPDATE SET streak=EXCLUDED.streak,last_checkin_date=EXCLUDED.last_checkin_date`, [u.id, streak, days]);
async function refused(role, sql, args = []) {
    await q('SAVEPOINT denied');
    try { await q(`SET LOCAL ROLE ${role}`); await q(sql, args); assert.fail('browser role was allowed'); }
    catch (e) { assert.equal(e.code, '42501'); }
    finally { await q('ROLLBACK TO SAVEPOINT denied'); }
}
try {
    await q('BEGIN');
    await q("SET LOCAL timezone='Pacific/Honolulu'"); // dates must still be UTC
    // 0368 replays twice, then rolls back so the checks below run the current (0796) definitions. 0796 itself replays in place.
    const migration = name => readFile(new URL(`../packages/db/schema/supabase/${name}.sql`, import.meta.url), 'utf8');
    const first0368 = await migration('0368_daily_checkin');
    await q('SAVEPOINT replay'); await q(first0368); await q(first0368); await q('ROLLBACK TO SAVEPOINT replay');
    const current = (await migration('0796_daily_checkin_paying_members')).replace(/^(BEGIN|COMMIT);$/gm, '');
    await q(current); await q(current);

    // Paying members only. Everyone else is told so, and nothing is written.
    const refusals = {
        'no plan': async () => {},
        'a free trial: live, but nothing has been paid': u => plan(u.id, { granted: false }),
        // A store reuses the row when someone comes back, so an old payment is still on it.
        'a free trial on a plan that was paid for before it lapsed': async u => {
            const sub = await plan(u.id, { granted: false });
            await paid(sub, '60 days'); await event(sub, 'expiration', 'ended', '30 days'); await event(sub, 'initial_purchase_trial', 'active', '1 day');
        },
        'a payment that is overdue': u => plan(u.id, { status: 'past_due' }),
        'a plan that ended': u => plan(u.id, { status: 'ended' }),
        'a period that ran out': u => plan(u.id, { ends: '-1 minute' }),
        'a complimentary Publish plan': u => publishPlan(u.id, { comp: 'Given by the owner for acceptance testing' }),
        'a free trial of a Publish plan': u => store(u, 'publish', [['activate', 'initial_purchase_trial', 1, 2]]),
        'a free trial of a Publish plan that was paid for before': u => store(u, 'publish',
            [['activate', 'initial_purchase', 60, -53], ['activate', 'initial_purchase_trial', 1, 2]]),
        // Switching renewal back on makes a plan live again, and is not a payment.
        'a Publish trial switched back on before the store reports its start': u => store(u, 'publish', [['activate', 'uncancellation', 0.1, 2]]),
        ...Object.fromEntries(['generation', 'publish'].flatMap(family => [
            [`a refunded ${family} plan that was switched back on`, u => store(u, family,
                [['activate', 'initial_purchase', 3], ['refund', 'cancellation', 2], ['activate', 'uncancellation', 1]])],
            [`an expired ${family} plan that was switched back on`, u => store(u, family,
                [['activate', 'initial_purchase', 30, 0], ['expire', 'expiration', 2, 0], ['activate', 'uncancellation', 1]])],
        ])),
        'a Publish period that ran out': u => publishPlan(u.id, { ends: '-1 minute' }),
    };
    for (const [why, arrange] of Object.entries(refusals)) {
        const u = await user(true, false); await arrange(u);
        assert.deepEqual(await status(u), { ok: true, eligible: false }, why);
        assert.deepEqual(await claim(u), { ok: false, code: 'MEMBERSHIP_REQUIRED' }, why);
        const before = await balance(u);
        assert.equal((await claim(u)).ok, false, why); assert.equal(await balance(u), before, why);
        assert.deepEqual(await q('SELECT * FROM public.checkin_streaks WHERE user_id=$1', [u.id]), [], why);
        assert.deepEqual(await q("SELECT * FROM public.ledger_entries WHERE user_id=$1 AND reason LIKE 'grant:checkin%'", [u.id]), [], why);
    }
    const publisher = await user(true, false); await publishPlan(publisher.id);
    assert.equal((await status(publisher)).eligible, true);
    assert.equal((await claim(publisher)).credits, 1, 'a paid Publish plan counts');
    for (const family of ['generation', 'publish']) {
        const buyer = await user(true, false); await store(buyer, family, [['activate', 'initial_purchase', 0.1]]);
        assert.equal((await claim(buyer)).credits, 1, `a ${family} plan bought in a store counts from its first day`);
        // RevenueCat can report a purchase or a recovered payment days into the period it paid for.
        for (const type of ['initial_purchase', 'renewal']) {
            const late = await user(true, false); await store(late, family, [['activate', type, 0.1, 2]]);
            assert.equal((await claim(late)).credits, 1, `a ${family} ${type} reported late is still paid`);
        }
        const switched = await user(true, false);
        await store(switched, family, [['activate', 'initial_purchase', 3], ['cancel_at_period_end', 'cancellation', 2], ['activate', 'uncancellation', 1]]);
        assert.equal((await claim(switched)).credits, 1, `a ${family} plan with renewal switched off and on is still paid`);
        const back = await user(true, false);
        const otx = await store(back, family, [['activate', 'initial_purchase', 5], ['refund', 'cancellation', 4], ['activate', 'uncancellation', 3]]);
        assert.equal((await claim(back)).code, 'MEMBERSHIP_REQUIRED');
        await store(back, family, [['activate', 'renewal', 1]], otx);
        assert.equal((await claim(back)).credits, 1, `a ${family} payment after a refund opens it again`);
        const fromTrial = await user(true, false); const trialOtx = await store(fromTrial, family, [['activate', 'initial_purchase_trial', 3, 0.1]]);
        assert.equal((await claim(fromTrial)).code, 'MEMBERSHIP_REQUIRED');
        await store(fromTrial, family, [['activate', 'renewal', 0]], trialOtx);
        assert.equal((await claim(fromTrial)).credits, 1, `the first payment after a ${family} trial opens it`);
    }
    assert.deepEqual(await q("SELECT DISTINCT type FROM public.social_publish_subscription_events WHERE type IN ('refund','cancellation') ORDER BY 1"),
        [{ type: 'cancellation' }, { type: 'refund' }], 'a Publish refund is recorded as one');
    const trialist = await user(true, false); const trial = await plan(trialist.id, { granted: false });
    await paid(trial, '60 days'); await event(trial, 'initial_purchase_trial', 'active', '3 days');
    assert.equal((await claim(trialist)).code, 'MEMBERSHIP_REQUIRED');
    await paid(trial);
    assert.equal((await claim(trialist)).credits, 1, 'the first payment after a trial opens it');
    const lapsed = await user(); assert.equal((await claim(lapsed)).credits, 1);
    await q("UPDATE public.credit_subscriptions SET status='ended',ended_at=now() WHERE user_id=$1", [lapsed.id]);
    assert.equal((await claim(lapsed)).code, 'MEMBERSHIP_REQUIRED');
    assert.equal(await balance(lapsed), 1, 'credits already earned stay');
    const rewards = [1, 1, 1, 1, 1, 1, 1];
    for (let n = 1; n <= 7; n++) {
        const u = await user();
        if (n > 1) await seed(u, n - 1, 1);
        const before = await balance(u);
        const s = await status(u);
        assert.equal(s.eligible, true); assert.equal(s.streak, n - 1); assert.equal(s.next_day, Math.min(n, 6));
        assert.equal(s.next_credits, rewards[n - 1]); assert.deepEqual(s.rewards, rewards.slice(0, 6));
        const r = await claim(u);
        assert.deepEqual([r.ok, r.already_claimed, r.streak, r.day, r.credits, r.balance_after],
            [true, false, n, Math.min(n, 6), rewards[n - 1], before + rewards[n - 1]]);
        const again = await claim(u);
        assert.deepEqual(again, { ...r, already_claimed: true, credits: 0 });
        assert.equal((await status(u)).claimed_today, true);
        const rows = await q(`SELECT delta,free_delta,subscription_delta,reason FROM public.ledger_entries
            WHERE user_id=$1 AND reason LIKE 'grant:checkin#%'`, [u.id]);
        assert.equal(rows.length, 1);
        const day = (await one("SELECT to_char((now() AT TIME ZONE 'utc')::date,'YYYY-MM-DD') AS d")).d;
        assert.deepEqual(rows[0], { delta: rewards[n - 1], free_delta: 0, subscription_delta: 0, reason: `grant:checkin#${day}` });
        assert.equal(await balance(u), before + rewards[n - 1]);
    }
    const gap = await user(); await seed(gap, 12, 2);
    assert.equal((await status(gap)).streak, 0);
    assert.equal((await status(gap)).next_day, 1);
    assert.equal((await claim(gap)).streak, 1);

    const repair = await user();
    await q(`SELECT public.ledger_grant($1,1,'grant:checkin',to_char((now() AT TIME ZONE 'utc')::date-1,'YYYY-MM-DD'))`, [repair.id]);
    await seed(repair, 1, 1);
    const first = await claim(repair);
    await q('DELETE FROM public.checkin_streaks WHERE user_id=$1', [repair.id]);
    assert.deepEqual(await claim(repair), { ...first, already_claimed: true, credits: 0 });
    assert.equal((await status(repair)).streak, 2);

    for (const fn of ['daily_checkin', 'read_checkin_status']) {
        assert.equal((await call(fn, randomUUID())).code, 'ACCOUNT_UNAVAILABLE');
        assert.equal((await call(fn, repair.id)).code, 'ACCOUNT_UNAVAILABLE');
    }
    const unconfirmed = await user(false);
    assert.deepEqual(await claim(unconfirmed), { ok: false, code: 'ACCOUNT_UNAVAILABLE' });
    assert.equal(await balance(unconfirmed), 0);
    assert.deepEqual(await q('SELECT * FROM public.checkin_streaks WHERE user_id=$1', [unconfirmed.id]), []);
    assert.deepEqual(await q('SELECT * FROM public.ledger_entries WHERE user_id=$1', [unconfirmed.id]), []);
    await q('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [unconfirmed.auth]);
    const confirmedBalance = await balance(unconfirmed);
    assert.equal((await claim(unconfirmed)).credits, 1);
    assert.equal(await balance(unconfirmed), confirmedBalance + 1);
    const frozen = await user();
    await q("SELECT public.freeze_account($1,'checkin acceptance',NULL)", [frozen.id]);
    const held = await user();
    await q("UPDATE public.users SET hold_until=now()+interval '1 day' WHERE id=$1", [held.id]);
    const heldBefore = await balance(held);
    assert.equal((await status(held)).ok, true, 'strike holds leave credits unaffected');
    assert.equal((await claim(held)).credits, 1);
    assert.equal(await balance(held), heldBefore + 1);
    assert.equal((await claim(held)).already_claimed, true);
    const assetHeld = await user();
    const heldJob = await one(`INSERT INTO public.jobs(user_id,idempotency_key,model_id,credits,state,inputs)
        VALUES($1,$2,'test-model',3,'STORED','{}') RETURNING id`, [assetHeld.id, randomUUID()]);
    await q(`INSERT INTO public.assets(job_id,r2_key,mime_type,size_bytes,sha256,held_at)
        VALUES($1,$2,'image/png',1,$3,now())`, [heldJob.id, `generations/${randomUUID()}.png`, 'b'.repeat(64)]);
    const erased = await user();
    await claim(erased);
    await q('UPDATE public.credit_subscriptions SET cancel_at_period_end=true WHERE user_id=$1', [erased.id]); // a renewing plan blocks deletion
    const prep = (await one('SELECT public.prepare_account_deletion($1) AS r', [erased.auth])).r;
    assert.equal(prep.eligible, true);
    assert.equal((await one('SELECT public.erase_account($1,$2) AS r', [erased.auth, prep.confirmation_token])).r.ok, true);
    for (const u of [frozen, assetHeld, erased]) {
        const before = await balance(u);
        assert.equal((await claim(u)).code, 'ACCOUNT_UNAVAILABLE');
        assert.equal((await status(u)).code, 'ACCOUNT_UNAVAILABLE');
        assert.equal(await balance(u), before);
        assert.deepEqual(await q('SELECT * FROM public.checkin_streaks WHERE user_id=$1', [u.id]), []);
    }
    for (const fn of ['reconcile_balances', 'reconcile_free_credits', 'reconcile_subscription_credits']) {
        assert.deepEqual(await q(`SELECT * FROM public.${fn}()`), [], fn);
    }
    assert.deepEqual(await q(`SELECT b.user_id FROM public.credit_balances b
        LEFT JOIN public.ledger_entries e ON e.user_id=b.user_id GROUP BY b.user_id,b.balance
        HAVING b.balance <> COALESCE(sum(e.delta),0)`), []);
    for (const role of ['anon', 'authenticated']) {
        await refused(role, 'SELECT * FROM public.checkin_streaks');
        for (const fn of ['daily_checkin', 'read_checkin_status']) await refused(role, `SELECT public.${fn}($1)`, [repair.auth]);
    }
    for (const role of ['anon', 'authenticated', 'service_role']) {
        assert.equal((await one("SELECT has_function_privilege($1,'private.paying_member(uuid)','EXECUTE') AS allowed", [role])).allowed, false, role);
    }
    for (const fn of ['daily_checkin', 'read_checkin_status']) {
        assert.equal((await one("SELECT has_function_privilege('service_role',$1,'EXECUTE') AS allowed", [`public.${fn}(uuid)`])).allowed, true);
    }
    const rls = await one("SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='public.checkin_streaks'::regclass");
    assert.deepEqual(rls, { relrowsecurity: true, relforcerowsecurity: true });
    console.log('checkin: paying members only, rewards, UTC, replay, repair, eligibility, erasure, privileges, reconciliation, migration replay passed');
} finally { await q('ROLLBACK'); await c.end(); }
await checkinConcurrency(url);
