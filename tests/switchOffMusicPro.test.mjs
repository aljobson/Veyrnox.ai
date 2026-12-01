import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../packages/db/schema/supabase/0653_switch_off_music_pro.sql', import.meta.url), 'utf8');
const sql = migration.replace(/--.*$/gm, '');

test('switches off only Music Pro and requires basic Music to stay on', () => {
  assert.match(sql, /SET active = false[\s\S]*WHERE id = 'ace-step-1\.5' AND modality = 'text-to-audio'/);
  assert.match(sql, /IF affected <> 1 THEN/);
  assert.match(sql, /WHERE id = 'ace-step'\) IS DISTINCT FROM true/);
});

test('leaves routes, jobs and money alone so running songs settle or refund', () => {
  assert.doesNotMatch(sql, /public\.(model_routes|jobs|ledger_entries|credit_balances|music_generation_\w+|crun_dispatch)/);
});
