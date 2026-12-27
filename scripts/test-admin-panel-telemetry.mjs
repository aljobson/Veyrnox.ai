// Host-run against an isolated fully migrated local database; rollback all data.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
const url=process.env.DATABASE_URL;
if(!url||!['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname)||new URL(url).searchParams.has('host'))throw Error('isolated local DATABASE_URL required');
const c=new pg.Client({connectionString:url});await c.connect();
const q=async(s,a=[])=>(await c.query(s,a)).rows;
const one=async(s,a=[])=>(await q(s,a))[0];
const call=async(n,a)=>(await one('SELECT public.'+n+'('+a.map((_,i)=>'$'+(i+1)).join(',')+') AS v',a)).v;
async function person(role){const auth=randomUUID();await q('INSERT INTO auth.users(id,email) VALUES($1,$2)',[auth,auth+'@example.invalid']);const u=await one('UPDATE public.users SET is_admin=$2 WHERE auth_id=$1 RETURNING id',[auth,!!role]);if(role)await q('INSERT INTO public.admin_roles(user_id,role) VALUES($1,$2)',[u.id,role]);return{...u,auth};}
async function refuses(fn,code){await q('SAVEPOINT refused');try{await assert.rejects(fn,e=>e.code===code);}finally{await q('ROLLBACK TO SAVEPOINT refused');}}
try {
 await q('BEGIN');const read=name=>readFile(new URL('../packages/db/schema/supabase/'+name+'.sql',import.meta.url),'utf8');
 const migration=await read('0431_admin_telemetry'),totals=await read('0761_traffic_daily_totals'),split=await read('0765_traffic_bot_split'),withoutBots=await read('0766_traffic_lists_without_bots');await q(migration);await q(migration);await q(totals);await q(split);await q(split);await q(withoutBots);await q(withoutBots);
 await q('DELETE FROM public.traffic_hourly');await q('DELETE FROM public.route_usage_hourly');
 const owner=await person('owner'),ordinary=await person(),finance=await person('finance');
 for(const u of [ordinary,finance]){await refuses(()=>call('admin_traffic_summary',[u.auth,30]),'42501');await refuses(()=>call('admin_endpoint_usage',[u.auth]),'42501');}
 for(const days of [0,91,null])await refuses(()=>call('admin_traffic_summary',[owner.auth,days]),'22023');
 await q("DELETE FROM public.runtime_switches WHERE key='telemetry'");
 assert.equal((await call('telemetry_ingest',['[]'])).accepted,0);
 const idle=await call('admin_traffic_summary',[owner.auth,30]);
 assert.equal(idle.telemetry,false);assert.deepEqual(idle.days,[]);assert.equal(idle.small_hidden,false,'nothing stored means nothing hidden');
 await q("INSERT INTO public.runtime_switches(key,state,reason,updated_by) VALUES('telemetry','on','Local proof',$1)",[owner.id]);
 const hour=new Date(Math.floor(Date.now()/3600000)*3600000).toISOString();
 const traffic={kind:'traffic',hour,path_pattern:'/',country:'GB',device:'desktop',referrer_host:'direct',views:2};
 const route={kind:'route',hour,route_pattern:'/api/v1/admin/traffic',method:'GET',status_class:'2xx',calls:3,latency_ms_sum:15,latency_ms_max:8};
 for(const batch of [Array(501).fill(traffic),[{...traffic,ip:'1.2.3.4'}],[{...traffic,path_pattern:null}],[{...route,route_pattern:12}],[{...traffic,path_pattern:'x'.repeat(513)}],[{...traffic,views:1.5}],[{...traffic,referrer_host:'alice.example.com'}],[{...route,calls:null}],[{...route,latency_ms_max:60001}]])await refuses(()=>call('telemetry_ingest',[JSON.stringify(batch)]),'22023');
 assert.equal((await call('telemetry_ingest',[JSON.stringify([traffic,route])])).accepted,2);
 assert.equal((await call('telemetry_ingest',[JSON.stringify([traffic])])).accepted,1);
 const small=await call('admin_traffic_summary',[owner.auth,30]);
 assert.deepEqual(small.paths,[],'four-view hourly tuple is suppressed');
 assert.deepEqual(small.days,[{day:hour.slice(0,10),views:0,bots:0,others:null}],'four views are marked as hidden, and the count is not given');assert.equal(small.small_hidden,true,'the page can say that something is hidden');
 assert.deepEqual((await call('admin_endpoint_usage',[owner.auth])).usage,[],'three-call hourly tuple is suppressed');
 // Deploy skew must not discard the known rows sharing an unknown-pattern batch.
 assert.equal((await call('telemetry_ingest',[JSON.stringify([traffic,route,{...traffic,path_pattern:'/future/private-path'},{...route,route_pattern:'/api/future/private-path'}])])).accepted,4);
 const paths=(await call('admin_traffic_summary',[owner.auth,30])).paths;
 assert.equal(paths.find(r=>r.path_pattern==='/').views,6);assert.ok(!paths.some(r=>r.path_pattern==='other'));
 assert.equal((await one("SELECT views FROM public.traffic_hourly WHERE path_pattern='other'")).views,2,'unknown row retained safely despite report suppression');
 const usage=(await call('admin_endpoint_usage',[owner.auth])).usage;
 assert.equal(usage.find(r=>r.route_pattern===route.route_pattern).calls,6);assert.ok(!usage.some(r=>r.route_pattern==='other'));
 assert.equal((await one("SELECT calls FROM public.route_usage_hourly WHERE route_pattern='other'")).calls,3);
 assert.ok(!JSON.stringify([paths,usage]).includes('private-path'));
 const rare={...traffic,path_pattern:'/about',country:'FR',device:'tablet',referrer_host:'bing.com',views:4};
 await call('telemetry_ingest',[JSON.stringify([rare])]);
 let report=await call('admin_traffic_summary',[owner.auth,30]);
 for(const [key,field,value]of [['paths','path_pattern','/about'],['countries','country','FR'],['devices','device','tablet'],['referrers','referrer_host','bing.com']])assert.ok(!report[key].some(r=>r[field]===value));
 assert.deepEqual(report.days,[{day:hour.slice(0,10),views:12,bots:0,others:12}],'the day counts every stored view, also from hidden cells');
 assert.equal(report.countries.reduce((n,r)=>n+r.views,0),6,'the breakdowns still leave small cells out');assert.equal(report.small_hidden,true);
 await call('telemetry_ingest',[JSON.stringify([{...rare,views:1}])]);
 report=await call('admin_traffic_summary',[owner.auth,30]);assert.equal(report.paths.find(r=>r.path_pattern==='/about').views,5,'threshold is inclusive');
 // Whole UTC days: two windows cannot be compared to work out what one hour held.
 await q("INSERT INTO public.traffic_hourly SELECT (date_trunc('day',now() AT TIME ZONE 'UTC')-interval '1 day'+make_interval(hours=>h)) AT TIME ZONE 'UTC','/','GB','desktop','direct',1 FROM generate_series(0,23) h");
 const yesterday=async days=>(await call('admin_traffic_summary',[owner.auth,days])).days.find(r=>r.day<hour.slice(0,10));
 assert.equal((await yesterday(1)).views,24,'the first day of a window is complete');assert.deepEqual(await yesterday(1),await yesterday(7));
 // The daily figure and the breakdowns cover the same hours, so the gap between them is exactly the hidden cells.
 await q("INSERT INTO public.traffic_hourly VALUES((date_trunc('day',now() AT TIME ZONE 'UTC')-interval '1 day') AT TIME ZONE 'UTC','/pricing','DE','mobile','direct',9)");
 const window=await call('admin_traffic_summary',[owner.auth,1]),sum=rows=>rows.reduce((n,r)=>n+Number(r.views),0);
 const hidden=Number((await one('SELECT sum(views) AS n FROM public.traffic_hourly WHERE views<5')).n);
 for(const key of ['paths','countries','devices','referrers'])assert.equal(sum(window.days)-sum(window[key]),hidden,key+' covers the same hours as the daily figure');
 // Bots and everyone else: a side under five is hidden, and the total cannot be used to work it out.
 const sides=async(bots,others)=>{
  await q('DELETE FROM public.traffic_hourly');
  for(const [device,views]of [['bot',bots],['desktop',Math.ceil(others/2)],['mobile',Math.floor(others/2)]])if(views)await q("INSERT INTO public.traffic_hourly VALUES($1,'/','US',$2,'direct',$3)",[hour,device,views]);
  const {day,...row}=(await call('admin_traffic_summary',[owner.auth,1])).days[0];assert.equal(day,hour.slice(0,10));return row;
 };
 assert.deepEqual(await sides(512,43),{views:555,bots:512,others:43});
 assert.deepEqual(await sides(512,4),{views:512,bots:512,others:null},'the total must not give away four visitors');
 assert.deepEqual(await sides(4,43),{views:43,bots:null,others:43});
 assert.deepEqual(await sides(5,5),{views:10,bots:5,others:5},'the threshold is inclusive');
 assert.deepEqual(await sides(3,3),{views:0,bots:null,others:null},'two hidden sides do not add up to a shown total');
 assert.deepEqual(await sides(9,0),{views:9,bots:9,others:0},'none is not the same as hidden');
 // The lists leave bots out, and say apart from the daily figure whether they hide anything.
 const lists=async cells=>{
  await q('DELETE FROM public.traffic_hourly');
  for(const [path,country,device,referrer,views]of cells)await q('INSERT INTO public.traffic_hourly VALUES($1,$2,$3,$4,$5,$6)',[hour,path,country,device,referrer,views]);
  const {paths,countries,devices,referrers,small_hidden,others_hidden}=await call('admin_traffic_summary',[owner.auth,1]);
  return {paths,countries,devices,referrers,small_hidden,others_hidden};
 };
 const none={paths:[],countries:[],devices:[],referrers:[]},bot=['/','US','bot','direct',400];
 assert.deepEqual(await lists([bot,['/pricing','GB','desktop','google.com',6]]),{paths:[{path_pattern:'/pricing',views:6}],countries:[{country:'GB',views:6}],devices:[{device:'desktop',views:6}],referrers:[{referrer_host:'google.com',views:6}],small_hidden:false,others_hidden:false},'only the visit that is not a bot is listed');
 assert.deepEqual(await lists([bot,['/','US','desktop','direct',7]]),{paths:[{path_pattern:'/',views:7}],countries:[{country:'US',views:7}],devices:[{device:'desktop',views:7}],referrers:[{referrer_host:'direct',views:7}],small_hidden:false,others_hidden:false},'bot views are not added to a group they share');
 assert.deepEqual(await lists([bot,['/','GB','bot','direct',3]]),{...none,small_hidden:true,others_hidden:false},'a hidden bot cell does not claim that visits are hidden');
 assert.deepEqual(await lists([bot,['/','GB','mobile','direct',4]]),{...none,small_hidden:true,others_hidden:true},'four visits stay hidden, and the page can say so');
 await q("INSERT INTO public.traffic_hourly VALUES(now()-interval '91 days','other','ZZ','other','other',1)");await call('telemetry_ingest',['[]']);
 assert.equal((await one("SELECT count(*)::int n FROM public.traffic_hourly WHERE hour<now()-interval '90 days'")).n,0);
 for(const table of ['traffic_hourly','route_usage_hourly']) {
  assert.deepEqual(await one('SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE oid=$1::regclass',['public.'+table]),{relrowsecurity:true,relforcerowsecurity:true});
  for(const role of ['anon','authenticated','service_role'])assert.equal((await one('SELECT has_table_privilege($1,$2,\'SELECT,INSERT,UPDATE,DELETE\') AS allowed',[role,'public.'+table])).allowed,false);
  const columns=await q('SELECT column_name FROM information_schema.columns WHERE table_schema=\'public\' AND table_name=$1',[table]);assert.ok(columns.every(r=>!/(ip|user_id|cookie|url|agent)/.test(r.column_name)));
 }
 assert.deepEqual((await one("SELECT proconfig,prosecdef,has_function_privilege('anon',oid,'EXECUTE') anon,has_function_privilege('authenticated',oid,'EXECUTE') signed_in,has_function_privilege('service_role',oid,'EXECUTE') worker FROM pg_proc WHERE oid='public.admin_traffic_summary(uuid,int)'::regprocedure")),{proconfig:['search_path=""'],prosecdef:true,anon:false,signed_in:false,worker:true});
 await q(migration);await q(migration);await q(totals);await q(split);await q(split);await q(withoutBots);await q(withoutBots);
 for(const fn of ['reconcile_balances','reconcile_free_credits','reconcile_subscription_credits'])assert.deepEqual(await q('SELECT * FROM public.'+fn+'()'),[]);
 console.log('S5 telemetry: bounds, privacy shape, permissions, aggregation, retention, RLS and replay passed');
}finally{await q('ROLLBACK');await c.end();}
