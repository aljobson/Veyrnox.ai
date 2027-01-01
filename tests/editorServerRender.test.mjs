import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { editorServerRenderHandlers, finalizeUploadedRender } from '../lib/editorServerRender.js';
import { editorServerRenderWebhook } from '../lib/editorServerRenderWebhook.js';
import { sweepEditorServerRender } from '../lib/editorServerRenderSweep.js';
import { signEditorRenderBody, verifyEditorRenderBody, CALLBACK_PATH } from '../lib/editorServerRenderSigning.js';
import { presignPutUrl } from '../packages/adapters/r2.js';
import { runnerHandler, uploadRenderedFile } from '../services/concat-render/runner.mjs';
import { editorServerRenderDeps } from '../lib/editorServerRenderRuntime.js';
import { editorFeatureEnabled } from '../lib/editorRuntimeFlags.mjs';
import { observeRecovery } from '../lib/recoveryHealth.js';
import { sweepSteps } from '../lib/autoShortSweep.js';
import { sweepMontage } from '../lib/montageSweep.js';

const ID = '11111111-1111-4111-8111-111111111111', AUTH = '22222222-2222-4222-8222-222222222222';
const secret = 'unit-test-signing-secret';
const doc = () => ({ schema_version: 2, project_id: ID, brief: '', canvas: { aspect_ratio: '16:9', frame_rate: 30 }, timeline: JSON.parse(readFileSync(new URL('./fixtures/editorServerRender/v2.json', import.meta.url))) });
const request = (body = { document: doc(), label: 'Edit', resolution: '1080p' }, method = 'POST') => new Request(`https://app.test/api/v1/editor/server-render?job_id=${ID}`, {
    method, headers: { 'content-type': 'application/json', 'x-veyrnox-auth-id': AUTH, 'x-request-id': ID, 'idempotency-key': 'render-test-1' }, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
});
async function signed(body, signature = true, path = CALLBACK_PATH) {
    const raw = JSON.stringify({ job_id: ID, ...body }), t = Math.floor(Date.now() / 1000);
    return new Request('https://app.test/api/webhook/editor-render', { method: 'POST', headers: {
        'x-runner-timestamp': String(t), 'x-runner-signature': signature ? await signEditorRenderBody(secret, path, raw, t) : 'bad',
    }, body: raw });
}
function world() {
    let job = null, debits = 0, refunds = 0, launches = 0, grants = 0;
    const seen = new Set(), calls = [];
    const deps = { secret, signGet: async () => ({ url: 'https://r2.test/source' }), job: async () => structuredClone(job), jobs: async () => job ? [structuredClone(job)] : [],
        runner: { run: async () => { launches++; return { ok: true }; }, cancel: async () => {}, states: async () => ({ ok: true, data: { runs: { [ID]: 'running' } } }) },
        dedup: async id => seen.has(id) ? 'duplicate' : 'new', processed: async id => seen.add(id),
        signPut: async (key, size) => { grants++; return presignPutUrl(key, 'video/mp4', 900, { accountId: 'a', accessKeyId: 'b', secretAccessKey: 'c', bucket: 'd' }, size); },
        get: async () => ({ ok: true, response: new Response(new Uint8Array(10), { headers: { 'content-length': '10', 'content-type': 'video/mp4' } }) }),
        readBytes: async body => new Uint8Array(await new Response(body).arrayBuffer()), sha256: async () => 'a'.repeat(64),
        inspect: async () => ({ width: 1920, height: 1080, seconds: 5, frame_rate: 30 }),
        rpc: async (name, a) => {
            calls.push([name, a]);
            if (name === 'replay_server_render') return job && JSON.stringify(job.inputs.document) === JSON.stringify(a.p_document)
                ? { ok: true, idempotent: true, job_id: ID, state: job.state, credits: 10 } : null;
            if (name === 'consume_upload_request') return { ok: true };
            if (name === 'server_render_source') return { ok: true, r2_key: 'source', size_bytes: 10, mime_type: a.p_media_id.includes('2222') ? 'audio/wav' : 'video/mp4' };
            if (name === 'admit_server_render') {
                if (job) return { ok: true, idempotent: true, job_id: ID, state: job.state, credits: 10 };
                debits++; job = { id: ID, user_id: AUTH, provider: 'concat-render', state: 'SUBMITTED', credits: 10, created_at: new Date().toISOString(), inputs: {
                    document: a.p_document, resolution: a.p_resolution, seconds: a.p_seconds, output_key: `editor-renders/${AUTH}/${ID}.mp4`,
                } }; return { ok: true, job_id: ID, credits: 10 };
            }
            if (name === 'get_user_job') return { ok: true, ...job };
            if (name === 'server_render_upload_grant') {
                if (job.state !== 'SUBMITTED' || (job.editor_render_upload_grants || 0) >= 4) return { ok: false };
                job.editor_render_upload_grants = (job.editor_render_upload_grants || 0) + 1;
                job.inputs.upload_size = a.p_size; return { ok: true, r2_key: job.inputs.output_key, size_bytes: a.p_size };
            }
            if (name === 'fail_server_render') { if (job.state !== 'STORED' && job.state !== 'REFUNDED') { refunds++; job.state = 'REFUNDED'; } return { ok: true, state: job.state }; }
            if (name === 'finalize_server_render') { if (job.state !== 'SUBMITTED') return { ok: false, code: 'JOB_CLOSED' }; job.state = 'STORED'; return { ok: true }; }
            if (name === 'record_server_render_activity') { job.editor_render_unknown_at = null; return null; }
            if (name === 'observe_server_render') {
                const previous = job.editor_render_unknown_at;
                if (a.p_state !== 'unknown') { job.editor_render_unknown_at = null; return { lost: false }; }
                job.editor_render_unknown_at ||= a.p_observed_at;
                return { lost: previous && Date.parse(a.p_observed_at) - Date.parse(previous) >= 60000 };
            }
            if (name === 'cleanup_server_render') return true;
            throw new Error(name);
        },
    };
    const handlers = editorServerRenderHandlers(deps, { enabled: true, publicHost: 'https://app.test' });
    return { deps, handlers, calls, job: () => job, counts: () => ({ debits, refunds, launches, grants }) };
}
test('flag off and inactive catalog return 501; unauthenticated requests return 401', async () => {
    const w = world();
    assert.equal((await editorServerRenderHandlers(w.deps).create(request())).status, 501);
    assert.equal((await w.handlers.create(new Request('https://app.test'))).status, 401);
    const rpc = w.deps.rpc; w.deps.rpc = (name, a) => name === 'admit_server_render' ? { ok: false, code: 'NOT_ENABLED' } : rpc(name, a);
    assert.equal((await w.handlers.create(request())).status, 501);
    assert.equal(w.counts().debits, 0);
});
test('create replay launches and debits once; unsupported edits and cross-user sources never debit', async () => {
    const w = world();
    assert.equal((await w.handlers.create(request())).status, 202);
    assert.equal((await w.handlers.create(request())).status, 200);
    assert.deepEqual(w.counts(), { debits: 1, refunds: 0, launches: 1, grants: 0 });
    const bad = doc(); bad.timeline.text[0].x = .2;
    assert.equal((await w.handlers.create(request({ document: bad, label: 'Edit' }))).status, 400);
    const v = world(); v.deps.rpc = async name => name === 'consume_upload_request' ? { ok: true } : { ok: false, code: 'NOT_FOUND' };
    assert.equal((await v.handlers.create(request())).status, 403);
    assert.equal(v.counts().debits, 0);
});
test('flag off leaves status, cancel and callbacks available; refunded replay requires a new key', async () => {
    const w = world(); await w.handlers.create(request());
    const off = editorServerRenderHandlers(w.deps, { enabled: false });
    assert.equal((await off.status(request(undefined, 'GET'))).status, 200);
    assert.equal((await off.cancel(request(undefined, 'DELETE'))).status, 200);
    assert.equal(w.job().state, 'REFUNDED');
    const replay = await w.handlers.create(request());
    assert.equal(replay.status, 409);
    assert.deepEqual(await replay.json(), { job_id: ID, state: 'REFUNDED', credits: 10, idempotent: true, ok: false, error: 'render_refunded', retry_with_new_key: true });
    assert.equal(w.counts().launches, 1);
    const v = world(); await v.handlers.create(request()); v.job().inputs.upload_size = 10;
    assert.equal((await editorServerRenderWebhook(v.deps)(await signed({ event: 'done' }))).status, 200);
    assert.equal(v.job().state, 'STORED');
});
test('upload reservations must have matching stored bytes before debit; held sources get no URL', async () => {
    const d = doc(), old = d.timeline.video[0].mediaId, upload = `u-${ID}`;
    d.timeline.media[upload] = { ...d.timeline.media[old], id: upload };
    delete d.timeline.media[old];
    for (const clip of d.timeline.video) if (clip.mediaId === old) clip.mediaId = upload;
    for (const object of [null, { size: 9, type: 'video/mp4' }, { size: 10, type: 'audio/wav' }, { size: 16, type: 'video/mp4' }]) {
        const w = world(), rpc = w.deps.rpc;
        w.deps.rpc = (name, args) => name === 'server_render_source' && args.p_media_id === upload
            ? { ok: true, r2_key: 'source', size_bytes: 16, mime_type: 'video/mp4' } : rpc(name, args);
        w.deps.get = async () => object ? { ok: true, response: new Response(Uint8Array.from({ length: object.size }, (_, i) => i >= 4 && i < 8 ? 'ftyp'.charCodeAt(i - 4) : 0), { headers: { 'content-length': String(object.size), 'content-type': object.type } }) } : { ok: false };
        const result = await w.handlers.create(request({ document: d, label: 'Upload' }));
        const complete = object?.size === 16 && object.type === 'video/mp4';
        assert.equal(result.status, complete ? 202 : 409);
        assert.equal(w.counts().debits, complete ? 1 : 0);
    }
    const w = world(), rpc = w.deps.rpc;
    let urls = 0;
    w.deps.signGet = async () => { urls++; };
    w.deps.rpc = (name, args) => name === 'server_render_source' ? { ok: false, code: 'NOT_FOUND' } : rpc(name, args);
    assert.equal((await w.handlers.create(request({ document: d, label: 'Held upload' }))).status, 403);
    assert.equal(urls, 0); assert.equal(w.counts().debits, 0);
});
test('a source the renderer would refuse is refused before the charge, and no link to it is made', async () => {
    const MiB = 1024 * 1024, d = doc();
    for (const [size, status] of [[100 * MiB, 202], [100 * MiB + 1, 400]]) {
        const w = world(), rpc = w.deps.rpc, sign = w.deps.signGet; let urls = 0;
        w.deps.signGet = async key => { urls++; return sign(key); };
        w.deps.rpc = async (name, args) => { const row = await rpc(name, args); return name === 'server_render_source' ? { ...row, size_bytes: size } : row; };
        const response = await w.handlers.create(request({ document: d, label: 'Large source' }));
        assert.equal(response.status, status); assert.equal(w.counts().debits, status === 202 ? 1 : 0);
        if (status === 400) { assert.equal((await response.json()).error, 'render_sources_too_large'); assert.equal(urls, 0); }
    }
    const many = doc(), [first] = Object.values(many.timeline.media).filter(m => m.kind === 'video');
    for (let n = 0; n < 5; n++) { const mediaId = `j-${crypto.randomUUID()}`; many.timeline.media[mediaId] = { ...first, id: mediaId }; }
    const w = world(), rpc = w.deps.rpc;
    w.deps.rpc = async (name, args) => { const row = await rpc(name, args); return name === 'server_render_source' ? { ...row, size_bytes: 100 * MiB } : row; };
    assert.equal((await w.handlers.create(request({ document: many, label: 'Large together' }))).status, 400);
    assert.equal(w.counts().debits, 0);
});
test('a full cleanup backlog cannot crowd live jobs out of recovery', async () => {
    const old = globalThis.fetch, queries = [];
    globalThis.fetch = async input => {
        const url = new URL(input); queries.push(url);
        return Response.json(url.searchParams.get('state') === 'eq.REFUNDED'
            ? Array.from({ length: 25 }, (_, i) => ({ id: `closed-${i}`, state: 'REFUNDED' }))
            : [{ id: ID, state: 'SUBMITTED' }]);
    };
    try {
        const deps = editorServerRenderDeps({ env: {}, cfg: { supabaseUrl: 'https://db.test', serviceRoleKey: 'test' }, r2cfg: {} });
        const jobs = await deps.jobs();
        assert.equal(jobs[0].id, ID); assert.equal(jobs.length, 26);
        assert.equal(queries.length, 2);
        const cleanup = queries.find(u => u.searchParams.get('state') === 'eq.REFUNDED');
        assert.equal(cleanup.searchParams.get('inputs->>cleanup_skipped'), 'is.null');
        assert.equal(cleanup.searchParams.get('deleted_at'), 'is.null');
        assert.equal(cleanup.searchParams.get('limit'), '25');
    } finally { globalThis.fetch = old; }
});
test('admission rollback leaves independently enabled recovery and its heartbeat working', async () => {
    const w = world(); await w.handlers.create(request());
    w.job().created_at = new Date(Date.now() - 46 * 60000).toISOString();
    const env = { EDITOR_RUNTIME_FLAGS: '{"serverRender":"false","serverRenderRecovery":"true"}', RECOVERY_HEALTH_ENABLED: 'true' };
    assert.equal((await editorServerRenderHandlers(w.deps, { enabled: editorFeatureEnabled('EDITOR_SERVER_RENDER_ENABLED', env) }).create(request())).status, 501);
    const beats = [];
    await observeRecovery('editor_server_render', () => sweepEditorServerRender({ deps: w.deps,
        enabled: editorFeatureEnabled('EDITOR_SERVER_RENDER_RECOVERY_ENABLED', env) }), env, async (_name, args) => beats.push(args));
    assert.equal(w.job().state, 'REFUNDED');
    assert.deepEqual(beats, [{ p_task: 'editor_server_render', p_ok: true }]);
});
test('fresh upload grant works after 20 minutes, signs length and non-overwrite, refuses after cancel', async () => {
    const w = world(); await w.handlers.create(request()); w.job().created_at = new Date(Date.now() - 20 * 60000).toISOString();
    const hook = editorServerRenderWebhook(w.deps);
    const grant = await (await hook(await signed({ event: 'upload_grant', size_bytes: 10 }))).json();
    assert.equal(new URL(grant.upload_url).searchParams.get('X-Amz-Expires'), '900');
    assert.equal(new URL(grant.upload_url).searchParams.get('X-Amz-SignedHeaders'), 'content-length;content-type;host;if-none-match');
    assert.equal(grant.headers['If-None-Match'], '*'); assert.equal(grant.headers['Content-Length'], '10');
    await w.handlers.cancel(request(undefined, 'DELETE'));
    assert.equal((await hook(await signed({ event: 'upload_grant', size_bytes: 10 }))).status, 409);
    assert.equal(w.counts().refunds, 1); assert.equal(w.counts().grants, 1);
});
test('done verifies stored bytes and ignores runner user/hash; callback replay is a no-op', async () => {
    const w = world(); await w.handlers.create(request()); const hook = editorServerRenderWebhook(w.deps);
    await hook(await signed({ event: 'upload_grant', size_bytes: 10 }));
    assert.equal((await hook(await signed({ event: 'done', user_id: 'attacker', sha256: 'b'.repeat(64) }))).status, 200);
    assert.equal((await hook(await signed({ event: 'done' }))).status, 200);
    assert.equal(w.calls.filter(([n]) => n === 'finalize_server_render').length, 1);
    assert.equal(w.calls.find(([n]) => n === 'finalize_server_render')[1].p_sha256, 'a'.repeat(64));
    assert.equal((await hook(await signed({ event: 'upload_grant', size_bytes: 10 }))).status, 409);
    assert.equal((await w.handlers.cancel(request(undefined, 'DELETE'))).status, 409);
    assert.equal(w.counts().refunds, 0);
});
test('4K 60 fps output is inspected against the saved request before storage', async () => {
    const w = world(), document = doc(); document.canvas.frame_rate = 60;
    assert.equal((await w.handlers.create(request({ document, label: '4K 60', resolution: '2160p' }))).status, 202);
    w.job().inputs.upload_size = 10;
    w.deps.inspect = async () => ({ width: 3840, height: 2160, seconds: 5, frame_rate: 60 });
    assert.equal((await editorServerRenderWebhook(w.deps)(await signed({ event: 'done' }))).status, 200);
    assert.equal(w.job().state, 'STORED');
    assert.equal(w.calls.find(([name]) => name === 'finalize_server_render')[1].p_frame_rate, 60);
});
test('bad signature is 401 before lookup; failed callbacks and cancel refund once', async () => {
    const w = world(); await w.handlers.create(request()); const hook = editorServerRenderWebhook(w.deps);
    assert.equal((await hook(await signed({ event: 'failed' }, false))).status, 401);
    await hook(await signed({ event: 'failed', error_code: 'runner_failed' }));
    await hook(await signed({ event: 'failed', error_code: 'runner_failed' }));
    await w.handlers.cancel(request(undefined, 'DELETE'));
    assert.equal(w.counts().refunds, 1);
});
test('runner submit failure and oversize output refund, and sweep recovers a lost callback', async () => {
    const w = world(); w.deps.runner.run = async () => ({ ok: false, error: 'runner_400' });
    const failed = await w.handlers.create(request());
    assert.equal(failed.status, 503); assert.equal(w.counts().refunds, 1);
    // A short diagnostic code is returned (never a body or secret) so a refused submit can be traced.
    assert.equal((await failed.json()).detail, 'runner_400');
    const thrown = world(); thrown.deps.runner.run = async () => { throw new TypeError('Invalid URL'); };
    assert.equal((await (await thrown.handlers.create(request())).json()).detail, 'runner_exception_typeerror');
    const v = world(); await v.handlers.create(request());
    assert.equal((await editorServerRenderWebhook(v.deps)(await signed({ event: 'upload_grant', size_bytes: 26214401 }))).status, 400);
    assert.equal(v.counts().refunds, 1);
    const r = world(); await r.handlers.create(request()); r.job().inputs.upload_size = 10;
    await sweepEditorServerRender({ deps: r.deps, enabled: true });
    assert.equal(r.job().state, 'STORED');
});
test('timeout, lost-run and cancel racing inspection cannot deliver after refund', async () => {
    const w = world(); await w.handlers.create(request()); w.job().created_at = new Date(Date.now() - 46 * 60000).toISOString();
    await sweepEditorServerRender({ deps: w.deps, enabled: true }); assert.equal(w.counts().refunds, 1);
    const v = world(); await v.handlers.create(request()); v.job().inputs.upload_size = 10;
    v.deps.inspect = async () => { await v.handlers.cancel(request(undefined, 'DELETE')); return { width: 1920, height: 1080, seconds: 5, frame_rate: 30 }; };
    assert.equal((await finalizeUploadedRender(structuredClone(v.job()), v.deps)).ok, true);
    assert.equal(v.job().state, 'REFUNDED');
    const r = world(); await r.handlers.create(request()); r.job().created_at = new Date(Date.now() - 5 * 60000).toISOString();
    r.deps.runner.states = async () => ({ ok: true, data: { runs: { [ID]: 'unknown' } } });
    const now = Date.now();
    await sweepEditorServerRender({ deps: r.deps, enabled: true, now }); assert.equal(r.counts().refunds, 0);
    await sweepEditorServerRender({ deps: r.deps, enabled: true, now: now + 60000 }); assert.equal(r.counts().refunds, 1);
});
/** One sweep over `jobs`, reported the way worker.js reports it. */
async function reportedSweep(jobs, { rpc, ...overrides }) {
    const refunds = [], beats = [], lines = [], original = console.error;
    const deps = {
        jobs: async () => jobs.filter(j => j.state !== 'REFUNDED').map(j => structuredClone(j)),
        runner: { states: async () => ({ ok: true, data: { runs: {} } }), cancel: async () => ({ ok: true }) },
        rpc: async (name, args) => {
            const answer = await rpc?.(name, args);
            if (answer !== undefined) return answer;
            if (name === 'observe_server_render') return { ok: true, lost: false };
            if (name === 'fail_server_render') {
                const job = jobs.find(j => j.id === args.p_job_id);
                if (job.state === 'REFUNDED') return { ok: true, idempotent: true, state: 'REFUNDED' };
                job.state = 'REFUNDED'; refunds.push(job.id);
                return { ok: true, state: 'REFUNDED' };
            }
            return true;
        },
        ...overrides,
    };
    console.error = (...args) => lines.push(args.join(' '));
    try {
        const result = await observeRecovery('editor_server_render', () => sweepEditorServerRender({ deps, enabled: true }),
            { RECOVERY_HEALTH_ENABLED: 'true' }, async (_name, args) => beats.push(args.p_ok));
        return { result, refunds, beats, lines };
    } finally { console.error = original; }
}
const OTHER = '33333333-3333-4333-8333-333333333333';
const waiting = (id, minutes, inputs = {}) => ({ id, provider: 'concat-render', state: 'SUBMITTED', inputs,
    created_at: new Date(Date.now() - minutes * 60000).toISOString() });
