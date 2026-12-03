import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../packages/db/schema/supabase/0656_unlist_music_base_offer.sql', import.meta.url), 'utf8');
const sql = migration.replace(/--.*$/gm, '');

test('unlists only the base Music offer and insists Music Pro stays listed', () => {
  assert.match(sql, /SET active = false/);
  assert.match(sql, /WHERE id = 'ace-step' AND modality = 'text-to-audio'/);
  assert.match(sql, /id = 'ace-step-1\.5' AND modality = 'text-to-audio' AND active/);
  assert.equal((sql.match(/IF affected <> 1 THEN/g) || []).length, 2);
  assert.doesNotMatch(sql, /active = true/);
});

test('is replay-safe and never reads or writes jobs, quotes, routes or money', () => {
  // The UPDATE matches on id alone, so a replay still updates one row.
  assert.doesNotMatch(sql.match(/UPDATE[\s\S]*?GET DIAGNOSTICS/)[0], /\bactive\b\s*(=|AND)\s*true|AND active/);
  assert.doesNotMatch(sql, /public\.(jobs|ledger_entries|credit_balances|model_routes|music_generation_\w+|crun_dispatch)/);
});
