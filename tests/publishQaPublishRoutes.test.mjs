import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }`));
Object.assign(process.env, {
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-only', ACCOUNT_READ_RATE_LIMIT_ENABLED: 'true',
  PUBLISH_RUNTIME_FLAGS: '{"teams":"true","approvals":"true"}', SOCIAL_APPROVAL_SIGNING_SECRET: 'a'.repeat(40), SOCIAL_TEAM_INVITE_SIGNING_SECRET: 'b'.repeat(40),
});
const posts = await import('../app/api/v1/social/posts/route.js');
const drafts = await import('../app/api/v1/social/drafts/route.js');
const brands = await import('../app/api/v1/social/brands/route.js');
const { schedulableInstant } = await import('../lib/social/scheduleLimit.js');
const auth = '11111111-1111-4111-8111-111111111111';
const brandId = '22222222-2222-4222-8222-222222222222';
const id = '33333333-3333-4333-8333-333333333333';
let calls;
function stub(results = {}) {
  calls = [];
  globalThis.fetch = async (url, init) => {
    const name = new URL(url).pathname.split('/').pop();
    calls.push(name);
    const value = results[name] ?? ({
      consume_account_read_request: { ok: true }, consume_social_post_write_request: { ok: true },
      get_or_create_default_social_brand: { ok: true, brand_id: brandId },
      list_social_accounts: { ok: true, accounts: [{ id, network: 'instagram', status: 'active' }] },
      create_social_post: { ok: true, post_id: id, target_count: 1 },
      read_social_publish_entitlement: { ok: true, tier: 'publish', account_limit: 5, analytics_days: 366, best_time_enabled: true, subscription: { id: 'paid' } },
    })[name];
    const result = typeof value === 'function' ? value() : value;
    return result instanceof Error ? Response.json({ message: 'down' }, { status: 500 }) : Response.json(result);
  };
}
const request = (path, body) => new Request(`https://veyrnox.test/api/v1/social/${path}`, {
  method: body ? 'POST' : 'GET', headers: { 'x-veyrnox-auth-id': auth, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
});
const ahead = (days) => new Date(Date.now() + days * 86400000).toISOString();

test('impossible and far-future times are refused before the database', async () => {
  const body = { globalText: 'hello', idempotencyKey: 'a'.repeat(16), accountIds: [id], media: [{ mediaType: 'image', jobId: id }] };
  for (const scheduledAt of ['2027-02-31T10:00:00Z', '9999-01-01T00:00:00Z', '+275000-01-01T00:00:00.000Z', ahead(367), 'tomorrow', null]) {
    stub();
    const res = await posts.POST(request('posts', { ...body, scheduledAt }));
    assert.equal(res.status, 400, String(scheduledAt));
    assert.deepEqual(await res.json(), { error: 'invalid_schedule' });
    assert.deepEqual(calls, []);
  }
  for (const when of [{ scheduledAt: ahead(364) }, { publishNow: true }]) {
    stub();
    assert.equal((await posts.POST(request('posts', { ...body, ...when }))).status, 201);
  }
  assert.equal(schedulableInstant('2026-12-27T08:11:23.123456+00:00', Date.parse('2026-12-26T00:00:00Z')), true, 'a queue slot as Postgres writes it');
});

test('approving a batch that waits for reviewers is a 409, and the flag reaches the page', async () => {
  stub({ approve_social_post_batch: { ok: false, code: 'AWAITING_REVIEW' } });
  const res = await drafts.POST(request('drafts', { action: 'approve', batchId: id }));
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { error: 'awaiting_review' });
  stub({ list_social_post_drafts: { ok: true, drafts: [{ id, awaiting_review: true }] } });
  assert.equal((await (await drafts.GET(request('drafts'))).json()).drafts[0].awaiting_review, true);
});

const shared = { id, label: 'Shared', role: 'viewer', owner_email: 'owner@example.com' };
const own = { id: brandId, label: 'My Brand', role: 'owner' };
test('someone invited before opening Publish gets their own brand once', async () => {
  let made = false;
  stub({
    list_social_brand_access: () => ({ ok: true, brands: made ? [own, shared] : [shared] }),
    get_or_create_default_social_brand: () => { made = true; return { ok: true, brand_id: brandId }; },
  });
  assert.deepEqual((await (await brands.GET(request('brands'))).json()).brands, [own, shared]);
  calls = [];
  assert.deepEqual((await (await brands.GET(request('brands'))).json()).brands, [own, shared]);
  assert.equal(calls.includes('get_or_create_default_social_brand'), false);
});

test('shared brands still load when the default brand cannot be made', async () => {
  stub({ list_social_brand_access: { ok: true, brands: [shared] }, get_or_create_default_social_brand: new Error('down') });
  const res = await brands.GET(request('brands'));
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).brands, [shared]);
});

test('moving or restoring a post is held to the same year as scheduling one', async () => {
  process.env.PUBLISH_CALENDAR_ENABLED = 'true';
  const schedule = await import('../app/api/v1/social/posts/[id]/schedule/route.js');
  const post = await import('../app/api/v1/social/posts/[id]/route.js');
  const now = new Date().toISOString();
  const send = (route, body) => route.PATCH(new Request(`https://veyrnox.test/api/v1/social/posts/${id}`, {
    method: 'PATCH', headers: { 'x-veyrnox-auth-id': auth, 'content-type': 'application/json' }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  try {
    for (const scheduledAt of ['9999-01-01T00:00:00Z', ahead(367)]) {
      for (const [route, body] of [[schedule, { expectedAt: now, scheduledAt }], [post, { action: 'restore', expectedUpdatedAt: now, scheduledAt }]]) {
        stub();
        const res = await send(route, body);
        assert.equal(res.status, 400);
        assert.deepEqual(await res.json(), { error: 'invalid_schedule' });
        assert.deepEqual(calls, []);
      }
    }
    stub();
    assert.notDeepEqual((await (await send(schedule, { expectedAt: now, scheduledAt: ahead(364) })).json()).error, 'invalid_schedule');
    assert.ok(calls.length > 0, 'a time inside the year goes on to the database');
  } finally { delete process.env.PUBLISH_CALENDAR_ENABLED; }
});
