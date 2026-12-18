import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }`));
const { GET } = await import('../app/api/v1/store-purchases/pack/route.js');
const { lookupStorePack, parseStoreProductId, parseStoreChannel } = await import('../lib/storePackLookup.js');

const AUTH_ID = '11111111-1111-4111-8111-111111111111';
const realFetch = globalThis.fetch;
const env = { ...process.env };
let packs;
let calls;
let rpcResult;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function applyFilters(table, search) {
    let out = table;
    for (const [key, value] of search.entries()) {
        if (key === 'select' || key === 'limit' || key === 'order') continue;
        if (value.startsWith('eq.')) {
            const want = value.slice(3);
            out = out.filter((r) => String(r[key]) === want);
        } else if (value.startsWith('in.(') && value.endsWith(')')) {
            const set = value.slice(4, -1).split(',');
            out = out.filter((r) => set.includes(String(r[key])));
        } else {
            throw new Error(`unsupported filter ${key}=${value}`);
        }
    }
    return out;
}

function installFakeDatabase() {
    globalThis.fetch = async (input, init = {}) => {
        const url = new URL(String(input));
        const body = init.body ? JSON.parse(init.body) : null;
        calls.push({ path: url.pathname, search: url.search, body });
        if (url.pathname.startsWith('/rest/v1/rpc/')) {
            if (rpcResult instanceof Error) throw rpcResult;
            return json(rpcResult);
        }
        if (url.pathname === '/rest/v1/credit_packs') {
            return json(applyFilters(packs, url.searchParams));
        }
        return json({ message: 'unexpected table' }, 500);
    };
}

const get = (query, headers = {}) => {
    const qs = query === undefined ? '' : `?${query}`;
    return GET(new Request(`https://x.test/api/v1/store-purchases/pack${qs}`, { headers }));
};
const owner = { 'x-veyrnox-auth-id': AUTH_ID };
const dbCalls = () => calls.filter((c) => c.path.startsWith('/rest/v1/') && !c.path.startsWith('/rest/v1/rpc/'));

beforeEach(() => {
    calls = [];
    rpcResult = { ok: true };
    packs = [
        { id: 'ios-156', sales_channel: 'ios', store_product_id: 'ai.veyrnox.credits.156', credits: 1050, price_usd_cents: 999, active: true, variant_id: 'secret-v1' },
        { id: 'ios-392', sales_channel: 'ios', store_product_id: 'ai.veyrnox.credits.392', credits: 2620, price_usd_cents: 2499, active: true },
        { id: 'ios-1177', sales_channel: 'ios', store_product_id: 'ai.veyrnox.credits.1177', credits: 7870, price_usd_cents: 7499, active: true },
        { id: 'android-156', sales_channel: 'android', store_product_id: 'ai.veyrnox.credits.156', credits: 1050, price_usd_cents: 999, active: true },
        { id: 'ios-209', sales_channel: 'ios', store_product_id: 'ai.veyrnox.credits.209', credits: 209, price_usd_cents: 1099, active: false },
        { id: 'web-1050', sales_channel: 'web', store_product_id: 'ai.veyrnox.credits.web', credits: 1050, price_usd_cents: 999, active: true },
    ];
    process.env.STORE_BILLING_ENABLED = 'true';
    process.env.SUPABASE_URL = 'https://db.test';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key';
    delete process.env.ACCOUNT_READ_RATE_LIMIT_ENABLED;
    installFakeDatabase();
});

afterEach(() => {
    globalThis.fetch = realFetch;
    for (const k of Object.keys(process.env)) if (!(k in env)) delete process.env[k];
    Object.assign(process.env, env);
});

test('input parsers validate productId and optional channel strictly', () => {
    assert.equal(parseStoreProductId(new URLSearchParams('productId=ai.veyrnox.credits.156')), 'ai.veyrnox.credits.156');
    for (const bad of ['', ' ', 'a'.repeat(129), 'bad id!', 'x;drop', '<script>']) {
        assert.equal(parseStoreProductId(new URLSearchParams(`productId=${encodeURIComponent(bad)}`)), null);
    }
    assert.equal(parseStoreProductId(new URLSearchParams('productId=a&productId=b')), null);

    assert.deepEqual(parseStoreChannel(new URLSearchParams('')), { ok: true, channel: null });
    assert.deepEqual(parseStoreChannel(new URLSearchParams('channel=ios')), { ok: true, channel: 'ios' });
    assert.deepEqual(parseStoreChannel(new URLSearchParams('channel=android')), { ok: true, channel: 'android' });
    assert.deepEqual(parseStoreChannel(new URLSearchParams('channel=web')), { ok: false, error: 'invalid_channel' });
    assert.deepEqual(parseStoreChannel(new URLSearchParams('channel=ios&channel=android')), { ok: false, error: 'invalid_channel' });
});

