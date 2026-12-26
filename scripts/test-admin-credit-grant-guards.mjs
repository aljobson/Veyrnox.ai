// Actual local PostgreSQL: no production writes, no immutable audit cleanup.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
const url=process.env.DATABASE_URL;
if(!url||!['localhost','127.0.0.1','postgres'].includes(new URL(url).hostname)) throw Error('isolated database required');
const c=new pg.Client({connectionString:url});await c.connect();
const q=async(s,a=[])=> (await c.query(s,a)).rows;
async function person(admin=false){ const auth=randomUUID(); await q('INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,$2,now())',[auth,`${auth}@example.invalid`]); const [u]=await q('UPDATE public.users SET is_admin=$2 WHERE auth_id=$1 RETURNING id',[auth,admin]);if(admin) await setRole({id:u.id},'owner');return {auth,id:u.id}; }
async function setRole(u,role){ await q('DELETE FROM public.admin_roles WHERE user_id=$1',[u.id]);if(role) await q('INSERT INTO public.admin_roles(user_id,role) VALUES($1,$2)',[u.id,role]); }
const grant=async(a,t,key,reason='support correction',amount=7,aal='aal2',at=Math.floor(Date.now()/1000)) => (await q('SELECT public.admin_credit_grant_guarded($1,$2,$3,$4,$5,$6,$7) AS value',[a.auth,aal,at,t.id,amount,reason,key]))[0].value;
const clawback=async(a,t,key,amount=1) => (await q('SELECT public.admin_credit_clawback_guarded($1,$2,$3,$4,$5,$6,$7) AS value',[a.auth,'aal2',Math.floor(Date.now()/1000),t.id,amount,'support correction',key]))[0].value;
const traces=async t => (await q('SELECT (SELECT count(*) FROM public.ledger_entries WHERE user_id=$1) AS entries,(SELECT count(*) FROM public.account_actions WHERE user_id=$1) AS actions,(SELECT balance FROM public.credit_balances WHERE user_id=$1) AS balance',[t.id]))[0];
async function denied(fn,message){await q('SAVEPOINT denied');try {await fn();assert.fail('must refuse');}catch(e){assert.equal(e.code,'42501');if(message) assert.equal(e.message,message);}finally{await q('ROLLBACK TO SAVEPOINT denied');}}
try{
// 0747 holds the current definitions. Applying it twice proves it is idempotent; replaying 0278 alone would restore the older grant.
// 0748 and 0755 follow because 0747 also restores the role matrix it replaced, and later scripts share this database.
const sql=(name)=>readFile(new URL(`../packages/db/schema/supabase/${name}.sql`,import.meta.url),'utf8');
const source=await sql('0747_admin_credit_role_and_closed_accounts');await q(source);await q(source);await q(await sql('0748_admin_role_matrix_everywhere'));await q(await sql('0755_admin_platform_overview'));await q('BEGIN');
const a=await person(true), b=await person(true), t=await person(), other=await person();const key=randomUUID();
const before=Number((await q('SELECT count(*) FROM public.ledger_entries'))[0].count);
const first=await grant(a,t,key);assert.equal(first.ok,true);const again=await grant(a,t,key);assert.equal(again.replayed,true);assert.equal(again.action_id,first.action_id);
for(const args of [[a,t,key,'changed reason'],[b,t,key],[a,other,key],[a,t,key,'support correction',8]]) assert.equal((await grant(...args)).code,'IDEMPOTENCY_KEY_REUSED');
assert.equal(Number((await q('SELECT count(*) FROM public.ledger_entries'))[0].count),before+1);
assert.equal((await grant(a,t,randomUUID(),'support correction',7,'aal1')).code,'MFA_REQUIRED');
assert.equal((await grant(a,t,randomUUID(),'support correction',7,'aal2',Math.floor(Date.now()/1000)-301)).code,'MFA_REQUIRED');
assert.equal((await grant(a,t,randomUUID(),'support correction',7,'aal2',Math.floor(Date.now()/1000)+10)).code,'MFA_REQUIRED');
// Only an owner moves credits; a role change applies to the next call, a replay included, and restores with the role.
for(const role of ['finance','support','moderator','viewer',null]) {
  await setRole(b,role);const was=await traces(t);
  await denied(()=>grant(b,t,randomUUID()),'permission_denied');await denied(()=>clawback(b,t,randomUUID()),'permission_denied');
  assert.deepEqual(await traces(t),was,`${role}: nothing is written`);
}
const roleKey=randomUUID();await setRole(b,'owner');assert.equal((await grant(b,t,roleKey)).ok,true);assert.equal((await clawback(b,t,randomUUID())).ok,true);
await setRole(b,'viewer');await denied(()=>grant(b,t,roleKey),'permission_denied');await setRole(b,'owner');assert.equal((await grant(b,t,roleKey)).replayed,true);
// A closed account takes no new grant and nothing is written; a grant that already went through still replays.
for(const [column,code] of [['frozen_at','ACCOUNT_FROZEN'],['deleted_at','ACCOUNT_DELETED']]) {
  const closed=await person(),done=randomUUID();assert.equal((await grant(a,closed,done)).ok,true);
  await q(`UPDATE public.users SET ${column}=now() WHERE id=$1`,[closed.id]);const was=await traces(closed);
  assert.equal((await grant(a,closed,randomUUID())).code,code);assert.equal((await grant(a,closed,done)).replayed,true);
  assert.deepEqual(await traces(closed),was,`${code}: nothing is written`);
}
await q('UPDATE public.users SET frozen_at=now() WHERE id=$1',[a.id]);await denied(()=>grant(a,t,randomUUID()));await q('UPDATE public.users SET frozen_at=NULL WHERE id=$1',[a.id]);
await q('DELETE FROM auth.users WHERE id=$1',[a.auth]);await denied(()=>grant(a,t,randomUUID()));await denied(()=>grant(t,other,randomUUID()));
for(const role of ['anon','authenticated','service_role']) assert.equal((await q("SELECT has_function_privilege($1,'public.admin_credit_grant(text,uuid,integer,text,text)','EXECUTE') AS allowed",[role]))[0].allowed,false);
for(const role of ['anon','authenticated']) assert.equal((await q("SELECT has_function_privilege($1,'public.admin_credit_grant_guarded(text,text,bigint,uuid,integer,text,text)','EXECUTE') AS allowed",[role]))[0].allowed,false);
assert.equal((await q("SELECT has_function_privilege('service_role','public.admin_credit_grant_guarded(text,text,bigint,uuid,integer,text,text)','EXECUTE') AS allowed"))[0].allowed,true);
await q('ROLLBACK');
// Two connections, different recipients, same global key: one grant and one conflict.
const ca=await person(true),t1=await person(),t2=await person(), ck=randomUUID();const d=new pg.Client({connectionString:url});await d.connect();
try{
await q('BEGIN');await q('SELECT pg_advisory_xact_lock(278,hashtext($1))',[ck]);
let finished=false;const second=d.query('SELECT public.admin_credit_grant_guarded($1,$2,$3,$4,7,$5,$6) AS value',[ca.auth,'aal2',Math.floor(Date.now()/1000),t2.id,'support correction',ck]).then(r=>{finished=true;return r.rows[0].value;});
await new Promise(r=>setTimeout(r,100));assert.equal(finished,false,'cross-recipient request waits on the key');assert.equal((await grant(ca,t1,ck)).ok,true);await q('COMMIT');assert.equal((await second).code,'IDEMPOTENCY_KEY_REUSED');
assert.equal(Number((await q('SELECT count(*) FROM public.account_actions WHERE idempotency_key=$1',[ck]))[0].count),1);
// A demotion or a freeze that commits while the grant waits is seen by the grant.
const race=async(change,expect)=>{const ra=await person(true),rt=await person();await q('BEGIN');await change(ra,rt);let over=false;
  const waiting=d.query('SELECT public.admin_credit_grant_guarded($1,$2,$3,$4,7,$5,$6) AS value',[ra.auth,'aal2',Math.floor(Date.now()/1000),rt.id,'support correction',randomUUID()]).then(r=>r.rows[0].value.code,e=>e.message).finally(()=>{over=true;});
  await new Promise(r=>setTimeout(r,150));assert.equal(over,false,`${expect}: the grant waits`);await q('COMMIT');assert.equal(await waiting,expect);
  assert.equal(Number((await q("SELECT count(*) FROM public.account_actions WHERE user_id=$1 AND action='credit_grant'",[rt.id]))[0].count),0);};
await race(ra=>q("UPDATE public.admin_roles SET role='viewer' WHERE user_id=$1",[ra.id]),'permission_denied');
await race(async(ra,rt)=>{await q('SELECT 1 FROM public.credit_balances WHERE user_id=$1 FOR UPDATE',[rt.id]);await q("SELECT public.freeze_account($1,'race test',NULL)",[rt.id]);},'ACCOUNT_FROZEN');
// This part commits its fixtures, so a frozen account must carry its freeze record for the later reconciliation tests.
assert.deepEqual(await q('SELECT * FROM public.reconcile_top_ups()'),[]);
}finally{await d.end();}
console.log('PASS admin grants: owner role only, closed accounts refused, current Auth/unfrozen administrator, fresh MFA, strict actor/target/amount/reason replay, cross-target serialization and service-only grants');
}finally{await c.end();}
