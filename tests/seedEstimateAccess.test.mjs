import test from 'node:test';
import assert from 'node:assert/strict';
import { imageListings } from '../lib/seedImageListings.mjs';
import { register } from 'node:module';
import { reviewDefaults } from '../lib/seedSettings.mjs';

register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) { return next(s === 'next/server' ? 'next/server.js' : s,c); }`));

test('sample prices require a current website owner with MFA and never accept an order or user prompt', async t => {
    const { GET } = await import('../app/api/v1/owner-proof/route.js');
    const setup = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test', CRUN_ENABLED: 'true',
        CRUN_API_KEY: 'server-only', APP_RUNTIME_FLAGS: '{"ownerProof":true}' };
    const previous = { ...process.env };
    t.after(() => {
        for (const key of Object.keys(setup)) {
            if (previous[key] === undefined) delete process.env[key];
            else process.env[key] = previous[key];
        }
    });
    Object.assign(process.env, setup);
    const id = 'seedream-5.5';
    const draft = { id, mode: 'text', values: reviewDefaults(id, 'text') };
    let admin = false, checks = 0, listings = 0;
    const payloads = [];
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        if (new URL(url).pathname.endsWith('/users')) return Response.json([{ is_admin: admin }]);
        if (String(url) === 'https://docs.crun.ai/_llms/en/models.txt') {
            listings++;
            assert.equal(init.headers, undefined);
            return new Response(index);
        }
        checks++;
        payloads.push(JSON.parse(init.body));
        assert.equal(String(url), 'https://api.crun.ai/api/v1/client/job/estimate-credits');
        assert.equal(init.headers['X-API-KEY'], setup.CRUN_API_KEY);
        return Response.json({ code: 200, data: { credits: 3.2, estimated: true }, message: 'supplier-details' });
    });
    const call = (headers, body = draft, review = 'seed') => GET(new Request('https://example.test/api/v1/owner-proof?review=' + review + '&settings='
        + encodeURIComponent(JSON.stringify(body)), { headers }));
    const owner = { 'x-veyrnox-auth-id': 'owner', 'x-veyrnox-auth-aal': 'aal2' };
    assert.equal((await call({})).status, 401);
    assert.equal((await call(owner)).status, 404);
    admin = true;
    assert.equal((await call({ ...owner, 'x-veyrnox-auth-client-id': 'oauth' })).status, 404);
    assert.equal((await call({ ...owner, 'x-veyrnox-auth-aal': 'aal1' })).status, 404);
    assert.equal((await call(owner, { ...draft, prompt: 'user prompt' })).status, 422);
    assert.equal((await call(owner, { ...draft, extra: 'a'.repeat(1025) })).status, 400);
    assert.equal(checks, 0);
    const response = await call(owner);
    assert.match(response.headers.get('cache-control'), /private, no-store/);
    assert.deepEqual(await response.json(), { status: 'provisional', estimate: 3.2 });
    const video = { id: 'seedance-2.6', mode: 'text', values: reviewDefaults('seedance-2.6', 'text') };
    assert.equal((await call(owner, draft, 'seed-direct')).status, 422);
    assert.equal((await call(owner, video, 'seed-direct')).status, 200);
    assert.equal(payloads[1].input.direct_byteplus, true);
    assert.equal(payloads[0].input.direct_byteplus, undefined);
    assert.equal((await call(owner, draft, 'image-listings')).status, 200);
    admin = false;
    for (const review of ['seed', 'seed-direct', 'image-listings']) {
        assert.equal((await call(owner, video, review)).status, 404);
    }
    assert.equal(checks, 2);
    assert.equal(listings, 1);
});

const index = '# Crun API: English Models\n' + Array.from({ length: 60 }, (_, i) =>
    '- [Model ' + i + '](https://docs.crun.ai/models/seedream/example-' + i + '.md)\n').join('');

test('a broken directory is unavailable and exact image matches are never followed', async () => {
    for (const response of [new Response(''), new Response('error', { status: 502 }), new Response(index.slice(0, 100)),
        Response.redirect('https://example.test/'), new Response(index, { headers: { 'content-length': '1800000' } })]) {
        assert.equal(await imageListings(async () => response), null);
    }
    let calls = 0;
    const result = await imageListings(async (url, init) => {
        calls++;
        assert.equal(url, 'https://docs.crun.ai/_llms/en/models.txt');
        assert.equal(init.redirect, 'manual');
        return new Response(index + '- [Muse Image 2.0](https://docs.crun.ai/models/muse/image2.md)\n'
            + '- [Kling 4.0 Text to Video](https://docs.crun.ai/models/kling/v4-t2v.md)');
    });
    assert.deepEqual(result.map(r => r.matches), [1, 0, 0]);
    assert.equal(calls, 1);
});
