import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent("export async function resolve(s,c,next){return next(s==='next/server'?'next/server.js':s,c)}"));
const { GET: overview } = await import('../app/api/v1/admin/overview/route.js');
const { GET: customers } = await import('../app/api/v1/admin/customers/route.js');

const ENV = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test', ADMIN_REQUIRE_AAL2: 'true', ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: '' };
const SIGNED_IN = { 'x-veyrnox-auth-id': '11111111-1111-4111-8111-111111111111', 'x-veyrnox-auth-aal': 'aal2', 'x-veyrnox-auth-mfa-at': String(Math.floor(Date.now() / 1000)) };
const ID = '22222222-2222-4222-8222-222222222222', AT = '2026-12-01T10:00:00.123456+00:00';
const get = (handler, name, query = '', headers = SIGNED_IN) => handler(new Request(`https://test/api/v1/admin/${name}${query}`, { headers }));

function backend(t, permissions, status = 200) {
  const before = Object.fromEntries(Object.keys(ENV).map((k) => [k, process.env[k]]));
  Object.assign(process.env, ENV);
  t.after(() => { for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });
  const calls = [];
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const name = String(url).split('/').at(-1);
    calls.push([name, JSON.parse(init.body)]);
    return name === 'admin_permissions' ? Response.json({ ok: true, permissions }) : Response.json(status === 200 ? { ok: true } : { code: 'PGRST202' }, { status });
  });
  return calls;
}

test('overview needs a second factor, accepts only its three windows and the payments permission', async (t) => {
  const calls = backend(t, ['payments']);
  assert.equal((await get(overview, 'overview', '', {})).status, 401);
  assert.equal((await get(overview, 'overview', '', { ...SIGNED_IN, 'x-veyrnox-auth-aal': 'aal1' })).status, 403);
  for (const query of ['?days=1', '?days=365', '?days=x', '?days=7&days=30', '?limit=5']) assert.equal((await get(overview, 'overview', query)).status, 400, query);
  assert.equal(calls.length, 0, 'nothing is read for a refused request');
  const res = await get(overview, 'overview', '?days=90');
  assert.deepEqual([res.status, res.headers.get('cache-control')], [200, 'no-store']);
  assert.deepEqual(calls.at(-1), ['admin_platform_overview', { p_auth_id: SIGNED_IN['x-veyrnox-auth-id'], p_days: 90 }]);
});

test('customers accepts a known filter and a whole cursor, nothing else', async (t) => {
  const calls = backend(t, ['users.list']);
  const at = encodeURIComponent(AT);
  for (const query of ['?filter=everyone', '?filter=all&filter=paid', '?limit=500', `?before_id=${ID}`, `?before_at=${at}`, `?before_at=yesterday&before_id=${ID}`, `?before_at=${at}&before_id=x`]) {
    assert.equal((await get(customers, 'customers', query)).status, 400, query);
  }
  assert.equal(calls.length, 0);
  assert.equal((await get(customers, 'customers')).status, 200);
  assert.deepEqual(calls.at(-1)[1], { p_auth_id: SIGNED_IN['x-veyrnox-auth-id'], p_filter: 'all', p_before: null, p_limit: 25 });
  assert.equal((await get(customers, 'customers', `?filter=paid&before_at=${at}&before_id=${ID}`)).status, 200);
  assert.deepEqual(calls.at(-1)[1].p_before, { created_at: AT, id: ID }, 'the cursor keeps its microseconds');
});

test('a role without the permission is refused before the figures are read', async (t) => {
  const calls = backend(t, ['reports']);
  for (const [handler, name] of [[overview, 'overview'], [customers, 'customers']]) {
    const res = await get(handler, name);
    assert.deepEqual([res.status, await res.json()], [403, { error: 'permission_denied' }], name);
  }
  assert.deepEqual([...new Set(calls.map(([name]) => name))], ['admin_permissions']);
});

test('before the migration lands the overview answers 503, which the page explains', async (t) => {
  backend(t, ['payments'], 404);
  assert.equal((await get(overview, 'overview')).status, 503);
});
