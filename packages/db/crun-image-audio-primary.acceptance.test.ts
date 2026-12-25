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
      { id: 'qwen-3-tts-voice-design', provider: 'crun', provider_endpoint: 'crun:qwen3-tts/voice-design', active: true, credits_5s: 78, cost: 0.2524 }, // 0735
    ]);
  });

  it('sells both Nano Banana 3 offers at 5 credits on one proved Crun route each (0736, 0738)', async () => {
    const { rows } = await pool.query(`SELECT c.id, c.active, c.credits_5s, r.priority, r.supplier, r.state,
        r.endpoint = c.provider_endpoint AND r.cost_per_unit = c.provider_cost_per_unit AS matches, r.parity_record IS NOT NULL AS proved
      FROM public.model_catalog c JOIN public.model_routes r ON r.model_id = c.id
      WHERE c.id IN ('nano-banana-3','nano-banana-3-edit') ORDER BY c.id`);
    const sold = { active: true, credits_5s: 5, priority: 1, supplier: 'crun', state: 'active', matches: true, proved: true };
    assert.deepEqual(rows, [{ id: 'nano-banana-3', ...sold }, { id: 'nano-banana-3-edit', ...sold }]);
  });

  it('sells both Seedance 2.6 Flash offers at 99 credits on one proved Crun route each (0739, 0740)', async () => {
    const { rows } = await pool.query(`SELECT c.id, c.active, c.credits_5s, r.priority, r.supplier, r.state,
        r.endpoint = c.provider_endpoint AND r.cost_per_unit = c.provider_cost_per_unit AS matches, r.parity_record IS NOT NULL AS proved
      FROM public.model_catalog c JOIN public.model_routes r ON r.model_id = c.id
      WHERE c.id IN ('seedance-2.6-flash','seedance-2.6-flash-photo') ORDER BY c.id`);
    const sold = { active: true, credits_5s: 99, priority: 1, supplier: 'crun', state: 'active', matches: true, proved: true };
    assert.deepEqual(rows, [{ id: 'seedance-2.6-flash', ...sold }, { id: 'seedance-2.6-flash-photo', ...sold }]);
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

  // 0735 later moved Voice Design to 78 credits at $0.2524, so 0674 replays on the figures it was written for, inside a rollback.
  it('replays without changing route order or catalog dispatch', async () => {
    const migration = (await readFile(new URL('./schema/supabase/0674_activate_crun_image_audio.sql', import.meta.url), 'utf8'))
      .replace(/^(BEGIN|COMMIT);$/gm, '');
    const client = await pool.connect();
    const snapshot = async () => (await client.query(`SELECT c.id, c.provider, c.provider_endpoint, c.active,
        array_agg(ROW(r.priority,r.supplier,r.endpoint,r.state)::text ORDER BY r.priority) AS routes
      FROM public.model_catalog c JOIN public.model_routes r ON r.model_id=c.id
      WHERE c.id IN ('nano-banana-pro-grsai','nano-banana-pro-edit-grsai','qwen-3-tts-voice-design')
      GROUP BY c.id, c.provider, c.provider_endpoint, c.active ORDER BY c.id`)).rows;
    try {
      const beforeRows = await snapshot();
      await client.query('BEGIN');
      try {
        await client.query("UPDATE public.model_catalog SET credits_5s=28, provider_cost_per_unit=0.0388 WHERE id='qwen-3-tts-voice-design'");
        await client.query("UPDATE public.model_routes SET cost_per_unit=0.0388 WHERE model_id='qwen-3-tts-voice-design' AND supplier='crun'");
        await client.query(migration);
        assert.deepEqual(await snapshot(), beforeRows);
      } finally {
        await client.query('ROLLBACK');
      }
    } finally {
      client.release();
    }
  });

  it('0735 reprices Voice Design from 28 to 78, replays cleanly and refuses any other starting price', async () => {
    const migration = (await readFile(new URL('./schema/supabase/0735_voice_design_reprice.sql', import.meta.url), 'utf8'))
      .replace(/^(BEGIN|COMMIT);$/gm, '');
    const client = await pool.connect();
    const state = async () => (await client.query(`SELECT c.credits_5s, c.provider_cost_per_unit::float AS cost, r.cost_per_unit::float AS route_cost, c.active
      FROM public.model_catalog c JOIN public.model_routes r ON r.model_id=c.id AND r.supplier='crun'
      WHERE c.id='qwen-3-tts-voice-design'`)).rows;
    const repriced = [{ credits_5s: 78, cost: 0.2524, route_cost: 0.2524, active: true }];
    try {
      await client.query('BEGIN');
      try {
        await client.query("UPDATE public.model_catalog SET credits_5s=28, provider_cost_per_unit=0.0388 WHERE id='qwen-3-tts-voice-design'");
        await client.query("UPDATE public.model_routes SET cost_per_unit=0.0388 WHERE model_id='qwen-3-tts-voice-design' AND supplier='crun'");
        await client.query(migration);
        assert.deepEqual(await state(), repriced);
        await client.query(migration);
        assert.deepEqual(await state(), repriced);
        await client.query("UPDATE public.model_catalog SET credits_5s=100 WHERE id='qwen-3-tts-voice-design'");
        await assert.rejects(client.query(migration), /Expected one active Voice Design row/);
      } finally {
        await client.query('ROLLBACK');
      }
    } finally {
      client.release();
    }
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

// 0727: Hailuo 02 and Wan 2.5 Crun first (Wan at 180) and their Music Video shots on Crun. Kept in this file because it
// already runs on the fully replayed database (ledger-tests.yml, rebuild_check), which a new file would not.
describe('CRUN Hailuo 02 and Wan 2.5 first (0727)', { skip: !process.env.DATABASE_URL }, () => {
  let pool: pg.Pool;
  const one = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0];

  before(async () => {
    assert.doesNotMatch(process.env.DATABASE_URL!, /supabase\.(co|com)/, 'use an isolated test database');
    const { default: pg } = await import('pg');
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  });
  after(async () => { if (pool) await pool.end(); });

  const catalog = async (db: pg.Pool | pg.PoolClient = pool) => (await db.query(`SELECT id, provider, provider_endpoint, credits_5s,
      provider_cost_per_unit::float AS cost, billing_seconds::float AS billing_seconds FROM public.model_catalog
    WHERE id IN ('hailuo-02-kie','wan-2.5-kie') ORDER BY id`)).rows;
  const routes = async (db: pg.Pool | pg.PoolClient = pool) => (await db.query(`SELECT model_id, priority, supplier, endpoint, state,
      cost_per_unit::float AS cost, parity_record IS NOT NULL AS proved
    FROM public.model_routes WHERE model_id IN ('hailuo-02-kie','wan-2.5-kie') AND state='active' ORDER BY model_id, priority`)).rows;
  const shots = async (db: pg.Pool | pg.PoolClient = pool) => (await db.query(`SELECT model, supplier, endpoint, seconds, clip, cap
    FROM private.mv716_models() WHERE model IN ('hailuo-02-kie','wan-2.5-kie') ORDER BY model`)).rows;

  it('serves both from Crun at 47 and 180 with kie second', async () => {
    assert.deepEqual(await catalog(), [
      { id: 'hailuo-02-kie', provider: 'crun', provider_endpoint: 'crun:minimax/hailuo-02', credits_5s: 47, cost: 0.1456, billing_seconds: 6 },
      { id: 'wan-2.5-kie', provider: 'crun', provider_endpoint: 'crun:wan/2-5-preview-t2v', credits_5s: 180, cost: 0.5825, billing_seconds: 5 },
    ]);
    assert.deepEqual(await routes(), [
      { model_id: 'hailuo-02-kie', priority: 1, supplier: 'crun', endpoint: 'crun:minimax/hailuo-02', state: 'active', cost: 0.1456, proved: true },
      { model_id: 'hailuo-02-kie', priority: 2, supplier: 'kie', endpoint: 'market:hailuo/02-text-to-video-standard', state: 'active', cost: 0.15, proved: true },
      { model_id: 'wan-2.5-kie', priority: 1, supplier: 'crun', endpoint: 'crun:wan/2-5-preview-t2v', state: 'active', cost: 0.5825, proved: true },
      { model_id: 'wan-2.5-kie', priority: 2, supplier: 'kie', endpoint: 'market:wan/2-5-text-to-video', state: 'active', cost: 0.3, proved: true },
    ]);
  });

  it('sells the Music Video shots on Crun with unchanged terms and prices them from the catalog', async () => {
    assert.deepEqual(await shots(), [
      { model: 'hailuo-02-kie', supplier: 'crun', endpoint: 'crun:minimax/hailuo-02', seconds: 6, clip: '768p', cap: 1500 },
      { model: 'wan-2.5-kie', supplier: 'crun', endpoint: 'crun:wan/2-5-preview-t2v', seconds: 5, clip: '720p', cap: 800 },
    ]);
    for (const [model, unit] of [['hailuo-02-kie', 47], ['wan-2.5-kie', 180]] as const) {
      const price = await one('SELECT unit FROM private.mv716_price($1, $2, 30, NULL, NULL)', [model, '720p']);
      assert.equal(price?.unit, unit, model);
    }
  });

  it('builds the Crun bodies the Worker rebuilds, and refuses what that builder would change', async () => {
    const payload = async (m: string, a: string, l: string, t: string) =>
      (await one('SELECT private.mv716_payload($1,$2,$3,$4) AS p', [m, a, l, t])).p;
    assert.deepEqual(await payload('hailuo-02-kie', '16:9', 'neon', 'city'),
      { model: 'minimax/hailuo-02', input: { prompt: 'neon\ncity', duration: 6, resolution: '768P', prompt_optimizer: false } });
    assert.deepEqual(await payload('wan-2.5-kie', '9:16', 'neon', 'city'),
      { model: 'wan/2-5-preview-t2v', input: { prompt: 'neon\ncity', duration: 5, resolution: '720P', aspect_ratio: '9:16', prompt_extend: false, shot_type: 'single' } });
    assert.equal(await payload('hailuo-02-kie', '9:16', 'neon', 'city'), null);
    assert.equal(await payload('wan-2.5-kie', '16:9', ' neon', 'city'), null);
    assert.equal(await payload('hailuo-02-kie', '16:9', 'neon', 'city '), null);
    assert.equal(await payload('wan-2.5-kie', '16:9', 'neon', 'x'.repeat(796)), null); // 801 > 800
  });

  it('keeps orders queued on kie valid and claimable, and refuses an unsubmitted kie quote', async () => {
    assert.deepEqual(
      (await one("SELECT private.mv727_kie_payload('wan-2.5-kie','9:16','neon','city') AS p")).p,
      { model: 'wan/2-5-text-to-video', input: { prompt: 'neon\ncity', duration: '5', aspect_ratio: '9:16', resolution: '720p', nsfw_checker: true } });
    assert.deepEqual(
      (await one("SELECT private.mv727_kie_payload('hailuo-02-kie','16:9','neon','city') AS p")).p,
      { model: 'hailuo/02-text-to-video-standard', input: { prompt: 'neon\ncity', duration: '6', nsfw_checker: true } });
    const checks = await one(`SELECT
        private.mv716_tuple('hailuo-02-kie','kie','market:hailuo/02-text-to-video-standard',6,'768p','assembly','16:9') AS kie_hailuo,
        private.mv716_tuple('wan-2.5-kie','kie','market:wan/2-5-text-to-video',5,'720p','assembly','9:16') AS kie_wan,
        private.mv716_tuple('wan-2.5-kie','crun','crun:wan/2-5-preview-t2v',5,'720p','assembly','9:16') AS crun_wan,
        private.mv716_tuple('hailuo-02-kie','crun','crun:minimax/hailuo-02',6,'768p','assembly','9:16') AS crun_hailuo_portrait,
        private.mv716_tuple('wan-2.5-kie','kie','crun:wan/2-5-preview-t2v',5,'720p','assembly','9:16') AS mixed,
        private.mv716_endpoint('market:wan/2-5-text-to-video') AS kie_endpoint,
        private.mv716_endpoint('crun:minimax/hailuo-02') AS crun_endpoint,
        private.mv716_endpoint('market:veo3') AS other`);
    assert.deepEqual(checks, { kie_hailuo: true, kie_wan: true, crun_wan: true, crun_hailuo_portrait: false, mixed: false,
      kie_endpoint: true, crun_endpoint: true, other: false });
    const src = async (fn: string) => (await one('SELECT prosrc FROM pg_catalog.pg_proc WHERE oid = to_regprocedure($1)', [fn])).prosrc as string;
    assert.match(await src('private.mv716_claim(text)'), /CASE WHEN q\.supplier='kie' THEN private\.mv727_kie_payload\(/);
    assert.match(await src('public.music_video_submit(text,uuid,text)'),
      /IF NOT EXISTS\(SELECT FROM private\.mv716_models\(\) m WHERE \(m\.model,m\.supplier,m\.endpoint\)=\(q\.shot_model_id,q\.supplier,q\.shot_endpoint\)\) THEN RETURN jsonb_build_object\('ok',false,'code','PRICE_CHANGED'\)/);
  });

  it('replays without changing anything', async () => {
    const sql = (await readFile(new URL('./schema/supabase/0727_crun_hailuo_wan_first.sql', import.meta.url), 'utf8'))
      .replace(/^(BEGIN|COMMIT);$/gm, '');
    const client = await pool.connect();
    try {
      const state = async () => [await catalog(client), await routes(client), await shots(client)];
      const beforeRows = await state();
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(sql);
        assert.deepEqual(await state(), beforeRows);
      } finally {
        await client.query('ROLLBACK');
      }
    } finally {
      client.release();
    }
  });
});
