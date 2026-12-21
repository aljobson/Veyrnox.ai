import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runMusicVideoDispatch } from '../lib/musicVideoDispatch.js';
import { buildRequest, submitTask, parseEndpoint } from '../packages/adapters/crun.js';
import { SupabaseError } from '../packages/db/supabase-client.js';
import { sweepCrun } from '../lib/crunSweep.js';
import { unclearReplies } from './fixtures/crunRouteRefusals.mjs';

const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test', CRUN_ENABLED: 'true', CRUN_API_KEY: 'test' };
const claim = {
    job_id: '11111111-1111-4111-8111-111111111111', attempt_token: '22222222-2222-4222-8222-222222222222',
    endpoint: 'crun:google/veo3-1-lite-t2v', attempt_count: 0,
    payload: { model: 'google/veo3-1-lite-t2v', input: { prompt: 'a moonlit ocean', duration: 8, resolution: '720p', aspect_ratio: '9:16' } },
};
async function harness(answer, options = {}) {
    const calls = [], boundaries = []; let claimed = false;
    const result = await runMusicVideoDispatch({ ...env, ...options.env }, {
        now: options.now || (() => 0),
        rpc: async (name, args) => {
            calls.push([name, args]);
            if (options.rpc) return options.rpc(name, args, calls);
            if (name === 'claim_music_video_dispatch') {
                if (claimed) return null;
                claimed = true; return options.claim || structuredClone(claim);
            }
            return { ok: true };
        },
        submit: async () => assert.fail('supplier calls are forbidden'),
        boundary: async (job, deps) => {
            boundaries.push([job, deps]);
            if (answer instanceof Error) throw answer;
            return answer;
        },
    });
    return { result, calls, boundaries, evidence: calls.filter(([n]) => n === 'record_music_video_dispatch').map(([, a]) => a) };
}

for (const [answer, outcome] of [
    [{ ok: true, providerJobId: 'accepted-task' }, 'ACCEPTED'],
    [{ outcome: 'not_sent' }, 'DEFERRED'],
    [{ scope: 'deferred', outcome: 'rejected' }, 'DEFERRED'],
    ...['account', 'model', 'circuit'].map(scope => [{ scope, outcome: 'rejected' }, 'READY']),
    [{ scope: 'route', outcome: 'rejected', errorCode: 'provider_route_unavailable' }, 'REJECTED'],
    [{ outcome: 'rejected', errorCode: 'provider_moderation' }, 'REJECTED'],
    [{ outcome: 'unknown' }, 'UNKNOWN'], [undefined, 'UNKNOWN'], [new Error('lost response'), 'UNKNOWN'],
]) test(`boundary ${JSON.stringify(answer)} maps to ${outcome}, one call only`, async () => {
    const out = await harness(answer);
    assert.equal(out.boundaries.length, 1);
    assert.equal(out.evidence[0].p_outcome, outcome);
    assert.equal(out.evidence[0].p_attempt_token, claim.attempt_token);
    if (answer?.errorCode) assert.equal(out.evidence[0].p_failure_code, answer.errorCode);
    if (outcome === 'READY') assert.equal(out.calls.filter(([n]) => n === 'claim_music_video_dispatch').length, 1);
});

for (const [label, answer, options, outcome, evidence] of [
    ['a server error', { outcome: 'unknown', error: 'PRIVATE', errorCode: 'provider_unreachable', httpStatus: 503, bodyCode: 500 }, {}, 'UNKNOWN', ['provider_unreachable', 503, 500, 900]],
    ['our own time limit', { outcome: 'unknown', errorCode: 'provider_timeout' }, {}, 'UNKNOWN', ['provider_timeout', null, null, 900]],
    ['an unknown cause', new Error('PRIVATE'), {}, 'UNKNOWN', ['provider_unspecified', null, null, 900]],
    ['an unrecorded answer', { ok: true, providerJobId: 'task' }, { recordOk: false }, 'ACCEPTED', ['submission_not_recorded', null, null, 900]],
    ['a claim that was never sent', null, { recordOk: false, claim: { ...claim, payload: {} } }, 'REJECTED', ['submission_not_recorded', null, null, null]],
]) test(`the shot alert logs only the safe reason for ${label}`, async (t) => {
    const alerts = []; let clock = 1_000_000, sent = 0, claimed = false;
    t.mock.method(Date, 'now', () => clock);
    t.mock.method(console, 'error', (line) => alerts.push(JSON.parse(line)));
    await runMusicVideoDispatch(env, {
        now: () => 0, submit: async () => assert.fail('supplier calls are forbidden'),
        rpc: async (name) => {
            if (name === 'claim_music_video_dispatch') { if (claimed) return null; claimed = true; return options.claim || structuredClone(claim); }
            if (name === 'record_music_video_dispatch') { clock += 5_000; return { ok: options.recordOk !== false }; }
            return { ok: true };
        },
        boundary: async () => { sent += 1; clock += 900; if (answer instanceof Error) throw answer; return answer; },
    });
    assert.equal(sent, options.claim ? 0 : 1);
    const [reason_code, http_status, body_code, elapsed_ms] = evidence;
    assert.deepEqual(alerts.filter((entry) => entry.event === 'music_video.dispatch_evidence_alert'), [{
        event: 'music_video.dispatch_evidence_alert', job_id: claim.job_id, attempt_token: claim.attempt_token, outcome,
        reason_code, http_status, body_code, elapsed_ms, ...(outcome === 'ACCEPTED' ? { provider_job_id: 'task' } : {}),
    }]);
});

