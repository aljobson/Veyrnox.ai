import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Only inside a caller-owned rollback transaction on a disposable test database.
// Reinstall the actual historical guards for proofs that replay historical prices.
// Current-unit checks must run before this helper; no trigger is disabled.
export async function historicalCreditFloor(db, { chat = false } = {}) {
    const read = name => readFile(new URL(`../../packages/db/schema/supabase/${name}`, import.meta.url), 'utf8');
    const source = await read('0366_whole_credit_price_floor.sql');
    const fn = source.match(/CREATE OR REPLACE FUNCTION public\.model_catalog_margin_floor\(\)[\s\S]*?\$\$;/)?.[0];
    assert.ok(fn, 'historical margin trigger definition');
    await db.query(fn);
    if (!chat) return;
    for (const [name, file] of [
        ['thinking', '0197_chat_models_options.sql'], ['web', '0197_chat_models_options.sql'],
        ['images', '0198_chat_models_images.sql'], ['long_text', '0517_chat_long_message_extra.sql'],
        ['research', '0214_chat_research_pricing.sql'],
    ]) {
        const constraint = `model_catalog_chat_${name}_check`;
        const sql = (await read(file)).match(new RegExp(`ALTER TABLE public\\.model_catalog ADD CONSTRAINT ${constraint} CHECK \\([\\s\\S]*?;`))?.[0];
        assert.ok(sql, `${constraint}: historical CHECK`);
        await db.query(`ALTER TABLE public.model_catalog DROP CONSTRAINT ${constraint}`);
        await db.query(sql);
    }
}
