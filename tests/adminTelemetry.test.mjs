import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { beginTelemetry,createTelemetry,finishTelemetry,telemetryDimensions,telemetryPattern,refreshTelemetryControl } from '../lib/telemetry.js';
import { createRuntimeSwitchCache } from '../lib/runtimeSwitchCache.js';
import { prepareRuntimeAdmission } from '../lib/runtimeAdmission.js';
const request=(path='/',headers={})=>new Request('https://veyrnox.ai'+path,{headers});
const response=()=>new Response('',{headers:{'content-type':'text/html'}});
// A clock the test moves by hand: wait() resolves only when release() is called.
const heldWait=()=>{let open=[];return {wait:ms=>new Promise(r=>open.push({ms,r})),delays:()=>open.map(o=>o.ms),release:()=>{const due=open;open=[];due.forEach(o=>o.r());}};};
const noWait=()=>Promise.resolve();
// Bounded, so code that never sends fails the test instead of hanging it.
const until=async(done)=>{for(let i=0;i<50&&!done();i++)await new Promise(r=>setImmediate(r));assert.ok(done(),'expected send never happened');};
const viewsOf=batch=>batch.filter(r=>r.kind==='traffic').reduce((n,r)=>n+r.views,0);
test('disabled telemetry is one cached read with no clock, parsing, network or waitUntil',()=>{
 let reads=0;const fail=()=>assert.fail('disabled collector did work');
 const c=createTelemetry({enabled:()=>{reads++;return false;},send:fail,now:fail});
 const started=c.start();c.finish(null,null,started,{waitUntil:fail});assert.equal(reads,1);assert.equal(started,null);
});
test('telemetry control and admission share one TTL refresh and waitUntil catches rejection',async()=>{
 let time=0,reads=0,resolve;const waits=[],ctx={waitUntil:p=>waits.push(p)};
 const env={SUPABASE_URL:'https://db.test',SUPABASE_SERVICE_ROLE_KEY:'test'};
 const cache=createRuntimeSwitchCache({now:()=>time,read:()=>{reads++;return new Promise(r=>resolve=r);}});
 const req=new Request('https://test/api/v1/generations',{method:'POST'});
 refreshTelemetryControl(env,ctx,cache.refreshIfDue);
 const pending=prepareRuntimeAdmission(req,env,ctx,cache.refresh);
 await Promise.resolve();assert.equal(reads,1);resolve([{key:'generation',state:'off'}]);await pending;await Promise.all(waits);
 assert.equal(cache.cachedKilled('generation'),true);
 const scheduled=waits.length;
 time=14999;refreshTelemetryControl(env,ctx,cache.refreshIfDue);assert.equal(waits.length,scheduled,'fresh cache schedules no waitUntil promise');
 await prepareRuntimeAdmission(req,env,ctx,cache.refresh);assert.equal(reads,1,'fresh shared cache skips the DB read');
 time=15000;refreshTelemetryControl(env,ctx,cache.refreshIfDue);
 const next=prepareRuntimeAdmission(req,env,ctx,cache.refresh);
 await Promise.resolve();assert.equal(reads,2);resolve([]);await next;
 refreshTelemetryControl(env,ctx,()=>Promise.reject(Error('control refresh rejected')));
 await Promise.all(waits); // waitUntil receives a fulfilled promise, not an unhandled rejection.
});
test('telemetry control does not schedule the resolved refresh on failure back-off',async()=>{
 let reads=0;const waits=[],ctx={waitUntil:p=>waits.push(p)};
 const env={SUPABASE_URL:'https://db.test',SUPABASE_SERVICE_ROLE_KEY:'test'};
 const cache=createRuntimeSwitchCache({now:()=>0,read:async()=>{reads++;throw Error('down');},log:()=>{}});
 refreshTelemetryControl(env,ctx,cache.refreshIfDue);await Promise.all(waits);
 assert.equal(waits.length,1);assert.equal(reads,1);
 refreshTelemetryControl(env,ctx,cache.refreshIfDue);
 assert.equal(waits.length,1);assert.equal(reads,1);
 assert.equal(typeof cache.refresh().then,'function','cron callers still receive a promise');
});
test('Worker returns the finished response unchanged if either telemetry callback throws',async()=>{
 const source=await readFile(new URL('../worker.js',import.meta.url),'utf8');
 const start=source.indexOf('        try {',source.indexOf('const response = bounded.response'));
 const tail=source.slice(start,source.indexOf('\n    },',start));
 assert.ok(start>0);assert.ok(tail.includes('finishTelemetry(')&&tail.includes('refreshTelemetryControl('));
 const finish=new Function('finishTelemetry','refreshTelemetryControl','request','response','telemetryStarted','ctx','env','stripTechnologyHeaders','console',tail);
 for(const which of ['finish','refresh']) {
  const original=new Response('finished body',{status:202,headers:{'x-proof':'unchanged'}}),logs=[];
  const fail=()=>{throw Error('private telemetry detail');};
  const result=finish(which==='finish'?fail:()=>{},which==='refresh'?fail:()=>{},request(),original,0,{}, {},r=>r,{error:s=>logs.push(s)});
  assert.equal(result,original);assert.equal(result.status,202);assert.equal(result.headers.get('x-proof'),'unchanged');assert.equal(await result.text(),'finished body');
  assert.deepEqual(logs,['[telemetry] response instrumentation failed']);
 }
});
test('normalization discards user IDs, queries, arbitrary referrers, IP and raw UA',()=>{
 assert.equal(telemetryPattern('/api/v1/chat/threads/secret/messages'),'/api/v1/chat/threads/:id/messages');
 assert.equal(telemetryPattern('/api/v1/not-a-real-route/private'),'other');
 assert.equal(telemetryPattern('/api/v1/developer/models'),'/api/v1/developer/:id*');
 const d=telemetryDimensions(request('/unknown/private?email=secret@example.test',{'referer':'https://alice.private.test/path?secret=1','cf-ipcountry':'GB','user-agent':'iphone alice','x-forwarded-for':'1.2.3.4'}));
 assert.deepEqual(d,{path:'other',country:'GB',device:'mobile',referrer_host:'other'});
});
test('visits followed by silence are still sent, in one batch, with no later visitor',async()=>{
 const held=heldWait(),sends=[],waits=[];
 const c=createTelemetry({enabled:()=>true,send:async b=>{sends.push(b);},wait:held.wait}),ctx={waitUntil:p=>waits.push(p)};
 for(let i=0;i<6;i++)c.finish(request('/leaving-higgsfield'),response(),c.start(),ctx);
 assert.equal(sends.length,0,'send is deferred');assert.equal(waits.length,1,'one request carries the whole batch');
 held.release();await Promise.all(waits);
 assert.equal(sends.length,1);assert.equal(viewsOf(sends[0]),6);
 c.finish(request('/about'),response(),c.start(),ctx);assert.equal(waits.length,2,'the next visit schedules its own batch');
 held.release();await Promise.all(waits);assert.equal(viewsOf(sends[1]),1);
});
test('a visit that lands while a batch is being sent is kept for the next one',async()=>{
 const sends=[],waits=[];let finishSend;
 const c=createTelemetry({enabled:()=>true,wait:noWait,send:b=>{sends.push(b);return new Promise(r=>finishSend=r);}}),ctx={waitUntil:p=>waits.push(p)};
 c.finish(request('/about'),response(),c.start(),ctx);await until(()=>sends.length===1);
 c.finish(request('/pricing'),response(),c.start(),ctx);finishSend();await until(()=>sends.length===2);finishSend();await Promise.all(waits);
 assert.deepEqual(sends.map(viewsOf),[1,1]);
});
test('a cancelled flush does not stop later visits from being sent',async()=>{
 let time=0,cancelled=true;const sends=[],waits=[];
 const c=createTelemetry({enabled:()=>true,now:()=>time,wait:()=>cancelled?new Promise(()=>{}):Promise.resolve(),send:async b=>{sends.push(b);}});
 c.finish(request('/about'),response(),c.start(),{waitUntil:()=>{}});
 cancelled=false;time=30000;c.finish(request('/about'),response(),c.start(),{waitUntil:p=>waits.push(p)});await Promise.all(waits);
 assert.equal(waits.length,1);assert.equal(viewsOf(sends[0]),2);
});
test('a late abandoned flush does not let a third one start beside the second',async()=>{
 let time=0;const timers=[],waits=[];
 const c=createTelemetry({enabled:()=>true,now:()=>time,wait:()=>new Promise(r=>timers.push(r)),send:async()=>{}}),ctx={waitUntil:p=>waits.push(p)};
 const visit=()=>c.finish(request('/about'),response(),c.start(),ctx);
 visit();time=30000;visit();assert.equal(timers.length,2);
 timers[0]();await waits[0];visit();assert.equal(timers.length,2,'the second flush still owns the batch');
 timers[1]();await waits[1];visit();assert.equal(timers.length,3);
});
test('the wait and the send together fit inside the 30 seconds Cloudflare allows after a response',async()=>{
 const held=heldWait();const c=createTelemetry({enabled:()=>true,send:async()=>{},wait:held.wait});
 c.finish(request(),response(),c.start(),{waitUntil:()=>{}});
 const source=await readFile(new URL('../packages/db/supabase-client.js',import.meta.url),'utf8');
 const rpcTimeout=Number(source.match(/timeoutMs = (\d+)/)[1]);
 assert.equal(held.delays().length,1);assert.ok(held.delays()[0]+rpcTimeout+400<=25000);held.release();
});
test('a batch caps keys, aggregates, and swallows one failed send',async()=>{
 const held=heldWait(),sends=[],waits=[];let logs=0;const ctx={waitUntil:p=>waits.push(p)};
 const c=createTelemetry({enabled:()=>true,send:async b=>{sends.push(b);},wait:held.wait});
 for(let i=0;i<701;i++){const country=String.fromCharCode(65+Math.floor(i/26)%26)+String.fromCharCode(65+i%26);c.finish(request('/',{'cf-ipcountry':country}),response(),c.start(),ctx);}
 assert.equal(waits.length,1);held.release();await Promise.all(waits);
 assert.ok(sends[0].length<=500);assert.ok(sends[0].some(r=>r.path_pattern==='other'));assert.equal(viewsOf(sends[0]),701);
 const failing=createTelemetry({enabled:()=>true,send:async()=>{throw Error('secret');},wait:noWait,log:()=>logs++});failing.finish(request(),response(),failing.start(),ctx);await Promise.all(waits);assert.equal(logs,1);
});
test('a cold server counts its first visit once it learns the switch is on',async()=>{
 let state='unknown';const sends=[],waits=[];
 const c=createTelemetry({enabled:()=>state==='on',known:()=>state!=='unknown',wait:noWait,send:async b=>{sends.push(b);}});
 const cold=path=>{c.finish(request(path),response(),c.start(),{waitUntil:p=>waits.push(p)},undefined,()=>Promise.resolve().then(()=>{state='on';}));};
 cold('/leaving-higgsfield');cold('/leaving-higgsfield');
 while(waits.length)await waits.shift();
 assert.equal(sends.reduce((n,b)=>n+viewsOf(b),0),2);
});
test('the live collector counts the first visit to a new server',async t=>{
 // The only test here that touches the shared switch cache, so it starts unread.
 t.mock.timers.enable({apis:['setTimeout']});const batches=[],waits=[];
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  if(!String(url).includes('telemetry_ingest'))return Response.json([{key:'telemetry',state:'on'}]);
  batches.push(JSON.parse(init.body).p_batch);return Response.json({ok:true});
 });
 finishTelemetry(request('/leaving-higgsfield'),response(),beginTelemetry(),{waitUntil:p=>waits.push(p)},{SUPABASE_URL:'https://db.test',SUPABASE_SERVICE_ROLE_KEY:'test'});
 for(let i=0;i<20;i++)await new Promise(r=>setImmediate(r));
 assert.equal(batches.length,0,'the batch waits');t.mock.timers.tick(10000);await Promise.all(waits);
 assert.equal(batches.length,1);assert.equal(viewsOf(batches[0]),1);
});
test('a cold server that learns the switch is off, or cannot read it, never looks at the visit',async()=>{
 for(const learned of ['off','unknown']) {
  let state='unknown',touched=0,sent=0,logs=0;const waits=[],unread=new Proxy({},{get:()=>{touched++;}});
  const c=createTelemetry({enabled:()=>false,known:()=>state!=='unknown',wait:noWait,send:async()=>{sent++;},log:()=>logs++});
  c.finish(unread,unread,c.start(),{waitUntil:p=>waits.push(p)},undefined,async()=>{state=learned;});await Promise.all(waits);
  assert.equal(waits.length,1);assert.deepEqual({touched,sent,logs},{touched:0,sent:0,logs:0},learned);
 }
});
test('the switch cache reports unknown until its first good read, and stays known after a later failure',async()=>{
 let time=0,fail=true;const cache=createRuntimeSwitchCache({now:()=>time,log:()=>{},read:async()=>{if(fail)throw Error('down');return [];}});
 assert.equal(cache.known(),false);await cache.refresh();assert.equal(cache.known(),false);
 fail=false;time=5000;await cache.refresh();assert.equal(cache.known(),true);
 fail=true;time=20000;await cache.refresh();assert.equal(cache.known(),true);
});
test('prefetch, RSC and failed page responses do not become page views',async()=>{
 for(const headers of [{'rsc':'1'},{'next-router-prefetch':'1'}]) {
  const batches=[],waits=[];const c=createTelemetry({enabled:()=>true,wait:noWait,send:async b=>batches.push(b)});c.finish(request('/',headers),response(),c.start(),{waitUntil:p=>waits.push(p)});await Promise.all(waits);assert.ok(batches[0].every(r=>r.kind==='route'));
 }
});
test('SQL and code allowlists agree for all inventory patterns; telemetry has no user FK',async()=>{
 const sql=await readFile(new URL('../packages/db/schema/supabase/0431_admin_telemetry.sql',import.meta.url),'utf8');
 const inventory=JSON.parse(await readFile(new URL('../lib/adminRouteInventory.json',import.meta.url),'utf8'));
 const expected=[...new Set([...inventory.map(r=>r.path.replace(/:[A-Za-z0-9_]+/g,':id')).filter(p=>p!=='/api/v1/:id*'),'other'])].sort();
 const replacement=await readFile(new URL('../packages/db/schema/supabase/0455_best_cut.sql',import.meta.url),'utf8');
 const names=(await readdir(new URL('../packages/db/schema/supabase/',import.meta.url))).filter(n=>/^\d{4}_.*\.sql$/.test(n)&&n>'0455').sort();
 const base=replacement.match(/SELECT p_path = ANY \(ARRAY\[([^\]]+)\]::text\[\]\)/)[1].split(',').map(p=>p.slice(1,-1));
 const added=[];const removed=new Set();
 for(const name of names){const sqlText=await readFile(new URL('../packages/db/schema/supabase/'+name,import.meta.url),'utf8');const m=sqlText.match(/SELECT (p_path (?:= '[^']+'|IN \([^)]+\)))\s+OR public\.telemetry_path_allowed_pre_\d{4}\(p_path\)/);if(m){const routes=[...m[1].matchAll(/'([^']+)'/g)].map(x=>x[1]);added.push(...routes);for(const route of routes)removed.delete(route);}
  // A route that moved is dropped by the same wrapper: `... AND p_path NOT IN (...)` (0507).
  const gone=sqlText.match(/telemetry_path_allowed_pre_\d{4}\(p_path\)\s+AND p_path NOT IN \(([^)]+)\)/);
  if(gone)for(const x of gone[1].matchAll(/'([^']+)'/g))removed.add(x[1]);}
 assert.ok(added.includes('/app/music/instruments'),'route migrations must extend the prior telemetry allowlist');
 const actual=[...new Set([...base,...added])].filter(p=>!removed.has(p)).sort();
 assert.deepEqual(actual,expected,'update SQL patterns with inventory; the generic 404 catch-all never emits');
 assert.doesNotMatch(sql,/REFERENCES (?:public\.)?users|user_id|user_agent|ip_address/);
});

