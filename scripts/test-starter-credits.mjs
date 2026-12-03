#!/usr/bin/env node
// 0659: paid subscriptions grant only their purchased plan credits. Sign-up,
// confirmation, direct starter calls and stray trial events mint nothing.
// Runs against the disposable full migration replay and rolls every fixture back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const PLAN_CREDITS = 2000;
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const rpc = async (sql, args = []) => (await one(`SELECT ${sql} AS r`, args)).r;
const hex = () => randomUUID().replaceAll('-', '');
const inDays = (days) => new Date(Date.now() + days * 86400000).toISOString();

async function user({ confirmed = true } = {}) {
    const auth = randomUUID();
    const email = `${auth}@example.invalid`;
    await q('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,$3)', [auth, email, confirmed ? new Date() : null]);
    const id = (await one('SELECT id FROM public.users WHERE auth_id=$1', [auth])).id;
    return { auth, id };
}
const buckets = async (u) => {
    const b = await one('SELECT balance,free_balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [u.id]);
    return [b.balance, b.free_balance, b.subscription_balance];
};
const signupRows = async (u) => Number((await one(
    `SELECT count(*) n FROM public.ledger_entries WHERE user_id=$1 AND reason='grant:signup'`, [u.id])).n);
const start = (u) => rpc('public.start_credit_subscription($1,$2,$3,$4,5,600)',
    [u.auth, 'starter-monthly', `k-${hex()}`, 'zero-grant-test']);
const apply = (id, sub, status = 'active') => rpc(
    'public.apply_credit_subscription_event($1,$2,$3,$4,$5,$6,$7,$8,$9)',
    [`evt_${hex()}`, 'customer.subscription.updated', id, sub, `cus_${hex()}`, status, inDays(30), false, new Date().toISOString()]);
const invoice = (sub, id = `in_${hex()}`) => rpc(
    'public.grant_credit_subscription_invoice($1,$2,$3,$4,$5,now())', [sub, id, `evt_${hex()}`, 1900, inDays(30)]);
const reconcile = async (u) => {
    for (const fn of ['reconcile_subscription_credits', 'reconcile_free_credits', 'reconcile_balances']) {
        assert.deepEqual(await q(`SELECT * FROM public.${fn}() WHERE user_id=$1`, [u.id]), [], fn);
    }
};

try {
    await c.query('BEGIN');
    const migration = await readFile(new URL('../packages/db/schema/supabase/0659_zero_grant_hard_paywall.sql', import.meta.url), 'utf8');
    await c.query(migration);
    await c.query(migration);

    assert.equal(await rpc('public.starter_credits_on_subscription_enabled()'), false);
    assert.equal((await one('SELECT grant_on_first_subscription FROM public.starter_credit_config WHERE singleton')).grant_on_first_subscription, false);
    assert.equal(Number((await one(`SELECT count(*) n FROM pg_constraint WHERE conrelid='public.starter_credit_config'::regclass
        AND conname='starter_credit_config_zero_grant_check'`)).n), 1);
    assert.deepEqual(await rpc('public.set_starter_credits_on_subscription($1)', [true]),
        { ok: true, code: 'HARD_PAYWALL_ZERO_GRANT', enabled: false });
    assert.equal(await rpc('public.starter_credits_on_subscription_enabled()'), false);

    const confirmed = await user();
    const pending = await user({ confirmed: false });
    assert.deepEqual(await buckets(confirmed), [0, 0, 0]);
    assert.deepEqual(await buckets(pending), [0, 0, 0]);
    await q('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1', [pending.auth]);
    assert.deepEqual(await buckets(pending), [0, 0, 0]);
    assert.equal(await signupRows(confirmed), 0);
    assert.equal(await signupRows(pending), 0);
    assert.deepEqual(await rpc('public.grant_starter_credits($1)', [confirmed.id]),
        { ok: true, granted: 0, skipped: 'HARD_PAYWALL_ZERO_GRANT' });
    assert.deepEqual(await rpc('public.daily_checkin($1)', [confirmed.auth]),
        { ok: false, code: 'FEATURE_DISABLED', credits: 0, balance_after: 0 });

    const started = await start(confirmed);
    assert.equal(started.ok, true, JSON.stringify(started));
    const sub = `sub_${hex()}`;
    assert.equal((await apply(started.subscription_id, sub)).status, 'active');
    const invoiceId = `in_${hex()}`;
    const first = await invoice(sub, invoiceId);
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal(first.balance_after, PLAN_CREDITS);
    assert.deepEqual(await buckets(confirmed), [PLAN_CREDITS, 0, PLAN_CREDITS]);
    assert.equal(await signupRows(confirmed), 0);
    const replay = await invoice(sub, invoiceId);
    assert.deepEqual([replay.ok, replay.idempotent, replay.granted], [true, true, 0]);
    await reconcile(confirmed);

    // Defence in depth for a stale store configuration: even a delivered
    // trial event mints neither plan nor starter credits.
    const trialUser = await user();
    const customer = (await rpc('public.get_or_create_store_customer($1)', [trialUser.auth])).rc_customer_id;
    const trial = await rpc('public.apply_store_generation_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [
        customer, 'ios', 'ai.veyrnox.generation.starter.monthly', `otx_${hex()}`.slice(0, 40),
        `evt_${hex()}`, 'activate', 'initial_purchase_trial', inDays(7), new Date().toISOString(), null,
    ]);
    assert.deepEqual([trial.ok, trial.granted, trial.starter_granted], [true, 0, 0]);
    assert.deepEqual(await buckets(trialUser), [0, 0, 0]);
    assert.equal(await signupRows(trialUser), 0);
    await reconcile(trialUser);

    for (const role of ['anon', 'authenticated']) {
        for (const signature of [
            'public.set_starter_credits_on_subscription(boolean)',
            'public.grant_starter_credits(uuid)',
            'public.grant_trial_starter_credits(text)',
        ]) {
            assert.equal((await one("SELECT has_function_privilege($1,$2,'EXECUTE') allowed", [role, signature])).allowed, false);
        }
    }
    for (const signature of [
        'public.set_starter_credits_on_subscription(boolean)',
        'public.grant_starter_credits(uuid)',
        'public.grant_trial_starter_credits(text)',
    ]) {
        assert.equal((await one("SELECT has_function_privilege('service_role',$1,'EXECUTE') allowed", [signature])).allowed, true);
    }

    console.log('zero-grant hard paywall: signup, subscription, check-in and trial backstops passed');
} finally {
    await c.query('ROLLBACK').catch(() => {});
    await c.end();
}
