import test from 'node:test';
import assert from 'node:assert/strict';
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
    let admin = false, checks = 0;
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        if (new URL(url).pathname.endsWith('/users')) return Response.json([{ is_admin: admin }]);
        checks++;
        assert.equal(String(url), 'https://api.crun.ai/api/v1/client/job/estimate-credits');
        assert.equal(init.headers['X-API-KEY'], setup.CRUN_API_KEY);
        return Response.json({ code: 200, data: { credits: 3.2, estimated: true }, message: 'supplier-details' });
    });
    const call = (headers, body = draft) => GET(new Request('https://example.test/api/v1/owner-proof?review=seed&settings='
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
    admin = false;
    assert.equal((await call(owner)).status, 404);
    assert.equal(checks, 1);
});
