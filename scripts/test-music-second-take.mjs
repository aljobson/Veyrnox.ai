#!/usr/bin/env node
// Real Postgres only, isolated full replay. No provider or storage requests.
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
const url = process.env.DATABASE_URL;
if (!url || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) throw Error('local DATABASE_URL required');
const name = `second_take_${randomUUID().replaceAll('-', '')}`;
const isolated = new URL(url); isolated.pathname = `/${name}`;
const admin = new pg.Client({ connectionString: url });
let a, b, created = false;
const scalar = async (client, sql, args = []) => (await client.query(sql, args)).rows[0]?.r;
const reserve = (c, f) => scalar(c, 'SELECT public.reserve_music_second_take($1,$2) r', [f.job, f.key]);
const record = (c, f, size = 12) => scalar(c, 'SELECT public.record_music_second_take($1,$2,$3,$4,$5) r', [f.job, f.key, 'audio/mpeg', size, 'a'.repeat(64)]);
const claim = c => scalar(c, 'SELECT public.list_pending_music_second_takes(2) r');
const clean = (c, limit = 100) => scalar(c, 'SELECT public.cleanup_music_second_takes($1) r', [limit]);
// Make every referenced take due again, as ten minutes passing would.
const due = c => c.query("UPDATE public.music_supplier_tracks SET take_checked_at='-infinity' WHERE ordinal=2 AND take_r2_key IS NOT NULL");
const sweep = async c => { await due(c); return clean(c); };
const get = (c, f, auth = f.auth) => scalar(c, 'SELECT public.get_music_second_take($1,$2) r', [auth, f.song]);
const allowed = (c, f) => scalar(c, 'SELECT public.asset_reap_allowed($1) r', [f.key]);
const queue = (c, f) => scalar(c, 'SELECT to_jsonb(q) r FROM public.asset_reap_queue q WHERE r2_key=$1', [f.key]);
// A Music version pins its asset (0457, ON DELETE RESTRICT), so `version: false`
// builds the original whose assets can actually be removed.
async function fixture({ version = true } = {}) {
  const f = { user: randomUUID(), job: randomUUID(), task: randomUUID(), song: randomUUID(), asset: randomUUID(), version: randomUUID() }; f.auth = f.user;
  f.url = `https://audiostream.kie.ai/stream/${f.task}.mp3`;
  f.key = `crun/${f.task}/${createHash('sha256').update(f.url).digest('hex').slice(0,16)}-take2.audio`;
  await a.query('INSERT INTO public.users(id,auth_id,email) VALUES($1,$2,$3)', [f.user, f.auth, `${f.user}@example.invalid`]);
  await a.query(`INSERT INTO public.jobs(id,user_id,idempotency_key,model_id,credits,state,provider,provider_job_id,inputs)
    VALUES($1,$2,$3,'ace-step',1,'STORED','crun',$4,'{}')`, [f.job, f.user, randomUUID(), f.task]);
  await a.query(`INSERT INTO public.crun_dispatch(job_id,endpoint,payload,state,provider_job_id)
    VALUES($1,'crun:suno/music-generate','{}','CLOSED',$2)`, [f.job, f.task]);
  await scalar(a, 'SELECT public.record_music_supplier_tracks($1,$2,$3::jsonb) r', [f.job, f.task, JSON.stringify([{}, { audio_url: f.url, duration_seconds: 10 }])]);
  await a.query(`INSERT INTO public.assets(id,job_id,r2_key,mime_type,size_bytes) VALUES($1,$2,$3,'audio/mpeg',12)`, [f.asset,f.job,`crun/${f.task}/original.audio`]);
  const spec = await scalar(a, `INSERT INTO public.music_prompt_specs(user_id,mode,model_id,prompt,instrumental,schema_version,provider_contract,suno_model)
    VALUES($1,'simple','ace-step','fixture',true,'music-simple-v1','crun-suno-v1','v6') RETURNING id r`, [f.user]);
  const quote = await scalar(a, `INSERT INTO public.music_generation_quotes(user_id,prompt_spec_id,model_id,provider_endpoint,
    unit_credits,total_credits,output_count,catalog_updated_at,expires_at)
    VALUES($1,$2,'ace-step','crun:suno/music-generate',1,1,1,now(),now()+interval '5 minutes') RETURNING id r`, [f.user,spec]);
  f.request = await scalar(a, `INSERT INTO public.music_generation_requests(user_id,quote_id,prompt_spec_id,model_id,idempotency_key,credit_quote,output_count)
    VALUES($1,$2,$3,'ace-step',$4,1,1) RETURNING id r`, [f.user,quote,spec,randomUUID()]);
  await a.query("INSERT INTO public.music_songs(id,user_id,title) VALUES($1,$2,'test')", [f.song,f.user]);
  if (!version) return f;
  await a.query(`INSERT INTO public.music_song_versions(id,user_id,song_id,job_id,audio_asset_id,generation_request_id,operation,version_number)
    VALUES($1,$2,$3,$4,$5,$6,'generation',1)`, [f.version,f.user,f.song,f.job,f.asset,f.request]);
  await a.query('UPDATE public.music_songs SET current_version_id=$1 WHERE id=$2', [f.version,f.song]);
  return f;
}
async function waitBlocked(client, pid) {
  for (let n=0;n<250;n++) {
    if (await scalar(client,'SELECT cardinality(pg_blocking_pids($1))>0 r',[pid])) return;
    await delay(20);
  }
  assert.fail('concurrent writer did not block');
}
await admin.connect();
try {
  await admin.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`); created=true;
  await promisify(execFile)(process.execPath,['scripts/replay-migrations.mjs'],{ env:{...process.env,DATABASE_URL:isolated.href}, maxBuffer:8*1024*1024 });
  a = new pg.Client({connectionString:isolated.href}); b = new pg.Client({connectionString:isolated.href});
  await a.connect(); await b.connect(); await b.query("SET statement_timeout='10s'");
  const migration=await readFile(new URL('../packages/db/schema/supabase/0645_music_second_take.sql',import.meta.url),'utf8');
  await a.query(migration); await a.query(migration);
  const f=await fixture();
  const counts = async () => (await a.query(`SELECT (SELECT count(*) FROM public.assets) assets,
    (SELECT count(*) FROM public.music_song_versions) versions,(SELECT count(*) FROM public.ledger_entries) ledger`)).rows[0];
  const before=await counts();
  assert.equal((await get(a,f)).ok,false);
  await a.query('SET ROLE service_role');
  assert.equal((await claim(a)).length,1); assert.equal((await claim(b)).length,0);
  assert.equal((await reserve(a,f)).ok,true); assert.equal((await reserve(a,f)).ok,true);
  assert.equal((await get(a,f)).ok,false); assert.equal(await allowed(a,f),false);
  assert.equal((await record(a,f)).ok,true); assert.equal((await record(a,f)).ok,true);
  assert.equal((await record(a,f,13)).ok,false); assert.equal(await allowed(a,f),false);
  assert.equal((await get(a,f)).ok,true); assert.equal((await get(a,f,randomUUID())).ok,false);
  await a.query('RESET ROLE'); assert.deepEqual(await counts(),before);
  for (const role of ['anon','authenticated']) {
    await a.query(`SET ROLE ${role}`);
    for(const action of [()=>claim(a),()=>clean(a),()=>reserve(a,f),()=>record(a,f),()=>get(a,f)]) await assert.rejects(action,e=>e.code==='42501');
    await a.query('RESET ROLE');
  }
  const bounded=await fixture();
  for(let attempt=1;attempt<=8;attempt++) {
    assert.ok((await claim(a)).some(r=>r.job_id===bounded.job));
    assert.equal(await scalar(a,'SELECT take_attempts r FROM public.music_supplier_tracks WHERE job_id=$1 AND ordinal=2',[bounded.job]),attempt);
    assert.equal((await reserve(a,bounded)).ok,true);
    assert.ok(!(await claim(b)).some(r=>r.job_id===bounded.job),'lease/backoff excludes a concurrent sweep');
    await a.query("UPDATE public.music_supplier_tracks SET take_upload_deadline=now()-interval '6 minutes',take_next_attempt_at=now() WHERE job_id=$1 AND ordinal=2",[bounded.job]);
  }
  assert.ok(!(await claim(a)).some(r=>r.job_id===bounded.job));
  assert.equal(await queue(a,bounded),undefined,'claiming never removes');
  await sweep(a);
  assert.ok(await queue(a,bounded)); assert.equal(await allowed(a,bounded),true);
  // Frozen accounts and Music asset expiry match first-take reads.
  await a.query('UPDATE public.users SET frozen_at=now() WHERE id=$1',[f.user]);
  await a.query("UPDATE public.assets SET expires_at=now()-interval '1 day' WHERE id=$1",[f.asset]);
  assert.equal((await get(a,f)).ok,true);
  await a.query("UPDATE public.music_songs SET status='trashed' WHERE id=$1",[f.song]); assert.equal((await get(a,f)).ok,false);
  await a.query("UPDATE public.music_songs SET status='active' WHERE id=$1",[f.song]);
  await a.query('UPDATE public.assets SET held_at=now() WHERE id=$1',[f.asset]); assert.equal((await get(a,f)).ok,false);
  await a.query('UPDATE public.assets SET held_at=NULL WHERE id=$1',[f.asset]);
  await a.query("UPDATE public.jobs SET state='REFUNDED' WHERE id=$1",[f.job]); assert.equal((await get(a,f)).ok,false);
  await a.query("UPDATE public.jobs SET state='STORED' WHERE id=$1",[f.job]);
  // A plain open report permits private playback; a scanner hold does not.
  const report = await scalar(a, `INSERT INTO public.content_reports(reporter_id,subject_kind,subject_id,category,details)
    VALUES($1,'job',$2,'other','fixture') RETURNING id r`, [f.user,f.job]);
  assert.equal((await get(a,f)).ok,true);
  await a.query('UPDATE public.assets SET held_at=now() WHERE id=$1',[f.asset]);
  assert.equal((await get(a,f)).code,'HELD');
  await a.query('UPDATE public.assets SET held_at=NULL WHERE id=$1',[f.asset]);
  await a.query("UPDATE public.content_reports SET status='resolved',resolved_at=now(),resolution='fixture' WHERE id=$1",[report]);
  const action = await scalar(a, `INSERT INTO public.account_actions(user_id,action,actor,reason,job_id)
    VALUES($1,'csam_escalation','fixture','fixture',$2) RETURNING id r`, [f.user,f.job]);
  const hold = await scalar(a, `INSERT INTO public.evidence_holds(action_id,job_id,r2_key,mime_type,size_bytes)
    VALUES($1,$2,$3,'audio/mpeg',12) RETURNING id r`, [action,f.job,`evidence/${f.task}`]);
  assert.equal((await get(a,f)).code,'HELD');
  const released = await scalar(a, `INSERT INTO public.account_actions(user_id,action,actor,reason,job_id)
    VALUES($1,'evidence_released','fixture','fixture',$2) RETURNING id r`, [f.user,f.job]);
  await a.query('UPDATE public.evidence_holds SET released_at=now(),release_action_id=$1 WHERE id=$2',[released,hold]);
  assert.equal((await get(a,f)).ok,true);
  // Any held asset on the original job refuses even if LIMIT 1 picks another.
  const extra = await scalar(a, `INSERT INTO public.assets(job_id,r2_key,mime_type,size_bytes,held_at)
    VALUES($1,$2,'audio/mpeg',12,now()) RETURNING id r`, [f.job,`fixture/${randomUUID()}`]);
  assert.equal((await get(a,f)).code,'HELD');
  await a.query('DELETE FROM public.assets WHERE id=$1',[extra]);
  // Changing the current version to a crop must still read the original take.
  const editJob=randomUUID(), editAsset=randomUUID(), editVersion=randomUUID();
  await a.query(`INSERT INTO public.jobs(id,user_id,idempotency_key,model_id,credits,state,provider,inputs)
    VALUES($1,$2,$3,'ace-step',1,'STORED','fal','{}')`,[editJob,f.user,randomUUID()]);
  await a.query(`INSERT INTO public.assets(id,job_id,r2_key,mime_type,size_bytes) VALUES($1,$2,$3,'audio/wav',12)`,[editAsset,editJob,`fixture/${editJob}`]);
  await a.query(`INSERT INTO public.music_song_versions(id,user_id,song_id,job_id,audio_asset_id,generation_request_id,operation,parent_version_id,version_number)
    VALUES($1,$2,$3,$4,$5,$6,'crop',$7,2)`,[editVersion,f.user,f.song,editJob,editAsset,f.request,f.version]);
  await a.query('UPDATE public.music_songs SET current_version_id=$1 WHERE id=$2',[editVersion,f.song]);
  assert.equal((await get(a,f)).r2_key,f.key);
  await a.query("UPDATE public.jobs SET state='REFUNDED' WHERE id=$1",[f.job]);
  assert.equal((await get(a,f)).ok,false);
  await a.query("UPDATE public.jobs SET state='STORED' WHERE id=$1",[f.job]);
  // Refusal under a changed job state still queues a copied/reserved key.
  const refused=await fixture(); await reserve(a,refused);
  await a.query("UPDATE public.jobs SET state='REFUNDED' WHERE id=$1",[refused.job]);
  assert.equal((await record(a,refused)).ok,false); assert.ok(await queue(a,refused));
  await a.query("UPDATE public.asset_reap_queue SET not_before=now()+interval '2 days' WHERE r2_key=$1",[refused.key]);
  const later=(await queue(a,refused)).not_before;
  assert.equal((await reserve(a,refused)).ok,false); assert.equal((await queue(a,refused)).not_before,later);
  const removed=await fixture(); await reserve(a,removed);
  await a.query('DELETE FROM public.music_supplier_tracks WHERE job_id=$1',[removed.job]);
  assert.ok(await queue(a,removed)); assert.equal(await allowed(a,removed),false);
  assert.equal((await record(a,removed)).ok,false,'record after the row disappears must queue');
  // A lost record leaves the object tracked; after its lease a retry adopts the same key.
  const retry=await fixture(); assert.equal((await reserve(a,retry)).ok,true);
  await a.query("UPDATE public.music_supplier_tracks SET take_upload_deadline=now()-interval '1 second',take_next_attempt_at=now() WHERE job_id=$1 AND ordinal=2",[retry.job]);
  assert.ok((await claim(a)).some(r=>r.job_id===retry.job));
  assert.equal((await reserve(a,retry)).ok,true); assert.equal((await record(a,retry)).ok,true);
  for (const exhausted of [true,false]) {
    const abandoned=await fixture(); await reserve(a,abandoned);
    await a.query(`UPDATE public.music_supplier_tracks SET ${exhausted ? 'take_attempts=8' : "captured_at=now()-interval '14 days'"} WHERE job_id=$1 AND ordinal=2`,[abandoned.job]);
    await sweep(a); assert.equal(await queue(a,abandoned),undefined,'active lease survives cleanup');
    await a.query("UPDATE public.music_supplier_tracks SET take_upload_deadline=now()-interval '6 minutes' WHERE job_id=$1 AND ordinal=2",[abandoned.job]);
    await sweep(a); assert.ok(await queue(a,abandoned));
    assert.equal(await allowed(a,abandoned),true); assert.equal((await record(a,abandoned)).ok,false);
    assert.equal((await reserve(a,abandoned)).ok,false);
  }
  for (const owner of [false,true]) {
    const deleted=await fixture(); await reserve(a,deleted);
    const deadline=await scalar(a,'SELECT take_upload_deadline r FROM public.music_supplier_tracks WHERE job_id=$1 AND ordinal=2',[deleted.job]);
    await a.query(owner ? 'UPDATE public.users SET deleted_at=now() WHERE id=$1' : 'UPDATE public.jobs SET deleted_at=now() WHERE id=$1',[owner?deleted.user:deleted.job]);
    assert.ok(Date.parse((await queue(a,deleted)).not_before)>=deadline.getTime()+300000);
    assert.equal(await allowed(a,deleted),false,'reaper before late PUT must not consume queue');
    assert.equal((await record(a,deleted)).ok,false); assert.equal((await reserve(a,deleted)).ok,false);
    assert.ok(await queue(a,deleted));
  }
  // Cleanup/adoption serialize on the supplier row, in both orders.
  const pid=await scalar(b,'SELECT pg_backend_pid() r');
  for (const adoptionFirst of [true,false]) {
    const race=await fixture(); await reserve(a,race);
    if (!adoptionFirst) await a.query("UPDATE public.music_supplier_tracks SET take_upload_deadline=now()-interval '6 minutes',take_attempts=8 WHERE job_id=$1 AND ordinal=2",[race.job]);
    await due(a);
    await a.query('BEGIN');
    if(adoptionFirst) assert.equal((await record(a,race)).ok,true); else await clean(a);
    const pending=(adoptionFirst ? clean(b) : record(b,race)).then(value=>({value}),error=>({error}));
    // SKIP LOCKED cleanup intentionally does not block; adoption must wait for cleanup.
    if(!adoptionFirst) await waitBlocked(a,pid);
    await a.query('COMMIT'); const done=await pending; if(done.error) throw done.error;
    assert.equal((await get(a,race)).ok,adoptionFirst);
    assert.equal(Boolean(await queue(a,race)),!adoptionFirst);
  }
  // Reserve/record and both tombstone writers serialize in either order.
  for (const kind of ['job','owner']) for (const writer of [reserve,record]) for (const writeFirst of [true,false]) {
    const race=await fixture(); if(writer===record) await reserve(a,race);
    const erase=client=>client.query(kind==='job' ? 'UPDATE public.jobs SET deleted_at=now() WHERE id=$1'
      : 'UPDATE public.users SET deleted_at=now() WHERE id=$1',[kind==='job'?race.job:race.user]);
    await a.query('BEGIN');
    if(writeFirst) assert.equal((await writer(a,race)).ok,true); else await erase(a);
    const pending=(writeFirst?erase(b):writer(b,race)).then(value=>({value}),error=>({error}));
    try { await waitBlocked(a,pid); } finally { await a.query('COMMIT'); }
    const done=await pending; if(done.error) throw done.error;
    if(!writeFirst) assert.equal(done.value.ok,false);
    assert.ok(await queue(a,race)); assert.equal(await allowed(a,race),false);
  }
  // A takedown removes the original's assets: the take can never be served, so
  // cleanup drops its bytes, but not while an evidence hold is unreleased.
  const takeColumns = job => scalar(a, `SELECT to_jsonb(x) r FROM (SELECT take_r2_key,take_mime_type,take_size_bytes,
    take_sha256,take_stored_at,take_upload_deadline,take_attempts FROM public.music_supplier_tracks WHERE job_id=$1 AND ordinal=2) x`, [job]);
  const dropped = { take_r2_key:null,take_mime_type:null,take_size_bytes:null,take_sha256:null,take_stored_at:null,take_upload_deadline:null,take_attempts:8 };
  const takeAction = (f, kind) => scalar(a, `INSERT INTO public.account_actions(user_id,action,actor,reason,job_id)
    VALUES($1,$2,'fixture','fixture',$3) RETURNING id r`, [f.user,kind,f.job]);
  for (const stored of [true,false]) {
    const taken=await fixture({version:false}); await reserve(a,taken); if(stored) assert.equal((await record(a,taken)).ok,true);
    const deadline=await scalar(a,'SELECT take_upload_deadline r FROM public.music_supplier_tracks WHERE job_id=$1 AND ordinal=2',[taken.job]);
    await sweep(a); assert.equal((await takeColumns(taken.job)).take_r2_key,taken.key,'an original with assets keeps its take');
    await a.query('DELETE FROM public.assets WHERE job_id=$1',[taken.job]);
    assert.equal((await record(a,taken)).ok,false,'nothing is adopted or confirmed after a takedown');
    assert.equal((await reserve(a,taken)).ok,false);
    await claim(a); assert.equal((await takeColumns(taken.job)).take_r2_key,taken.key,'removal does not depend on claiming');
    await sweep(a);
    assert.deepEqual(await takeColumns(taken.job),dropped);
    assert.ok(Date.parse((await queue(a,taken)).not_before)>=deadline.getTime()+300000,'a late PUT is still reaped');
    await a.query("UPDATE public.asset_reap_queue SET not_before=now() WHERE r2_key=$1",[taken.key]);
    assert.equal(await allowed(a,taken),true); assert.equal((await get(a,taken)).ok,false);
  }
  const held=await fixture({version:false}); await reserve(a,held); assert.equal((await record(a,held)).ok,true);
  const evidence=await scalar(a, `INSERT INTO public.evidence_holds(action_id,job_id,r2_key,mime_type,size_bytes)
    VALUES($1,$2,$3,'audio/mpeg',12) RETURNING id r`, [await takeAction(held,'csam_escalation'),held.job,`evidence/${held.task}`]);
  await a.query('DELETE FROM public.assets WHERE job_id=$1',[held.job]);
  await sweep(a);
  assert.equal((await takeColumns(held.job)).take_r2_key,held.key,'an unreleased hold keeps the take');
  assert.equal(await queue(a,held),undefined); assert.equal(await allowed(a,held),false);
  await a.query('UPDATE public.evidence_holds SET released_at=now(),release_action_id=$1 WHERE id=$2',[await takeAction(held,'evidence_released'),evidence]);
  await sweep(a);
  assert.deepEqual(await takeColumns(held.job),dropped); assert.ok(await queue(a,held));
  const unclaimed=await fixture({version:false}); await a.query('DELETE FROM public.assets WHERE job_id=$1',[unclaimed.job]);
  assert.ok(!(await claim(a)).some(r=>r.job_id===unclaimed.job),'a taken-down original is never claimed');
  assert.equal((await reserve(a,unclaimed)).ok,false);
  // Bounded batches rotate: a kept take goes to the back and is not rechecked at once.
  const kept=await fixture({version:false}); await reserve(a,kept); assert.equal((await record(a,kept)).ok,true);
  const gone=await fixture({version:false}); await reserve(a,gone); assert.equal((await record(a,gone)).ok,true);
  await a.query('DELETE FROM public.assets WHERE job_id=$1',[gone.job]);
  await a.query("UPDATE public.music_supplier_tracks SET take_checked_at=now() WHERE ordinal=2 AND job_id<>ALL($1::uuid[])",[[kept.job,gone.job]]);
  await a.query("UPDATE public.music_supplier_tracks SET take_checked_at=now()-interval '1 hour' WHERE ordinal=2 AND job_id=$1",[gone.job]);
  assert.equal(await clean(a,1),0,'the least recently checked take goes first');
  assert.equal(await clean(a,1),1); assert.ok(await queue(a,gone));
  await a.query('DELETE FROM public.assets WHERE job_id=$1',[kept.job]);
  assert.equal(await clean(a,1),0,'a take is checked at most once in ten minutes');
  await a.query("UPDATE public.music_supplier_tracks SET take_checked_at=now()-interval '11 minutes' WHERE ordinal=2 AND job_id=$1",[kept.job]);
  assert.equal(await clean(a,1),1);
  assert.match(await scalar(a,"SELECT indexdef r FROM pg_indexes WHERE schemaname='public' AND indexname='music_second_take_cleanup_idx'"),
    /\(take_checked_at, job_id\) WHERE .*ordinal = 2.*take_r2_key IS NOT NULL/);
  for (const path of ['/api/v1/music/songs/:id/takes/second','/api/template-catalog/ready']) {
    assert.equal(await scalar(a,'SELECT public.telemetry_path_allowed($1) r',[path]),true);
  }
  assert.equal((await counts()).ledger,before.ledger);
  console.log('Music second take: replay/idempotency, claims/backoff, grants, owner/read refusals, leases, lost-record retry, cleanup/adoption races, bounded cleanup rotation, tombstones, reaper protection, takedown cleanup under holds, telemetry route and asset/version/ledger invariance passed');
} finally {
  await a?.end(); await b?.end();
  if(created) await admin.query(`DROP DATABASE ${name}`);
  await admin.end();
}
