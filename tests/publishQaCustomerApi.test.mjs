import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next){return next(s==='next/server'?'next/server.js':s,c)}`));

const { GET: accountsGet } = await import('../app/api/publish/v1/accounts/route.js');
const { GET: postsGet, POST: postsPost } = await import('../app/api/publish/v1/posts/route.js');
const reports = await import('../app/api/v1/social/reports/route.js');
const autolists = await import('../app/api/v1/social/autolists/route.js');
const keys = await import('../app/api/v1/social/developer/keys/route.js');
const logs = await import('../app/api/v1/social/developer/logs/route.js');
const webhooks = await import('../app/api/v1/social/developer/webhooks/route.js');
const { generateSocialCustomerApiKey } = await import('../lib/social/customerApiAuth.js');
const { safeFeedUrl } = await import('../lib/social/rssFeed.js');
const { csvCell } = await import('../lib/social/analyticsSummary.js');

Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test', PUBLISH_CUSTOMER_API_ENABLED: 'true',
  PUBLISH_REPORTS_ENABLED: 'true', PUBLISH_RSS_AUTOLISTS_ENABLED: 'true', PUBLISH_QUEUES_ENABLED: 'true', PUBLISH_CUSTOMER_WEBHOOKS_ENABLED: 'true', ACCOUNT_READ_RATE_LIMIT_ENABLED: 'true',
  SOCIAL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64') });
const id = (n) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const [manager, owner, brand, account, job] = [1, 2, 3, 4, 5].map(id);
const { token } = await generateSocialCustomerApiKey();

let calls = [];
function stub(overrides = {}) {
  calls = [];
  const defaults = {
    authenticate_social_api_key: { ok: true, auth_id: manager, brand_id: brand, role: 'manager', key_id: 'key', request_id: 1 },
    get_social_brand_access: { ok: true, role: 'manager', brand_id: brand, owner_auth_id: owner },
    list_social_accounts: { ok: true, accounts: [{ id: account, network: 'youtube', status: 'active' }] },
    list_social_posts: { ok: true, posts: [{ id: 'post' }] },
    create_social_post: { ok: true, post_id: 'post' },
    get_or_create_default_social_brand: { ok: true, brand_id: brand },
  };
  globalThis.fetch = async (url, init) => {
    const name = new URL(url).pathname.split('/').pop(), args = JSON.parse(init.body);
    calls.push({ name, args });
    // As in the database: these reads answer only for the person who owns the brand.
    if (/^list_social_(accounts|posts)$/.test(name) && args.p_auth_id !== owner) return Response.json({ ok: false, code: 'BRAND_NOT_FOUND' });
    return Response.json(overrides[name] ?? defaults[name] ?? { ok: true });
  };
}
const api = (path, init = {}) => new Request(`https://veyrnox.test/api/publish/v1/${path}`, { ...init, headers: { authorization: `Bearer ${token}` } });
const app = (path, method = 'GET', body) => new Request(`https://veyrnox.test/api/v1/social/${path}`, { method,
  headers: { 'x-veyrnox-auth-id': owner, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
const outcome = async (response) => [response.status, (await response.json()).error];
const newPost = () => api('posts', { method: 'POST', body: JSON.stringify({ publishNow: true, text: 'Hi', accountIds: [account], media: [{ mediaType: 'video', jobId: job }], idempotencyKey: 'idem-12345678' }) });

test('a key created by a team manager reads and posts to the brand', async () => {
  stub();
  const listed = await accountsGet(api('accounts'));
  assert.equal(listed.status, 200); assert.equal((await listed.json()).data[0].id, account);
  assert.equal((await postsGet(api('posts'))).status, 200);
  assert.equal((await postsPost(newPost())).status, 201);
  assert.equal(calls.find((call) => call.name === 'create_social_post').args.p_auth_id, manager);
});

test('a key whose creator is no longer a manager stops working', async () => {
  for (const access of [{ ok: false, code: 'BRAND_NOT_FOUND' }, { ok: true, role: 'editor', owner_auth_id: owner }]) {
    stub({ get_social_brand_access: access });
    assert.deepEqual(await outcome(await accountsGet(api('accounts'))), [401, 'invalid_api_key']);
    assert.equal(calls.some((call) => call.name === 'list_social_accounts'), false);
  }
});

test('an incomplete date cursor is refused before the database sees it', async () => {
  for (const cursor of ['2026', '2026-12', 'December 1 2026', '2026-02-31T00:00:00Z']) {
    stub();
    assert.deepEqual(await outcome(await postsGet(api(`posts?before_created_at=${encodeURIComponent(cursor)}`))), [400, 'invalid_cursor'], cursor);
    assert.equal(calls.some((call) => call.name === 'list_social_posts'), false);
  }
  stub();
  assert.equal((await postsGet(api(`posts?before_created_at=${encodeURIComponent('2026-12-26T08:20:48.127478+00:00')}&before_id=${job}`))).status, 200);
});

test('every plan refusal carries the same code', async () => {
  const refused = { ok: false, code: 'PLAN_REQUIRED' };
  stub(Object.fromEntries(['list_social_report_templates', 'list_social_publish_autolists', 'list_social_api_keys', 'list_social_api_key_requests',
    'list_social_api_request_logs', 'list_social_webhook_endpoints', 'list_social_webhook_deliveries', 'create_social_post'].map((name) => [name, refused])));
  for (const [name, response] of Object.entries({
    reports: await reports.GET(app('reports')), autolists: await autolists.GET(app('autolists')), keys: await keys.GET(app('developer/keys')),
    logs: await logs.GET(app('developer/logs')), webhooks: await webhooks.GET(app('developer/webhooks')), post: await postsPost(newPost()),
  })) assert.deepEqual(await outcome(response), [402, 'publish_plan_required'], name);
});

test('saving names the field that is wrong', async () => {
  const report = { id: null, name: 'Weekly', accountId: null, rangeDays: 30, comparePrevious: true, includeContent: true, reportTitle: '', accentColor: '#38bdf8',
    deliveryCadence: 'weekly', deliveryHourUtc: 9, deliveryWeekday: 1, deliveryDay: 1, deliveryRecipients: ['a@qa.example', 'b@qa.example'], deliveryReplyTo: '', deliveryMessage: '', deliveryFormat: 'pdf' };
  const flags = { PUBLISH_SCHEDULED_REPORTS_ENABLED: 'true', PUBLISH_REPORT_DELIVERY_ENABLED: 'true' };
  Object.assign(process.env, flags); stub();
  assert.deepEqual(await outcome(await reports.PUT(app('reports', 'PUT', { ...report, deliveryRecipients: ['nope'] }))), [400, 'invalid_recipients']);
  assert.deepEqual(await outcome(await reports.PUT(app('reports', 'PUT', { ...report, deliveryReplyTo: 'nope' }))), [400, 'invalid_reply_to']);
  assert.equal((await reports.PUT(app('reports', 'PUT', report))).status, 200);
  const feed = { id: null, name: 'News', feedUrl: 'http://example.com/feed', queueId: job, captionTemplate: '{{title}}', refreshIntervalMinutes: 60, enabled: true, autoSchedule: false };
  assert.deepEqual(await outcome(await autolists.PUT(app('autolists', 'PUT', feed))), [400, 'invalid_feed_url']);
  assert.equal((await autolists.PUT(app('autolists', 'PUT', { ...feed, feedUrl: 'https://example.com/feed' }))).status, 200);
});

test('a trailing dot does not get a local feed address accepted', () => {
  for (const url of ['https://localhost./f', 'https://db.internal./f', 'https://localhost../f', 'https://localhost/f']) assert.equal(safeFeedUrl(url), null, url);
  assert.ok(safeFeedUrl('https://example.com/feed.xml'));
});

test('exported cells that a spreadsheet would run are neutralised', () => {
  for (const start of ['=', '+', '-', '@', '\t', '\r']) assert.match(csvCell(`${start}1+1`), new RegExp(`^"?'`), JSON.stringify(start));
  assert.equal(csvCell('ui key'), 'ui key'); assert.equal(csvCell(-3), '-3'); assert.equal(csvCell('a "b", c'), '"a ""b"", c"');
});
