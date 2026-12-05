#!/usr/bin/env node
// 0659: daily check-in is a permanently disabled zero-credit compatibility
// RPC. Runs against the disposable full replay and rolls fixtures back.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const c = new pg.Client({ connectionString: url });
await c.connect();
const q = async (sql, args = []) => (await c.query(sql, args)).rows;
const one = async (sql, args = []) => (await q(sql, args))[0];
const call = async (auth) => (await one('SELECT public.daily_checkin($1) AS r', [auth])).r;

try {
    await c.query('BEGIN');
    // The legacy migration remains replayable, but rolling the savepoint back
    // proves it cannot replace the current hard-paywall definition here.
    const legacy = await readFile(new URL('../packages/db/schema/supabase/0368_daily_checkin.sql', import.meta.url), 'utf8');
    await q('SAVEPOINT legacy');
    await q(legacy);
    await q(legacy);
    await q('ROLLBACK TO SAVEPOINT legacy');
    await q('RELEASE SAVEPOINT legacy');

    const auth = randomUUID();
    await q('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())', [auth, `${auth}@example.invalid`]);
    const user = (await one('SELECT id FROM public.users WHERE auth_id=$1', [auth])).id;
    assert.deepEqual(await call(auth), { ok: false, code: 'FEATURE_DISABLED', credits: 0, balance_after: 0 });
    assert.deepEqual(await call(auth), { ok: false, code: 'FEATURE_DISABLED', credits: 0, balance_after: 0 });
    assert.deepEqual(await q('SELECT * FROM public.checkin_streaks WHERE user_id=$1', [user]), []);
    assert.deepEqual(await q('SELECT * FROM public.ledger_entries WHERE user_id=$1', [user]), []);

    // Existing paid/pack balances are reported but never changed or topped up.
    assert.equal((await one("SELECT public.ledger_grant($1,7,'grant:test') AS r", [user])).r.ok, true);
    const before = await q('SELECT * FROM public.credit_balances WHERE user_id=$1', [user]);
    assert.deepEqual(await call(auth), { ok: false, code: 'FEATURE_DISABLED', credits: 0, balance_after: 7 });
    assert.deepEqual(await q('SELECT * FROM public.credit_balances WHERE user_id=$1', [user]), before);
    assert.deepEqual(await call(randomUUID()), { ok: false, code: 'FEATURE_DISABLED', credits: 0, balance_after: 0 });

    for (const role of ['anon', 'authenticated']) {
        assert.equal((await one("SELECT has_function_privilege($1,'public.daily_checkin(uuid)','EXECUTE') allowed", [role])).allowed, false);
    }
    assert.equal((await one("SELECT has_function_privilege('service_role','public.daily_checkin(uuid)','EXECUTE') allowed")).allowed, true);
    assert.deepEqual(await q('SELECT * FROM public.reconcile_balances() WHERE user_id=$1', [user]), []);
    assert.deepEqual(await q('SELECT * FROM public.reconcile_free_credits() WHERE user_id=$1', [user]), []);

    console.log('daily check-in hard wall: disabled, zero-credit, side-effect-free and service-only');
} finally {
    await c.query('ROLLBACK').catch(() => {});
    await c.end();
}
