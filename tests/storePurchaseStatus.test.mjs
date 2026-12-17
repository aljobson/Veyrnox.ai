import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { register } from 'node:module';

// The route imports 'next/server'; plain Node needs the extension (same hook as the other route tests).
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }`));
const { GET } = await import('../app/api/v1/store-purchases/status/route.js');
const { storeOrderIds, parseTransactionId } = await import('../lib/storePurchaseStatus.js');

// The database is mocked at fetch: a tiny PostgREST stand-in that applies eq/in filters to in-memory rows.
const OWNER_AUTH = '11111111-1111-4111-8111-111111111111';
const OWNER_ID = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTHER_AUTH = '22222222-2222-4222-8222-222222222222';
const OTHER_ID = 'aaaaaaaa-0000-4000-8000-000000000002';
const TXN = '1000000123456789';
const TXN_ANDROID = 'GPA.1234-5678-9012-34567';
const ORDER_IOS = 'st_de3c548d75c186452a2182cb0f06ac47073f51e6a09e40ce'; // sha256('ios:' + TXN), first 48 hex
const ORDER_ANDROID = 'st_c2a3d34782b5737d38f4d1ca69513c77d495fbf9e5f6c8a1'; // sha256('android:' + TXN), first 48 hex

const realFetch = globalThis.fetch;
const env = { ...process.env };
let rows;
let calls;
let rpcResult;

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function applyFilters(table, search) {
    let out = table;
    for (const [key, value] of search.entries()) {
        if (key === 'select' || key === 'limit') continue;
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
        if (url.pathname === '/rest/v1/users') return json(applyFilters(rows.users, url.searchParams));
        if (url.pathname === '/rest/v1/top_ups') return json(applyFilters(rows.top_ups, url.searchParams));
        return json({ message: 'unexpected table' }, 500);
    };
}

const get = (query, headers = {}) => {
    const qs = query === undefined ? '' : `?${query}`;
    return GET(new Request(`https://x.test/api/v1/store-purchases/status${qs}`, { headers }));
};
const owner = { 'x-veyrnox-auth-id': OWNER_AUTH };
const q = (id) => `transactionId=${encodeURIComponent(id)}`;
const dbCalls = () => calls.filter((c) => c.path.startsWith('/rest/v1/') && !c.path.startsWith('/rest/v1/rpc/'));

beforeEach(() => {
    calls = [];
    rpcResult = { ok: true };
    rows = {
        users: [{ id: OWNER_ID, auth_id: OWNER_AUTH }, { id: OTHER_ID, auth_id: OTHER_AUTH }],
        top_ups: [],
    };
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

// ── the order id mirrors store_order_id() in 0344 ────────────────────────────────────────────

test('the order ids are the 0344 hash: st_ + 48 hex of sha256(channel:transaction), one per channel', () => {
    const ids = storeOrderIds(TXN);
    assert.equal(ids.ios, ORDER_IOS);
    assert.equal(ids.android, ORDER_ANDROID);
    assert.match(ids.ios, /^st_[0-9a-f]{48}$/);
});

// ── input validation ─────────────────────────────────────────────────────────────────────────

test('parseTransactionId accepts one store transaction id and rejects everything else', () => {
    assert.equal(parseTransactionId(new URLSearchParams(q(TXN))), TXN);
    assert.equal(parseTransactionId(new URLSearchParams(q(TXN_ANDROID))), TXN_ANDROID);
    for (const bad of ['', ' ', 'a'.repeat(201), 'bad id!', 'x;drop', '<script>', '../../etc']) {
        assert.equal(parseTransactionId(new URLSearchParams(q(bad))), null, JSON.stringify(bad));
    }
    assert.equal(parseTransactionId(new URLSearchParams('')), null);
    assert.equal(parseTransactionId(new URLSearchParams(`${q(TXN)}&transactionId=${TXN}`)), null, 'two ids');
    assert.equal(parseTransactionId(new URLSearchParams(`other=${TXN}`)), null);
});

test('the route is off, needs a signed-in caller, and answers 400 for bad input before any lookup', async () => {
    process.env.STORE_BILLING_ENABLED = 'false';
    assert.equal((await get(q(TXN), owner)).status, 404);
    process.env.STORE_BILLING_ENABLED = 'true';
    assert.equal((await get(q(TXN))).status, 401);
    assert.equal((await get(q(TXN), { 'x-veyrnox-auth-id': 'not-a-uuid' })).status, 401);
    assert.equal(dbCalls().length, 0, 'auth failures never reach the database');

    for (const query of [undefined, '', 'transactionId=', `transactionId=${'a'.repeat(201)}`, 'transactionId=bad%20id', `${q(TXN)}&transactionId=${TXN}`]) {
        const res = await get(query, owner);
        assert.equal(res.status, 400, String(query));
        assert.deepEqual(await res.json(), { error: 'transaction_id_invalid' });
    }
    assert.equal(dbCalls().length, 0, 'bad input never reaches the database');
});

// ── the status answers ───────────────────────────────────────────────────────────────────────

test('a credited purchase answers credited and nothing else', async () => {
    rows.top_ups = [{ id: 't1', user_id: OWNER_ID, order_id: ORDER_IOS, status: 'credited', credits: 100, price_usd_cents: 1499 }];
    const res = await get(q(TXN), owner);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { status: 'credited' });
});

test('a row that is not yet credited answers pending', async () => {
    rows.top_ups = [{ id: 't1', user_id: OWNER_ID, order_id: ORDER_IOS, status: 'pending' }];
    assert.deepEqual(await (await get(q(TXN), owner)).json(), { status: 'pending' });
});

test('an Android transaction is found under its own channel hash', async () => {
    rows.top_ups = [{ id: 't2', user_id: OWNER_ID, order_id: ORDER_ANDROID, status: 'credited' }];
    assert.deepEqual(await (await get(q(TXN), owner)).json(), { status: 'credited' });
});

test('an unknown transaction answers unknown', async () => {
    const res = await get(q('9999999999999999'), owner);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'unknown' });
});

