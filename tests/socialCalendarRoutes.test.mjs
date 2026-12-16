import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('data:text/javascript,'+encodeURIComponent(`export async function resolve(s,c,n){return n(s==='next/server'?'next/server.js':s,c);}`));
const {GET}=await import('../app/api/v1/social/calendar/route.js');
const {PATCH:reschedule}=await import('../app/api/v1/social/posts/[id]/schedule/route.js');
const {PATCH:updatePost}=await import('../app/api/v1/social/posts/[id]/route.js');
Object.assign(process.env,{SUPABASE_URL:'https://db.test',SUPABASE_SERVICE_ROLE_KEY:'fixture',ACCOUNT_READ_RATE_LIMIT_ENABLED:'true',PUBLISH_CALENDAR_ENABLED:'true'});
const auth='11111111-1111-4111-8111-111111111111',ownerAuth='33333333-3333-4333-8333-333333333333';
const id='22222222-2222-4222-8222-222222222222',otherBrand='44444444-4444-4444-8444-444444444444';
const valid='?from=2026-10-01T00:00:00Z&to=2026-11-01T00:00:00Z';
const body={expectedAt:'2026-10-04T10:00:00Z',scheduledAt:new Date(Date.now()+86400000).toISOString()};
const updatedAt='2026-10-03T10:00:00Z';
const restoreAt=new Date(Date.now()+86400000).toISOString();
const req=(query='',data,identity=auth,extraHeaders={})=>new Request('https://veyrnox.test/api/v1/social/calendar'+query,{headers:{'x-veyrnox-auth-id':identity,...extraHeaders},...(data?{method:'PATCH',body:JSON.stringify(data)}:{})});
const ctx={params:Promise.resolve({id})};
let calls=[];
function stub(results={}){
    calls=[];
    globalThis.fetch=async(url,init)=>{
        const name=new URL(url).pathname.split('/').pop();
        calls.push({name,args:JSON.parse(init.body)});
        const r=results[name]??({
            consume_account_read_request:{ok:true},
            consume_social_post_write_request:{ok:true},
            get_or_create_default_social_brand:{ok:true,brand_id:id},
            get_social_brand_access:{ok:true,brand_id:id,label:'Team Brand',role:'editor',owner_auth_id:ownerAuth,paid:true},
            list_social_calendar_v2:{ok:true,brand_id:id,role:'owner',posts:[],next:null},
            reschedule_social_post_v2:{ok:true,scheduled_at:body.scheduledAt,idempotent:false},
            cancel_social_post_v2:{ok:true,updated_at:updatedAt,idempotent:false},
            restore_social_post_v2:{ok:true,scheduled_at:restoreAt,updated_at:updatedAt,idempotent:false},
            read_social_publish_entitlement:{ok:true,tier:'publish',account_limit:5,analytics_days:366,best_time_enabled:true,subscription:{id:'paid'}},
        })[name];
        if(r instanceof Error)throw r;
        if(r instanceof Response)return r;
        return Response.json(r);
    };
}

test('identity and calendar gates precede database calls',async()=>{
    stub();assert.equal((await GET(req(valid,undefined,''))).status,401);
    process.env.PUBLISH_CALENDAR_ENABLED='false';assert.equal((await GET(req(valid))).status,503);assert.equal((await reschedule(req('',body),ctx)).status,503);assert.equal((await updatePost(req('',{action:'cancel',expectedUpdatedAt:updatedAt}),ctx)).status,503);
    process.env.PUBLISH_CALENDAR_ENABLED='true';assert.equal(calls.length,0);
});

test('bounded calendar query validates filters, paired cursor, and returns verified brand and role on empty pages',async()=>{
    for(const q of ['','?from=infinity&to=infinity',valid+'&status=draft',valid+'&network=unknown',valid+'&after_id='+id,'?from=2026-01-01T00:00:00Z&to=2026-11-01T00:00:00Z']){
        stub();assert.equal((await GET(req(q))).status,400);assert.equal(calls.length,0);
    }
    stub();
    const res=await GET(req(valid+'&status=scheduled&network=tiktok'));
    assert.equal(res.status,200);
    assert.equal(res.headers.get('cache-control'),'no-store');
    assert.deepEqual(await res.json(),{brand_id:id,role:'owner',posts:[],next:null});
    assert.equal(calls.at(-1).name,'list_social_calendar_v2');
    assert.deepEqual(calls.at(-1).args,{
        p_auth_id:auth,p_brand_id:id,p_expected_owner_auth_id:auth,
        p_from:'2026-10-01T00:00:00Z',p_to:'2026-11-01T00:00:00Z',
        p_status:'scheduled',p_network:'tiktok',p_after_at:null,p_after_id:null,
    });
});