test('a refund that throws reports an unhealthy sweep, still refunds the rest, and is retried once', async () => {
    const jobs = [waiting(ID, 60), waiting(OTHER, 60)];
    const failing = await reportedSweep(jobs, { rpc: async (name, args) => {
        if (name === 'fail_server_render' && args.p_job_id === ID) throw new Error('upstream said sb_secret_value');
    } });
    assert.deepEqual(failing.beats, [false]);
    assert.deepEqual(failing.refunds, [OTHER]);
    assert.deepEqual(failing.result, { checked: 2, refunded: 1, errors: 1 });
    assert.deepEqual(failing.lines, [`[editor-render-sweep] job failed: ${ID} Error`]);

    const next = await reportedSweep(jobs, {});
    assert.deepEqual(next.beats, [true]);
    assert.deepEqual(next.refunds, [ID]);
    assert.deepEqual(next.lines, []);
});
test('a refund the database refuses reports an unhealthy sweep', async () => {
    const { beats, refunds, lines } = await reportedSweep([waiting(ID, 60)], {
        rpc: async name => name === 'fail_server_render' ? { ok: false, code: 'BAD_STATE' } : undefined });
    assert.deepEqual(beats, [false]);
    assert.deepEqual(refunds, []);
    assert.deepEqual(lines, [`[editor-render-sweep] job failed: ${ID} refund_refused`]);
});
test('a job that fails twice in one sweep is counted and logged once', async () => {
    const { result, lines } = await reportedSweep([waiting(ID, 60)], { rpc: async name => {
        if (name === 'fail_server_render') return { ok: false, code: 'BAD_STATE' };
        if (name === 'cleanup_server_render') throw new Error('cleanup failed');
    } });
    assert.equal(result.errors, 1);
    assert.deepEqual(lines, [`[editor-render-sweep] job failed: ${ID} refund_refused`]);
});
test('an uploaded render that storage cannot return is unhealthy and never refunded', async () => {
    const { beats, refunds, lines } = await reportedSweep([waiting(ID, 60, { upload_size: 10 })], {
        get: async () => ({ ok: false, error: 'R2 GET 503' }) });
    assert.deepEqual(beats, [false]);
    assert.deepEqual(refunds, []);
    assert.deepEqual(lines, [`[editor-render-sweep] job failed: ${ID} output_unsettled`]);
});
test('normal outcomes never read as failures', async () => {
    const answering = (rpcName, answer) => ({ rpc: async name => name === rpcName ? answer : undefined });
    for (const [jobs, overrides] of [
        // A callback stored the render between the job read and the refund.
        [[waiting(ID, 60)], answering('fail_server_render', { ok: true, idempotent: true, state: 'STORED' })],
        // An evidence hold owns the file, so cleanup declines.
        [[waiting(ID, 60)], answering('cleanup_server_render', false)],
        // The upload was granted but the file has not arrived yet.
        [[waiting(ID, 10, { upload_size: 10 })], { get: async () => ({ ok: false, error: 'R2 GET 404' }) }],
    ]) {
        const { beats, lines, result } = await reportedSweep(jobs, overrides);
        assert.deepEqual(beats, [true]);
        assert.deepEqual(lines, []);
        assert.equal(result.errors, 0);
    }
});
test('an unreachable runner is logged but healthy, and the timeout still refunds', async () => {
    const cancel = async () => ({ ok: true });
    for (const [states, reason] of [
        [async () => ({ ok: false, error: 'runner_502' }), 'runner_502'],
        [async () => ({ ok: false, error: 'proxy said sb_secret_value' }), 'unspecified'],
        [async () => { throw new TypeError('connect sb_secret_value'); }, 'TypeError'],
    ]) {
        const { beats, refunds, lines } = await reportedSweep([waiting(ID, 60), waiting(OTHER, 10)], { runner: { states, cancel } });
        assert.deepEqual(beats, [true]);
        assert.deepEqual(refunds, [ID]);
        assert.deepEqual(lines, [`[editor-render-sweep] runner states unavailable: ${reason}`]);
    }
});
test('a sweep with no submitted job never asks the runner for states, and still refunds and cleans up', async () => {
    const REFUNDED = '44444444-4444-4444-8444-444444444444';
    const settled = (id, state) => ({ ...waiting(id, 10), state });
    for (const [batch, expected] of [
        [[], { cancelled: [], cleaned: [], refunds: [] }],
        [[settled(ID, 'FAILED'), settled(REFUNDED, 'REFUNDED')], { cancelled: [ID], cleaned: [ID, REFUNDED], refunds: [ID] }],
    ]) {
        const cancelled = [], cleaned = [];
        let asked = 0;
        const { beats, lines, refunds, result } = await reportedSweep(batch, {
            // The default fixture drops REFUNDED rows; production returns those still waiting for cleanup.
            jobs: async () => batch.map(j => structuredClone(j)),
            runner: {
                states: async () => { asked++; return { ok: true, data: { runs: {} } }; },
                cancel: async id => { cancelled.push(id); return { ok: true }; },
            },
            rpc: async (name, args) => { if (name === 'cleanup_server_render') cleaned.push(args.p_job_id); },
        });
        assert.equal(asked, 0);
        assert.deepEqual({ cancelled, cleaned, refunds }, expected);
        assert.deepEqual(result, { checked: batch.length, refunded: expected.refunds.length, errors: 0 });
        assert.deepEqual(beats, [true]);
        assert.deepEqual(lines, []);
    }
});
test('a submitted job is still looked up on the runner, alone', async () => {
    const asked = [];
    await reportedSweep([waiting(ID, 10), { ...waiting(OTHER, 10), state: 'FAILED' }], { runner: {
        states: async ids => { asked.push(ids); return { ok: true, data: { runs: {} } }; }, cancel: async () => ({ ok: true }) } });
    assert.deepEqual(asked, [[ID]]);
});
test('each sweep ignores the other orchestrators, and the editor sweep is off by default', async () => {
    const w = world(); await w.handlers.create(request());
    assert.deepEqual(await sweepEditorServerRender({ deps: w.deps }), { checked: 0, refunded: 0 });
    w.deps.jobs = async () => [{ ...w.job(), provider: 'montage' }, { ...w.job(), provider: 'kie' }];
    assert.equal((await sweepEditorServerRender({ deps: w.deps, enabled: true })).checked, 0);
    const old = globalThis.fetch;
    globalThis.fetch = async () => Response.json([{ provider: 'concat-render', state: 'SUBMITTED', updated_at: '2000-01-01' }]);
    try {
        const cfg = { supabaseUrl: 'https://db.test', serviceRoleKey: 'test' };
        assert.equal((await sweepSteps({ cfg, deps: {} })).checked, 0);
        assert.equal((await sweepMontage({ cfg, deps: {} })).checked, 0);
    } finally { globalThis.fetch = old; }
});
test('runner authenticates, admits one render, and suppresses replay', async () => {
    let release, executions = 0;
    const gate = new Promise(r => { release = r; });
    const handle = runnerHandler({ env: { EDITOR_RENDER_SIGNING_SECRET: secret, EDITOR_RENDER_CALLBACK_URL: 'https://app.test/callback' }, execute: async () => { executions++; await gate; } });
    const send = async id => { const r = await signed({ job_id: id, callback_url: 'https://app.test/callback', calls: [], sources: [] }, true, '/run'); return handle('/run', new Uint8Array(await r.arrayBuffer()), r.headers); };
    try {
        assert.equal((await send(ID)).status, 202);
        assert.equal((await send(ID)).status, 200);
        assert.equal((await send(AUTH)).status, 429);
        assert.equal(executions, 1);
        assert.equal(handle.busy(), true);
        assert.equal((await handle('/run', new Uint8Array(), new Headers())).status, 401);
    } finally { release(); }
    await new Promise(r => setTimeout(r, 20));
    assert.equal(handle.busy(), false, 'idle exit may fire once the render has settled');
});

