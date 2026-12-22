// 0637 (ADR-0383): the debit for a CRUN-supplied template is CRUN credits x 1.5 rounded up, and nothing else commits.
// Needs a fully replayed database (scripts/replay-migrations.mjs).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type pg from 'pg';

const MODEL = 'crun-catalog-kling-template';
const billing = (version: number, providerCredits: number, credits: number) => ({
    catalog_template_billing: {
        version, provider: 'kling', catalog_id: 'kling:1:1:run', template_id: 'run',
        provider_credits: providerCredits, cost_microusd: Math.ceil(Math.round(providerCredits * 1_000_000) / 206), credits,
    },
});

describe('CRUN template pricing (0637)', { skip: !process.env.DATABASE_URL }, () => {
    let pool: pg.Pool;
    let policy: Record<string, unknown>;
    const one = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0];

    async function user(credits: number) {
        const id = randomUUID();
        await pool.query('INSERT INTO public.users(id,auth_id,email) VALUES($1,$2,$3)', [id, randomUUID(), `${id}@price.test`]);
        await one('SELECT public.ledger_grant($1,$2,$3) AS r', [id, credits, 'grant:test']);
        return id;
    }
    const debit = async (userId: string, key: string, credits: number, model: string, inputs: object) => (await one(
        `SELECT public.ledger_debit(p_user_id => $1, p_idempotency_key => $2, p_credits => $3, p_reason => 'debit:generation',
            p_model_id => $4, p_inputs => $5::jsonb) AS r`, [userId, key, credits, model, JSON.stringify(inputs)])).r;
    const balance = async (userId: string) => Number((await one('SELECT balance FROM public.credit_balances WHERE user_id=$1', [userId])).balance);
    const jobs = async (userId: string) => (await one('SELECT count(*)::int n FROM public.jobs WHERE user_id=$1', [userId])).n;

    before(async () => {
    const { default: pg } = await import('pg');
        pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
        policy = await one('SELECT * FROM public.provider_spend_policy WHERE singleton');
        await pool.query(`UPDATE public.provider_spend_policy SET admission_open=true,max_job_microusd=10000000,
            user_hour_microusd=100000000,user_day_microusd=100000000,global_hour_microusd=1000000000,global_day_microusd=1000000000 WHERE singleton`);
    });
    after(async () => {
        if (!pool) return;
        await pool.query(`UPDATE public.provider_spend_policy SET admission_open=$1,max_job_microusd=$2,user_hour_microusd=$3,
            user_day_microusd=$4,global_hour_microusd=$5,global_day_microusd=$6 WHERE singleton`,
        [policy.admission_open, policy.max_job_microusd, policy.user_hour_microusd, policy.user_day_microusd,
            policy.global_hour_microusd, policy.global_day_microusd]);
        await pool.end();
    });

    it('carries the multiplier on the three template rows with all swap offers at 203', async () => {
        const rows = (await pool.query(`SELECT id, template_credit_markup::float AS m FROM public.model_catalog
            WHERE template_credit_markup IS NOT NULL ORDER BY id`)).rows;
        assert.deepEqual(rows, ['kling', 'seedance', 'vidu'].map(p => ({ id: `crun-catalog-${p}-template`, m: 1.5 })));
        const swaps = (await pool.query(`SELECT credits_5s FROM public.model_catalog
            WHERE id IN ('kling-o1-reference','kling-o1-swap-crun','kling-o1-swap-crun-1080','kling-v3-omni-swap-crun')`)).rows;
        assert.deepEqual(swaps.map(r => r.credits_5s), [203, 203, 203, 203]);
        // 0700: Kling 4.0 has its own price, so it is not a 203 offer.
        assert.deepEqual((await pool.query(`SELECT credits_5s FROM public.model_catalog WHERE id = 'kling-v4-swap-crun'`)).rows, [{ credits_5s: 255 }]);
    });

    it('debits 57 for a 37.63 CRUN-credit template, once', async () => {
        const u = await user(100), key = `price.${randomUUID()}`;
        assert.equal((await debit(u, key, 57, MODEL, billing(2, 37.63, 57))).ok, true);
        assert.equal((await debit(u, key, 57, MODEL, billing(2, 37.63, 57))).idempotent, true);
        assert.deepEqual([await balance(u), await jobs(u)], [43, 1]);
    });

    it('rounds the other owner examples up', async () => {
        for (const [crun, credits] of [[135, 203], [625.3, 938]]) {
            const u = await user(2000);
            await debit(u, `price.${randomUUID()}`, credits, MODEL, billing(2, crun, credits));
            assert.equal(await balance(u), 2000 - credits);
        }
    });

    it('refuses any other figure before the debit commits', async () => {
        const u = await user(100);
        for (const [version, credits, charged] of [[2, 11, 11], [2, 56, 56], [2, 76, 76], [2, 57, 11], [1, 57, 57], [3, 57, 57]]) {
            await assert.rejects(debit(u, `price.${randomUUID()}`, charged, MODEL, billing(version, 37.63, credits)), /PROVIDER_SPEND_LIMIT:closed/);
        }
        assert.deepEqual([await balance(u), await jobs(u)], [100, 0]);
    });

    it('refuses the previous billing version after the unit switch', async () => {
        const u = await user(100);
        await assert.rejects(debit(u, `price.${randomUUID()}`, 11, MODEL, billing(1, 37.63, 11)), /PROVIDER_SPEND_LIMIT:closed/);
        assert.equal(await balance(u), 100);
    });

    it('refuses version 2 while no multiplier is set', async () => {
        const u = await user(100);
        await pool.query('UPDATE public.model_catalog SET template_credit_markup=NULL WHERE id=$1', [MODEL]);
        try {
            await assert.rejects(debit(u, `price.${randomUUID()}`, 57, MODEL, billing(2, 37.63, 57)), /PROVIDER_SPEND_LIMIT:closed/);
        } finally {
            await pool.query('UPDATE public.model_catalog SET template_credit_markup=1.5 WHERE id=$1', [MODEL]);
        }
        assert.equal(await balance(u), 100);
    });

    it('replays without changing anything', async () => {
        const sql = (await readFile(new URL('./schema/supabase/0641_credit_unit_reprice.sql', import.meta.url), 'utf8'));
        const transactional = sql.replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '');
        const client = await pool.connect();
        // 0641 counts the base Music offer and the Sana image offer among its 61 active rows;
        // 0656 unlists ACE-Step, 0675 retires Sana, 0723 the 47-Credit Nano Banana Pro Edit and 0724 Veo 3.1 and Veo 3.1 Fast. 0725 moves Seedance 2.0 Photo to Crun's cost. 0727 moves Hailuo 02 and Wan 2.5 to Crun's cost and Wan to 180. It also predates 0673's proved CRUN
        // reprice of the FLUX 1K alias and 0674's CRUN switch for both Nano Pro rows.
        // Restore those historical inputs (including the SANA and ACE-Step rows later
        // migrations removed) for the replay.
        // Keep the old migration inside a rollback so it cannot overwrite newer catalog
        // values or hard-paywall functions in the shared acceptance database.
        try {
            for (let replay = 0; replay < 2; replay += 1) {
                await client.query('BEGIN');
                try {
                    await client.query("UPDATE public.model_catalog SET active=true WHERE id='ace-step'");
                    await client.query("UPDATE public.model_catalog SET active=true WHERE id='sana-1.5-4.8b'");
                    await client.query("UPDATE public.model_catalog SET active=true WHERE id='nano-banana-pro-edit'"); // 0723
                    await client.query("UPDATE public.model_catalog SET active=true WHERE id IN ('veo-3.1-kie','veo-3.1-fast-kie')"); // 0724
                    await client.query("UPDATE public.model_catalog SET provider_cost_per_unit=0.0250 WHERE id='flux-2-pro-1k-kie'");
                    await client.query("UPDATE public.model_catalog SET provider_cost_per_unit=1.0250 WHERE id='seedance-2.0-photo-kie'"); // 0725 Crun first
                    await client.query("UPDATE public.model_catalog SET provider_cost_per_unit=0.1500 WHERE id='hailuo-02-kie'"); // 0727 Crun first
                    // One statement: the margin floor refuses Crun's Wan cost ($0.5825) at 93 credits.
                    await client.query("UPDATE public.model_catalog SET provider_cost_per_unit=0.3000,credits_5s=93 WHERE id='wan-2.5-kie'"); // 0727
                    await client.query(`UPDATE public.model_catalog SET provider_cost_per_unit=0.0271,credits_5s=9
                        WHERE id IN ('nano-banana-pro-grsai','nano-banana-pro-edit-grsai')`);
                    await client.query(transactional);
                } finally {
                    await client.query('ROLLBACK');
                }
            }
        } finally {
            client.release();
        }
    });
});
