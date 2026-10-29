import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../packages/db/schema/supabase/0249_expand_fal_prompt_boundary.sql', import.meta.url), 'utf8');

test('durable FAL admission and its outbox accept the 30,000-character prompt envelope', () => {
    assert.match(sql, /fal_dispatch_payload_check/);
    assert.ok((sql.match(/262144/g) || []).length >= 2);
    assert.match(sql, /pg_get_functiondef/);
    assert.match(sql, /regexp_replace/);
    assert.match(sql, /p_inputs/);
    assert.match(sql, /p_payload/);
});
