import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent("export async function resolve(s,c,next){return next(s==='next/server'?'next/server.js':s,c)}"));
const { GET, POST } = await import('../app/api/v1/admin/affiliates/route.js');
const actor = crypto.randomUUID(), creator = crypto.randomUUID();
const url = 'https://site.test/api/v1/admin/affiliates';
const headers = {
  'x-veyrnox-auth-id':actor,'x-veyrnox-auth-aal':'aal2','x-veyrnox-auth-mfa-at':String(Math.floor(Date.now()/1000)),
  'idempotency-key':'payment-123','content-type':'application/json',
};
const post = (body, h = headers) => POST(new Request(url,{ method:'POST',headers:h,body:JSON.stringify(body) }));
const get = query => GET(new Request(url+query,{headers}));

test('affiliate API validates filters, protects mutations and forwards only trusted identity and MFA', async t => {
  const env = { SUPABASE_URL:'https://db.test',SUPABASE_SERVICE_ROLE_KEY:'test',ADMIN_REQUIRE_AAL2:'true',ACCESS_TEAM_DOMAIN:'',ACCESS_AUD:'' };
  const saved = {...process.env};
  Object.assign(process.env,env);
  t.after(() => { for (const k of Object.keys(env)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k]=saved[k]; } });
  const calls=[];
  const permissions=['affiliates'];
  let reply={ok:true}, dashboardStatus=200;
  t.mock.method(console,'error',()=>{});
  t.mock.method(globalThis,'fetch',async (target,init) => {
    if (String(target).endsWith('/admin_permissions')) return Response.json({ok:true,permissions});
    calls.push({name:String(target).split('/').pop(),args:JSON.parse(init.body)});
    if (String(target).endsWith('/admin_affiliate_dashboard') && dashboardStatus !== 200) {
      return Response.json({code:dashboardStatus === 403 ? '42501' : 'PGRST202'},{status:dashboardStatus});
    }
    return Response.json(reply);
  });
  for (const query of ['?creator=x','?page=1','?history=payments','?days=9&days=4','?creator='+creator+'&page=-1','?creator='+creator+'&history=all']) {
    assert.equal((await get(query)).status,400);
  }
  const payment={ action:'payment',creator,reference:'TR-123',amount_cents:301,reason:'Sent' };
  assert.equal((await post(payment,{})).status,401);
  assert.equal((await post(payment,{...headers,'x-veyrnox-auth-mfa-at':''})).status,403);
  assert.equal((await post(payment)).status,403);
  permissions.push('affiliates.write');
  for (const change of [{amount_cents:0},{amount_cents:1.2},{reference:' '},{actor},{rate_bps:5},{action:'constructor'},{p_mfa_at:'now'}]) {
    assert.equal((await post({...payment,...change})).status,400);
  }
  assert.equal(calls.length,0);
  reply={ok:true,history:'payouts'};
  const history=await get('?creator='+creator+'&history=payments&page=2');
  assert.equal(history.status,200);
  assert.equal((await history.json()).history,'payments');
  reply={ok:true};
  assert.deepEqual(calls[0].args,{p_auth_id:actor,p_creator:creator,p_history:'payouts',p_page:2,p_days:30,p_limit:50});
  assert.equal((await post({action:'enroll',email:'example@test.invalid',rate_bps:1250,reason:'New'})).status,200);
  assert.equal((await post({action:'rate',creator,expected_rate:1250,rate_bps:0,reason:'Pause'})).status,200);
  const response=await post(payment);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const {name,args}=calls.at(-1);
  assert.equal(name,'admin_affiliate_change');
  assert.equal(args.p_action,'payout');
  assert.equal(args.p_auth_id,actor);
  assert.equal(args.p_creator,creator);
  assert.equal(args.p_amount_cents,301);
  assert.equal(args.p_idem_key,headers['idempotency-key']);
  dashboardStatus=404;
  const fallback=await get('?days=90');
  assert.equal(fallback.status,200);
  assert.equal((await fallback.json()).creators,undefined);
  assert.equal(calls.at(-1).name,'admin_referrals_summary');
  assert.equal(calls.at(-1).args.p_days,90);
  assert.equal((await get('?creator='+creator)).status,503);
  dashboardStatus=403;
  assert.equal((await get('')).status,403);
  for (const code of ['duplicate_payout','insufficient_commission','affiliate_changed']) {
    reply={ok:false,code};
    const failure=await post(payment);
    assert.equal(failure.status,409);
    assert.deepEqual(await failure.json(),{error:code === 'duplicate_payout' ? 'duplicate_payment' : code});
  }
});
