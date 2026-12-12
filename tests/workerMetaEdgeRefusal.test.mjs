// W1 (ADR-0400 N1-e2): the Worker notes a Meta inbox POST refused for a malformed signature.
// The call sits only in the refusedSignature branch, takes the request's own ctx and env,
// is never awaited, and runs exactly once per refusal. The answer stays the edge 401.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(s, c, next) {
    if (s.endsWith('/.open-next/worker.js')) return {
      url: 'data:text/javascript,' + encodeURIComponent('export default {fetch: (...args) => globalThis.__metaEdgeTestApp(...args)};'), shortCircuit: true
    };
    return next(s, c);
  }
`));
const worker = (await import('../worker.js')).default;
const source = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
const allow = { limit: async () => ({ success: true }) };
const PATH = 'https://veyrnox.test/api/webhook/social/meta';

test('source: one call, inside the refusedSignature branch, with the same ctx and env, not awaited', () => {
    const calls = source.match(/noteMetaEdgeRefusal\(/g) || [];
    assert.equal(calls.length, 1, 'exactly one call site');
    assert.match(source, /\n\s*if \(bounded\.refusedSignature\) noteMetaEdgeRefusal\(\{ ctx, env \}\);/);
    assert.doesNotMatch(source, /await\s+noteMetaEdgeRefusal|return\s+noteMetaEdgeRefusal|\.then\([^)]*noteMetaEdgeRefusal/);
    const fetchStart = source.indexOf('async fetch(request, env, ctx)');
    const fetchEnd = source.indexOf('async scheduled(');
    const at = source.indexOf('noteMetaEdgeRefusal({');
    assert.ok(fetchStart > 0 && at > fetchStart && at < fetchEnd, 'call sits in fetch(request, env, ctx)');
    assert.ok(at > source.indexOf('const bounded = await limitRequestBody(request);'), 'call follows the body limiter');
});

test('runtime: a malformed signature logs once, writes one row through this ctx.waitUntil, never waits for it, answers 401', async () => {
    globalThis.__metaEdgeTestApp = () => assert.fail('a refused delivery reached the app');
    const realFetch = globalThis.fetch; const realError = console.error;
    const rows = []; const said = []; const waited = [];
    // The row write never finishes: if the Worker awaited it, worker.fetch would hang.
    globalThis.fetch = async (url) => {
        if (String(url).includes('/rest/v1/rpc/record_webhook_delivery')) { rows.push(String(url)); return new Promise(() => {}); }
        return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    };
    console.error = (...a) => said.push(a.map(String).join(' '));
    const env = { WEBHOOK_DELIVERY_LOG_ENABLED: 'true', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', ADMIN_EDGE_RATE_LIMITER: allow, API_EDGE_RATE_LIMITER: allow };
    const ctx = { waitUntil: (p) => waited.push(p) };
    try {
        const req = new Request(PATH, { method: 'POST', body: 'SECRET-BODY', headers: { 'x-hub-signature-256': 'sha256=NOT-HEX' } });
        const res = await Promise.race([
            worker.fetch(req, env, ctx),
            new Promise((_, rej) => setTimeout(() => rej(new Error('worker.fetch waited for the refusal note')), 2000)),
        ]);
        assert.equal(res.status, 401);
        assert.deepEqual(await res.json(), { error: 'invalid_signature' });
        const notes = said.filter((l) => l.includes('meta_inbox.refused'));
        assert.equal(notes.length, 1, 'one log line per refusal');
        assert.deepEqual(JSON.parse(notes[0]), { event: 'meta_inbox.refused', code: 'signature_format' });
        assert.ok(said.every((l) => !l.includes('SECRET-BODY') && !l.includes('NOT-HEX')), 'nothing from the request is logged');
        await new Promise((r) => setTimeout(r, 0));
        assert.equal(rows.length, 1, 'one delivery row, via the request env');
        assert.ok(waited.length >= 1, 'the row went to this request ctx.waitUntil');
    } finally { globalThis.fetch = realFetch; console.error = realError; }
});

test('source: the arrival time is taken first and the Meta inbox is answered before OpenNext', () => {
    assert.match(source, /async fetch\(request, env, ctx\) \{\n\s*const arrivedAt = Date\.now\(\);/);
    const at = source.indexOf('await metaInboxPost(bounded.request, { arrivedAt })');
    assert.ok(at > source.indexOf('const bounded = await limitRequestBody(request);') && at < source.indexOf('handler.fetch(dropInternalHeaders(req), env, ctx)'));
});

test('runtime: a well-formed signature is answered by the inbox route, never by the app, and is not noted at the edge', async () => {
    globalThis.__metaEdgeTestApp = () => assert.fail('a Meta delivery reached OpenNext');
    const realError = console.error; const said = [];
    console.error = (...a) => said.push(a.map(String).join(' '));
    Object.assign(process.env, { META_WEBHOOK_APP_SECRET: 'meta-webhook-test-secret', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', PUBLISH_RUNTIME_FLAGS: '{"inbox":"true"}' });
    const send = (path) => worker.fetch(new Request(new URL(path, PATH), { method: 'POST', body: '{}', headers: { 'x-hub-signature-256': 'sha256=' + 'a'.repeat(64) } }),
        { ADMIN_EDGE_RATE_LIMITER: allow, API_EDGE_RATE_LIMITER: allow }, { waitUntil() {} });
    try {
        const res = await send(PATH);
        assert.equal(res.status, 401); assert.deepEqual(await res.json(), { error: 'invalid_signature' });
        assert.ok(res.headers.get('strict-transport-security') && res.headers.get('content-security-policy'), 'the security headers Next would add');
        assert.equal(said.filter((l) => l.includes('meta_inbox.refused')).length, 0);
        assert.equal((await send('/api/webhook/social/meta/')).status, 404);
        process.env.PUBLISH_RUNTIME_FLAGS = '{}'; assert.equal((await send(PATH)).status, 503, 'the inbox switch still applies');
    } finally { console.error = realError; }
});

// ADR-0400 N5 (T7b): the time the edge rate limit takes counts against the delivery; it does not extend the answer.
for (const wait of [1000, 3000]) test(`runtime: a rate limiter that takes ${wait / 1000} s still leaves an answer within 4.5 s`, { timeout: 15000 }, async () => {
    globalThis.__metaEdgeTestApp = () => assert.fail('a Meta delivery reached OpenNext');
    const realFetch = globalThis.fetch; const realError = console.error; console.error = () => {};
    const secret = 'meta-webhook-test-secret'; const stored = [];
    Object.assign(process.env, { META_WEBHOOK_APP_SECRET: secret, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', PUBLISH_RUNTIME_FLAGS: '{"inbox":"true"}' });
    globalThis.fetch = async (_url, init) => {
        const { p_events: events } = JSON.parse(init.body); stored.push(...events);
        return Response.json({ ok: true, results: events.map((e) => ({ ok: true, thread_id: 't', message_id: e.provider_message_id, idempotent: false })) });
    };
    const body = JSON.stringify({ object: 'page', entry: [{ id: 'page', time: 1791970000, messaging: [{ sender: { id: 'u' }, recipient: { id: 'page' }, timestamp: 1791970000000, message: { mid: 'm', text: 'x' } }] }] });
    const slow = { limit: async () => { await new Promise((r) => setTimeout(r, wait)); return { success: true }; } };
    try {
        const started = Date.now();
        const res = await worker.fetch(new Request(PATH, { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', secret).update(body).digest('hex') } }),
            { ADMIN_EDGE_RATE_LIMITER: allow, API_EDGE_RATE_LIMITER: slow }, { waitUntil() {} });
        const took = Date.now() - started; const answer = await res.json();
        assert.ok(took >= wait && took <= 4500, `answered after ${took} ms`);
        // 1 s leaves time to save. After 3 s the work time is gone: a clean refusal that Meta resends, nothing half done.
        if (wait === 1000) { assert.equal(res.status, 200); assert.equal(stored.length, 1); }
        else { assert.deepEqual([res.status, answer.error], [503, 'inbox_partial']); assert.equal(stored.length, 0); }
    } finally { globalThis.fetch = realFetch; console.error = realError; }
});
