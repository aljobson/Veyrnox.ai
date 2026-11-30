#!/usr/bin/env node
// Full-schema acceptance, including two-connection deletion races. Only an
// isolated database contains committed fixtures; never mutate the supplied DB.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { interpretTask } from '../packages/adapters/crun.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required (local replay database)');
const dbName = `supplier_tracks_${randomUUID().replaceAll('-', '')}`;
const isolated = new URL(url); isolated.pathname = `/${dbName}`;
const admin = new pg.Client({ connectionString: url });
let created = false, a, b;
const result = async (client, sql, args = []) => (await client.query(sql, args)).rows[0];
const record = async (client, f, tracks = [{ supplier_track_id: 'suno_1', lyrics: 'private lyrics' }], task = f.task) =>
  (await result(client, 'SELECT public.record_music_supplier_tracks($1,$2,$3::jsonb) AS r', [f.job, task, JSON.stringify(tracks)])).r;
const count = async f => Number((await result(a, 'SELECT count(*) FROM public.music_supplier_tracks WHERE job_id=$1', [f.job])).count);
async function fixture() {
  const f = { user: randomUUID(), job: randomUUID(), task: randomUUID() }; f.auth = f.user;
  await a.query('INSERT INTO public.users(id,auth_id,email) VALUES($1,$2,$3)', [f.user, f.auth, `${f.user}@example.invalid`]);
  await a.query(`INSERT INTO public.jobs(id,user_id,idempotency_key,model_id,credits,state,provider,provider_job_id,inputs)
    VALUES($1,$2,$3,'ace-step',1,'STORED','crun',$4,'{}')`, [f.job, f.user, randomUUID(), f.task]);
  await a.query(`INSERT INTO public.crun_dispatch(job_id,endpoint,payload,state,provider_job_id)
    VALUES($1,'crun:suno/music-generate','{}','CLOSED',$2)`, [f.job, f.task]);
  return f;
}
async function erase(client, f, kind) {
  if (kind === 'job') {
    const r = await result(client, 'SELECT public.delete_user_job($1,$2) AS r', [f.auth, f.job]);
    assert.equal(r.r.ok, true, JSON.stringify(r.r));
  } else {
    // erase_account uses this tombstone, without setting jobs.deleted_at.
    await client.query('UPDATE public.users SET deleted_at=now() WHERE id=$1', [f.user]);
  }
}
async function waitForBlock(pid, observer = a) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const row = await result(observer, 'SELECT cardinality(pg_blocking_pids($1)) > 0 AS blocked', [pid]);
    if (row.blocked) return;
    await delay(20);
  }
  assert.fail('second connection did not block on the first transaction');
}
await admin.connect();
try {
  await admin.query(`CREATE DATABASE ${dbName} TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`); created = true;
  await promisify(execFile)(process.execPath, ['scripts/replay-migrations.mjs'], {
    cwd: new URL('..', import.meta.url), env: { ...process.env, DATABASE_URL: isolated.href }, maxBuffer: 8 * 1024 * 1024,
  });
  a = new pg.Client({ connectionString: isolated.href }); b = new pg.Client({ connectionString: isolated.href });
  await a.connect(); await b.connect();
  await b.query("SET statement_timeout='10s'");
  const migration = await readFile(new URL('../packages/db/schema/supabase/0632_music_supplier_tracks.sql', import.meta.url), 'utf8');
  await a.query(migration); await a.query(migration);
  const f = await fixture();
  const money = (await a.query('SELECT * FROM public.ledger_entries ORDER BY id')).rows;
  const balances = (await a.query('SELECT * FROM public.credit_balances ORDER BY user_id')).rows;
  await a.query('SET ROLE service_role');
  assert.equal((await record(a, f, [{ supplier_track_id: 'suno_1', title: 'first', user_id: randomUUID() },
    { supplier_track_id: 'suno_2' }, { supplier_track_id: 'ignored' }])).ok, true);
  await a.query('RESET ROLE');
  assert.equal(await count(f), 2);
  const original = (await a.query('SELECT * FROM public.music_supplier_tracks WHERE job_id=$1 ORDER BY ordinal', [f.job])).rows;
  assert.ok(original.every(row => row.user_id === f.user));
  assert.equal((await record(a, f, [{ title: 'changed' }])).ok, true);
  assert.deepEqual((await a.query('SELECT * FROM public.music_supplier_tracks WHERE job_id=$1 ORDER BY ordinal', [f.job])).rows, original);
  const blocked = (await result(a, 'SELECT public.prepare_account_deletion($1) AS r', [f.auth])).r;
  assert.equal(blocked.eligible, false); assert.ok(blocked.blockers.includes('music_content_present'));

  for (const reason of ['wrong_task', 'non_crun', 'no_dispatch', 'dispatch_mismatch', 'deleted_job', 'erased_owner']) {
    const bad = await fixture();
    if (reason === 'non_crun') await a.query("UPDATE public.jobs SET provider='fal' WHERE id=$1", [bad.job]);
    if (reason === 'no_dispatch') await a.query('DELETE FROM public.crun_dispatch WHERE job_id=$1', [bad.job]);
    if (reason === 'dispatch_mismatch') await a.query("UPDATE public.crun_dispatch SET provider_job_id='different' WHERE job_id=$1", [bad.job]);
    if (reason === 'deleted_job') await a.query('UPDATE public.jobs SET deleted_at=now() WHERE id=$1', [bad.job]);
    if (reason === 'erased_owner') await erase(a, bad, 'owner');
    assert.equal((await record(a, bad, undefined, reason === 'wrong_task' ? 'wrong' : bad.task)).ok, false, reason);
    assert.equal(await count(bad), 0);
  }
  // A token minted before capture must be rechecked by erase_account.
  const preparedOwner = await fixture();
  const prepared = (await result(a, 'SELECT public.prepare_account_deletion($1) AS r', [preparedOwner.auth])).r;
  assert.equal(prepared.eligible, true, JSON.stringify(prepared));
  assert.equal((await record(a, preparedOwner)).ok, true);
  const refusedErasure = (await result(a, 'SELECT public.erase_account($1,$2) AS r',
    [preparedOwner.auth, prepared.confirmation_token])).r;
  assert.equal(refusedErasure.error, 'deletion_blocked');
  assert.ok(refusedErasure.blockers.includes('music_content_present'));
  await erase(a, preparedOwner, 'job');
  const erased = (await result(a, 'SELECT public.erase_account($1,$2) AS r',
    [preparedOwner.auth, prepared.confirmation_token])).r;
  assert.equal(erased.ok, true, JSON.stringify(erased));
  assert.equal((await record(a, preparedOwner)).ok, false);
  assert.equal(await count(preparedOwner), 0);

  const malformed = await fixture();
  assert.equal((await record(a, malformed, [
    { supplier_track_id: 'bad/id', title: '🎵'.repeat(501), lyrics: {}, style_tags: false,
      duration_seconds: 'NaN', audio_url: 'http://bad.invalid', image_url: 'https://a.invalid/' + 'x'.repeat(4096), supplier_model: 'x'.repeat(129) },
    { supplier_track_id: 'suno_valid', lyrics: 'kept', duration_seconds: 86401 },
  ])).ok, true);
  const invalid = (await a.query('SELECT * FROM public.music_supplier_tracks WHERE job_id=$1 ORDER BY ordinal', [malformed.job])).rows;
  assert.equal(invalid[0].title, '🎵'.repeat(500));
  for (const key of ['supplier_track_id', 'lyrics', 'style_tags', 'duration_seconds', 'audio_url', 'image_url', 'supplier_model']) assert.equal(invalid[0][key], null, key);
  assert.equal(invalid[1].lyrics, 'kept'); assert.equal(invalid[1].duration_seconds, null);
  const unicode = await fixture();
  const tracks = interpretTask({ data: { status: 'success', suno_data: [
    { suno_audio_url: 'https://a.invalid/1', title: '\0' + 'a'.repeat(499) + '🎵x', prompt: '\ud800\0lyrics\udc00' },
    { suno_id: 'suno_2', prompt: 'second' },
  ] } }, 'audio').tracks;
  assert.equal((await record(a, unicode, tracks)).ok, true);
  const kept = (await a.query('SELECT title,lyrics FROM public.music_supplier_tracks WHERE job_id=$1 ORDER BY ordinal', [unicode.job])).rows;
  assert.deepEqual(kept, [{ title: 'a'.repeat(499) + '🎵', lyrics: '�lyrics�' }, { title: null, lyrics: 'second' }]);
  for (const input of [null, {}, 'wrong', []]) assert.equal((await record(a, await fixture(), input)).ok, true);

  const security = await result(a, "SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid='public.music_supplier_tracks'::regclass");
  assert.deepEqual(security, { relrowsecurity: true, relforcerowsecurity: true });
  for (const role of ['anon', 'authenticated']) {
    await a.query(`SET ROLE ${role}`);
    await assert.rejects(a.query('SELECT * FROM public.music_supplier_tracks'), e => e.code === '42501');
    await assert.rejects(record(a, f), e => e.code === '42501');
    await a.query('RESET ROLE');
  }
  await erase(a, f, 'job'); assert.equal(await count(f), 0);
  await erase(a, unicode, 'owner'); assert.equal(await count(unicode), 0);
  assert.deepEqual((await a.query('SELECT * FROM public.ledger_entries ORDER BY id')).rows, money);
  assert.deepEqual((await a.query('SELECT * FROM public.credit_balances ORDER BY user_id')).rows, balances);

  const pid = (await result(b, 'SELECT pg_backend_pid() AS pid')).pid;
  for (const kind of ['job', 'owner']) for (const recorderFirst of [true, false]) {
    const race = await fixture();
    await a.query('BEGIN');
    if (recorderFirst) assert.equal((await record(a, race)).ok, true); else await erase(a, race, kind);
    // Capture rejection immediately so a timeout cannot become unhandled.
    const pending = (recorderFirst ? erase(b, race, kind) : record(b, race)).then(value => ({ value }), error => ({ error }));
    try { await waitForBlock(pid); } finally { await a.query('COMMIT'); }
    const completed = await pending;
    if (completed.error) throw completed.error;
    if (!recorderFirst) assert.equal(completed.value.ok, false);
    assert.equal(await count(race), 0, `${kind}, recorderFirst=${recorderFirst}`);
  }
  // job_stored's asset trigger projects music_songs with an owner FK. A
  // recorder waiting for its job must not block that FK's KEY SHARE lock.
  const completion = await fixture();
  const recorderPid = (await result(a, 'SELECT pg_backend_pid() AS pid')).pid;
  await b.query('BEGIN');
  await b.query('SELECT id FROM public.jobs WHERE id=$1 FOR UPDATE', [completion.job]);
  const recording = record(a, completion).then(value => ({ value }), error => ({ error }));
  try {
    await waitForBlock(recorderPid, b);
    await b.query("INSERT INTO public.music_songs(user_id,title) VALUES($1,'completion projection')", [completion.user]);
  } finally { await b.query('COMMIT'); }
  const recorded = await recording;
  if (recorded.error) throw recorded.error;
  assert.equal(recorded.value.ok, true);
  console.log('Music supplier tracks: replay, fencing, field isolation, Unicode, grants, erasure guard, triggers, money invariance all four concurrent deletion orders and completion FK lock compatibility passed');
} finally {
  await a?.end(); await b?.end();
  if (created) await admin.query(`DROP DATABASE ${dbName}`);
  await admin.end();
}
