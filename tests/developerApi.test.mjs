import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(
    `export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }`,
));
const { developerApi } = await import('../lib/developerApi.js');
const { estimatedCredits } = await import('../lib/generationEstimate.js');
const { developerOpenApi } = await import('../lib/developerOpenApi.js');

const identity = {
    'x-veyrnox-auth-id': '33333333-3333-4333-8333-333333333333',
    'x-veyrnox-auth-email': 'developer@example.test',
    'x-veyrnox-auth-client-id': '11111111-1111-4111-8111-111111111111',
};
const request = (path, init = {}) => new Request(`https://veyrnox.test/api/v1/developer${path}`, {
    headers: { ...identity, ...(init.headers || {}) }, ...init,
});

test('credit estimates price images once and videos in five-second units', () => {
    assert.equal(estimatedCredits({ credits: 3, modality: 'text-to-image' }), 3);
    assert.equal(estimatedCredits({ credits: 7, modality: 'text-to-video', durations: [5, 10] }, 10), 14);
    assert.equal(estimatedCredits({ credits: 7, modality: 'text-to-video', durations: [5, 10] }, 8), null);
    assert.equal(estimatedCredits({ modality: 'text-to-image' }), null);
});

test('developer API refuses missing user and OAuth client identities', async () => {
    const anonymous = await developerApi(new Request('https://veyrnox.test/api/v1/developer'), []);
    assert.deepEqual([anonymous.status, await anonymous.json()], [401, { error: 'not_authenticated' }]);
    const browser = await developerApi(new Request('https://veyrnox.test/api/v1/developer', {
        headers: { 'x-veyrnox-auth-id': identity['x-veyrnox-auth-id'] },
    }), []);
    assert.deepEqual([browser.status, await browser.json()], [403, { error: 'oauth_client_required' }]);
    assert.match(browser.headers.get('www-authenticate'), /error="insufficient_scope"/);
});

test('developer API identifies the verified caller without exposing tokens', async () => {
    const response = await developerApi(request('/me'), ['me']);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
        id: identity['x-veyrnox-auth-id'], email: 'developer@example.test',
        oauth_client_id: identity['x-veyrnox-auth-client-id'],
    });
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('developer generation writes require an explicit non-negative credit confirmation', async () => {
    for (const confirmed_credits of [undefined, -1, 1.5, '2']) {
        const body = { model_id: 'model', idempotency_key: '12345678', inputs: {} };
        if (confirmed_credits !== undefined) body.confirmed_credits = confirmed_credits;
        const response = await developerApi(request('/generations', { method: 'POST', body: JSON.stringify(body) }), ['generations']);
        assert.equal(response.status, 400);
        assert.equal((await response.json()).error, 'confirmed_credits_required');
    }
});

test('developer generations parse complete 30,000-character Unicode and escaped prompts', async () => {
    const prompt = '界'.repeat(30_000);
    const bodies = [
        JSON.stringify({ model_id: 'model', idempotency_key: '12345678', inputs: { prompt } }),
        `{"model_id":"model","idempotency_key":"12345678","inputs":{"prompt":"${'\\u754c'.repeat(30_000)}"}}`,
    ];
    for (const body of bodies) {
        const response = await developerApi(request('/generations', { method: 'POST', body }), ['generations']);
        assert.equal(response.status, 400);
        assert.deepEqual(await response.json(), { error: 'confirmed_credits_required' });
    }
});

test('developer API answers unauthenticated CORS preflight without cookies', async () => {
    const response = await developerApi(new Request('https://veyrnox.test/api/v1/developer/generations', { method: 'OPTIONS' }), ['generations']);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.match(response.headers.get('access-control-allow-headers'), /Authorization/);
});

test('OpenAPI documents every developer operation and OAuth security', () => {
    assert.equal(developerOpenApi.openapi, '3.1.0');
    assert.ok(developerOpenApi.components.securitySchemes.oauth.flows.authorizationCode);
    const operations = Object.values(developerOpenApi.paths).flatMap((path) => Object.values(path).map((op) => op.operationId));
    assert.deepEqual(operations.sort(), ['createGeneration', 'estimateGeneration', 'getApi', 'getBalance', 'getGeneration',
        'getGenerationAsset', 'getMe', 'listGenerations', 'listModels', 'reserveUpload', 'listPublishBrands', 'listPublishAccounts', 'listPublishPosts',
        'schedulePublishPost', 'reschedulePublishPost', 'cancelPublishPost', 'getPublishAnalytics',
        'listWebhooks', 'createWebhook', 'deleteWebhook'].sort());
    assert.deepEqual(developerOpenApi.paths['/generations'].post.requestBody.content['application/json'].schema.required,
        ['model_id', 'idempotency_key', 'confirmed_credits', 'inputs']);
});

test('unknown and malformed generation paths fail without reaching storage', async () => {
    const malformed = await developerApi(request('/generations/nope'), ['generations', 'nope']);
    assert.deepEqual([malformed.status, await malformed.json()], [400, { error: 'invalid_job_id' }]);
    const missing = await developerApi(request('/anything'), ['anything']);
    assert.deepEqual([missing.status, await missing.json()], [404, { error: 'not_found' }]);
});

test('OpenAPI exposes effective file limits and ordered descriptors with a bounded legacy contract', () => {
    const schemas = developerOpenApi.components.schemas;
    assert.equal(schemas.MediaSlot.properties.maxFiles.maximum, 3);
    assert.equal(schemas.ModelCatalog.properties.models.items.properties.capabilities.properties.media.additionalProperties.$ref, '#/components/schemas/MediaSlot');
    const generation = developerOpenApi.paths['/generations'].post.requestBody.content['application/json'].schema;
    assert.equal(generation.properties.references.maxItems, 9);
    assert.deepEqual(generation.properties.references.items.oneOf.map(s => s.properties.origin.const), ['upload', 'asset']);
    assert.equal(generation.properties.source_keys.maxItems, 9);
    assert.equal(generation.properties.source_assets.maxItems, 9);
    assert.match(developerOpenApi.paths['/generations'].post.responses[409].description, /idempotency_conflict/);
});

