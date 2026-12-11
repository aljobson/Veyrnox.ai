// W1 (ADR-0400 N1-e2): the Worker notes a Meta inbox POST refused for a malformed signature.
// The call sits only in the refusedSignature branch, takes the request's own ctx and env,
// is never awaited, and runs exactly once per refusal. The answer stays the edge 401.
import test from 'node:test';
import assert from 'node:assert/strict';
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

test('runtime: a well-formed signature is not noted at the edge', async () => {
    let reached = 0;
    globalThis.__metaEdgeTestApp = () => { reached += 1; return new Response('{}', { status: 200 }); };
    const realError = console.error; const said = [];
    console.error = (...a) => said.push(a.map(String).join(' '));
    try {
        const req = new Request(PATH, { method: 'POST', body: '{}', headers: { 'x-hub-signature-256': 'sha256=' + 'a'.repeat(64) } });
        await worker.fetch(req, { ADMIN_EDGE_RATE_LIMITER: allow, API_EDGE_RATE_LIMITER: allow }, { waitUntil() {} });
        assert.equal(said.filter((l) => l.includes('meta_inbox.refused')).length, 0);
        assert.equal(reached, 1);
    } finally { console.error = realError; }
});
