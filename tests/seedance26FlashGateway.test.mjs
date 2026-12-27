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
process.env.APP_RUNTIME_FLAGS = '{"ownerProof":true}';
const PHOTO = { ...FLASH, credits_5s: 105, id: 'kling-3.0-standard-i2v', provider_endpoint: 'crun:kling/v3-std', modality: 'image-to-video' };
const START = { slot: 'image', origin: 'upload', key: `uploads/${AUTH}/33333333-3333-4333-8333-333333333333.png` };
const END = { slot: 'endImage', origin: 'asset', asset_id: '44444444-4444-4444-8444-444444444444' };
const END_KEY = `jobs/${END.asset_id}/output.png`;

// Only the PNG header is fetched by the source inspector.
function pngHead(width = 1280, height = 720) {
    const bytes = Buffer.alloc(24);
    bytes.write('89504e470d0a1a0a0000000d49484452', 0, 'hex');
    bytes.writeUInt32BE(width, 16);
    bytes.writeUInt32BE(height, 20);
    return bytes;
}

// The real route handler and Crun adapter on a fake network: no credentials, no spend.
async function order(model, inputs, { request = {}, start = pngHead(), end = pngHead(), asset = {}, admin = true, aal = 'aal2', refuse = false } = {}) {
    const debits = [], sent = [], records = [], real = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
        const u = new URL(String(url)), body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
        if (u.pathname.endsWith('/rpc/get_user_asset')) {
            if (body.p_auth_id !== AUTH || body.p_job_id !== END.asset_id) return Response.json({ ok: false });
            return Response.json({ ok: true, state: 'STORED', r2_key: END_KEY, mime_type: 'image/png', ...asset });
        }
        if (u.hostname === 'test.r2.cloudflarestorage.com') {
            const data = u.pathname === `/test/${START.key}` ? start : u.pathname === `/test/${END_KEY}` ? end : null;
            if (!data || !u.searchParams.has('X-Amz-Signature')) return new Response(null, { status: 404 });
            return new Response(data, { status: 206, headers: { 'content-type': 'image/png', 'content-range': `bytes 0-${data.length - 1}/4096` } });
        }
        if (u.hostname === 'api.crun.ai') {
            sent.push(body);
            if (refuse) return Response.json({ code: 422, message: body.input.img_urls.join(' ') }, { status: 422 });
            return Response.json({ code: 200, data: { task_id: 'task-1' } });
        }
        if (body) records.push(body);
        if (u.pathname.endsWith('/rpc/ledger_debit')) { debits.push(body.p_credits); return Response.json({ ok: true, job_id: JOB, idempotent: false, balance_after: 100 }); }
        if (u.pathname.includes('/rpc/')) return Response.json({ ok: true });
        if (u.pathname === '/rest/v1/model_catalog') return Response.json([model]);
        if (u.pathname === '/rest/v1/users') return Response.json([{ id: AUTH, is_admin: admin }]);
        if (u.pathname.startsWith('/rest/v1/')) return Response.json([]);
        throw new Error(`Unexpected test request: ${u.hostname}${u.pathname}`);
    };
    try {
        const response = await POST(new Request('https://veyrnox.test/api/v1/generations', {
            method: 'POST', headers: { 'x-veyrnox-auth-aal': aal, 'x-veyrnox-auth-id': AUTH, 'content-type': 'application/json' },
            body: JSON.stringify({ model_id: model.id, idempotency_key: 'seedance-26-gateway-test', inputs: { prompt: 'a fox', ...inputs }, ...request }),
        }));
        return { status: response.status, body: await response.json(), debits, sent, records };
    } finally { globalThis.fetch = real; }
}