// Through the real uploads route: only storage and the database are replaced.
function uploadRequest(body, raw = false) {
    return request('/uploads', { method: 'POST', body: raw ? body : JSON.stringify(body) });
}
function mockUploadBackend(t, { balance = 10, rate = { ok: true }, reservation = { ok: true } } = {}) {
    const env = {
        SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-service',
        R2_ACCOUNT_ID: 'test', R2_ACCESS_KEY_ID: 'test', R2_SECRET_ACCESS_KEY: 'test', R2_BUCKET: 'test',
        // As in production (wrangler.jsonc).
        UPLOAD_INTEGRITY_ENABLED: 'true', UPLOAD_REQUEST_RATE_LIMIT_ENABLED: 'true',
    };
    const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
    Object.assign(process.env, env);
    t.after(() => {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key]; else process.env[key] = value;
        }
    });
    t.mock.method(globalThis, 'fetch', async (url) => {
        const path = new URL(String(url)).pathname;
        if (path.endsWith('/read_user_balance')) return Response.json(balance);
        if (path.endsWith('/rpc/reserve_upload')) return Response.json(reservation);
        if (path.endsWith('/rpc/consume_upload_request')) return Response.json(rate);
        if (path.endsWith('/upload_reservations')) return Response.json([]);
        return new Response('<ListBucketResult></ListBucketResult>');
    });
}

test('a developer client reserves a 15-minute upload keyed to its own account', async (t) => {
    mockUploadBackend(t);
    const response = await developerApi(uploadRequest({ content_type: 'image/png', size_bytes: 4096 }), ['uploads']);
    const grant = await response.json();
    assert.equal(response.status, 200, JSON.stringify(grant));
    assert.match(grant.key, new RegExp(`^uploads/${identity['x-veyrnox-auth-id']}/[0-9a-f-]{36}\\.png$`));
    assert.equal(grant.method, 'PUT');
    assert.equal(grant.headers['Content-Type'], 'image/png');
    assert.equal(grant.headers['If-None-Match'], '*');
    assert.equal(grant.max_bytes, 20 * 1024 * 1024);
    assert.equal(grant.expires_in, 900);
    const signed = new URL(grant.upload_url);
    assert.equal(signed.searchParams.get('X-Amz-Expires'), '900');
    assert.ok(signed.pathname.endsWith(grant.key));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
});

test('fields outside the developer contract cannot change where an upload is stored', async (t) => {
    mockUploadBackend(t);
    const response = await developerApi(uploadRequest({
        content_type: 'audio/mpeg', size_bytes: 4096, purpose: 'music_voice_evidence', key: 'uploads/x', auth_id: 'someone-else',
    }), ['uploads']);
    const grant = await response.json();
    assert.equal(response.status, 200, JSON.stringify(grant));
    assert.ok(grant.key.startsWith(`uploads/${identity['x-veyrnox-auth-id']}/`), grant.key);
});

test('invalid uploads are refused with the documented code and no URL', async (t) => {
    mockUploadBackend(t);
    for (const [body, error] of [
        [{ content_type: 'image/gif', size_bytes: 10 }, 'upload_type_not_allowed'],
        [{ content_type: 'video/quicktime', size_bytes: 10 }, 'upload_type_not_allowed'],
        [{ content_type: 'image/png' }, 'upload_size_required'],
        [{ content_type: 'image/png', size_bytes: 21 * 1024 * 1024 }, 'upload_too_large'],
        [[], 'body_must_be_object'],
        [null, 'body_must_be_object'],
    ]) {
        const response = await developerApi(uploadRequest(body), ['uploads']);
        assert.deepEqual([response.status, await response.json()], [400, { error }]);
    }
    const malformed = await developerApi(uploadRequest('{', true), ['uploads']);
    assert.deepEqual([malformed.status, await malformed.json()], [400, { error: 'invalid_json' }]);
});

test('an account with no credits cannot reserve an upload', async (t) => {
    mockUploadBackend(t, { balance: 0 });
    const response = await developerApi(uploadRequest({ content_type: 'image/png', size_bytes: 10 }), ['uploads']);
    assert.deepEqual([response.status, await response.json()], [402, { error: 'insufficient_credits' }]);
});

test('OpenAPI publishes the upload types the route accepts', () => {
    const operation = developerOpenApi.paths['/uploads'].post;
    const schema = operation.requestBody.content['application/json'].schema;
    assert.deepEqual(schema.required, ['content_type', 'size_bytes']);
    assert.deepEqual(schema.properties.content_type.enum,
        ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'audio/mpeg', 'audio/wav']);
});

test('upload limits reach the developer client with their retry time', async (t) => {
    for (const [options, error, retryAfter] of [
        [{ rate: { ok: false, code: 'RATE_LIMITED', retry_after_seconds: 7 } }, 'rate_limited', '7'],
        [{ reservation: { ok: false, code: 'UPLOAD_BUDGET_EXCEEDED' } }, 'upload_budget_exceeded', '60'],
    ]) {
        await t.test(error, async (t) => {
            mockUploadBackend(t, options);
            const response = await developerApi(uploadRequest({ content_type: 'image/png', size_bytes: 10 }), ['uploads']);
            const body = await response.json();
            assert.deepEqual([response.status, body.error, body.upload_url], [429, error, undefined]);
            assert.equal(response.headers.get('retry-after'), retryAfter);
        });
    }
});