test('Traffic and Endpoints label sums of retained cells without weakening suppression',async()=>{
 const page=name=>readFile(new URL('../app/veyrnox/app/admin/'+name+'/page.js',import.meta.url),'utf8');
 const [traffic,endpoints]=[await page('traffic'),await page('endpoints')];
 for(const [source,unit]of [[traffic,'views'],[endpoints,'calls']]) {
  assert.ok(source.includes('cells with at least 5 '+unit));
  assert.ok(source.includes('small cells hidden for privacy'));
  assert.ok(source.includes('cells with 5+ '+unit));
 }
 assert.ok(endpoints.includes('totals undercount'));
 assert.ok(traffic.includes('The daily figures count every stored view'),'ADR-0321 amendments 2 and 3');
});

test('unknown HTML page responses collapse to other without retaining the path',async()=>{
 const batches=[],waits=[];const c=createTelemetry({enabled:()=>true,wait:noWait,send:async b=>batches.push(b)});
 c.finish(request('/unknown/alice?email=private'),response(),c.start(),{waitUntil:p=>waits.push(p)});await Promise.all(waits);
 assert.ok(batches[0].some(r=>r.kind==='traffic'&&r.path_pattern==='other'));assert.ok(!JSON.stringify(batches).includes('alice'));
});

test('observing telemetry off drops buffered counts before a later re-enable',async()=>{
 let enabled=true;const held=heldWait(),batches=[],waits=[];
 const c=createTelemetry({enabled:()=>enabled,wait:held.wait,send:async b=>batches.push(b)}),ctx={waitUntil:p=>waits.push(p)};
 const only=(batch,path)=>assert.ok(batch.every(r=>(r.path_pattern||r.route_pattern)===path));
 c.finish(request('/pricing'),response(),c.start(),ctx);
 enabled=false;assert.equal(c.start(),null);
 enabled=true;c.finish(request('/models'),response(),c.start(),ctx);held.release();await Promise.all(waits);
 assert.equal(batches.length,1);only(batches[0],'/models');
 // A change while a handler is running also discards the older buffer.
 c.finish(request('/pricing'),response(),c.start(),ctx);const started=c.start();enabled=false;
 c.finish(null,null,started,ctx);
 enabled=true;c.finish(request('/about'),response(),c.start(),ctx);held.release();await Promise.all(waits);
 assert.equal(batches.length,2);only(batches[1],'/about');
});

test('a batch waiting to be sent is discarded if telemetry is off when its time comes',async()=>{
 let enabled=true,sent=0,logs=0;const held=heldWait(),waits=[];
 const c=createTelemetry({enabled:()=>enabled,wait:held.wait,send:async()=>{sent++;},log:()=>logs++});
 c.finish(request(),response(),c.start(),{waitUntil:p=>waits.push(p)});
 enabled=false;held.release();await Promise.all(waits);
 enabled=true;c.finish(request(),response(),c.start(),{waitUntil:p=>waits.push(p)});
 enabled=false;assert.equal(c.start(),null);enabled=true;held.release();await Promise.all(waits);
 assert.deepEqual({batches:waits.length,sent,logs},{batches:2,sent:0,logs:0});
});