test('only a verified request resets the idle-exit clock', async () => {
    let touched = 0;
    const handle = runnerHandler({ env: { EDITOR_RENDER_SIGNING_SECRET: secret, EDITOR_RENDER_CALLBACK_URL: 'https://app.test/callback' }, execute: async () => {}, onAuthenticated: () => { touched++; } });
    assert.equal((await handle('/run', new Uint8Array(), new Headers())).status, 401);
    assert.equal(touched, 0);
    const r = await signed({ job_ids: [] }, true, '/runs');
    assert.equal((await handle('/runs', new Uint8Array(await r.arrayBuffer()), r.headers)).status, 200);
    assert.equal(touched, 1);
});

test('an issued strict grant cannot replace bytes before or after finalization', async () => {
    const w = world(); await w.handlers.create(request());
    const hook = editorServerRenderWebhook(w.deps);
    const grant = await (await hook(await signed({ event: 'upload_grant', size_bytes: 10 }))).json();
    // S3's conditional-write contract: the signed precondition is required on
    // each PUT, including replay of a grant issued while the job was live.
    const objects = new Map();
    const put = bytes => {
        assert.equal(grant.headers['If-None-Match'], '*');
        if (objects.has(grant.upload_url)) return 412;
        objects.set(grant.upload_url, bytes); return 200;
    };
    assert.equal(put('original'), 200);
    assert.equal(put('replacement'), 412);
    await hook(await signed({ event: 'done' }));
    assert.equal(put('replacement after finalize'), 412);
    assert.equal(objects.get(grant.upload_url), 'original');
});
test('PUT reply loss retries with a fresh stream; 412 delegates success or refund to Worker inspection', async () => {
    const output = fileURLToPath(new URL('./fixtures/editorServerRender/v2.json', import.meta.url));
    for (const valid of [true, false]) {
        const w = world(); await w.handlers.create(request()); w.job().inputs.upload_size = 10;
        if (!valid) w.deps.inspect = async () => null;
        const hook = editorServerRenderWebhook(w.deps), bodies = [], events = [];
        await uploadRenderedFile(output, { upload_url: 'https://r2.test/output', headers: { 'If-None-Match': '*' } }, {
            signal: new AbortController().signal, wait: async () => {},
            fetchImpl: async (_url, init) => {
                const chunks = []; for await (const chunk of init.body) chunks.push(chunk);
                bodies.push(Buffer.concat(chunks));
                if (bodies.length === 1) throw new TypeError('network reply lost after storing bytes');
                return new Response(null, { status: 412 });
            },
            callback: async payload => { events.push(payload.event); return (await hook(await signed(payload))).json(); },
        });
        assert.equal(bodies.length, 2); assert.deepEqual(bodies[0], bodies[1]);
        assert.deepEqual(events, ['done']);
        assert.equal(w.job().state, valid ? 'STORED' : 'REFUNDED');
        assert.equal(w.counts().refunds, valid ? 0 : 1);
    }
});
test('persistent upload network errors exhaust bounded retries before failure', async () => {
    let attempts = 0, callbacks = 0;
    await assert.rejects(uploadRenderedFile(fileURLToPath(new URL('./fixtures/editorServerRender/v2.json', import.meta.url)), { upload_url: 'https://r2.test/output', headers: {} }, {
        signal: new AbortController().signal, wait: async () => {}, callback: async () => { callbacks++; },
        fetchImpl: async (_url, init) => { for await (const _chunk of init.body) { /* Consume this attempt. */ } attempts++; throw new Error('offline'); },
    }), /offline/);
    assert.equal(attempts, 3); assert.equal(callbacks, 0);
});
test('malformed timeline collections fail before storage or debit', async () => {
    const w = world(), d = doc(); d.timeline.video = {};
    assert.equal((await w.handlers.create(request({ document: d, label: 'Edit' }))).status, 400);
    assert.equal(w.calls.length, 0);
});

