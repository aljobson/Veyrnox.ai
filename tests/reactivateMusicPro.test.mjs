import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../packages/db/schema/supabase/0651_reactivate_music_pro.sql', import.meta.url), 'utf8');
const sql = migration.replace(/--.*$/gm, '');

test('relists only Music Pro, at the repriced 18 credits on Crun', () => {
  assert.match(sql, /SET active = true,\s+credits_5s = 18/);
  assert.match(sql, /AND provider = 'crun'/);
  assert.match(sql, /AND provider_cost_per_unit = 0\.0583/);
  assert.match(sql, /AND NOT gated_flag/);
  assert.doesNotMatch(sql, /'ace-step'/);
  assert.equal((sql.match(/IF affected <> 1 THEN/g) || []).length, 2);
});

test('refuses an open breaker, a missing parity record, the wrong contract or a lost margin', () => {
  assert.match(sql, /breaker_opened_at IS NULL/);
  assert.match(sql, /btrim\(parity_record\) <> ''/);
  assert.match(sql, /crun_suno_margin_ok\(18, 0\.0583\) IS DISTINCT FROM true/);
  assert.match(sql, /music_active_provider_contract\('ace-step-1\.5'\) IS DISTINCT FROM 'crun-suno-v1'/);
});

test('never reads or writes jobs, quotes or money', () => {
  assert.doesNotMatch(sql, /public\.(jobs|ledger_entries|credit_balances|music_generation_\w+|crun_dispatch)/);
});
