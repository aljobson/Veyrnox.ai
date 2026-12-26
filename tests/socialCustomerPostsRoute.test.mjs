import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSocialCustomerApiKey } from '../lib/social/customerApiAuth.js';
const {GET,POST}=await import('../app/api/publish/v1/posts/route.js');
Object.assign(process.env,{SUPABASE_URL:'https://db.test',SUPABASE_SERVICE_ROLE_KEY:'test-only',PUBLISH_CUSTOMER_API_ENABLED:'true',PUBLISH_RELEASED_NETWORKS:'instagram'});
const key=await generateSocialCustomerApiKey(),auth='11111111-1111-4111-8111-111111111111',brand='22222222-2222-4222-8222-222222222222',account='33333333-3333-4333-8333-333333333333',job='44444444-4444-4444-8444-444444444444';
let calls=[];function stub(results={}){calls=[];globalThis.fetch=async(url,init)=>{const name=new URL(url).pathname.split('/').pop();const args=JSON.parse(init.body);calls.push({name,args});const data={authenticate_social_api_key:{ok:true,key_id:'k',request_id:17,brand_id:brand,auth_id:auth},complete_social_api_key_request:{ok:true},list_social_posts:{ok:true,posts:[{id:'post'}]},list_social_accounts:{ok:true,accounts:[{id:account,network:'instagram',status:'active'}]},create_social_post:{ok:true,post_id:'post',idempotent:false,target_count:1},...results};return Response.json(data[name]);};}
const req=(url,options={})=>new Request(url,{...options,headers:{authorization:`Bearer ${key.token}`,'content-type':'application/json',...(options.headers||{})}});

test('customer carousel gate rejects while off and forwards the complete ordered list when on', async () => {
    const prior = process.env.PUBLISH_CAROUSEL_ENABLED;
    try {
        for (const enabled of ['false', 'true']) {
            process.env.PUBLISH_CAROUSEL_ENABLED = enabled; stub();
            const media = [{ mediaType: 'image', jobId: job }, { mediaType: 'image', jobId: account }];
            const res = await POST(req('https://veyrnox.test/api/publish/v1/posts', { method: 'POST', body: JSON.stringify({ publishNow: true, text: 'Carousel', idempotencyKey: 'carousel_123', accountIds: [account], media }) }));
            assert.equal(res.status, enabled === 'true' ? 201 : 400);
            const create = calls.find(c => c.name === 'create_social_post');
            if (enabled === 'true') assert.deepEqual(create.args.p_media, media.map(m => ({ media_type: m.mediaType, job_id: m.jobId })));
            else { assert.equal(create, undefined); assert.equal((await res.json()).error, 'carousel_not_open'); }
        }
    } finally { if (prior === undefined) delete process.env.PUBLISH_CAROUSEL_ENABLED; else process.env.PUBLISH_CAROUSEL_ENABLED = prior; }
});

test('customer posts endpoint validates cursors and returns post data',async()=>{stub();assert.equal((await GET(req('https://veyrnox.test/api/publish/v1/posts?limit=51'))).status,400);stub();const response=await GET(req('https://veyrnox.test/api/publish/v1/posts?limit=10'));assert.equal(response.status,200);assert.deepEqual(await response.json(),{data:[{id:'post'}]});assert.equal(calls[1].args.p_limit,10);});

test('customer posts endpoint creates a post with the authenticated brand',async()=>{stub();const response=await POST(req('https://veyrnox.test/api/publish/v1/posts',{method:'POST',body:JSON.stringify({publishNow:true,scheduledAt:new Date(Date.now()-60_000).toISOString(),text:'Hello',idempotencyKey:'customer_123',accountIds:[account],media:[{mediaType:'image',jobId:job}]})}));assert.equal(response.status,201);assert.deepEqual(await response.json(),{data:{id:'post',status:'scheduled',idempotent:false,target_count:1}});const create=calls.find(c=>c.name==='create_social_post');assert.equal(create.args.p_brand_id,brand);assert.equal(create.args.p_auth_id,auth);assert.equal(create.args.p_global_text,'Hello');});

test('customer post scheduling rejects a past time through the idempotency-aware database contract',async()=>{stub({create_social_post:{ok:false,code:'INVALID_SCHEDULE'}});const response=await POST(req('https://veyrnox.test/api/publish/v1/posts',{method:'POST',body:JSON.stringify({scheduledAt:new Date(Date.now()-10*60_000).toISOString(),text:'Too late',idempotencyKey:'customer_123',accountIds:[account],media:[{mediaType:'image',jobId:job}]})}));assert.equal(response.status,400);assert.deepEqual(await response.json(),{error:'invalid_schedule'});assert.equal(calls.some(c=>c.name==='create_social_post'),true);});

test('customer post scheduling can recover a past exact idempotent replay',async()=>{stub({create_social_post:{ok:true,post_id:'post',idempotent:true,target_count:1}});const response=await POST(req('https://veyrnox.test/api/publish/v1/posts',{method:'POST',body:JSON.stringify({scheduledAt:new Date(Date.now()-60_000).toISOString(),text:'Replay',idempotencyKey:'customer_123',accountIds:[account],media:[{mediaType:'image',jobId:job}]})}));assert.equal(response.status,201);assert.equal((await response.json()).data.idempotent,true);assert.equal(calls.some(c=>c.name==='create_social_post'),true);});

test('customer post writes reject unknown fields before provider work and record the failure',async()=>{stub();const response=await POST(req('https://veyrnox.test/api/publish/v1/posts',{method:'POST',body:JSON.stringify({publishNow:true,text:'Hello',idempotencyKey:'customer_123',accountIds:[account],media:[{mediaType:'image',jobId:job}],admin:true})}));assert.equal(response.status,400);assert.deepEqual(calls.map(c=>c.name),['authenticate_social_api_key','complete_social_api_key_request']);assert.equal(calls[1].args.p_error_code,'invalid_body');});

test('customer post scheduling stops a year ahead',async()=>{for(const [days,status] of [[364,201],[368,400]]){stub();const response=await POST(req('https://veyrnox.test/api/publish/v1/posts',{method:'POST',body:JSON.stringify({scheduledAt:new Date(Date.now()+days*86_400_000).toISOString(),text:'Later',idempotencyKey:'customer_123',accountIds:[account],media:[{mediaType:'image',jobId:job}]})}));assert.equal(response.status,status);}});