test('boundary receives the frozen contract and mv reservation; actual adapter POST body equals payload', async () => {
    const out = await harness({ ok: true, providerJobId: 'task' });
    const [job, deps] = out.boundaries[0];
    assert.equal(deps.purpose, 'generic.create'); assert.equal(deps.reservationKey, `mv:${claim.attempt_token}`);
    assert.equal(job.provider_endpoint, claim.endpoint);
    assert.deepEqual(buildRequest(parseEndpoint(job.provider_endpoint), job.inputs).body, claim.payload);
    const saved = globalThis.fetch; let paid = 0;
    globalThis.fetch = async (_url, init) => {
        paid += 1; assert.deepEqual(JSON.parse(init.body), claim.payload);
        return Response.json({ code: 200, data: { taskId: 'test-task' } });
    };
    try { await submitTask(job, { apiKey: 'test' }); assert.equal(paid, 1); }
    finally { globalThis.fetch = saved; }
});

test('retries identical evidence twice, never the paid boundary, and stops if recording fails', async () => {
    let records = 0;
    const out = await harness({ ok: true, providerJobId: 'task' }, { rpc: async (name) => {
        if (name === 'claim_music_video_dispatch') return claim;
        if (name === 'record_music_video_dispatch') { records += 1; throw new Error('write unavailable'); }
        return { ok: true };
    } });
    assert.equal(out.boundaries.length, 1); assert.equal(records, 2);
    assert.deepEqual(out.evidence[0], out.evidence[1]); assert.equal(out.result.ok, false);
});

test('a lost evidence acknowledgement can succeed on replay without repeating submit', async () => {
    let claims = 0, records = 0;
    const out = await harness({ ok: true, providerJobId: 'task' }, { rpc: async name => {
        if (name === 'claim_music_video_dispatch') return claims++ ? null : claim;
        if (name === 'record_music_video_dispatch' && records++ === 0) throw new Error('lost ack');
        return { ok: true };
    } });
    assert.equal(records, 2); assert.equal(out.boundaries.length, 1); assert.equal(out.result.ok, true);
});

test('a bad recovery row alerts and counts as failed without stopping other shot submissions', async () => {
    const claims = [claim, { ...claim, job_id: '33333333-3333-4333-8333-333333333333',
        attempt_token: '44444444-4444-4444-8444-444444444444' }];
    const saved = console.error, logs = []; console.error = message => logs.push(JSON.parse(message));
    let claimed = 0;
    try {
        const out = await harness({ ok: true, providerJobId: 'task' }, { rpc: async name => {
            if (name === 'recover_music_video_dispatch') return { ok: false, processed: 2, failed: 1 };
            if (name === 'claim_music_video_dispatch') return claims[claimed++] || null;
            return { ok: true };
        } });
        assert.deepEqual(out.result, { ok: false, submitted: 2, failed: 3 });
        assert.deepEqual(out.boundaries.map(([job]) => job.job_id), claims.map(job => job.job_id));
        assert.deepEqual(out.evidence.map(args => args.p_job_id), claims.map(job => job.job_id));
        assert.ok(out.evidence.every(args => args.p_outcome === 'ACCEPTED'));
        assert.equal(claimed, 3, 'the loop drains available claims despite partial recovery');
        assert.deepEqual(logs.map(log => log.event), Array(3).fill('music_video.dispatch_recovery_partial'));
    } finally { console.error = saved; }
});

