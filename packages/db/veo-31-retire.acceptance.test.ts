import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
const url = process.env.DATABASE_URL;

// 0724 (UAT 2026-12-21 C-3): Veo 3.1 and Veo 3.1 Fast go off sale, Veo 3.1 Lite stays. Runs on the legacy acceptance
// database, like nano-banana-edit-retire: it builds the three rows itself inside a transaction that is rolled back.
test('0724 retires Veo 3.1 and Veo 3.1 Fast only, replays, and refuses to run while Lite is off sale',
    { skip: !url && 'DATABASE_URL not set' }, async () => {
        assert.doesNotMatch(url!, /supabase\.(co|com)/, 'isolated database only');
        const db = new pg.Client({ connectionString: url });
        await db.connect();
        try {
            await db.query('BEGIN');
            const read = (name: string) => readFile(new URL(`./schema/supabase/${name}`, import.meta.url), 'utf8');
            await db.query(await read('0029_cost_unit_and_deactivate_seedance.sql'));
            await db.query(await read('0035_kie_openrouter_catalog_rows.sql'));
            await db.query(await read('0078_kie_veo_lite_row.sql'));
            await db.query("UPDATE public.model_catalog SET active=true WHERE id IN ('veo-3.1-kie','veo-3.1-fast-kie')");
            // The file commits on its own; the body alone stays inside this rolled-back transaction.
            const retire = (await read('0724_retire_veo_31_and_fast.sql')).replace(/^(BEGIN|COMMIT);$/gm, '');
            const active = async () => (await db.query(
                "SELECT id, active FROM public.model_catalog WHERE id IN ('veo-3.1-kie','veo-3.1-fast-kie','veo-3.1-lite-kie') ORDER BY id")).rows;

            await db.query('SAVEPOINT lite_off');
            await db.query("UPDATE public.model_catalog SET active=false WHERE id='veo-3.1-lite-kie'");
            await assert.rejects(db.query(retire), /nothing retired/);
            await db.query('ROLLBACK TO SAVEPOINT lite_off');

            await db.query("UPDATE public.model_catalog SET active=true WHERE id='veo-3.1-lite-kie'");
            await db.query(retire);
            await db.query(retire);
            assert.deepEqual(await active(), [
                { id: 'veo-3.1-fast-kie', active: false },
                { id: 'veo-3.1-kie', active: false },
                { id: 'veo-3.1-lite-kie', active: true },
            ]);
        } finally {
            await db.query('ROLLBACK');
            await db.end();
        }
    });
