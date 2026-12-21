// Run from repo root against a disposable PG17 Unix-only cluster (port 57222).
// Provide PGHOST=/tmp/ah722.<random> and a pristine base722 replay through 0716.
// The test creates and removes two databases, never connects via a URL.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { Client } = require('pg');
const host = process.env.PGHOST;
assert.match(host, /^\/tmp\/ah722\.[a-zA-Z0-9]+$/);
const forward = fs.readFileSync('packages/db/schema/supabase/0722_account_handle_activation.sql','utf8');
const down = fs.readFileSync('packages/db/schema/rollbacks/rollback-0722.sql','utf8');
const client = database => new Client({host, port:57222, user:'postgres', database});
const admin = client('postgres');

async function exercise(populated) {
 const db = 'test722_' + randomUUID().replaceAll('-','');
 await admin.query('create database '+db+' template base722');
 const c = client(db), other = client(db);
 try {
  await c.connect();
  await other.connect();
  const q = (sql, ...args) => c.query(sql,args);
  const one = async (...args) => Object.values((await q(...args)).rows[0])[0];
  const waitForBlock = async () => {
   const deadline=Date.now()+5000;
   while (Date.now()<deadline) {
    if(await one('select pg_backend_pid()=any(pg_blocking_pids($1))',other.processID)) return;
   }
   assert.fail('second session did not wait for first');
  };
  const signup = async (name='Alex') => {
   const auth = randomUUID();
   await q('insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)',auth,auth+'@example.org',{name});
   const {id, handle} = (await q('select id,handle from public.users where auth_id=$1',auth)).rows[0];
   assert.equal(handle,null);
   return {id,auth};
  };
  const claim = 'select public.claim_own_generated_handle($1) as result';
  const grant = "select public.grant_handle_public_consent($1,'music_creator',$2)";
  const revoke = "select public.revoke_handle_public_consent($1,'music_creator')";
  const profile = "insert into public.music_creator_profiles(user_id,handle,display_name) values($1,$2,'Alex') on conflict(user_id) do update set handle=excluded.handle,display_name='Edited'";
  const collab = profile.replace('music_creator','music_collaboration');
  const cinema = "insert into public.cinema_profiles(user_id,username,display_name,create_key) values($1,$2,'Cinema',gen_random_uuid())";
  const visible = async h => (await one('select public.music_read_public_profile($1)',h)).ok;
  const erase = async ({id,auth}) => {
   const prep = await one('select public.prepare_account_deletion($1)',auth);
   assert.ok(prep.confirmation_token,JSON.stringify(prep.blockers));
   const eraseSql='select public.erase_account($1,$2)';
   const result=await one(eraseSql,auth,prep.confirmation_token);
   assert.equal(result.state,'erased',result.error);
   assert.equal((await one(eraseSql,auth,prep.confirmation_token)).replayed,true);
   assert.equal(await one('select deleted_at is not null and handle is null and handle_set_at is null from public.users where id=$1',id),true);
   for(const table of ['handle_surface_consents','handle_legacy_bindings','handle_backfill_conflicts','handle_erasure_authorizations']){
    assert.equal(await one('select exists(select from private.'+table+' where user_id=$1)',id),false);
   }
  };
  let a,b;
  if(populated){
   a=await signup(); b=await signup();
   await q(cinema,a.id,'alex_abcdef');
   await q(profile,b.id,'alex_abcdef');
   await q(collab,a.id,'admin');
   await q(cinema,b.id,'legacy_name');
  }
  await q('alter table private.handle_registry no force row level security');
  await assert.rejects(q(forward),/definition drift/);
  await q('rollback; alter table private.handle_registry force row level security');
  await q(forward);
  await q(forward);
  for (const role of ['authenticated','anon','service_role']){
   await q('set role '+role);
   await assert.rejects(q('select * from private.handle_registry'),/permission denied/);
   if(role!=='service_role') await assert.rejects(q(claim,randomUUID()),/permission denied/);
   else assert.equal((await one(claim,randomUUID())).code,'NOT_FOUND');
   await q('reset role');
  }
  console.log('PASS', populated?'legacy':'clean','install, replay and privileges');
  if(populated){
   assert.equal(await one("select kind from private.handle_registry where handle='alex_abcdef'"),'quarantined');
   assert.equal(await one("select kind from private.handle_registry where handle='admin'"),'legacy_reservation');
   await q(profile,b.id,'alex_abcdef'); await q(collab,a.id,'admin');
   await assert.rejects(q('update public.music_creator_profiles set user_id=$1 where user_id=$2',a.id,b.id),/OWNERSHIP/);
   const x=await signup(), y=await signup();
   await q('begin');
   await q("create temporary sequence attempts; create or replace function private.generate_handle_suffix(p_len integer) returns text language plpgsql security definer set search_path='' as $$begin perform nextval('pg_temp.attempts'); return 'abcdef'; end$$");
   assert.equal((await one(claim,x.auth)).handle,'member_abcdef');
   assert.equal(await one('select last_value::int from attempts'),9);
   await q('savepoint before_exhaustion');
   await assert.rejects(q(claim,y.auth),/HANDLE_INVALID_OR_UNAVAILABLE/);
   await q('rollback to before_exhaustion');
   assert.equal(await one('select last_value::int from attempts'),19);
   assert.equal(await one('select handle from public.users where id=$1',y.id),null);
   await q('rollback');
   console.log('PASS protected legacy, immutable owner, both upserts, fallback at 9 and exhaustion at 10');
   await q('begin');
   await q('delete from public.cinema_profiles where user_id=$1',a.id);
   assert.equal(await visible('alex_abcdef'),true);
   const exiting=other.query('delete from public.music_creator_profiles where user_id=$1',[b.id]);
   await waitForBlock(); await q('commit'); await exiting;
   assert.equal(await one("select private.is_handle_retired('alex_abcdef')"),true);
   await assert.rejects(q(profile,b.id,'alex_abcdef'),/OWNERSHIP/);
   await q('update private.retired_handle_keys set is_active=false; insert into private.retired_handle_keys(key_version,secret_key,is_active) values(2,private.handle_csprng_bytes(32),true)');
   assert.equal(await one("select private.is_handle_retired('alex_abcdef')"),true);
   await erase(a);
   assert.equal(await one("select private.is_handle_retired('admin')"),true);
   console.log('PASS concurrent last exits, recreate refused, rotation and legacy erasure');
  }
  const user=await signup();
  await q('update public.users set deleted_at=now() where id=$1',user.id);
  assert.equal((await one(claim,user.auth)).code,'NOT_FOUND');
  await q('update public.users set deleted_at=null where id=$1',user.id);
  await assert.rejects(q("update public.users set handle='forged' where id=$1",user.id),/OWNERSHIP/);
  await q('begin isolation level repeatable read');
  await assert.rejects(q(claim,user.auth),/FRESH_SNAPSHOT/);
  await q('rollback');
  await q('begin');
  const h=(await one(claim,user.auth)).handle;
  assert.match(h,/^alex_[a-z0-9]{6}$/);
  const second=other.query(claim,[user.auth]);
  await waitForBlock(); await q('commit');
  assert.equal((await second).rows[0].result.handle,h);
  await assert.rejects(q('update public.users set deleted_at=now() where id=$1',user.id),/HANDLE_ERASURE_REQUIRED/);
  console.log('PASS bare tombstone, direct deletion denied after claim');
  assert.equal((await one(grant,user.auth,'stale')).code,'HANDLE_MISMATCH');
  await assert.rejects(q(profile,user.id,h),/CONSENT_REQUIRED/);
  assert.equal((await one(grant,user.auth,h)).ok,true);
  const stamp=()=>one('select consented_at::text from private.handle_surface_consents where user_id=$1',user.id);
  const first=await stamp();
  await q(forward);
  await one(grant,user.auth,h);
  assert.equal(await stamp(),first);
  await assert.rejects(q(collab,user.id,h),/CONSENT_REQUIRED/);
  await q('insert into public.cinema_memberships(user_id) values($1) on conflict do nothing',user.id);
  const cinemaRead=()=>one('select public.read_public_cinema_profile($1)',h);
  const collabRead=()=>one('select public.music_read_collaboration($1)',user.auth);
  for(const surface of ['cinema','music_collaboration']){
   assert.equal((await one('select public.grant_handle_public_consent($1,$2,$3)',user.auth,surface,h)).ok,true);
  }
  await q(cinema,user.id,h);
  await q(collab,user.id,h);
  assert.equal((await cinemaRead()).username,h);
  assert.equal((await collabRead()).profile.handle,h);
  await q(profile,user.id,h);
  assert.equal(await visible(h),true);
  await q('begin');
  await one(revoke,user.auth);
  const publishing=assert.rejects(other.query(profile,[user.id,h]),/CONSENT_REQUIRED/);
  await waitForBlock(); await q('commit'); await publishing;
  assert.equal(await visible(h),false);
  assert.equal((await cinemaRead()).username,h);
  assert.equal((await collabRead()).profile.handle,h);
  await one(grant,user.auth,h);
  assert.equal(await visible(h),true);
  console.log('PASS concurrent claims, stale preview, per-surface consent, withdrawal vs publish');
  await q('alter function private.ah722_lock(text) security invoker');
  await assert.rejects(q(down),/definition drift/);
  await q('rollback; alter function private.ah722_lock(text) security definer');
  await q(down); await q(down);
  await assert.rejects(q(forward),/reactivation refused/);
  await q('rollback');
  assert.equal(await one("select phase='downgraded' and not assignment_enabled and not publication_enabled from private.handle_runtime_state"),true);
  assert.equal(await visible(h),false);
  assert.equal(await cinemaRead(),null);
  assert.equal((await collabRead()).profile,null);
  if(populated) {
   await q("update public.cinema_profiles set display_name='Updated' where user_id=$1",b.id);
   assert.equal(await one("select username from private.ah722_cinema_profiles where user_id=$1",b.id),'legacy_name');
  }
  assert.equal((await one(claim,user.auth)).code,'PUBLICATION_DISABLED');
  assert.equal((await one(grant,user.auth,h)).code,'PUBLICATION_DISABLED');
  await assert.rejects(q(profile,user.id,h),/PUBLICATION_DISABLED/);
  assert.equal((await one('select public.read_own_handle_state($1)',user.auth)).handle,h);
  assert.equal((await one(revoke,user.auth)).ok,true);
  await erase(user);
  assert.equal(await one('select private.is_handle_retired($1)',h),true);
  console.log('PASS drift refused, repeated downgrade, hidden profile, withdrawal, erasure and retry');
 } finally {
  await Promise.all([c.end(),other.end()]);
  await admin.query('drop database '+db);
 }
}
(async()=>{
 await admin.connect();
 try {
  assert.equal((await admin.query("select inet_server_addr() is null and current_setting('listen_addresses')='' and current_setting('server_version_num')::int/10000=17 as ok")).rows[0].ok,true);
  await exercise(false); await exercise(true);
 } finally {await admin.end();}
})().catch(e=>{console.error(e.message,e.where,e.stack);process.exitCode=1;});