test('retry seconds are integer clamped to 1..600', async () => {
    for (const [requested, expected] of [[-5, 1], [900, 600], [1.2, 2], [undefined, 30]]) {
        const out = await harness({ outcome: 'not_sent', retryAfterSeconds: requested });
        assert.equal(out.evidence[0].p_retry_after_seconds, expected);
    }
});

test('service credentials suffice for recovery and purge even with submission disabled', async () => {
    for (const override of [{ CRUN_ENABLED: 'false' }, { CRUN_API_KEY: '' }]) {
        const out = await harness(null, { env: override });
        assert.deepEqual(out.calls.map(([n]) => n), ['recover_music_video_dispatch', 'purge_music_video_quotes']);
        assert.equal(out.boundaries.length, 0);
    }
    const out = await harness(null, { env: { SUPABASE_SERVICE_ROLE_KEY: '' } });
    assert.equal(out.calls.length, 0);
});

test('missing PostgREST functions quietly skip during rollout (thrown and returned errors)', async () => {
    const saved = console.error; const logs = []; console.error = (...args) => logs.push(args);
    try {
        for (const missingAt of ['recover_music_video_dispatch', 'purge_music_video_quotes', 'claim_music_video_dispatch', 'record_music_video_dispatch']) {
            for (const throws of [true, false]) {
                const out = await harness({ ok: true, providerJobId: 'task' }, { rpc: async name => {
                    if (name === missingAt) {
                        if (throws) throw new SupabaseError('missing', { status: 404, body: { code: 'PGRST202' } });
                        return { code: 'PGRST202' };
                    }
                    return name === 'claim_music_video_dispatch' ? claim : { ok: true };
                } });
                assert.equal(out.result.skipped, 'migration_missing');
            }
        }
        assert.deepEqual(logs, []);
    } finally { console.error = saved; }
});

test('held claims, malformed payloads and adapter contract drift never reach the boundary', async () => {
    for (const changed of [{ held: true }, { ...claim, payload: { ...claim.payload, input: { ...claim.payload.input, duration: 9 } } },
        { ...claim, attempt_token: 'bad' }, { ...claim, endpoint: 'crun:suno/music-generate' }]) {
        const out = await harness(null, { claim: changed }); assert.equal(out.boundaries.length, 0);
    }
});

// 0727: the Hailuo and Wan shots are built by the database (private.mv716_payload) exactly as lib/crunVideoTwins.js builds them.
const HAILUO = { ...claim, endpoint: 'crun:minimax/hailuo-02',
    payload: { model: 'minimax/hailuo-02', input: { prompt: 'neon\ncity', duration: 6, resolution: '768P', prompt_optimizer: false } } };
const WAN = { ...claim, endpoint: 'crun:wan/2-5-preview-t2v',
    payload: { model: 'wan/2-5-preview-t2v', input: { prompt: 'neon\ncity', duration: 5, resolution: '720P', aspect_ratio: '9:16', prompt_extend: false, shot_type: 'single' } } };

test('0727: a Crun Hailuo shot goes out with its prompt only and a Crun Wan shot with its shape', async () => {
    const hailuo = await harness({ ok: true, providerJobId: 'task' }, { claim: HAILUO });
    assert.deepEqual(hailuo.boundaries.map(([job]) => job), [{ job_id: claim.job_id, provider_endpoint: 'crun:minimax/hailuo-02', inputs: { prompt: 'neon\ncity' } }]);
    const wan = await harness({ ok: true, providerJobId: 'task' }, { claim: WAN });
    assert.deepEqual(wan.boundaries.map(([job]) => job), [{ job_id: claim.job_id, provider_endpoint: 'crun:wan/2-5-preview-t2v', inputs: { prompt: 'neon\ncity', aspect_ratio: '9:16' } }]);
    for (const out of [hailuo, wan]) assert.equal(out.evidence[0].p_outcome, 'ACCEPTED');
    assert.deepEqual(buildRequest({ model: 'minimax/hailuo-02' }, { prompt: 'neon\ncity' }).body, HAILUO.payload);
    assert.deepEqual(buildRequest({ model: 'wan/2-5-preview-t2v' }, { prompt: 'neon\ncity', aspect_ratio: '9:16' }).body, WAN.payload);
});

