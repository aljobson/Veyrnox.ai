import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createElement } from 'react';
import messages from '../lib/i18n/messages/app/en/account.mjs';
import { fixture } from './helpers/publicSiteRender.mjs';

register('data:text/javascript,' + encodeURIComponent("export async function resolve(s,c,next){return next(s==='next/server'?'next/server.js':s,c)}"));
const route = await import('../app/api/v1/affiliate/route.js');
const auth = crypto.randomUUID();
const code = 'SKY72DJ83R';
const date = '2026-12-05T12:00:00Z';
const sale = { kind: 'pack', channel: 'web', paid_at: date, available_at: '2026-12-19T12:00:00Z',
  gross_cents: 3000, net_cents: 2000, rate_bps: 1250, commission_cents: 250, state: 'partial' };
const payment = { amount_cents: 120, recorded_at: date };
const report = { enrolled: true, code, as_of: date, joined_at: date, referrals: 2, orders: 1, store_orders: 0,
  rate_bps: 2000, balance_cents: 130, paid_cents: 120, pending_cents: 0, net_cents: 2000, has_more: false,
  months: [{ month: '2026-12-01', net_cents: 2000, commission_cents: 250 }], rows: [sale] };

test('creator reads use verified identity, never accept an account selector, and return only public fields', async t => {
  const env = { REFERRALS_ENABLED:'true', ACCOUNT_READ_RATE_LIMIT_ENABLED:'true', SUPABASE_URL:'https://db.test', SUPABASE_SERVICE_ROLE_KEY:'test' };
  const before = { ...process.env };
  Object.assign(process.env,env);
  t.after(() => { for (const key of Object.keys(env)) {
    if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key];
  } });
  assert.equal(route.POST, undefined);
  const calls = [];
  let limited = false;
  let result = { ...report, actor_id:auth, email:'redact', rows:[{ ...sale, buyer:'redact' }] };
  t.mock.method(globalThis,'fetch',async (url,init) => {
    calls.push([String(url).split('/').at(-1), JSON.parse(init.body)]);
    if (String(url).endsWith('/consume_account_read_request')) {
      return Response.json(limited ? { ok:false, code:'RATE_LIMITED', retry_after_seconds:23 } : { ok:true });
    }
    return Response.json(result);
  });
  const get = (search = '', id = auth) => route.GET(new Request('https://app.test/api/v1/affiliate' + search, {
    headers: { 'x-veyrnox-auth-id': id, 'x-creator': crypto.randomUUID() },
  }));
  assert.equal((await get('', '')).status,401);
  assert.equal((await get('', 'malformed')).status,401);
  for (const query of ['?creator='+auth,'?user_id='+auth,'?view=all','?view=sales&view=payments','?page=-1','?page=100000','?view=membership&page=1']) {
    assert.equal((await get(query)).status,400);
  }
  process.env.REFERRALS_ENABLED='false';
  assert.deepEqual(await (await get()).json(),{ enrolled:false });
  assert.equal(calls.length,0);
  process.env.REFERRALS_ENABLED='true';
  limited=true;
  const blocked = await get();
  assert.equal(blocked.status,429);
  assert.equal(blocked.headers.get('retry-after'),'23');
  assert.equal(calls.length,1);
  limited=false;
  assert.deepEqual(await (await get('?view=membership')).json(),{enrolled:true});
  const response = await get();
  assert.match(response.headers.get('cache-control'),/no-store/);
  assert.deepEqual(await response.json(),report);
  assert.deepEqual(calls.at(-1),['creator_affiliate_dashboard',{p_auth_id:auth,p_view:'sales',p_page:0}]);
  result={ ...report,rows:[{...payment,reference:'redact',actor_id:auth}] };
  assert.deepEqual(await (await get('?view=payments&page=1')).json(),{...report,rows:[payment]});
  assert.deepEqual(calls.at(-1)[1],{p_auth_id:auth,p_view:'payments',p_page:1});
  result={...report,enrolled:false};
  assert.deepEqual(await (await get()).json(),{enrolled:false});
  result={};
  assert.equal((await get()).status,503);
});

const root = 'app/veyrnox/app/account/affiliate/';
const render = (view, data) => {
  const f=fixture('en','/app/account/affiliate',{messages,signedIn:true});
  const { AffiliateReport }=f.load(root+'AffiliateReport.js');
  return f.render(createElement(AffiliateReport,{report:data,view,page:0}));
};
test('the account entry is private to enrolled creators', () => {
  for (const enrolled of [false,true]) {
    const file=root+'AffiliateEntry.js';
    const f=fixture('en','/app/account',{messages,signedIn:true,states:{[file]:[enrolled]},moduleMocks:{'../../../_lib/gateway':{}}});
    assert.equal(f.render(createElement(f.load(file).AffiliateEntry)).includes('href="/app/account/affiliate"'),enrolled);
  }
});
test('the report distinguishes historic rates, holds, reversals, and recorded payments', () => {
  const sales=render('sales',report);
  for (const label of ['https://veyrnox.ai/?ref='+code,'Copy affiliate link','12.5%','20%','$2.50','Clears Dec 19','Partial refund']) {
    assert.ok(sales.includes(label),label);
  }
  const history=render('payments',{ ...report, rows:[payment], rate_bps:0, balance_cents:-120 });
  assert.match(history,/Paused/);
  assert.match(history,/Reversals left/);
  assert.match(history,/Payment recorded/);
  assert.match(history,/\$1\.20/);
  assert.doesNotMatch(history,/Credit pack/);
  assert.match(render('sales',{...report,rows:[]}),/No sales yet/);
  assert.match(render('payments',{...report,rows:[]}),/No payments recorded/);
});