test('delegated calendar list and writes send actual actor plus expected owner without redundant containment RPC',async()=>{
    const prevTeams=process.env.PUBLISH_TEAMS_ENABLED;process.env.PUBLISH_TEAMS_ENABLED='true';
    try{
        const headers={'x-publish-brand-id':id};
        stub({list_social_calendar_v2:{ok:true,brand_id:id,role:'viewer',posts:[],next:null}});
        const listed=await GET(req(valid,undefined,auth,headers));
        assert.equal(listed.status,200);
        assert.deepEqual(await listed.json(),{brand_id:id,role:'viewer',posts:[],next:null});
        assert.equal(calls.at(-1).args.p_auth_id,auth);
        assert.equal(calls.at(-1).args.p_brand_id,id);
        assert.equal(calls.at(-1).args.p_expected_owner_auth_id,ownerAuth);

        stub();
        const moved=await reschedule(req('',body,auth,headers),ctx);
        assert.equal(moved.status,200);
        assert.ok(!calls.some(c=>c.name==='social_brand_contains_post'));
        assert.deepEqual(calls.at(-1),{name:'reschedule_social_post_v2',args:{
            p_auth_id:auth,p_brand_id:id,p_expected_owner_auth_id:ownerAuth,
            p_post_id:id,p_expected_at:body.expectedAt,p_scheduled_at:body.scheduledAt,
        }});

        stub();
        const canceled=await updatePost(req('',{action:'cancel',expectedUpdatedAt:updatedAt},auth,headers),ctx);
        assert.equal(canceled.status,200);
        assert.ok(!calls.some(c=>c.name==='social_brand_contains_post'));
        assert.deepEqual(calls.at(-1),{name:'cancel_social_post_v2',args:{
            p_auth_id:auth,p_brand_id:id,p_expected_owner_auth_id:ownerAuth,
            p_post_id:id,p_expected_updated_at:updatedAt,
        }});

        stub();
        const restored=await updatePost(req('',{action:'restore',expectedUpdatedAt:updatedAt,scheduledAt:restoreAt},auth,headers),ctx);
        assert.equal(restored.status,200);
        assert.ok(!calls.some(c=>c.name==='social_brand_contains_post'));
        assert.deepEqual(calls.at(-1),{name:'restore_social_post_v2',args:{
            p_auth_id:auth,p_brand_id:id,p_expected_owner_auth_id:ownerAuth,
            p_post_id:id,p_expected_updated_at:updatedAt,p_scheduled_at:restoreAt,
        }});
    }finally{if(prevTeams===undefined)delete process.env.PUBLISH_TEAMS_ENABLED;else process.env.PUBLISH_TEAMS_ENABLED=prevTeams;}
});

test('explicit brand header is pinned and missing/mismatched page evidence fails closed',async()=>{
    const prevTeams=process.env.PUBLISH_TEAMS_ENABLED;process.env.PUBLISH_TEAMS_ENABLED='false';
    try{
        stub();
        assert.equal((await GET(req(valid,undefined,auth,{'x-publish-brand-id':'not-a-uuid'}))).status,400);
        assert.equal(calls.length,0);
        stub();
        const mismatchGet=await GET(req(valid,undefined,auth,{'x-publish-brand-id':otherBrand}));
        assert.equal(mismatchGet.status,404);
        assert.deepEqual(await mismatchGet.json(),{error:'brand_not_found'});
        assert.ok(!calls.some(c=>c.name==='list_social_calendar_v2'));
        stub();
        const mismatchPatch=await reschedule(req('',body,auth,{'x-publish-brand-id':otherBrand}),ctx);
        assert.equal(mismatchPatch.status,404);
        assert.ok(!calls.some(c=>c.name==='reschedule_social_post_v2'));
    }finally{if(prevTeams===undefined)delete process.env.PUBLISH_TEAMS_ENABLED;else process.env.PUBLISH_TEAMS_ENABLED=prevTeams;}

    for(const bad of [
        {ok:true,posts:[],next:null},
        {ok:true,brand_id:id,posts:[],next:null},
        {ok:true,brand_id:otherBrand,role:'owner',posts:[],next:null},
        {ok:true,brand_id:id,role:'superadmin',posts:[],next:null},
        {ok:true,brand_id:id,role:'owner',posts:'not-array',next:null},
        {ok:true,brand_id:id,role:'owner',posts:[],next:{at:'bad',id}},
    ]){
        stub({list_social_calendar_v2:bad});
        const res=await GET(req(valid));
        assert.equal(res.status,502);
        assert.equal(res.headers.get('cache-control'),'no-store');
    }
});