const paired = { consent: true, references: [END, START] };
test('Kling Standard orders by role across Library and upload, preserving each confirmed duration price', async () => {
    for (let duration_seconds = 3; duration_seconds <= 15; duration_seconds++) {
        const credits = 105 * Math.ceil(duration_seconds / 5);
        const { status, body, debits, sent, records } = await order(PHOTO, { duration_seconds }, { request: { ...paired, confirmed_credits: credits } });
        assert.equal(status, 200, JSON.stringify(body));
        assert.deepEqual(debits, [credits]);
        assert.equal(sent.length, 1);
        const urls = sent[0].input.img_urls.map(link => new URL(link));
        assert.deepEqual(urls.map(url => url.pathname), [`/test/${START.key}`, `/test/${END_KEY}`]);
        for (const url of urls) {
            assert.equal(url.origin, 'https://test.r2.cloudflarestorage.com');
            assert.equal(url.searchParams.get('X-Amz-Expires'), '900');
            assert.match(url.searchParams.get('X-Amz-Signature'), /^[a-f0-9]{64}$/);
        }
        assert.deepEqual(sent[0], { model: 'kling/v3', input: {
            prompt: 'a fox', img_urls: urls.map(url => url.href), mode: 'std', duration: duration_seconds, audio: false, multi_shots: false,
        } });
        assert.deepEqual(records.find(row => row.p_inputs)?.p_inputs.references, paired.references);
        assert.doesNotMatch(JSON.stringify([body, records]), /X-Amz|cloudflarestorage|test-secret/);
    }
    const single = await order(PHOTO, {}, { request: { consent: true, references: [START] } });
    assert.equal(single.status, 200); assert.equal(single.sent[0].input.img_urls.length, 1); assert.deepEqual(single.debits, [105]);
});

test('public frame pairs use the ordinary account and prices, with no owner proof privileges', async (t) => {
    const previous = process.env.APP_RUNTIME_FLAGS;
    t.after(() => { process.env.APP_RUNTIME_FLAGS = previous; });
    process.env.APP_RUNTIME_FLAGS = '{"klingEndFrame":true}';
    const { toPublicModels, normalizeCachedModels } = await import('../lib/publicCatalog.js');
    const listed = toPublicModels([PHOTO]);
    assert.equal(listed[0].capabilities.media.endImage.required, false);
    assert.equal(listed[0].capabilities.media.endImage.maxFiles, 1);
    const viewer = { admin: false, aal: 'aal1' };
    for (let duration_seconds = 3; duration_seconds <= 15; duration_seconds++) {
        const credits = 105 * Math.ceil(duration_seconds / 5);
        const result = await order(PHOTO, { duration_seconds }, { ...viewer, request: { ...paired, max_charge_credits: credits } });
        assert.equal(result.status, 200, JSON.stringify(result.body));
        assert.deepEqual(result.debits, [credits]);
        assert.equal(result.sent[0].input.img_urls.length, 2);
        assert.equal(result.records.find(row => row.p_inputs).p_inputs.owner_proof, undefined);
    }
    for (const row of [{ ...PHOTO, credits_5s: 104 }, { ...PHOTO, gated_flag: true }, { ...PHOTO, active: false }]) {
        assert.equal(toPublicModels([row])[0]?.capabilities.media.endImage, undefined);
        const refused = await order(row, {}, { ...viewer, request: paired });
        assert.ok(refused.status >= 400);
        assert.deepEqual([refused.sent, refused.debits], [[], []]);
    }
    process.env.APP_RUNTIME_FLAGS = '{}';
    assert.equal(normalizeCachedModels(listed)[0].capabilities.media.endImage, undefined);
    assert.equal(toPublicModels([PHOTO])[0].capabilities.media.endImage, undefined);
});

