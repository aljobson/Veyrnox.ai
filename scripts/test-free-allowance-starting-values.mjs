#!/usr/bin/env node
import { historicalCreditFloor } from './lib/historical-credit-floor.mjs';
// Forward repair 0262: real catalog preconditions, repeatability and atomic refusal.
// Only a local rebuilt database is accepted, and all changes are rolled back.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = new URL(process.env.DATABASE_URL || 'http://missing');
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || !['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw Error('DATABASE_URL must name a local throwaway PostgreSQL database');
}
const db = new pg.Client({ connectionString: url.href });
const original = await readFile(new URL('../packages/db/schema/supabase/0222_free_allowance_starting_values.sql', import.meta.url), 'utf8');
const repair = await readFile(new URL('../packages/db/schema/supabase/0262_free_allowance_replay_safe_starting_values.sql', import.meta.url), 'utf8');
const ids = ['chat-mistral-small', 'nano-banana-kie'];
const state = async () => (await db.query(`SELECT id, free_allowance_per_day AS per_account,
    free_allowance_daily_budget AS global_jobs FROM public.model_catalog WHERE id = ANY($1) ORDER BY id`, [ids])).rows;
const expected = [
    { id: ids[0], per_account: 3, global_jobs: 100 },
    { id: ids[1], per_account: 3, global_jobs: 40 },
];
const hardPaywallExpected = ids.map(id => ({ id, per_account: 0, global_jobs: 0 }));
let passed = 0;
async function check(name, fn) {
    await db.query('SAVEPOINT test_case');
    try { await fn(); passed++; console.log('  ok  ' + name); }
    finally { await db.query('ROLLBACK TO test_case'); }
}
async function refuses(sql, message) {
    await db.query('SAVEPOINT refused_call');
    await assert.rejects(db.query(sql), message);
    await db.query('ROLLBACK TO refused_call');
}
await db.connect();
try {
    await db.query('BEGIN');
    await historicalCreditFloor(db);
    assert.deepEqual(await state(), hardPaywallExpected);
    assert.equal(Number((await db.query(`SELECT count(*) n FROM pg_constraint
        WHERE conrelid='public.model_catalog'::regclass
          AND conname IN ('model_catalog_zero_free_allowance_check','model_catalog_zero_free_budget_check')`)).rows[0].n), 2);
    // The released schema keeps these zero-only constraints. Drop them only in
    // this rollback-only fixture so the historical 0222/0262 migrations remain
    // replay-tested without reopening an allowance in the final database.
    await db.query('ALTER TABLE public.model_catalog DROP CONSTRAINT model_catalog_zero_free_allowance_check');
    await db.query('ALTER TABLE public.model_catalog DROP CONSTRAINT model_catalog_zero_free_budget_check');
    // Exercise the historical 0222/0262 contract even after later migrations
    // move this stable public product to a different wholesale supplier.
    await db.query(`UPDATE public.model_catalog
        SET provider='kie', provider_endpoint='market:google/nano-banana', provider_cost_per_unit=0.0200, credits_5s=2
        WHERE id='nano-banana-kie'`);
    // 0519 re-recorded Mistral Small's worst case ($0.0020 -> $0.0022); 0222/0262 pin the cost they were written against.
    // 0553 later moved it from 1 to 2 credits a reply; the same pinning applies to the price.
    await db.query("UPDATE public.model_catalog SET provider_cost_per_unit=0.0020, credits_5s=1 WHERE id='chat-mistral-small'");
    await db.query(`UPDATE public.model_catalog
        SET free_allowance_per_day=3,
            free_allowance_daily_budget=CASE id WHEN 'chat-mistral-small' THEN 100 ELSE 40 END
        WHERE id=ANY($1)`, [ids]);
    await check('0222 rejects its own already-applied target; 0262 repeats without changing it', async () => {
        assert.deepEqual(await state(), expected);
        await refuses(original, /Expected one chat-mistral-small row, updated 0/);
        await db.query(repair);
        await db.query(repair);
        assert.deepEqual(await state(), expected);
    });
    await check('zero historical values reach the identical legacy allowances', async () => {
        await db.query('UPDATE public.model_catalog SET free_allowance_per_day=0, free_allowance_daily_budget=0 WHERE id=ANY($1)', [ids]);
        await db.query(repair);
        assert.deepEqual(await state(), expected);
    });
    await check('changed price and inactive catalog prerequisites remain refused', async () => {
        await db.query("UPDATE public.model_catalog SET credits_5s=3 WHERE id='chat-mistral-small'");
        await refuses(repair, /Expected one chat-mistral-small row, updated 0/);
        await db.query("UPDATE public.model_catalog SET credits_5s=1, active=false WHERE id='chat-mistral-small'");
        await refuses(repair, /Expected one chat-mistral-small row, updated 0/);
    });
    await check('a failed second cost check rolls back the first allowance assignment', async () => {
        await db.query("UPDATE public.model_catalog SET free_allowance_per_day=0, free_allowance_daily_budget=0 WHERE id='chat-mistral-small'");
        await db.query("UPDATE public.model_catalog SET provider_cost_per_unit=0.0210 WHERE id='nano-banana-kie'");
        const before = await state();
        await refuses(repair, /Expected one nano-banana-kie row, updated 0/);
        assert.deepEqual(await state(), before);
    });
    await check('allowance repair writes no credit ledger entries', async () => {
        const count = async () => (await db.query('SELECT count(*)::integer AS n FROM public.ledger_entries')).rows[0].n;
        const before = await count();
        await db.query(repair);
        assert.equal(await count(), before);
        for (const fn of ['reconcile_balances', 'reconcile_free_credits', 'reconcile_top_ups',
            'reconcile_failed_refunds', 'reconcile_subscription_credits']) {
            assert.equal((await db.query('SELECT * FROM public.' + fn + '()')).rows.length, 0, fn);
        }
    });
    console.log('\n' + passed + ' checks passed');
} finally {
    await db.query('ROLLBACK').catch(() => {});
    await db.end();
}