test('missing actor on accountReadLimit returns 401 instead of unscoped empty 200 while keeping 429 and 503',async()=>{
    stub({consume_account_read_request:{ok:false,code:'NOT_FOUND'}});
    const missing=await GET(req(valid));
    assert.equal(missing.status,401);
    assert.equal(missing.headers.get('cache-control'),'no-store');
    assert.deepEqual(await missing.json(),{error:'not_authenticated'});
    assert.ok(!calls.some(c=>c.name==='list_social_calendar_v2'));

    stub({consume_account_read_request:{ok:false,code:'RATE_LIMITED',retry_after_seconds:15}});
    const limited=await GET(req(valid));
    assert.equal(limited.status,429);
    assert.equal(limited.headers.get('retry-after'),'15');

    stub({consume_account_read_request:{ok:false,code:'BROKEN'}});
    const unavailable=await GET(req(valid));
    assert.equal(unavailable.status,503);
});

test('Free cannot open the calendar or reschedule when Publish plans are enabled',async()=>{
    const previous=process.env.PUBLISH_PLANS_ENABLED;process.env.PUBLISH_PLANS_ENABLED='true';
    try{
        const free={ok:true,tier:'free',account_limit:1,analytics_days:0,best_time_enabled:false,subscription:null};
        stub({read_social_publish_entitlement:free});
        assert.equal((await GET(req(valid))).status,402);
        stub({read_social_publish_entitlement:free});
        assert.equal((await reschedule(req('',body),ctx)).status,402);
        stub({read_social_publish_entitlement:free});
        assert.equal((await updatePost(req('',{action:'cancel',expectedUpdatedAt:updatedAt}),ctx)).status,402);
    }finally{if(previous===undefined)delete process.env.PUBLISH_PLANS_ENABLED;else process.env.PUBLISH_PLANS_ENABLED=previous;}
});

test('calendar UTC database cursors round-trip without plus signs or lost microseconds',async()=>{
    for(const at of ['2026-10-31T12:00:00+00:00','2026-10-31T12:00:00.000001+00:00','2026-10-31T12:00:00.123456+00:00','2026-10-31T12:00:00Z']){
        stub({list_social_calendar_v2:{ok:true,brand_id:id,role:'owner',posts:[{id}],next:{at,id}}});
        const first=await (await GET(req(valid))).json();
        assert.deepEqual(first,{brand_id:id,role:'owner',posts:[{id}],next:{at:at.replace('+00:00','Z'),id}});
        const query=new URLSearchParams({after_at:first.next.at,after_id:first.next.id});
        assert.ok(!query.toString().includes('%2B'));
        stub();assert.equal((await GET(req(valid+'&'+query))).status,200);
        assert.equal(calls.at(-1).args.p_after_at,first.next.at);
        assert.equal(calls.at(-1).args.p_after_id,id);
    }
    stub();assert.equal((await GET(req(valid+'&'+new URLSearchParams({after_at:'2026-10-31T13:00:00+01:00',after_id:id})))).status,200);
    assert.equal(calls.at(-1).args.p_after_at,'2026-10-31T13:00:00+01:00');
});