test('Library delivery issues no URL when SQL authorization hides a preserved render', async () => {
    const { editorRenderHandlers } = await import('../lib/editorRenderApi.js');
    const config = { APP_ENV: 'development', PUBLIC_HOST: 'http://localhost:3000', NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
        NEXT_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_test', SUPABASE_URL: 'http://127.0.0.1:54321' };
    const previous = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
    Object.assign(process.env, config);
    let signed = 0;
    try {
        const handlers = editorRenderHandlers({ enabled: true, tenant: async () => ({ renders: [] }), signGet: async () => { signed++; },
            r2cfg: { accountId: 'a', accessKeyId: 'b', secretAccessKey: 'c', bucket: 'd' } });
        assert.equal((await handlers.asset(request(undefined, 'GET'), ID)).status, 404);
        assert.equal(signed, 0);
    } finally { for (const [key, value] of Object.entries(previous)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
});
test('call-plan references resolve only from local imports and Concat-created IDs', async () => {
    const { executeCalls } = await import('../services/concat-render/rpc.mjs');
    const { translateEditorRender } = await import('../lib/editorServerRenderTranslate.js');
    const calls = [], tl = doc().timeline;
    const rpc = { outcome: Promise.resolve(), call: async (method, params) => {
        calls.push({ method, params });
        if (method === 'project.create') return { project: { activeTimelineId: 'timeline', timelines: [{ id: 'timeline', tracks: [{ id: 'video' }, { id: 'text' }, { id: 'audio' }] }] } };
        return { createdId: `created-${calls.length}` };
    } };
    await executeCalls(translateEditorRender(tl).calls, rpc, { location: '/scratch', output: '/scratch/output.mp4', files: Object.fromEntries(Object.keys(tl.media).map(id => [id, `/scratch/${id}`])) });
    assert.equal(calls[1].params.file, `/scratch/${Object.keys(tl.media)[0]}`);
    assert.equal(calls.find(c => c.params.command?.op === 'addClip').params.command.mediaId, 'created-2');
    assert.equal(calls.at(-1).params.output, '/scratch/output.mp4');
    assert.equal(JSON.stringify(calls).includes('$ref'), false);
});

test('INVALID_RENDER is a client error', async () => {
    const w = world(), rpc = w.deps.rpc;
    w.deps.rpc = (name, args) => name === 'admit_server_render' ? { ok: false, code: 'INVALID_RENDER' } : rpc(name, args);
    const response = await w.handlers.create(request());
    assert.equal(response.status, 400); assert.equal(w.counts().debits, 0);
});
test('callback signatures cannot cancel an active runner or cross runner paths', async () => {
    let release, signal;
    const gate = new Promise(resolve => { release = resolve; });
    const handle = runnerHandler({ env: { EDITOR_RENDER_SIGNING_SECRET: secret, EDITOR_RENDER_CALLBACK_URL: 'https://app.test/callback' },
        execute: async (_body, options) => { signal = options.signal; await gate; } });
    const send = async (path, req) => handle(path, new Uint8Array(await req.arrayBuffer()), req.headers);
    try {
        assert.equal((await send('/run', await signed({ calls: [], sources: [], callback_url: 'https://app.test/callback' }, true, '/run'))).status, 202);
        assert.equal((await send('/cancel', await signed({ event: 'started' }))).status, 401);
        assert.equal((await send('/cancel', await signed({}, true, '/runs'))).status, 401);
        assert.equal(signal.aborted, false);
        assert.equal((await send('/cancel', await signed({}, true, '/cancel'))).status, 200);
        assert.equal(signal.aborted, true);
    } finally { release(); }
});
test('Worker runner calls sign the exact POST path', async () => {
    const old = globalThis.fetch, paths = [];
    globalThis.fetch = async (url, init) => {
        const path = new URL(url).pathname; paths.push(path);
        assert.equal(await verifyEditorRenderBody(secret, path, init.body, init.headers['x-runner-timestamp'], init.headers['x-runner-signature']), true);
        return Response.json({ ok: true });
    };
    try {
        const deps = editorServerRenderDeps({ env: { EDITOR_RENDER_RUNNER_BASE: 'https://runner.test', EDITOR_RENDER_SIGNING_SECRET: secret, PUBLIC_HOST: 'https://app.test' }, cfg: {}, r2cfg: {} });
        await deps.runner.run({ job_id: ID }); await deps.runner.cancel(ID); await deps.runner.states([ID]);
        assert.deepEqual(paths, ['/run', '/cancel', '/runs']);
    } finally { globalThis.fetch = old; }
});
test('upload grant replay is bounded to four immutable grants', async () => {
    const w = world(); await w.handlers.create(request()); const hook = editorServerRenderWebhook(w.deps);
    for (let i = 0; i < 4; i++) assert.equal((await hook(await signed({ event: 'upload_grant', size_bytes: 10 }))).status, 200);
    assert.equal((await hook(await signed({ event: 'upload_grant', size_bytes: 10 }))).status, 409);
    assert.equal(w.counts().grants, 4);
});
test('unknown observations separated by callbacks or a running response do not refund', async () => {
    const w = world(); await w.handlers.create(request()); const now = Date.now();
    w.job().created_at = new Date(now - 5 * 60000).toISOString();
    let state = 'unknown';
    w.deps.runner.states = async () => ({ ok: true, data: { runs: { [ID]: state } } });
    const hook = editorServerRenderWebhook(w.deps);
    await sweepEditorServerRender({ deps: w.deps, enabled: true, now });
    await hook(await signed({ event: 'started' }));
    await sweepEditorServerRender({ deps: w.deps, enabled: true, now: now + 60000 });
    state = 'running'; await sweepEditorServerRender({ deps: w.deps, enabled: true, now: now + 120000 });
    state = 'unknown'; await sweepEditorServerRender({ deps: w.deps, enabled: true, now: now + 180000 });
    assert.equal(w.counts().refunds, 0);
});
test('recorded spike video durations pass finalize despite shorter AAC streams', async () => {
    const probes = JSON.parse(readFileSync(new URL('./fixtures/editorServerRender/spike-probes.json', import.meta.url)));
    for (const probe of probes) {
        const w = world(); await w.handlers.create(request()); w.job().inputs.upload_size = 10; w.job().inputs.seconds = probe.output_seconds;
        const video = probe.streams.find(stream => stream.codec_type === 'video');
        assert.ok(Number(probe.streams.find(stream => stream.codec_type === 'audio').duration) < Number(video.duration));
        w.deps.inspect = async () => ({ seconds: Number(video.duration), width: video.width, height: video.height, frame_rate: 30 });
        assert.equal((await finalizeUploadedRender(w.job(), w.deps)).ok, true);
        assert.equal(w.job().state, 'STORED');
        assert.equal(w.calls.find(([name]) => name === 'finalize_server_render')[1].p_seconds, probe.output_seconds);
    }
    for (const delta of [0.099, 0.101, -0.101]) {
        const w = world(); await w.handlers.create(request()); w.job().inputs.upload_size = 10;
        w.deps.inspect = async () => ({ seconds: 5 + delta, width: 1920, height: 1080, frame_rate: 30 });
        await finalizeUploadedRender(w.job(), w.deps);
        assert.equal(w.job().state, Math.abs(delta) <= .1 ? 'STORED' : 'REFUNDED');
    }
});
test('closed finalize races and already FAILED/REFUNDED callbacks are processed no-ops', async () => {
    for (const state of ['FAILED', 'REFUNDED', 'race']) {
        const w = world(); await w.handlers.create(request()); w.job().inputs.upload_size = 10;
        if (state === 'race') w.deps.inspect = async () => { w.job().state = 'REFUNDED'; return { seconds: 5, width: 1920, height: 1080, frame_rate: 30 }; };
        else { w.job().state = state; w.deps.get = async () => { throw new Error('must not inspect a closed job'); }; }
        const hook = editorServerRenderWebhook(w.deps);
        assert.equal((await hook(await signed({ event: 'done' }))).status, 200);
        assert.equal((await (await hook(await signed({ event: 'done' }))).json()).duplicate, true);
        assert.equal(w.counts().refunds, 0);
    }
});

test('the runner image copies every lib file its signing imports reach (a missing one crashed the runner on start, 2 Dec 2026)', () => {
    const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
    const copied = new Set(read('services/concat-render/Dockerfile').match(/^COPY lib\/.*$/m)[0].split(/\s+/).slice(1, -1));
    const needed = new Set(), queue = ['lib/editorServerRenderSigning.js'];
    while (queue.length) {
        const file = queue.pop();
        if (needed.has(file)) continue;
        needed.add(file);
        for (const m of read(file).matchAll(/from '\.\/([^']+)'/g)) queue.push(`lib/${m[1]}`);
    }
    for (const file of needed) assert.ok(copied.has(file), `Dockerfile must COPY ${file}`);
    const ignore = read('services/concat-render/Dockerfile.dockerignore');
    for (const file of needed) assert.ok(ignore.includes(`!${file}`), `Dockerfile.dockerignore must allow ${file}`);
});