test('unauthorized or malformed frames never debit or dispatch', async () => {
    for (const options of [
        { request: { ...paired, consent: false } }, { request: { ...paired, references: [END] } },
        { request: { ...paired, references: [START, END, END] } },
        { request: { ...paired, references: [START, { ...END, asset_id: JOB }] } },
        { request: { ...paired, references: [{ ...START, key: START.key.replace(AUTH, JOB) }, END] } },
        { request: { ...paired, confirmed_credits: 1 } },
        { asset: { asset_expires_at: '2000-01-01T00:00:00Z' } }, { asset: { mime_type: 'video/mp4' } },
        { end: Buffer.from('<html>') }, { admin: false }, { aal: 'aal1' },
    ]) {
        const result = await order(PHOTO, {}, { request: paired, ...options });
        assert.ok(result.status >= 400 && result.status < 500, JSON.stringify(result.body));
        assert.deepEqual([result.debits, result.sent], [[], []]);
    }
    for (const key of ['image_url', 'endImage_url', 'end_image_url', 'video_url', 'img_urls']) {
        const result = await order(PHOTO, { [key]: 'https://untrusted.example/image.png' }, { request: paired });
        assert.equal(result.status, 400, key);
        assert.deepEqual([result.debits, result.sent], [[], []]);
    }
    const text = await order(FLASH, {}, { request: paired });
    assert.equal(text.status, 400); assert.deepEqual([text.debits, text.sent], [[], []]);
});

test('provider errors never expose either signed frame to clients or job records', async () => {
    const result = await order(PHOTO, {}, { request: paired, refuse: true });
    assert.ok(result.status >= 400);
    assert.equal(result.sent.length, 1);
    assert.deepEqual(result.debits, [105]);
    assert.doesNotMatch(JSON.stringify([result.body, result.records]), /X-Amz|cloudflarestorage|test-secret/);
});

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
    for (let seconds = 2; seconds <= 45; seconds++) {
        const { status, body, debits, sent } = await order(row, { duration_seconds: seconds });
        assert.equal(status, 200, JSON.stringify(body));
        assert.deepEqual(debits, [row.credits_5s * Math.ceil(seconds / 5)]);
        assert.equal(sent[0].input.duration, seconds);
    }
});

test('magi-2 keeps the duration and billed units in sync', async () => {
    const row = { ...FLASH, id: 'magi-2', provider_endpoint: 'crun:sandai/magi-2-t2v', credits_5s: 128 };
    for (let seconds = 4; seconds <= 30; seconds++) {
        const { status, body, debits, sent } = await order(row, { duration_seconds: seconds });
        assert.equal(status, 200, JSON.stringify(body));
        assert.deepEqual(debits, [row.credits_5s * Math.ceil(seconds / 5)]);
        assert.equal(sent[0].input.duration, seconds);
    }
});

test('whole seconds stay bound to the exact offer, contract and approved price', async () => {
    const happyWan = { ...FLASH, id: 'happywan', provider_endpoint: 'crun:happywan-t2v', credits_5s: 105 };
    const magi = { ...FLASH, id: 'magi-2', provider_endpoint: 'crun:sandai/magi-2-t2v', credits_5s: 128 };
    for (const row of [happyWan, magi]) {
        const result = await order(row, {});
        assert.equal(result.status, 200, JSON.stringify(result.body));
        assert.equal(result.sent[0].input.duration, 5);
        assert.deepEqual(result.debits, [row.credits_5s]);
    }
    for (const [row, values] of [
        [PHOTO, [2, 3.5, 16, '7']], [happyWan, [1, 46, 4.5, '25']], [magi, [3, 31, 7.8, null]],
        [FLASH, [4, 6, 29]], [{ ...happyWan, provider_endpoint: magi.provider_endpoint }, [2, 44]],
    ]) {
        for (const duration_seconds of values) {
            const result = await order(row, { duration_seconds }, row === PHOTO ? { request: paired } : {});
            assert.equal(result.status, 400, JSON.stringify({ duration_seconds, body: result.body }));
            assert.deepEqual([result.debits, result.sent], [[], []]);
        }
    }
    const stale = await order(PHOTO, { duration_seconds: 6 }, { request: { ...paired, confirmed_credits: 105 } });
    assert.ok(stale.status >= 400 && stale.status < 500);
    assert.deepEqual([stale.debits, stale.sent], [[], []]);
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