test('late authorization, authority contention, deadline, and upstream 57014/PT503 map consistently across all four operations without leaks or replay',async()=>{
    const ops=[
        ['list_social_calendar_v2',()=>GET(req(valid))],
        ['reschedule_social_post_v2',()=>reschedule(req('',body),ctx)],
        ['cancel_social_post_v2',()=>updatePost(req('',{action:'cancel',expectedUpdatedAt:updatedAt}),ctx)],
        ['restore_social_post_v2',()=>updatePost(req('',{action:'restore',expectedUpdatedAt:updatedAt,scheduledAt:restoreAt}),ctx)],
    ];
    const shared=[
        ['USER_NOT_FOUND',401,'not_authenticated'],
        ['BRAND_NOT_FOUND',404,'brand_not_found'],
        ['FORBIDDEN',403,'brand_role_forbidden'],
        ['PLAN_REQUIRED',402,'publish_plan_required'],
        ['AUTHORITY_BUSY',503,'calendar_busy'],
        ['DEADLINE_REQUIRED',503,'calendar_busy'],
        ['UNEXPECTED_CODE',502,'internal'],
    ];
    for(const [code,status,expectedError] of shared){
        for(const [rpcName,invoke] of ops){
            stub({[rpcName]:{ok:false,code,secret:'private'}});
            const res=await invoke();
            assert.equal(res.status,status,`${rpcName} ${code} status`);
            assert.equal(res.headers.get('cache-control'),'no-store',`${rpcName} ${code} no-store`);
            if(status===503)assert.equal(res.headers.get('retry-after'),'1',`${rpcName} ${code} retry-after`);
            const text=await res.text();
            assert.ok(!text.includes('private')&&!text.includes('DEADLINE_REQUIRED')&&!text.includes('AUTHORITY_BUSY'),`${rpcName} ${code} sanitized`);
            assert.equal(JSON.parse(text).error,expectedError,`${rpcName} ${code} body.error`);
            assert.equal(calls.filter(c=>c.name===rpcName).length,1,`${rpcName} ${code} single attempt`);
        }
    }

    // Upstream PostgREST HTTP errors: SQLSTATE 57014 and pre-request PT503/DEADLINE_REQUIRED -> sanitized no-store 503;
    // transport timeout (AbortError -> status 0), other SQLSTATEs (42501, 55P03), unrelated PT503, and unknown errors -> 502.
    const abortErr=Object.assign(new Error('aborted'),{name:'AbortError'});
    const upstreamCases=[
        ['pg-57014',()=>Response.json({code:'57014',message:'canceling statement due to statement timeout',details:'private'},{status:500}),503,'calendar_busy'],
        ['pre-request-PT503',()=>Response.json({code:'PT503',message:'DEADLINE_REQUIRED',details:'private'},{status:503}),503,'calendar_busy'],
        ['transport-abort',()=>abortErr,502,'internal'],
        ['transport-network',()=>new Error('socket closed private'),502,'internal'],
        ['pg-55P03',()=>Response.json({code:'55P03',message:'lock not available private'},{status:500}),502,'internal'],
        ['pg-42501',()=>Response.json({code:'42501',message:'permission denied private'},{status:403}),502,'internal'],
        ['other-PT503',()=>Response.json({code:'PT503',message:'INCUMBENT_DENIED private'},{status:503}),502,'internal'],
        ['plain-text-57014',()=>new Response('57014 private',{status:500,headers:{'content-type':'text/plain'}}),502,'internal'],
    ];
    for(const [label,makeOutcome,status,expectedError] of upstreamCases){
        for(const [rpcName,invoke] of ops){
            stub({[rpcName]:makeOutcome()});
            const res=await invoke();
            assert.equal(res.status,status,`${rpcName} ${label} status`);
            assert.equal(res.headers.get('cache-control'),'no-store',`${rpcName} ${label} no-store`);
            if(status===503)assert.equal(res.headers.get('retry-after'),'1',`${rpcName} ${label} retry-after`);
            const text=await res.text();
            assert.ok(!text.includes('private')&&!text.includes('57014')&&!text.includes('PT503')&&!text.includes('DEADLINE_REQUIRED')&&!text.includes('statement timeout'),`${rpcName} ${label} sanitized`);
            assert.equal(JSON.parse(text).error,expectedError,`${rpcName} ${label} body.error`);
            assert.equal(calls.filter(c=>c.name===rpcName).length,1,`${rpcName} ${label} single attempt`);
            // Never fall back to v1 unguarded RPCs.
            assert.ok(!calls.some(c=>['list_social_calendar','reschedule_social_post','cancel_social_post','restore_social_post'].includes(c.name)),`${rpcName} ${label} no v1 fallback`);
        }
    }
});

test('reschedule handles stale/started posts, owner refusals and rate limits without leaking database data',async()=>{
    stub();assert.equal((await reschedule(req('',body,''),ctx)).status,401);
    assert.equal((await reschedule(req('',{...body,expectedAt:'invalid'}),ctx)).status,400);assert.equal(calls.length,0);
    assert.equal((await reschedule(req('',{...body,scheduledAt:new Date(Date.now()-60_000).toISOString()}),ctx)).status,400);assert.equal(calls.length,0);
    for(const [code,status] of [['POST_BUSY',409],['POST_STARTED',409],['SCHEDULE_CHANGED',409],['POST_NOT_FOUND',404],['USER_NOT_FOUND',401],['INVALID_SCHEDULE',400]]){
        stub({reschedule_social_post_v2:{ok:false,code,secret:'private'}});const res=await reschedule(req('',body),ctx);assert.equal(res.status,status);assert.ok(!(await res.text()).includes('private'));
    }
    stub({consume_social_post_write_request:{ok:false,code:'RATE_LIMITED'}});assert.equal((await reschedule(req('',body),ctx)).status,429);assert.equal(calls.at(-1).name,'consume_social_post_write_request');
    stub({reschedule_social_post_v2:new Error('private')});assert.deepEqual(await (await reschedule(req('',body),ctx)).json(),{error:'internal'});
});