test('0727: a Hailuo shot with a shape, a Wan shot without one, or either one drifted is refused before any call', async () => {
    const input = (base, change) => ({ ...base, payload: { ...base.payload, input: { ...base.payload.input, ...change } } });
    for (const changed of [
        input(HAILUO, { aspect_ratio: '16:9' }), input(HAILUO, { duration: '6' }), input(HAILUO, { prompt_optimizer: true }),
        input(HAILUO, { prompt: ' neon' }), input(WAN, { aspect_ratio: undefined }), input(WAN, { aspect_ratio: '1:1' }),
        input(WAN, { resolution: '720p' }), input(WAN, { nsfw_checker: true }),
        { ...WAN, endpoint: 'crun:minimax/hailuo-02' }, { ...HAILUO, endpoint: 'market:hailuo/02-text-to-video-standard' },
    ]) {
        const out = await harness(null, { claim: changed });
        assert.equal(out.boundaries.length, 0, JSON.stringify(changed.payload));
        assert.equal(out.evidence[0]?.p_failure_code, 'dispatch_payload_invalid');
    }
});

test('loop has both twenty-claim and time limits', async () => {
    const out = await harness({ ok: true, providerJobId: 'task' }, { rpc: async name => name === 'claim_music_video_dispatch' ? claim : { ok: true } });
    assert.equal(out.boundaries.length, 20);
    let clock = 0;
    const timed = await harness(null, { now: () => clock++ * 45000 });
    assert.equal(timed.boundaries.length, 0);
});

