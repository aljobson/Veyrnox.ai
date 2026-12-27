import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(
    `export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }`,
));
Object.assign(process.env, {
    SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-service', PUBLIC_HOST: 'https://veyrnox.test',
    CRUN_ENABLED: 'true', CRUN_API_KEY: 'test-crun',
    R2_ACCOUNT_ID: 'test', R2_ACCESS_KEY_ID: 'test-access', R2_SECRET_ACCESS_KEY: 'test-secret', R2_BUCKET: 'test',
});
const { POST } = await import('../app/api/v1/generations/route.js');
const AUTH = '11111111-1111-4111-8111-111111111111';
const JOB = '22222222-2222-4222-8222-222222222222';
const FLASH = { id: 'seedance-2.6-flash', provider: 'crun', provider_endpoint: 'crun:bytedance/seedance2-6-flash-t2v', modality: 'text-to-video', credits_5s: 99, active: true, gated_flag: false };
const FIXED = { ...FLASH, id: 'seedance-2.0-fast', provider_endpoint: 'crun:bytedance/seedance2-0-fast-t2v', credits_5s: 101 };

// The real route handler and Crun adapter on a fake network: no credentials, no spend.
async function order(model, inputs) {
    const debits = [], sent = [], real = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
        const u = new URL(String(url)), body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
        if (u.pathname.endsWith('/rpc/ledger_debit')) { debits.push(body.p_credits); return Response.json({ ok: true, job_id: JOB, idempotent: false, balance_after: 100 }); }
        if (u.pathname.includes('/rpc/')) return Response.json({ ok: true });
        if (u.pathname === '/rest/v1/model_catalog') return Response.json([model]);
        if (u.pathname === '/rest/v1/users') return Response.json([{ id: AUTH }]);
        if (u.pathname.startsWith('/rest/v1/')) return Response.json([]);
        if (u.hostname === 'api.crun.ai') { sent.push(body); return Response.json({ code: 200, data: { task_id: 'task-1' } }); }
        throw new Error(`Unexpected test request: ${u.hostname}${u.pathname}`);
    };
    try {
        const response = await POST(new Request('https://veyrnox.test/api/v1/generations', {
            method: 'POST', headers: { 'x-veyrnox-auth-id': AUTH, 'content-type': 'application/json' },
            body: JSON.stringify({ model_id: model.id, idempotency_key: 'seedance-26-gateway-test', inputs: { prompt: 'a fox', ...inputs } }),
        }));
        return { status: response.status, body: await response.json(), debits, sent };
    } finally { globalThis.fetch = real; }
}

test('every length sold is admitted, charged by the second and sent as ordered', async () => {
    for (const [duration_seconds, credits] of [[5, 99], [10, 198], [15, 297], [20, 396], [25, 495], [30, 594]]) {
        const { status, body, debits, sent } = await order(FLASH, { duration_seconds });
        assert.equal(status, 200, JSON.stringify(body));
        assert.deepEqual(debits, [credits]);
        assert.equal(sent[0].input.duration, duration_seconds);
        assert.equal(sent[0].input.resolution, '720p');
    }
});

test('a 1080p order is refused before any charge', async () => {
    const { status, debits, sent } = await order(FLASH, { duration_seconds: 5, resolution: '1080p' });
    assert.equal(status, 400);
    assert.deepEqual([debits, sent], [[], []]);
});

test('a model with one fixed length refuses a longer clip before any charge', async () => {
    for (const duration_seconds of [15, 20, 25, 30]) {
        const { status, body, debits, sent } = await order(FIXED, { duration_seconds });
        assert.equal(status, 400);
        assert.equal(body.error, 'duration_not_supported');
        assert.deepEqual([debits, sent], [[], []]);
    }
});

test('a length nobody sells is still refused at the boundary', async () => {
    const { status, body, debits } = await order(FLASH, { duration_seconds: 26 });
    assert.equal(status, 400);
    assert.equal(body.error, 'inputs_invalid:duration_seconds');
    assert.deepEqual(debits, []);
});

test('happywan keeps the duration and billed units in sync', async () => {
    const row = { ...FLASH, id: 'happywan', provider_endpoint: 'crun:happywan-t2v', credits_5s: 105 };
    for (let seconds = 5; seconds <= 45; seconds += 5) {
        const { status, body, debits, sent } = await order(row, { duration_seconds: seconds });
        assert.equal(status, 200, JSON.stringify(body));
        assert.deepEqual(debits, [row.credits_5s * seconds / 5]);
        assert.equal(sent[0].input.duration, seconds);
    }
});

test('magi-2 keeps the duration and billed units in sync', async () => {
    const row = { ...FLASH, id: 'magi-2', provider_endpoint: 'crun:sandai/magi-2-t2v', credits_5s: 128 };
    for (let seconds = 5; seconds <= 30; seconds += 5) {
        const { status, body, debits, sent } = await order(row, { duration_seconds: seconds });
        assert.equal(status, 200, JSON.stringify(body));
        assert.deepEqual(debits, [row.credits_5s * seconds / 5]);
        assert.equal(sent[0].input.duration, seconds);
    }
});

test('automatic framing reaches the selected text model at the same price', async () => {
    const happyWan = { ...FLASH, id: 'happywan', provider_endpoint: 'crun:happywan-t2v', credits_5s: 105 };
    for (const row of [FLASH, happyWan]) {
        const { status, body, sent, debits } = await order(row, { duration_seconds: 25, aspect_ratio: 'auto' });
        assert.equal(status, 200, JSON.stringify(body));
        assert.equal(sent[0].input.aspect_ratio, 'auto');
        assert.deepEqual(debits, [row.credits_5s * 5]);
    }
});

test('MAGI-2 forwards a user seed including zero, with no seed by default', async () => {
    const row = { ...FLASH, id: 'magi-2', provider_endpoint: 'crun:sandai/magi-2-t2v', credits_5s: 128 };
    for (const seed of [undefined, 0, 2147483647]) {
        const { status, body, debits, sent } = await order(row, { duration_seconds: 30, seed });
        assert.equal(status, 200, JSON.stringify(body));
        assert.deepEqual(debits, [768]);
        assert.equal(sent[0].input.seed, seed);
        assert.equal(sent[0].input.generate_audio, true);
    }
    for (const seed of [-1, 0.5, 2147483648]) {
        const { status, debits, sent } = await order(row, { duration_seconds: 30, seed });
        assert.equal(status, 400);
        assert.deepEqual([debits, sent], [[], []]);
    }
});

test('a 45 second selection never carries over to a 30 second model', async () => {
    for (const row of [FLASH, { ...FLASH, id: 'magi-2', provider_endpoint: 'crun:sandai/magi-2-t2v', credits_5s: 128 }]) {
        const { status, body, debits, sent } = await order(row, { duration_seconds: 45 });
        assert.equal(status, 400);
        assert.equal(body.error, 'duration_not_supported');
        assert.deepEqual([debits, sent], [[], []]);
    }
});