test('cancel and restore validate versions, preserve ownership checks and return uncached results',async()=>{
    for(const invalid of [{action:'remove',expectedUpdatedAt:updatedAt},{action:'cancel',expectedUpdatedAt:'yesterday'},{action:'restore',expectedUpdatedAt:updatedAt,scheduledAt:'invalid'}]){
        stub();assert.equal((await updatePost(req('',invalid),ctx)).status,400);assert.equal(calls.length,0);
    }
    stub();let response=await updatePost(req('',{action:'cancel',expectedUpdatedAt:updatedAt}),ctx);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
    assert.deepEqual(calls.at(-1),{name:'cancel_social_post_v2',args:{p_auth_id:auth,p_brand_id:id,p_expected_owner_auth_id:auth,p_post_id:id,p_expected_updated_at:updatedAt}});
    stub();response=await updatePost(req('',{action:'restore',expectedUpdatedAt:updatedAt,scheduledAt:restoreAt}),ctx);assert.equal(response.status,200);
    assert.deepEqual(calls.at(-1),{name:'restore_social_post_v2',args:{p_auth_id:auth,p_brand_id:id,p_expected_owner_auth_id:auth,p_post_id:id,p_expected_updated_at:updatedAt,p_scheduled_at:restoreAt}});
    assert.ok(!calls.some(call=>call.name==='social_brand_contains_post'));
});

test('cancel and restore map safe conflicts without leaking database details',async()=>{
    for(const [code,status] of [['POST_STARTED',409],['POST_CHANGED',409],['POST_BUSY',409],['RESTORE_UNAVAILABLE',409],['POST_NOT_FOUND',404],['FORBIDDEN',403],['USER_NOT_FOUND',401],['INVALID_POST_VERSION',400],['INVALID_SCHEDULE',400]]){
        stub({cancel_social_post_v2:{ok:false,code,secret:'private'}});const response=await updatePost(req('',{action:'cancel',expectedUpdatedAt:updatedAt}),ctx);assert.equal(response.status,status);assert.ok(!(await response.text()).includes('private'));
    }
    stub({cancel_social_post_v2:new Error('private')});assert.deepEqual(await (await updatePost(req('',{action:'cancel',expectedUpdatedAt:updatedAt}),ctx)).json(),{error:'internal'});
});

test('closed calendar function only projects owner history and never returns write authority',async()=>{
    const denied=()=>Response.json({code:'42501',message:'permission denied for function list_social_calendar_v2'},{status:403});
    const post={id,scheduled_at:updatedAt,status:'scheduled',targets:[{network:'tiktok'}],can_cancel:true,updated_at:updatedAt};
    stub({list_social_calendar_v2:denied(),list_social_posts:{ok:true,posts:[post,{...post,id:otherBrand,scheduled_at:'2026-11-01T00:00:00Z'}]}});
    const response=await GET(req(valid+'&network=tiktok'));
    assert.equal(response.status,200);
    const data=await response.json();
    assert.equal(data.readOnly,true);
    assert.deepEqual(data.posts.map(row=>[row.id,row.can_cancel,row.updated_at]),[[id,false,undefined]]);
    assert.equal(calls.at(-1).args.p_brand_id,id);
    assert.equal(calls.at(-1).args.p_auth_id,auth);
    const previous=process.env.PUBLISH_TEAMS_ENABLED;
    try {
        process.env.PUBLISH_TEAMS_ENABLED='true';
        stub({list_social_calendar_v2:denied()});
        await GET(req(valid,undefined,auth,{'x-publish-brand-id':id}));
        assert.ok(calls.some(call=>call.name==='get_social_brand_access'));
    } finally {
        if(previous===undefined) delete process.env.PUBLISH_TEAMS_ENABLED;
        else process.env.PUBLISH_TEAMS_ENABLED=previous;
    }
    assert.equal(calls.some(call=>call.name==='list_social_posts'),false);
    stub({list_social_calendar_v2:Response.json({code:'42501',message:'permission denied for table posts'},{status:403})});
    assert.notEqual((await GET(req(valid))).status,200);
    assert.equal(calls.some(call=>call.name==='list_social_posts'),false);
});