test('shot-shaped rows use normal Crun polling and creation-time timeout; completion never resubmits', async () => {
    const saved = globalThis.fetch; const seen = [], urls = [];
    const now = new Date();
    const job = { id: claim.job_id, user_id: 'owner', credits: 5, state: 'SUBMITTED', provider: 'crun',
        provider_job_id: 'shot-task', model_id: 'veo-3.1-lite-kie', created_at: new Date(+now - 46 * 60000).toISOString() };
    globalThis.fetch = async url => {
        urls.push(new URL(url));
        return Response.json(String(url).includes('/model_routes') ? [{ model_id: job.model_id, endpoint: claim.endpoint }] : [job]);
    };
    try {
        const result = await sweepCrun({ cfg: { supabaseUrl: env.SUPABASE_URL, serviceRoleKey: 'test' },
            r2cfg: { accountId: 'test', accessKeyId: 'test', secretAccessKey: 'test', bucket: 'test' }, apiKey: 'test', now,
            pace: async () => true, read: async id => { assert.equal(id, 'shot-task'); return { ok: true, state: 'pending' }; },
            complete: async args => { seen.push(args); return { status: 200 }; } });
        assert.equal(result.applied, 1);
        assert.equal(urls.find(u => u.pathname.endsWith('/jobs')).searchParams.get('model_id'), 'in.(veo-3.1-lite-kie)');
        assert.equal(seen[0].outcome.errorCode, 'provider_timeout'); assert.equal(seen[0].source, 'crun');
    } finally { globalThis.fetch = saved; }
    for (const file of ['crunSweep.js', 'providerCompletion.js']) {
        const source = readFileSync(new URL(`../lib/${file}`, import.meta.url), 'utf8');
        assert.doesNotMatch(source, /submitWithFailover\(|submitTask\(|submitCrunAtBoundary\(/);
    }
});

test('a shot discovered through its Crun route fails and refunds through real completion without resubmission', async () => {
    const saved = globalThis.fetch, routesEnabled = process.env.SUPPLIER_ROUTES_ENABLED;
    const calls = [], unexpected = []; let reads = 0, routeReads = 0, jobReads = 0;
    const now = new Date();
    const job = { id: claim.job_id, user_id: 'owner', credits: 5, state: 'SUBMITTED', provider: 'crun',
        provider_job_id: 'failed-shot-task', model_id: 'veo-3.1-lite-kie', created_at: now.toISOString() };
    process.env.SUPPLIER_ROUTES_ENABLED = 'true';
    globalThis.fetch = async (url, init = {}) => {
        const u = new URL(url);
        if (u.origin === env.SUPABASE_URL) {
            if (u.pathname === '/rest/v1/model_routes') {
                routeReads += 1;
                assert.equal(u.searchParams.get('supplier'), 'eq.crun');
                assert.equal(u.searchParams.get('limit'), '1000');
                return Response.json([{ model_id: job.model_id, supplier: 'crun', state: 'active', endpoint: claim.endpoint }]);
            }
            if (u.pathname === '/rest/v1/jobs') {
                jobReads += 1;
                assert.equal(u.searchParams.get('provider'), 'eq.crun');
                assert.equal(u.searchParams.get('provider_job_id'), 'not.is.null');
                assert.equal(u.searchParams.get('state'), 'in.(SUBMITTED,SUCCEEDED,FAILED)');
                assert.equal(u.searchParams.get('model_id'), 'in.(veo-3.1-lite-kie)');
                return Response.json([job]);
            }
            const name = u.pathname.split('/rpc/')[1];
            if (['job_failed', 'mark_job_attempt_outcome', 'ledger_refund'].includes(name)) {
                calls.push({ name, args: JSON.parse(init.body) });
                return Response.json({ ok: true });
            }
            if (u.pathname === '/rest/v1/webhook_events') {
                if (init.method === 'POST') return Response.json([{ id: 'event' }], { status: 201 });
                if (init.method === 'PATCH') { calls.push({ name: 'processed' }); return new Response(null, { status: 204 }); }
            }
        }
        unexpected.push(String(url));
        throw new Error('Unexpected request: no supplier submit or failover is permitted');
    };
    try {
        const result = await sweepCrun({ cfg: { supabaseUrl: env.SUPABASE_URL, serviceRoleKey: 'test' },
            r2cfg: { accountId: 'test', accessKeyId: 'test', secretAccessKey: 'test', bucket: 'test' }, apiKey: 'test', now,
            pace: async () => true, read: async id => {
                reads += 1; assert.equal(id, job.provider_job_id);
                return { ok: true, state: 'fail', errorCode: 'provider_task_failed' };
            } });
        assert.deepEqual(result, { checked: 1, applied: 1, pending: 0, errors: 0 });
        assert.equal(routeReads, 1); assert.equal(jobReads, 1); assert.equal(reads, 1);
        assert.deepEqual(unexpected, []);
        assert.deepEqual(calls, [
            { name: 'job_failed', args: { p_provider_job_id: job.provider_job_id, p_provider: 'crun', p_error_code: 'provider_task_failed' } },
            { name: 'mark_job_attempt_outcome', args: { p_provider: 'crun', p_supplier_job_id: job.provider_job_id, p_outcome: 'failed' } },
            { name: 'ledger_refund', args: { p_job_id: job.id, p_user_id: job.user_id, p_credits: 5, p_reason: 'refund:provider_failed' } },
            { name: 'processed' },
        ]);
    } finally {
        globalThis.fetch = saved;
        if (routesEnabled === undefined) delete process.env.SUPPLIER_ROUTES_ENABLED;
        else process.env.SUPPLIER_ROUTES_ENABLED = routesEnabled;
    }
});

test('minute Worker invokes dispatch outside the supplier condition with its own catch', () => {
    const source = readFileSync(new URL('../worker.js', import.meta.url), 'utf8');
    const start = source.indexOf('runMusicVideoDispatch(env).catch(');
    assert.ok(start > source.indexOf("event.cron === '* * * * *'"));
    assert.ok(start < source.indexOf("...(env.CRUN_ENABLED === 'true' ? [sweepCrun("));
});

test('an HTTP 505 refusal sends the shot once and ends the run, even when more shots wait', async (t) => {
    let sent = 0, claims = 0; const records = [];
    t.mock.method(globalThis, 'fetch', async () => { sent += 1; return Response.json({ code: 505, message: 'PRIVATE' }, { status: 505 }); });
    const result = await runMusicVideoDispatch(env, { now: () => 0, rpc: async (name, args) => {
        if (name === 'claim_music_video_dispatch') { claims += 1; return structuredClone(claim); }
        if (name === 'record_music_video_dispatch') records.push(args);
        return { ok: true };
    } });
    assert.deepEqual([sent, claims, records.length], [1, 1, 1]);
    assert.deepEqual([records[0].p_outcome, records[0].p_failure_code, records[0].p_provider_job_id],
        ['REJECTED', 'provider_route_unavailable', null]);
    assert.deepEqual(result, { ok: true, submitted: 1, failed: 0 });
});

test('a 455 or 505 that could describe work holds the shot: one send, no refund', async (t) => {
    for (const body of [...unclearReplies(455), ...unclearReplies(505)]) {
        let sent = 0, claims = 0; const records = [];
        t.mock.method(globalThis, 'fetch', async () => { sent += 1; return Response.json(body, { status: body.code }); });
        await runMusicVideoDispatch(env, { now: () => 0, rpc: async (name, args) => {
            if (name === 'claim_music_video_dispatch') { claims += 1; return claims === 1 ? structuredClone(claim) : { ok: false, code: 'EMPTY' }; }
            if (name === 'record_music_video_dispatch') records.push(args.p_outcome);
            return { ok: true };
        } });
        assert.deepEqual([sent, records], [1, ['UNKNOWN']], JSON.stringify(body));
    }
});
