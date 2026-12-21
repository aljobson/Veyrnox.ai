import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
const url = process.env.DATABASE_URL;

// 0723 (ADR-0403): one Nano Banana Pro Edit on sale, the 12-Credit one. Runs on the legacy acceptance database, like
// grsai-edit-catalog: it builds the two rows itself inside a transaction.
test('0723 retires only the 47-Credit edit, replays, and refuses to leave no edit on sale',
    { skip: !url && 'DATABASE_URL not set' }, async () => {
        assert.doesNotMatch(url!, /supabase\.(co|com)/, 'isolated database only');
        const db = new pg.Client({ connectionString: url });
        await db.connect();
        try {
            await db.query('BEGIN');
            const read = (name: string) => readFile(new URL(`./schema/supabase/${name}`, import.meta.url), 'utf8');
            await db.query(await read('0029_cost_unit_and_deactivate_seedance.sql'));
            await db.query(await read('0086_nano_banana_pro.sql'));
            await db.query(await read('0111_grsai_nano_pro_staged.sql'));
            await db.query("UPDATE public.model_catalog SET active=true WHERE id IN ('nano-banana-pro-edit','nano-banana-pro-grsai')");
            await db.query(await read('0165_grsai_nano_pro_edit_staged.sql'));
            await db.query(await read('0166_grsai_nano_pro_edit_activation.sql'));
            // The file commits on its own; the body alone stays inside this rolled-back transaction.
            const retire = (await read('0723_retire_nano_banana_pro_edit_duplicate.sql')).replace(/^(BEGIN|COMMIT);$/gm, '');
            const active = async () => (await db.query(
                "SELECT id, active FROM public.model_catalog WHERE id LIKE 'nano-banana-pro-edit%' ORDER BY id")).rows;

            await db.query('SAVEPOINT unpriced');
            await assert.rejects(db.query(retire), /nothing retired/);
            await db.query('ROLLBACK TO SAVEPOINT unpriced');

            await db.query("UPDATE public.model_catalog SET credits_5s=12 WHERE id='nano-banana-pro-edit-grsai'");
            await db.query(retire);
            await db.query(retire);
            assert.deepEqual(await active(), [
                { id: 'nano-banana-pro-edit', active: false },
                { id: 'nano-banana-pro-edit-grsai', active: true },
            ]);
        } finally {
            await db.query('ROLLBACK');
            await db.end();
        }
    });
