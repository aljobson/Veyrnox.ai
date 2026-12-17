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

function network(t, row, { routes = [], supplier } = {}) {
    const calls = [];
    t.mock.method(console, 'error', () => {});
    t.mock.method(globalThis, 'fetch', async (target, init = {}) => {
        const url = new URL(String(target)), name = url.pathname.split('/').at(-1);
        const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
        calls.push({ name, host: url.hostname, rpc: url.pathname.includes('/rpc/'), body });
        if (url.hostname !== 'db.test') return supplier?.(url) || Response.json({ code: 200, data: { taskId: 'task-test', task_id: 'task-test' }, request_id: 'task-test' });
        if (url.pathname === '/rest/v1/model_catalog') return Response.json([{ ...row, free_allowance_per_day: 0 }]);
        if (url.pathname === '/rest/v1/users') return Response.json([{ id: AUTH }]);
        if (url.pathname === '/rest/v1/model_routes') return Response.json(routes);
        if (url.pathname.includes('/rpc/')) return Response.json({ ok: true, job_id: JOB, idempotent: false, state: 'SUBMITTED', balance_after: 42, claimed: true, balance: 42, attempt_no: 2 });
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

// Security F-1: the text that is measured is the text that is stored and sent, so padding cannot carry a prompt past the limit.
const padded = (words) => ` \n${' '.repeat(40)}${words}${' '.repeat(40)}\n `;
const sentPrompt = (call) => call.body.prompt ?? call.body.input?.prompt ?? call.body.text ?? call.body.input?.text;
// nano-banana-pro on Crun is a strict record, which never goes through declaredInputs' filter.
const PADDED = [...CASES, [row('nano-banana-pro-grsai', 'crun', 'crun:google/nano-banana-pro', 'text-to-image'), 20_000, { aspect_ratio: '1:1' }]];
for (const [model, max, inputs] of PADDED) {
    test(`${model.id} on ${model.provider}: ${max} characters plus padding is stored and sent without the padding`, async (t) => {
        const n = network(t, model), words = 'x'.repeat(max);
        const response = await post(model, { ...inputs, prompt: padded(words) });
        const [debit] = n.debits();
        assert.equal(n.debits().length, 1, JSON.stringify(await response.json()));
        assert.equal(debit.body.p_inputs.prompt, words, 'the job keeps the measured text');
        for (const call of n.supplier()) assert.equal(sentPrompt(call), words, 'the supplier gets the measured text');
    });
    test(`${model.id} on ${model.provider}: padding does not hide ${max + 1} characters`, async (t) => {
        const n = network(t, model);
        const response = await post(model, { ...inputs, prompt: padded('x'.repeat(max + 1)) });
        assert.equal((await response.json()).error, 'inputs_invalid:prompt');
        assert.deepEqual([n.debits(), n.supplier()], [[], []]);
    });
}

test('a padded prompt that hops to a Crun standby reaches it as the measured text, with one debit', async (t) => {
    process.env.SUPPLIER_ROUTES_ENABLED = 'true';
    t.after(() => { delete process.env.SUPPLIER_ROUTES_ENABLED; });
    t.mock.method(console, 'warn', () => {});
    const route = (id, supplier, endpoint, priority) => ({ id, supplier, endpoint, priority, state: 'active', provenance: 'licensed_reseller',
        parity_record: 'p', cost_per_unit: 0.02, cost_unit: 'per_generation' });
    const model = row('veo-3.1-lite-kie', 'kie', 'veo:veo3_lite', 'text-to-video'), words = 'x'.repeat(3_500);
    const n = network(t, model, {
        routes: [route('r1', 'kie', 'veo:veo3_lite', 1), route('r2', 'crun', 'crun:google/veo3-1-lite-t2v', 2)],
        supplier: url => url.hostname === 'api.kie.ai' ? Response.json({ code: 429, msg: 'busy' }, { status: 429 }) : null,
    });
    const response = await post(model, { aspect_ratio: '16:9', duration_seconds: 8, prompt: padded(words) });
    assert.equal(response.ok, true, JSON.stringify(await response.clone().json()));
    const suppliers = n.supplier();
    assert.equal(suppliers.length, 2, 'kie refused, Crun took the hop');
    assert.match(suppliers[1].host, /crun/);
    assert.equal(sentPrompt(suppliers[1]), words);
    assert.equal(n.debits().length, 1);
});
