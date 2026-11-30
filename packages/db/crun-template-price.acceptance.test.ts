// 0631 (ADR-0382): the debit for a CRUN-supplied template is CRUN credits x 2 rounded up, and nothing else commits.
// Needs a fully replayed database (scripts/replay-migrations.mjs).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const MODEL = 'crun-catalog-kling-template';
const SWAP = 'kling-o1-swap-crun-1080';
const billing = (version: number, providerCredits: number, credits: number) => ({
    catalog_template_billing: {
        version, provider: 'kling', catalog_id: 'kling:1:1:run', template_id: 'run',
        provider_credits: providerCredits, cost_microusd: Math.ceil(Math.round(providerCredits * 1_000_000) / 206), credits,
    },
});

describe('CRUN template pricing (0631)', { skip: !process.env.DATABASE_URL }, () => {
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

    it('carries the multiplier on the three template rows and 270 on the three swap rows', async () => {
        const rows = (await pool.query(`SELECT id, template_credit_markup::float AS m FROM public.model_catalog
            WHERE template_credit_markup IS NOT NULL ORDER BY id`)).rows;
        assert.deepEqual(rows, ['kling', 'seedance', 'vidu'].map(p => ({ id: `crun-catalog-${p}-template`, m: 2 })));
        const swaps = (await pool.query(`SELECT credits_5s FROM public.model_catalog
            WHERE id IN ('kling-o1-reference','kling-o1-swap-crun','kling-o1-swap-crun-1080')`)).rows;
        assert.deepEqual(swaps.map(r => r.credits_5s), [270, 270, 270]);
    });

    it('debits 76 for a 37.63 CRUN-credit template, once', async () => {
        const u = await user(100), key = `price.${randomUUID()}`;
        assert.equal((await debit(u, key, 76, MODEL, billing(2, 37.63, 76))).ok, true);
        assert.equal((await debit(u, key, 76, MODEL, billing(2, 37.63, 76))).idempotent, true);
        assert.deepEqual([await balance(u), await jobs(u)], [24, 1]);
    });

    it('rounds the other owner examples up', async () => {
        for (const [crun, credits] of [[135, 270], [625.3, 1251]]) {
            const u = await user(2000);
            await debit(u, `price.${randomUUID()}`, credits, MODEL, billing(2, crun, credits));
            assert.equal(await balance(u), 2000 - credits);
        }
    });

    it('refuses any other figure before the debit commits', async () => {
        const u = await user(100);
        for (const [version, credits, charged] of [[2, 11, 11], [2, 57, 57], [2, 75, 75], [2, 76, 11], [1, 76, 76], [3, 76, 76]]) {
            await assert.rejects(debit(u, `price.${randomUUID()}`, charged, MODEL, billing(version, 37.63, credits)), /PROVIDER_SPEND_LIMIT:closed/);
        }
        assert.deepEqual([await balance(u), await jobs(u)], [100, 0]);
    });

    it('still takes the previous release at the price it quoted (version 1)', async () => {
        const u = await user(100);
        await debit(u, `price.${randomUUID()}`, 11, MODEL, billing(1, 37.63, 11));
        assert.equal(await balance(u), 89);
    });

    it('refuses version 2 while no multiplier is set', async () => {
        const u = await user(100);
        await pool.query('UPDATE public.model_catalog SET template_credit_markup=NULL WHERE id=$1', [MODEL]);
        try {
            await assert.rejects(debit(u, `price.${randomUUID()}`, 76, MODEL, billing(2, 37.63, 76)), /PROVIDER_SPEND_LIMIT:closed/);
        } finally {
            await pool.query('UPDATE public.model_catalog SET template_credit_markup=2 WHERE id=$1', [MODEL]);
        }
        assert.equal(await balance(u), 100);
    });

    it('debits 270 for a swap on the 1080p row', async () => {
        const u = await user(300);
        assert.equal((await debit(u, `price.${randomUUID()}`, 270, SWAP, {})).ok, true);
        assert.equal(await balance(u), 30);
    });

    it('replays without changing anything', async () => {
        const sql = (await readFile(new URL('./schema/supabase/0631_crun_template_price_markup.sql', import.meta.url), 'utf8'))
            .replace(/^BEGIN;$/m, '').replace(/^COMMIT;$/m, '');
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            await client.query(sql);
            await client.query(sql);
        } finally {
            await client.query('ROLLBACK');
            client.release();
        }
    });
});