test('route stays off until STORE_BILLING_ENABLED=true, requires auth, and validates inputs before DB', async () => {
    process.env.STORE_BILLING_ENABLED = 'false';
    assert.equal((await get('productId=ai.veyrnox.credits.156', owner)).status, 404);
    process.env.STORE_BILLING_ENABLED = 'true';
    assert.equal((await get('productId=ai.veyrnox.credits.156')).status, 401);
    assert.equal((await get('productId=ai.veyrnox.credits.156', { 'x-veyrnox-auth-id': 'bad' })).status, 401);
    assert.equal((await get('', owner)).status, 400);
    assert.equal((await get('productId=ai.veyrnox.credits.156&channel=web', owner)).status, 400);
    assert.equal(dbCalls().length, 0);
});

test('resolves active RevenueCat store product IDs 156/392/1177 without exposing internal columns', async () => {
    for (const [productId, id, credits, price] of [
        ['ai.veyrnox.credits.156', 'ios-156', 1050, 999],
        ['ai.veyrnox.credits.392', 'ios-392', 2620, 2499],
        ['ai.veyrnox.credits.1177', 'ios-1177', 7870, 7499],
    ]) {
        const res = await get(`productId=${productId}`, owner);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get('cache-control'), 'no-store');
        assert.deepEqual(await res.json(), {
            pack: { id, sales_channel: 'ios', store_product_id: productId, credits, price_usd_cents: price },
        });
    }

    const androidRes = await get('productId=ai.veyrnox.credits.156&channel=android', owner);
    assert.equal(androidRes.status, 200);
    assert.deepEqual(await androidRes.json(), {
        pack: { id: 'android-156', sales_channel: 'android', store_product_id: 'ai.veyrnox.credits.156', credits: 1050, price_usd_cents: 999 },
    });
});

test('unknown, retired, and web-only product IDs return 404 PACK_NOT_FOUND', async () => {
    for (const productId of ['ai.veyrnox.unknown', 'ai.veyrnox.credits.209', 'ai.veyrnox.credits.web']) {
        const res = await get(`productId=${productId}`, owner);
        assert.equal(res.status, 404, productId);
        assert.deepEqual(await res.json(), { error: 'PACK_NOT_FOUND' });
    }
});

test('rate limit and database failure fail closed with no internal details', async () => {
    process.env.ACCOUNT_READ_RATE_LIMIT_ENABLED = 'true';
    rpcResult = { ok: false, code: 'RATE_LIMITED', retry_after_seconds: 15 };
    const limited = await get('productId=ai.veyrnox.credits.156', owner);
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('retry-after'), '15');
    assert.equal(dbCalls().length, 0);

    rpcResult = new Error('rate limit down');
    assert.equal((await get('productId=ai.veyrnox.credits.156', owner)).status, 503);

    delete process.env.ACCOUNT_READ_RATE_LIMIT_ENABLED;
    globalThis.fetch = async () => new Response('secret db error', { status: 500 });
    const failed = await get('productId=ai.veyrnox.credits.156', owner);
    assert.equal(failed.status, 503);
    assert.deepEqual(await failed.json(), { error: 'temporarily_unavailable' });
});

test('accountReadLimit NOT_FOUND fails closed with clean 404 JSON instead of 200 or 500 TypeError', async () => {
    process.env.ACCOUNT_READ_RATE_LIMIT_ENABLED = 'true';
    rpcResult = { ok: false, code: 'NOT_FOUND' };
    const res = await get('productId=ai.veyrnox.credits.156', owner);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { error: 'account_unavailable' });
    assert.equal(dbCalls().length, 0);
});

test('omitted channel selects deterministically regardless of DB row order and requests explicit SQL order', async () => {
    const androidRow = { id: 'android-156', sales_channel: 'android', store_product_id: 'ai.veyrnox.credits.156', credits: 1050, price_usd_cents: 999 };
    const iosRow = { id: 'ios-156', sales_channel: 'ios', store_product_id: 'ai.veyrnox.credits.156', credits: 1050, price_usd_cents: 999 };

    let seenFilter = '';
    const first = await lookupStorePack({
        productId: 'ai.veyrnox.credits.156',
        channel: null,
        cfg: {},
        selectRows: async (_table, opts) => { seenFilter = opts.filter; return [androidRow, iosRow]; },
    });
    const second = await lookupStorePack({
        productId: 'ai.veyrnox.credits.156',
        channel: null,
        cfg: {},
        selectRows: async () => [iosRow, androidRow],
    });
    assert.match(seenFilter, /(?:^|&)order=sales_channel\.desc,id\.asc(?:&|$)/);
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.deepEqual(first.pack, second.pack);
    assert.equal(first.pack.id, 'ios-156');
    assert.equal(first.pack.sales_channel, 'ios');
});
