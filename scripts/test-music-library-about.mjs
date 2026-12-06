#!/usr/bin/env node
// Real Postgres only, isolated full replay (0665). The Library row's `about` comes from the
// settings the version was made with; nothing is copied and nothing is charged.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import pg from 'pg';
const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) throw Error('local DATABASE_URL required');
const name = `library_about_${randomUUID().replaceAll('-', '')}`;
const isolated = new URL(url); isolated.pathname = `/${name}`;
const admin = new pg.Client({ connectionString: url });
let a, created = false;
const scalar = async (sql, args = []) => (await a.query(sql, args)).rows[0]?.r;
const library = async (auth, status = 'active') => scalar('SELECT public.music_library_songs($1,NULL,NULL,50,$2) r', [auth, status]);

async function person() {
  const id = randomUUID();
  await a.query('INSERT INTO public.users(id,auth_id,email) VALUES($1,$2,$3)', [id, id, `${id}@example.invalid`]);
  return id;
}
async function job(user, durationMs) {
  const id = randomUUID(); const asset = randomUUID();
  await a.query(`INSERT INTO public.jobs(id,user_id,idempotency_key,model_id,credits,state,provider,provider_job_id,inputs)
    VALUES($1,$2,$3,'ace-step',1,'STORED','fal',$4,'{}')`, [id, user, randomUUID(), randomUUID()]);
  await a.query(`INSERT INTO public.assets(id,job_id,r2_key,mime_type,size_bytes,duration_ms) VALUES($1,$2,$3,'audio/mpeg',12,$4)`,
    [asset, id, `fixture/${id}.audio`, durationMs]);
  return { id, asset };
}
async function request(user, { prompt, bpm = null, key = null }) {
  const spec = await scalar(`INSERT INTO public.music_prompt_specs(user_id,mode,model_id,prompt,instrumental,schema_version,provider_contract,suno_model,bpm,key_scale)
    VALUES($1,'simple','ace-step-1.5',$2,true,'music-simple-v1','fal-ace-v1',NULL,$3,$4) RETURNING id r`, [user, prompt, bpm, key]);
  const quote = await scalar(`INSERT INTO public.music_generation_quotes(user_id,prompt_spec_id,model_id,provider_endpoint,
    unit_credits,total_credits,output_count,catalog_updated_at,expires_at)
    VALUES($1,$2,'ace-step-1.5','fal-ai/ace-step-1.5',1,1,1,now(),now()+interval '5 minutes') RETURNING id r`, [user, spec]);
  return scalar(`INSERT INTO public.music_generation_requests(user_id,quote_id,prompt_spec_id,model_id,idempotency_key,credit_quote,output_count)
    VALUES($1,$2,$3,'ace-step-1.5',$4,1,1) RETURNING id r`, [user, quote, spec, randomUUID()]);
}
async function song(user, title, versions) {
  const id = randomUUID(); let current = null;
  await a.query('INSERT INTO public.music_songs(id,user_id,title) VALUES($1,$2,$3)', [id, user, title]);
  for (const [n, v] of versions.entries()) {
    current = randomUUID();
    await a.query(`INSERT INTO public.music_song_versions(id,user_id,song_id,job_id,audio_asset_id,generation_request_id,operation,version_number,provenance,parent_version_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [current, user, id, v.job.id, v.job.asset, v.request, v.operation ?? 'generation', n + 1, v.provenance ?? {}, v.parent ?? null]);
    v.id = current;
  }
  await a.query('UPDATE public.music_songs SET current_version_id=$1 WHERE id=$2', [current, id]);
  return id;
}
const rowFor = (rows, id) => rows.songs.find((s) => s.id === id);

await admin.connect();
try {
  await admin.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`); created = true;
  await promisify(execFile)(process.execPath, ['scripts/replay-migrations.mjs'], { env: { ...process.env, DATABASE_URL: isolated.href }, maxBuffer: 8 * 1024 * 1024 });
  a = new pg.Client({ connectionString: isolated.href }); await a.connect();
  const migration = await readFile(new URL('../packages/db/schema/supabase/0665_music_library_track_about.sql', import.meta.url), 'utf8');
  await a.query(migration); await a.query(migration);

  const alice = await person(); const bob = await person();
  const made = await request(alice, { prompt: '  lo-fi   chill\nbeat with soft piano ', bpm: 92, key: 'A Minor' });
  const first = { job: await job(alice, 61400), request: made };
  const generated = await song(alice, 'Music draft', [first]);
  const cropped = await song(alice, 'Music draft A', [
    { job: await job(alice, 90000), request: made },
  ]);
  // A preview-only crop reuses the source file, so its length is the cropped range, not the file's.
  const cropVersion = randomUUID(); const source = (await a.query('SELECT current_version_id v, (SELECT job_id FROM public.music_song_versions WHERE song_id=$1) j, (SELECT audio_asset_id FROM public.music_song_versions WHERE song_id=$1) s FROM public.music_songs WHERE id=$1', [cropped])).rows[0];
  await a.query(`INSERT INTO public.music_song_versions(id,user_id,song_id,job_id,audio_asset_id,generation_request_id,operation,version_number,provenance,parent_version_id)
    VALUES($1,$2,$3,$4,$5,$6,'crop',2,$7,$8)`, [cropVersion, alice, cropped, source.j, source.s, made,
    { crop: { start_seconds: 10, end_seconds: 40.5, source_duration: 90 }, render_state: 'preview_only' }, source.v]);
  await a.query('UPDATE public.music_songs SET current_version_id=$1 WHERE id=$2', [cropVersion, cropped]);
  const erased = await song(alice, 'proud island', [{ job: await job(alice, null), request: await request(alice, { prompt: 'erased' }) }]);
  await song(bob, 'Not yours', [{ job: await job(bob, 30000), request: await request(bob, { prompt: 'secret words' }) }]);

  await a.query('SET ROLE service_role');
  const rows = await library(alice);
  assert.equal(rows.ok, true);
  assert.deepEqual(rowFor(rows, generated).about,
    { style: 'lo-fi chill beat with soft piano', instrumental: true, bpm: 92, key_scale: 'A Minor', duration_seconds: 61, operation: 'generation' });
  assert.deepEqual(rowFor(rows, cropped).about,
    { style: 'lo-fi chill beat with soft piano', instrumental: true, bpm: 92, key_scale: 'A Minor', duration_seconds: 31, operation: 'crop' });
  assert.deepEqual(rowFor(rows, erased).about, { instrumental: true, operation: 'generation' }, 'erased words and an unmeasured file are left out');
  assert.equal(rows.songs.some((s) => s.title === 'Not yours'), false);
  assert.equal(JSON.stringify(rows).includes('secret words'), false);
  for (const key of ['id', 'title', 'workspace_name', 'version_id', 'job_id', 'audio_url', 'lifecycle_status']) assert.ok(key in rowFor(rows, generated), key);

  await a.query('RESET ROLE');
  for (const role of ['anon', 'authenticated']) {
    await a.query(`SET ROLE ${role}`);
    await assert.rejects(library(alice), /permission denied/);
    await a.query('RESET ROLE');
  }
  console.log('music library about: ok');
} finally {
  await a?.end().catch(() => {});
  if (created) await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => {});
  await admin.end();
}
