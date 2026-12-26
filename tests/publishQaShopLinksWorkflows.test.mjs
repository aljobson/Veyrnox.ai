import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';
import { CURRENCIES } from '../app/api/v1/social/commerce/currencies.js';
import { t } from './helpers/publishQaHarness.mjs';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next){return next(s==='next/server'?'next/server.js':s,c)}`));
const ads = await import('../app/api/v1/social/ads/route.js');
const shop = await import('../app/api/v1/social/commerce/products/route.js');
const links = await import('../app/api/v1/social/smartlink/route.js');
const workflows = await import('../app/api/v1/social/workflows/route.js');

const auth = '11111111-1111-4111-8111-111111111111', brand = '22222222-2222-4222-8222-222222222222';
Object.assign(process.env, { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-only', PUBLISH_SMARTLINKS_ENABLED: 'true',
  ACCOUNT_READ_RATE_LIMIT_ENABLED: 'true', PUBLISH_RUNTIME_FLAGS: '{"plans":"true","ads":"true","commerce":"true","inbox":"true","inboxWorkflows":"true"}' });
let calls;
async function put(route, path, body) {
  calls = [];
  globalThis.fetch = async (url, init) => { calls.push(new URL(url).pathname.split('/').pop()); JSON.parse(init.body); return Response.json({ ok: true, brand_id: brand, role: 'owner', created: true }); };
  const response = await route.PUT(new Request(`https://veyrnox.test/api/v1/social/${path}`, { method: 'PUT', headers: { 'x-veyrnox-auth-id': auth, 'content-type': 'application/json' }, body: JSON.stringify(body) }));
  return { status: response.status, ...(await response.json()) };
}
const product = (over = {}) => put(shop, 'commerce/products', { title: 'Hat', currency: 'GBP', priceCents: 1000, inventoryQuantity: 1, collections: [], variants: [], ...over });
const campaign = (over = {}) => put(ads, 'ads', { name: 'Launch', network: 'meta', mode: 'standalone', objective: 'traffic', dailyBudgetCents: 1500, currency: 'GBP', audience: {}, ...over });
const page = (over = {}) => put(links, 'smartlink', { slug: 'veyrnox-ai', title: 'Veyrnox', bio: '', avatarUrl: '', theme: 'midnight', published: true, items: [], ...over });
const rule = (over = {}) => put(workflows, 'workflows', { id: null, name: 'Price', accountId: null, kind: null, keyword: 'price', matchMode: 'contains', replyText: 'From $15', enabled: true, ...over });

test('a product is refused with the reason, and the page has words for it', async () => {
  const cases = { currency: { currency: 'ZZZ' }, price: { priceCents: -1 }, compare_price: { compareAtPriceCents: 1.5 }, inventory: { inventoryQuantity: 1.5 },
    product_url: { productUrl: 'http://x.test' }, image_url: { imageUrl: 'x' }, collections: { collections: ['x'.repeat(81)] },
    variant: { variants: [{ title: '', priceCents: 1, inventoryQuantity: 1 }] }, discount: { discount: { type: 'fixed', value: 1001 } } };
  const source = await readFile('app/veyrnox/app/publish/commerce/page.js', 'utf8');
  for (const [name, over] of Object.entries(cases)) {
    const result = await product(over);
    assert.deepEqual([result.status, result.error, calls.length], [400, `invalid_${name}`, 0]);
    const key = source.match(new RegExp(`invalid_${name}:'(\\w+)'`))[1];
    assert.notEqual(t(`app.publish.commerce.error.${key}`), `app.publish.commerce.error.${key}`);
  }
  assert.equal((await product({ discount: { type: 'fixed', value: 1000 } })).status, 201);
  assert.equal((await product({ discount: { type: 'percent', value: 10001 } })).error, 'invalid_discount');
});

test('a campaign is refused with the reason, and the page has words for it', async () => {
  const cases = { currency: { currency: 'ZZZ' }, budget: { dailyBudgetCents: 99 }, audience: { audience: { ageMin: 40, ageMax: 20 } },
    destination_url: { destinationUrl: 'x' }, lead_form_url: { leadFormUrl: 'x' }, dates: { startsAt: '2026-12-02', endsAt: '2026-12-01' } };
  const source = await readFile('app/veyrnox/app/publish/ads/page.js', 'utf8');
  for (const [name, over] of Object.entries(cases)) {
    const result = await campaign(over);
    assert.deepEqual([result.status, result.error, calls.length], [400, `invalid_${name}`, 0]);
    const key = source.match(new RegExp(`invalid_${name}:'(\\w+)'`))[1];
    assert.notEqual(t(`app.publish.ads.error.${key}`), `app.publish.ads.error.${key}`);
  }
  assert.equal((await campaign()).status, 201);
});

test('the currency list holds real codes only', () => {
  const known = new Set(Intl.supportedValuesOf('currency'));
  const names = new Intl.DisplayNames('en', { type: 'currency' });
  assert.equal(new Set(CURRENCIES).size, CURRENCIES.length);
  assert.deepEqual(CURRENCIES.filter((code) => !known.has(code) && names.of(code) === code && !['XCG', 'ZWG'].includes(code)), []);
});

test('a SmartLink address needs a host, and the refusal names the link', async () => {
  const link = (url) => ({ label: 'Home', url, enabled: true });
  for (const url of ['https://', 'https:///x', 'https://?a', 'http://veyrnox.ai', 'https://a b']) {
    const result = await page({ items: [link('https://veyrnox.ai'), link(url)] });
    assert.deepEqual([result.status, result.error, result.link, calls.length], [400, 'invalid_link_url', 2, 0], url);
  }
  assert.equal((await page({ avatarUrl: 'https://' })).error, 'invalid_avatar_url');
  assert.equal((await page({ items: [link('https://veyrnox.ai/a?b=c')] })).status, 200);
});

test('the SmartLink address pattern is one a browser accepts', async () => {
  const source = await readFile('app/veyrnox/app/publish/smartlink/page.js', 'utf8');
  const pattern = new RegExp(`^(?:${source.match(/pattern="([^"]+)"/)[1]})$`, 'v');
  assert.deepEqual(['my-shop', 'My Shop', '-shop', 'ab'].map((slug) => pattern.test(slug)), [true, false, false, false]);
});

test('a comma list is refused for a rule that is on, and an old one can still be turned off', async () => {
  for (const keyword of ['price, cost', 'سعر، تكلفة', '価格、費用', '价格，费用']) {
    assert.deepEqual([(await rule({ keyword })).error, calls.length], ['one_keyword_only', 0]);
  }
  assert.equal((await rule({ keyword: 'price, cost', enabled: false })).status, 201);
  assert.equal((await rule()).status, 201);
});
