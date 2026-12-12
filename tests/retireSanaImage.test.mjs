import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { REGISTRY } from '../lib/modelCapabilities.js';
import { FALLBACK_MODEL_ENDPOINTS } from '../lib/fallbackModelCapabilities.js';
import { MODELS } from '../app/veyrnox/_lib/tokens.js';

const migration = await readFile(new URL('../packages/db/schema/supabase/0675_retire_sana_image.sql', import.meta.url), 'utf8');
const summaries = await readFile(new URL('../app/veyrnox/_lib/modelSummaries.js', import.meta.url), 'utf8');

test('migration 0675 deactivates exactly the Sana image row', () => {
  assert.match(migration, /SET active = false/);
  assert.match(
    migration,
    /id = 'sana-1\.5-4\.8b' AND provider = 'fal'\s+AND provider_endpoint = 'fal-ai\/sana\/v1\.5\/4\.8b'\s+AND modality = 'text-to-image'/,
  );
  assert.match(migration, /IF affected <> 1 THEN/);
});

test('migration 0675 leaves routes, jobs and ledger rows alone', () => {
  for (const table of ['model_routes', 'jobs', 'job_attempts', 'assets', 'credit_holds', 'ledger_entries', 'credit_balances']) {
    assert.doesNotMatch(migration, new RegExp(`UPDATE public\\.${table}\\b`, 'i'), table);
  }
});

test('no active web catalog still lists Sana', () => {
  assert.equal(REGISTRY['fal-ai/sana/v1.5/4.8b'], undefined);
  assert.equal(FALLBACK_MODEL_ENDPOINTS['sana-1.5-4.8b'], undefined);
  assert.ok(!MODELS.some((m) => m.id === 'sana-1.5-4.8b'));
  assert.doesNotMatch(summaries, /sana/i);
});
