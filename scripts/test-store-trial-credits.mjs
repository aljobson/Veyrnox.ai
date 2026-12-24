#!/usr/bin/env node
// 0734: a store free trial carries the owner-set trial credits, once per account, and nothing else mints them.
// Runs against the disposable full migration replay and rolls every fixture back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const TRIAL = 50;
const PLAN_CREDITS = 2000;
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const rpc = async (sql, args = []) => (await one(`SELECT ${sql} AS r`, args)).r;
const hex = () => randomUUID().replaceAll('-', '');
const at = (days) => new Date(Date.now() + days * 86400000).toISOString();

async function user(email = `${randomUUID()}@example.invalid`) {
    const auth = randomUUID();
    await q('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, email]);
    const id = (await one('SELECT id FROM public.users WHERE auth_id=$1', [auth])).id;
    const customer = (await rpc('public.get_or_create_store_customer($1)', [auth])).rc_customer_id;
    return { auth, id, customer, otx: `otx_${hex()}` };
}
const event = (u, action, type, { id = `evt_${hex()}`, otx = u.otx, when = 0, plan = 'starter' } = {}) => rpc(
    'public.apply_store_generation_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [u.customer, 'ios', `ai.veyrnox.generation.${plan}.monthly`, otx, id, action, type, at(30), at(when - 1), null]);
const buckets = async (u) => {
    const b = await one('SELECT balance,free_balance,subscription_balance FROM public.credit_balances WHERE user_id=$1', [u.id]);
    return [b.balance, b.free_balance, b.subscription_balance];
};
const reconcile = async (u) => {
    for (const fn of ['reconcile_subscription_credits', 'reconcile_free_credits', 'reconcile_balances']) {
        assert.deepEqual(await q(`SELECT * FROM public.${fn}() WHERE user_id=$1`, [u.id]), [], fn);
    }
};

try {
    await c.query('BEGIN');
    assert.equal(await rpc('public.store_trial_credits()'), 0, 'ships at zero');
    const off = await user();
    assert.equal((await event(off, 'activate', 'initial_purchase_trial')).starter_granted, 0);
    assert.deepEqual(await buckets(off), [0, 0, 0], 'no credits while the amount is zero');

    for (const bad of [-1, 101, null]) {
        assert.deepEqual(await rpc('public.set_store_trial_credits($1)', [bad]), { ok: false, code: 'INVALID_VALUE' });
    }
    assert.deepEqual(await rpc('public.set_store_trial_credits($1)', [TRIAL]), { ok: true, credits: TRIAL });
    const migration = await readFile(new URL('../packages/db/schema/supabase/0734_store_trial_credits.sql', import.meta.url), 'utf8');
    await c.query(migration);
    assert.equal(await rpc('public.store_trial_credits()'), TRIAL, 'a replay keeps the owner amount');

    const u = await user();
    assert.deepEqual(await buckets(u), [0, 0, 0], 'sign-up still mints nothing');
    const id = `evt_${hex()}`;
    const trial = await event(u, 'activate', 'initial_purchase_trial', { id });
    assert.deepEqual([trial.ok, trial.status, trial.granted, trial.starter_granted], [true, 'active', 0, TRIAL]);
    assert.deepEqual(await buckets(u), [TRIAL, TRIAL, 0], 'trial credits are Free Credits');
    assert.equal((await event(u, 'activate', 'initial_purchase_trial', { id })).idempotent, true);
    assert.equal((await event(u, 'activate', 'initial_purchase_trial')).starter_granted, 0, 'a second trial event adds nothing');
    assert.equal((await rpc('public.grant_store_trial_credits($1)', [u.id])).granted, 0);
    assert.deepEqual(await buckets(u), [TRIAL, TRIAL, 0]);
    const paid = await event(u, 'activate', 'renewal', { when: 0.5 });
    assert.deepEqual([paid.granted, paid.starter_granted], [PLAN_CREDITS, 0]);
    assert.deepEqual(await buckets(u), [TRIAL + PLAN_CREDITS, TRIAL, PLAN_CREDITS]);
    await reconcile(u);

    const direct = await user();
    assert.equal((await event(direct, 'activate', 'initial_purchase')).granted, PLAN_CREDITS);
    assert.deepEqual(await buckets(direct), [PLAN_CREDITS, 0, PLAN_CREDITS], 'a purchase without a trial gets only the plan');

    const quitter = await user();
    await event(quitter, 'activate', 'initial_purchase_trial');
    await event(quitter, 'expire', 'expiration', { when: 0.5 });
    assert.deepEqual(await buckets(quitter), [TRIAL, TRIAL, 0]);
    await event(quitter, 'activate', 'initial_purchase_trial', { otx: `otx_${hex()}`, when: 0.6 });
    assert.deepEqual(await buckets(quitter), [TRIAL, TRIAL, 0], 'cancelling and trying again adds nothing');
    await rpc('public.expire_free_credits($1,$2)', [at(91), 500]);
    assert.deepEqual(await buckets(quitter), [0, 0, 0], 'unused trial credits expire after 90 days');
    await reconcile(quitter);

    const frozen = await user();
    await q('UPDATE public.users SET frozen_at=now() WHERE id=$1', [frozen.id]);
    assert.equal((await rpc('public.grant_store_trial_credits($1)', [frozen.id])).skipped, 'ACCOUNT_NOT_ELIGIBLE');
    assert.equal((await rpc('public.grant_store_trial_credits($1)', [randomUUID()])).code, 'USER_NOT_FOUND');

    for (const fn of ['store_trial_credits()', 'set_store_trial_credits(integer)', 'grant_store_trial_credits(uuid)']) {
        for (const [role, allowed] of [['anon', false], ['authenticated', false], ['service_role', true]]) {
            assert.equal((await one("SELECT has_function_privilege($1,$2,'EXECUTE') a", [role, `public.${fn}`])).a, allowed, `${role} ${fn}`);
        }
    }
    for (const role of ['anon', 'authenticated', 'service_role']) {
        assert.equal((await one("SELECT has_table_privilege($1,'public.store_trial_credit_config','SELECT,INSERT,UPDATE,DELETE,TRUNCATE') a", [role])).a, false);
    }
    console.log('store trial credits: off at zero, one grant per account, paid paths unchanged');
} finally {
    await c.query('ROLLBACK').catch(() => {});
    await c.end();
}
