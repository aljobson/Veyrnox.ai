import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type pg from 'pg';
import { PROMPT_ROUTES } from '../../lib/promptRouteLimits.js';
import { capabilityFor } from '../../lib/modelCapabilities.js';

describe('CRUN image/audio activation (0674)', { skip: !process.env.DATABASE_URL }, () => {
  let pool: pg.Pool;

  before(async () => {
    assert.doesNotMatch(process.env.DATABASE_URL!, /supabase\.(co|com)/, 'use an isolated test database');
    const { default: pg } = await import('pg');
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  });

  after(async () => {
    if (pool) await pool.end();
  });

  it('serves both Nano Pro contracts and Voice Design from CRUN', async () => {
    const { rows } = await pool.query(`SELECT id, provider, provider_endpoint, active, credits_5s,
        provider_cost_per_unit::float AS cost
      FROM public.model_catalog
      WHERE id IN ('nano-banana-pro-grsai','nano-banana-pro-edit-grsai','qwen-3-tts-voice-design')
      ORDER BY id`);
    assert.deepEqual(rows, [
      { id: 'nano-banana-pro-edit-grsai', provider: 'crun', provider_endpoint: 'crun:google/nano-banana-pro-edit', active: true, credits_5s: 12, cost: 0.0388 },
      { id: 'nano-banana-pro-grsai', provider: 'crun', provider_endpoint: 'crun:google/nano-banana-pro', active: true, credits_5s: 12, cost: 0.0388 },
      { id: 'qwen-3-tts-voice-design', provider: 'crun', provider_endpoint: 'crun:qwen3-tts/voice-design', active: true, credits_5s: 28, cost: 0.0388 },
    ]);
  });

  it('keeps the intended secondary route order', async () => {
    const { rows } = await pool.query(`SELECT model_id, priority, supplier, endpoint, state,
        parity_record IS NOT NULL AS proved
      FROM public.model_routes
      WHERE model_id IN ('nano-banana-pro-grsai','nano-banana-pro-edit-grsai','qwen-3-tts-voice-design')
      ORDER BY model_id, priority`);
    assert.deepEqual(rows, [
      { model_id: 'nano-banana-pro-edit-grsai', priority: 1, supplier: 'crun', endpoint: 'crun:google/nano-banana-pro-edit', state: 'active', proved: true },
      { model_id: 'nano-banana-pro-edit-grsai', priority: 2, supplier: 'grsai', endpoint: 'grsai:nano-banana-pro-edit', state: 'active', proved: true },
      { model_id: 'nano-banana-pro-grsai', priority: 1, supplier: 'crun', endpoint: 'crun:google/nano-banana-pro', state: 'active', proved: true },
      { model_id: 'nano-banana-pro-grsai', priority: 2, supplier: 'grsai', endpoint: 'grsai:nano-banana-pro', state: 'active', proved: true },
      { model_id: 'nano-banana-pro-grsai', priority: 3, supplier: 'kie', endpoint: 'market:nano-banana-pro', state: 'active', proved: true },
      { model_id: 'qwen-3-tts-voice-design', priority: 1, supplier: 'crun', endpoint: 'crun:qwen3-tts/voice-design', state: 'active', proved: true },
      { model_id: 'qwen-3-tts-voice-design', priority: 2, supplier: 'fal', endpoint: 'fal-ai/qwen-3-tts/voice-design/1.7b', state: 'standby', proved: false },
    ]);
  });

  it('replays without changing route order or catalog dispatch', async () => {
    const migration = await readFile(new URL('./schema/supabase/0674_activate_crun_image_audio.sql', import.meta.url), 'utf8');
    const snapshot = async () => (await pool.query(`SELECT c.id, c.provider, c.provider_endpoint, c.active,
        array_agg(ROW(r.priority,r.supplier,r.endpoint,r.state)::text ORDER BY r.priority) AS routes
      FROM public.model_catalog c JOIN public.model_routes r ON r.model_id=c.id
      WHERE c.id IN ('nano-banana-pro-grsai','nano-banana-pro-edit-grsai','qwen-3-tts-voice-design')
      GROUP BY c.id, c.provider, c.provider_endpoint, c.active ORDER BY c.id`)).rows;
    const beforeRows = await snapshot();
    await pool.query(migration);
    assert.deepEqual(await snapshot(), beforeRows);
  });

  // The offered prompt limit is the lowest among a model's routes. lib/promptRouteLimits.js names those routes in code, so
  // a migration that adds or changes a route must change that table too, or a longer prompt could be sold than a route takes.
  it('has every model that two or more prompt routes can serve in the prompt-limit table', async () => {
    const { rows } = await pool.query(`SELECT model_id, endpoint FROM public.model_routes
      WHERE state IN ('active','standby') ORDER BY model_id, priority`);
    const migrated = new Map<string, string[]>();
    for (const { model_id, endpoint } of rows) {
      if (!capabilityFor(endpoint)?.inputs?.prompt) continue;
      migrated.set(model_id, [...(migrated.get(model_id) ?? []), endpoint]);
    }
    const shared = Object.fromEntries([...migrated].filter(([, endpoints]) => endpoints.length > 1));
    assert.deepEqual(shared, PROMPT_ROUTES);
  });
});
