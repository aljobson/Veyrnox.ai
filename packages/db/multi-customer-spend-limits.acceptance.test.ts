import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const MIGRATION = readFileSync(new URL('./schema/supabase/0779_multi_customer_spend_limits.sql', import.meta.url), 'utf8');
const USD = 1_000_000;

// Everything runs in one transaction per test and is rolled back.
describe('spend limits for several customers (0779)', { skip: !process.env.DATABASE_URL }, () => {
    let client: pg.Client;
    const rows = async (sql: string, args: unknown[] = []) => (await client.query(sql, args)).rows;

    async function user() {
        const id = randomUUID();
        await client.query('INSERT INTO public.users(id,auth_id,email) VALUES($1,$2,$3)', [id, randomUUID(), `${id}@spend.test`]);
        return id;
    }

    const reserve = async (userId: string, provider: string, usd: number) => (await rows(
        'SELECT private.provider_spend_reserve($1,$2,NULL,$3,$4,$5) AS r',
        [userId, `multi:${randomUUID()}`, provider, 'supplier-test', usd * USD]))[0].r;

    async function fillAccountHour(provider: string) {
        const id = await user();
        for (let job = 0; job < 3; job += 1) assert.equal((await reserve(id, provider, 5)).ok, true);
        return id;
    }

    before(async () => {
        client = new pg.Client({ connectionString: process.env.DATABASE_URL });
        await client.connect();
    });
    after(async () => { await client?.end(); });
    afterEach(async () => { await client.query('ROLLBACK'); });
    beforeEach(async () => {
        await client.query('BEGIN');
        await client.query('DELETE FROM public.provider_spend_reservations');
        // The limits as they stood before 0779.
        await client.query(`UPDATE public.provider_spend_policy SET admission_open=true,max_job_microusd=5000000,
            user_hour_microusd=15000000,user_day_microusd=50000000,global_hour_microusd=50000000,global_day_microusd=250000000`);
        await client.query(`UPDATE public.provider_spend_provider_policy
            SET admission_open=true,hour_microusd=10000000,day_microusd=25000000 WHERE provider IN ('crun','fal')`);
    });

    it('lets a second customer in where one busy account used to block everybody', async () => {
        const busy = await user();
        for (let job = 0; job < 2; job += 1) assert.equal((await reserve(busy, 'crun', 5)).ok, true);
        const other = await user();
        assert.equal((await reserve(other, 'crun', 1)).scope, 'provider_hour');

        await client.query(MIGRATION);

        assert.equal((await reserve(other, 'crun', 1)).ok, true);
    });

    it('admits three accounts at their own hourly limit, then stops Crun at $50', async () => {
        await client.query(MIGRATION);
        for (let account = 0; account < 3; account += 1) await fillAccountHour('crun');
        const fourth = await user();
        assert.equal((await reserve(fourth, 'crun', 5)).ok, true);
        assert.equal((await reserve(fourth, 'crun', 1)).scope, 'provider_hour');
        assert.equal((await reserve(fourth, 'fal', 1)).ok, true, 'a full Crun must not close fal');
    });

    it('still stops one account at $15 an hour', async () => {
        await client.query(MIGRATION);
        const id = await fillAccountHour('crun');
        assert.equal((await reserve(id, 'crun', 1)).scope, 'user_hour');
        assert.equal((await reserve(id, 'fal', 1)).scope, 'user_hour');
    });

    it('changes only the intended limits, keeps a paused supplier paused and can be replayed', async () => {
        await client.query(`UPDATE public.provider_spend_provider_policy SET admission_open=false WHERE provider='crun'`);
        const others = `SELECT * FROM public.provider_spend_provider_policy WHERE provider NOT IN ('crun','fal') ORDER BY provider`;
        const untouched = await rows(others);
        await client.query(MIGRATION);
        await client.query(MIGRATION);
        assert.deepEqual(await rows(others), untouched);
        assert.deepEqual(await rows(`SELECT provider,admission_open,hour_microusd::int h,day_microusd::int d
            FROM public.provider_spend_provider_policy WHERE provider IN ('crun','fal') ORDER BY provider`), [
            { provider: 'crun', admission_open: false, h: 50 * USD, d: 150 * USD },
            { provider: 'fal', admission_open: true, h: 30 * USD, d: 75 * USD },
        ]);
        assert.deepEqual(await rows(`SELECT max_job_microusd::int job,user_hour_microusd::int uh,user_day_microusd::int ud,
            global_hour_microusd::int gh,global_day_microusd::int gd FROM public.provider_spend_policy`), [
            { job: 5 * USD, uh: 15 * USD, ud: 50 * USD, gh: 75 * USD, gd: 250 * USD },
        ]);
    });
});
