// PROMPT-LIMIT-DYNAMIC-01 criterion 4: an over-limit prompt is refused before any debit and before any supplier call.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) { return next(s === 'next/server' ? 'next/server.js' : s,c); }`));
Object.assign(process.env, {
    SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-service',
    KIE_API_KEY: 'test-kie', KIE_WEBHOOK_HMAC_KEY: 'test-hmac', FAL_KEY: 'test-fal', GRSAI_API_KEY: 'test-grsai',
    CRUN_ENABLED: 'true', CRUN_API_KEY: 'test-crun', PUBLIC_HOST: 'https://veyrnox.test', FREE_ALLOWANCE_ENABLED: 'false',
    R2_ACCOUNT_ID: 'test', R2_ACCESS_KEY_ID: 'test', R2_SECRET_ACCESS_KEY: 'test', R2_BUCKET: 'test',
});
const { POST } = await import('../app/api/v1/generations/route.js');
const AUTH = '11111111-1111-4111-8111-111111111111', JOB = '22222222-2222-4222-8222-222222222222';

function network(t, row) {
    const calls = [];
    t.mock.method(console, 'error', () => {});
    t.mock.method(globalThis, 'fetch', async (target, init = {}) => {
        const url = new URL(String(target)), name = url.pathname.split('/').at(-1);
        calls.push({ name, host: url.hostname, rpc: url.pathname.includes('/rpc/') });
        if (url.hostname !== 'db.test') return Response.json({ code: 200, data: { taskId: 'task-test', task_id: 'task-test' }, request_id: 'task-test' });
        if (url.pathname === '/rest/v1/model_catalog') return Response.json([{ ...row, free_allowance_per_day: 0 }]);
        if (url.pathname === '/rest/v1/users') return Response.json([{ id: AUTH }]);
        if (url.pathname.includes('/rpc/')) return Response.json({ ok: true, job_id: JOB, idempotent: false, state: 'SUBMITTED', balance_after: 42, claimed: true, balance: 42 });
        return Response.json([]);
    });
    return {
        debits: () => calls.filter(c => c.rpc && /^(ledger_debit|admit_fal_dispatch|submit_free_job)/.test(c.name)),
        supplier: () => calls.filter(c => c.host !== 'db.test'),
    };
}
const post = (row, inputs) => POST(new Request('https://veyrnox.test/api/v1/generations', {
    method: 'POST', headers: { 'x-veyrnox-auth-id': AUTH, 'content-type': 'application/json' },
    body: JSON.stringify({ model_id: row.id, idempotency_key: crypto.randomUUID(), inputs }),
}));
const row = (id, provider, provider_endpoint, modality) => ({ id, provider, provider_endpoint, modality, credits_5s: 10, active: true, gated_flag: false });

// [catalog row, the limit offered, other inputs]. The standby-limited rows prove the lowest route wins at the gateway too.
const CASES = [
    [row('veo-3.1-lite-kie', 'crun', 'crun:google/veo3-1-lite-t2v', 'text-to-video'), 3_500, { aspect_ratio: '16:9', duration_seconds: 8 }],
    [row('veo-3.1-lite-kie', 'kie', 'veo:veo3_lite', 'text-to-video'), 3_500, { aspect_ratio: '16:9', duration_seconds: 8 }],
    [row('nano-banana-kie', 'crun', 'crun:google/nano-banana', 'text-to-image'), 20_000, { aspect_ratio: '1:1' }],
    [row('nano-banana-pro-grsai', 'grsai', 'grsai:nano-banana-pro', 'text-to-image'), 20_000, { aspect_ratio: '1:1' }],
    [row('seedream-4', 'crun', 'crun:bytedance/seedream-4', 'text-to-image'), 5_000, {}],
    [row('seedream-4', 'fal', 'fal-ai/bytedance/seedream/v4/text-to-image', 'text-to-image'), 5_000, {}],
    [row('flux-2-pro', 'fal', 'fal-ai/flux-2-pro', 'text-to-image'), 5_000, { aspect_ratio: '1:1' }],
];
for (const [model, max, inputs] of CASES) {
    test(`${model.id} on ${model.provider}: ${max + 1} characters is refused with no debit and no supplier call`, async (t) => {
        const n = network(t, model);
        const response = await post(model, { ...inputs, prompt: 'x'.repeat(max + 1) });
        assert.equal(response.status, 400);
        assert.equal((await response.json()).error, 'inputs_invalid:prompt');
        assert.deepEqual(n.debits(), []);
        assert.deepEqual(n.supplier(), []);
    });
    test(`${model.id} on ${model.provider}: exactly ${max} characters reaches the debit`, async (t) => {
        const n = network(t, model);
        const response = await post(model, { ...inputs, prompt: 'x'.repeat(max) });
        const body = await response.clone().json();
        assert.notEqual(body.error, 'inputs_invalid:prompt', JSON.stringify(body));
        assert.equal(n.debits().length, 1, JSON.stringify(body));
    });
}