test('owner-bound: another user\'s transaction answers exactly like an unknown one', async () => {
    rows.top_ups = [{ id: 't1', user_id: OTHER_ID, order_id: ORDER_IOS, status: 'credited' }];
    const theirs = await get(q(TXN), owner);
    const unknown = await get(q('9999999999999999'), owner);
    assert.equal(theirs.status, unknown.status);
    assert.equal(await theirs.text(), await unknown.text());
    assert.deepEqual(await (await get(q(TXN), owner)).json(), { status: 'unknown' });
    // The owner of the row still sees it.
    assert.deepEqual(await (await get(q(TXN), { 'x-veyrnox-auth-id': OTHER_AUTH })).json(), { status: 'credited' });
});

test('the lookup is always filtered on the caller\'s own user id', async () => {
    await get(q(TXN), owner);
    const topUps = dbCalls().find((c) => c.path === '/rest/v1/top_ups');
    assert.ok(topUps, 'top_ups was read');
    assert.ok(topUps.search.includes(`user_id=eq.${OWNER_ID}`), topUps.search);
});

test('a caller with no users row answers unknown, not an error', async () => {
    const res = await get(q(TXN), { 'x-veyrnox-auth-id': '33333333-3333-4333-8333-333333333333' });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'unknown' });
});

// ── failure and rate limit ───────────────────────────────────────────────────────────────────

test('a database failure answers 503 with no internals', async () => {
    globalThis.fetch = async () => new Response('secret db detail', { status: 500 });
    const res = await get(q(TXN), owner);
    assert.equal(res.status, 503);
    const text = await res.text();
    assert.ok(!text.includes('secret') && !text.includes('db.test'), text);
    assert.deepEqual(JSON.parse(text), { error: 'temporarily_unavailable' });
});

test('the account read limit applies before the lookup, and a limited caller gets 429', async () => {
    process.env.ACCOUNT_READ_RATE_LIMIT_ENABLED = 'true';
    rpcResult = { ok: false, code: 'RATE_LIMITED', retry_after_seconds: 12 };
    const res = await get(q(TXN), owner);
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('retry-after'), '12');
    assert.deepEqual(await res.json(), { error: 'rate_limited', retry_after_seconds: 12 });
    assert.equal(dbCalls().length, 0, 'a limited caller triggers no lookup');
});

test('a read limit that cannot be checked fails closed with 503', async () => {
    process.env.ACCOUNT_READ_RATE_LIMIT_ENABLED = 'true';
    rpcResult = new Error('network down');
    const res = await get(q(TXN), owner);
    assert.equal(res.status, 503);
    assert.equal(dbCalls().length, 0);
});
