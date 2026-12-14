import { after, before, beforeEach, afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type pg from 'pg';

const FILE = '0684_pause_two_audio_offers.sql';
const OFFERS = ['ace-step-1.5', 'suno-sounds'];

// The statement a later migration would use to sell both products again. It is
// kept here, not as a migration file, because the pending migrations all run
// together and it would cancel the pause at once.
const RESUME = `DO $$
DECLARE affected BIGINT;
BEGIN
    UPDATE public.model_catalog
       SET active = true, updated_at = statement_timestamp()
     WHERE (id = 'ace-step-1.5' AND provider = 'crun'
            AND provider_endpoint = 'crun:suno/music-generate'
            AND credits_5s = 18 AND provider_cost_per_unit = 0.0583)
        OR (id = 'suno-sounds' AND provider = 'crun'
            AND provider_endpoint = 'crun:suno/sounds-generate'
            AND credits_5s = 4 AND provider_cost_per_unit = 0.0122);
    GET DIAGNOSTICS affected = ROW_COUNT;
    IF affected <> 2 THEN
        RAISE EXCEPTION 'Expected two unchanged audio offers to resume, updated %', affected;
    END IF;
END $$;`;

// Needs the fully replayed catalog. Every case runs in one transaction and is rolled back.
describe('pause of two audio offers (0684)', { skip: !process.env.DATABASE_URL }, () => {
  let pool: pg.Pool;
  let client: pg.PoolClient;
  let pause: string;

  type Row = Record<string, unknown> & { id: string };
  const catalog = async (): Promise<Map<string, Row>> => new Map((await client.query(
    'SELECT to_jsonb(c) AS row FROM public.model_catalog c ORDER BY id',
  )).rows.map(({ row }) => [row.id, row]));
  const others = async () => (await client.query(`SELECT
      (SELECT md5(coalesce(string_agg(to_jsonb(r)::text, '' ORDER BY r.id), '')) FROM public.model_routes r) AS routes,
      (SELECT count(*)::int FROM public.jobs) AS jobs,
      (SELECT count(*)::int FROM public.ledger_entries) AS ledger`)).rows[0];
  const changed = (a: Map<string, Row>, b: Map<string, Row>) => {
    assert.deepEqual([...b.keys()], [...a.keys()]);
    return [...a].flatMap(([id, row]) => Object.keys(row)
      .filter((key) => JSON.stringify(row[key]) !== JSON.stringify(b.get(id)![key]))
      .map((key) => `${id}.${key}`)).sort();
  };
  const BOTH = OFFERS.flatMap((id) => [`${id}.active`, `${id}.updated_at`]).sort();

  before(async () => {
    assert.doesNotMatch(process.env.DATABASE_URL!, /supabase\.(co|com)/, 'use an isolated test database');
    const file = await readFile(new URL(`./schema/supabase/${FILE}`, import.meta.url), 'utf8');
    // The file opens and closes its own transaction; the cases need to roll back instead.
    const body = file.replace(/--.*$/gm, '').trim();
    assert.match(body, /^BEGIN;[\s\S]*COMMIT;$/);
    pause = body.replace(/^BEGIN;/, '').replace(/COMMIT;$/, '');
    const { default: pg } = await import('pg');
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  });
  after(async () => { if (pool) await pool.end(); });

  beforeEach(async () => {
    client = await pool.connect();
    await client.query('BEGIN');
    // Start from "both on sale", with an old change time so that the new one is visible.
    const { rowCount } = await client.query(`UPDATE public.model_catalog
      SET active = true, updated_at = '2026-01-01T00:00:00Z' WHERE id = ANY($1)`, [OFFERS]);
    assert.equal(rowCount, 2);
  });
  afterEach(async () => {
    await client.query('ROLLBACK');
    client.release();
  });

  it('takes exactly these two offers off sale and changes nothing else', async () => {
    const [rows, rest] = [await catalog(), await others()];
    assert.ok([...rows.values()].filter((row) => row.active).length > 10, 'other offers are on sale');
    await client.query(pause);
    const next = await catalog();
    assert.deepEqual(changed(rows, next), BOTH);
    for (const id of OFFERS) assert.equal(next.get(id)!.active, false);
    assert.deepEqual(await others(), rest);
  });

  it('can run again without another effect on the offers', async () => {
    await client.query(pause);
    const rows = await catalog();
    await client.query(pause);
    const next = await catalog();
    for (const id of OFFERS) assert.equal(next.get(id)!.active, false);
    assert.ok(changed(rows, next).every((field) => OFFERS.some((id) => field === `${id}.updated_at`)));
  });

  for (const id of OFFERS) {
    it(`stops and changes nothing when ${id} has another supplier product`, async () => {
      await client.query("UPDATE public.model_catalog SET provider_endpoint = 'other/endpoint' WHERE id = $1", [id]);
      const rows = await catalog();
      await client.query('SAVEPOINT attempt');
      await assert.rejects(client.query(pause), /Expected two audio offers to pause, updated 1/);
      await client.query('ROLLBACK TO SAVEPOINT attempt');
      assert.deepEqual(changed(rows, await catalog()), []);
    });
  }

  it('resumes exactly these two offers when nothing else changed', async () => {
    const original = await catalog();
    await client.query(pause);
    const rows = await catalog();
    await client.query(RESUME);
    const next = await catalog();
    assert.deepEqual(changed(rows, next).filter((field) => field.endsWith('.active')), OFFERS.map((id) => `${id}.active`));
    assert.deepEqual(changed(original, next), OFFERS.map((id) => `${id}.updated_at`));
  });

  const changes: [string, string][] = [
    ['supplier', "provider = 'fal'"],
    ['supplier product', "provider_endpoint = 'other/endpoint'"],
    ['price', 'credits_5s = credits_5s + 1'],
    ['supplier cost', 'provider_cost_per_unit = provider_cost_per_unit - 0.0001'],
  ];
  for (const id of OFFERS) {
    for (const [name, assignment] of changes) {
      it(`does not resume either offer when the ${name} of ${id} changed`, async () => {
        await client.query(pause);
        const { rowCount } = await client.query(`UPDATE public.model_catalog SET ${assignment} WHERE id = $1`, [id]);
        assert.equal(rowCount, 1);
        const rows = await catalog();
        await client.query('SAVEPOINT attempt');
        await assert.rejects(client.query(RESUME), /Expected two unchanged audio offers to resume, updated 1/);
        await client.query('ROLLBACK TO SAVEPOINT attempt');
        assert.deepEqual(changed(rows, await catalog()), []);
      });
    }
  }
});
