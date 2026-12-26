// Run against an isolated, fully migrated local database; everything is rolled back.
// ADR-0321 amendment 1: rows past 90 days go even while collection is off.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) || new URL(url).searchParams.has('host')) {
  throw new Error('isolated local DATABASE_URL required');
}
const client = new pg.Client({ connectionString: url });
await client.connect();
const rows = async (sql, args = []) => (await client.query(sql, args)).rows;
const sweep = async () => (await rows('SELECT public.telemetry_retention_sweep() AS n'))[0].n;

try {
  await client.query('BEGIN');
  const migration = await readFile(new URL('../packages/db/schema/supabase/0757_telemetry_retention_sweep.sql', import.meta.url), 'utf8');
  await client.query(migration);
  await client.query(migration);

  await client.query("DELETE FROM public.runtime_switches WHERE key = 'telemetry'");
  await client.query('DELETE FROM public.traffic_hourly');
  await client.query('DELETE FROM public.route_usage_hourly');
  for (const age of ['91 days', '89 days', '0 days']) {
    await client.query("INSERT INTO public.traffic_hourly VALUES (now() - $1::interval, '/', 'GB', 'desktop', 'direct', 7)", [age]);
    await client.query("INSERT INTO public.route_usage_hourly VALUES (now() - $1::interval, '/', 'GET', '2xx', 7, 70, 20)", [age]);
  }

  assert.equal(await sweep(), 2, 'one expired row leaves each table with collection off');
  for (const table of ['traffic_hourly', 'route_usage_hourly']) {
    const [left] = await rows(`SELECT count(*)::int AS n, min(hour) > now() - interval '90 days' AS fresh FROM public.${table}`);
    assert.deepEqual(left, { n: 2, fresh: true }, `${table} keeps rows inside 90 days`);
  }
  assert.equal(await sweep(), 0, 'a second run changes nothing');

  for (const role of ['anon', 'authenticated', 'service_role']) {
    const [grant] = await rows("SELECT has_function_privilege($1, 'public.telemetry_retention_sweep()', 'EXECUTE') AS allowed", [role]);
    assert.equal(grant.allowed, false, `${role} cannot run the sweep`);
  }
  const [fn] = await rows("SELECT prosecdef, proconfig FROM pg_proc WHERE oid = 'public.telemetry_retention_sweep()'::regprocedure");
  assert.deepEqual(fn, { prosecdef: true, proconfig: ['search_path=""'] });
  console.log('Telemetry retention: expiry with collection off, fresh rows kept, replay and grants passed');
} finally {
  await client.query('ROLLBACK');
  await client.end();
}
