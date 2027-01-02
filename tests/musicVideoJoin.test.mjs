import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { measureMusicVideoShot, runMusicVideoJoins } from '../lib/musicVideoJoin.js';
import { buildMusicVideoTimeline } from '../lib/musicVideoTimeline.js';
import { validProjectDocument } from '../lib/projectDocument.js';
import { translateEditorRender, outputByteLimit } from '../lib/editorServerRenderTranslate.js';
import { editorServerRenderHandlers, finalizeUploadedRender } from '../lib/editorServerRender.js';
import { sweepEditorServerRender } from '../lib/editorServerRenderSweep.js';
import { editorServerRenderWebhook } from '../lib/editorServerRenderWebhook.js';
import { signEditorRenderBody, CALLBACK_PATH } from '../lib/editorServerRenderSigning.js';

const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test', PUBLIC_HOST: 'https://app.test',
    EDITOR_SERVER_RENDER_ENABLED: 'true', EDITOR_SERVER_RENDER_RECOVERY_ENABLED: 'true',
    EDITOR_RENDER_RUNNER_BASE: 'https://runner.test', EDITOR_RENDER_SIGNING_SECRET: 'test-secret' };
const fixture = (seconds = 15) => ({ request_id: randomUUID(), join_job_id: randomUUID(), auth_id: randomUUID(),
    length_seconds: seconds, start_ms: 1234, song_duration_ms: 60000, aspect: '9:16', resolution: '720p',
    shots: Array.from({ length: Math.ceil(seconds / 8) }, () => ({ job_id: randomUUID(), r2_key: randomUUID(), size_bytes: 4 })),
    song: { job_id: randomUUID(), r2_key: 'song', size_bytes: 100 } });
for (const seconds of [5, 15, 30]) test(`exact ${seconds}s: muted contiguous shots, real media frames, one trimmed song`, () => {
    const join = fixture(seconds), built = buildMusicVideoTimeline(join, join.shots.map(() => 8));
    const tl = built.document.timeline;
    assert.equal(built.seconds, seconds); assert.equal(validProjectDocument(built.document, join.request_id), true);
    assert.equal(translateEditorRender(tl, { resolution: '720p', frameRate: 30 }).seconds, seconds);
    assert.equal(tl.video.reduce((n, c) => n + c.len, 0), seconds * 30);
    assert.ok(tl.video.every(c => c.volume === 0 && c.in === 0 && c.transition === 0));
    assert.equal(tl.audio.length, 1); assert.equal(tl.audio[0].len, seconds * 30); assert.equal(tl.audio[0].in, 37);
    assert.equal(tl.media[tl.video[0].mediaId].frames, 240);
});
test('short shot uses real frame count; at most one second missing is accepted', () => {
    const join = fixture(), built = buildMusicVideoTimeline(join, [7.1, 7.1]);
    assert.equal(built.seconds, 14.2); assert.deepEqual(built.document.timeline.video.map(c => c.len), [213, 213]);
    assert.equal(buildMusicVideoTimeline(join, [7, 7]).seconds, 14);
    assert.equal(buildMusicVideoTimeline(join, [6.9, 7]).error, 'music_video_shots_too_short');
    assert.equal(buildMusicVideoTimeline(join, [null, 8]).error, 'music_video_shot_unmeasurable');
    assert.equal(buildMusicVideoTimeline(join, [0, 8]).error, 'music_video_shot_unmeasurable');
});
test('long footage declares its full real length; the translator sets the clip length absolutely (5 s)', () => {
    const built = buildMusicVideoTimeline(fixture(5), [9]);
    assert.equal(Object.values(built.document.timeline.media)[0].frames, 270);
    const trims = translateEditorRender(built.document.timeline).calls.filter(c => c.params.command?.op === 'trimClip').map(c => c.params.command.delta);
    assert.equal(trims[0], -86400);
    assert.ok(Math.abs(trims[1] + 1 / 60 - 5) < 1e-9);
});
test('song edge clamps both video and audio; no clip exceeds song frames', () => {
    const join = { ...fixture(5), start_ms: 55000, song_duration_ms: 59999 };
    const built = buildMusicVideoTimeline(join, [8]), tl = built.document.timeline;
    assert.equal(built.seconds, 149 / 30); assert.equal(tl.video[0].len, 149);
    assert.equal(tl.audio[0].in + tl.audio[0].len, tl.media[tl.audio[0].mediaId].frames);
});
test('stored MP4 fixture measures real visual coverage', async () => {
    const bytes = await readFile(new URL('./fixtures/editor-render-360p30.mp4', import.meta.url));
    const seconds = await measureMusicVideoShot(bytes);
    assert.ok(Number.isFinite(seconds) && seconds > 0);
});
test('malformed shot bytes are unmeasurable, never borrowed container duration', async () => {
    assert.equal(await measureMusicVideoShot(new Uint8Array(32)), null);
});
async function harness(options = {}) {
    const join = options.join || fixture(), calls = [], runs = [], reads = [], heads = [];
    let active = 0;
    const deps = {
        rpc: async (name, args) => {
            calls.push([name, args]);
            if (options.rpc) { const override = await options.rpc(name, args); if (override !== undefined) return override; }
            return name === 'music_video_next_join' ? join : { ok: true };
        },
        get: async key => {
            reads.push(key); assert.equal(active++, 0, 'only one object being read');
            if (options.readError) throw new TypeError('fetch failed');
            if (options.get) return options.get(key);
            return { ok: true, response: new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(4)); c.close(); } })) };
        },
        measure: async () => { active--; return Object.hasOwn(options, 'seconds') ? options.seconds : 8; },
        head: async key => {
            heads.push(key);
            if (options.head) return options.head(key);
            const source = [...join.shots, join.song].find(row => row.r2_key === key);
            return { ok: true, response: new Response(null, { headers: { 'content-length': String(source.size_bytes) } }) };
        },
        signGet: options.signGet || (async key => ({ url: `https://signed.test/${key}` })),
        runner: { run: async body => { runs.push(body); if (options.throwRunner) throw new Error('transport'); return options.answer || { ok: true }; },
            cancel: async id => calls.push(['cancel', id]) },
    };
    const result = await runMusicVideoJoins({ ...env, ...options.env }, deps);
    return { join, result, calls, runs, reads, heads };
}
test('one start per minute, all shots read sequentially, signer sources match media IDs', async () => {
    const out = await harness({ join: fixture(30) });
    assert.equal(out.result.started, 1); assert.equal(out.runs.length, 1);
    assert.equal(out.calls.filter(([n]) => n === 'music_video_next_join').length, 1);
    const start = out.calls.find(([n]) => n === 'music_video_start_join')[1];
    assert.equal(out.reads.length, 4); assert.equal(start.p_seconds, 30);
    assert.deepEqual(out.runs[0].sources.map(s => s.id).sort(), Object.keys(start.p_document.timeline.media).sort());
    assert.ok(out.runs[0].sources.every(s => s.url.startsWith('https://signed.test/')));
    assert.equal(out.calls[0][0], 'music_video_settle_joins');
});
test('the join tells the renderer to put the exact song segment on the finished video', async () => {
    const join = fixture(30), out = await harness({ join });
    assert.deepEqual(out.runs[0].audio_mux, { source_id: `j-${join.song.job_id}`, in_seconds: 37 / 30, len_seconds: 30 });
    assert.ok(out.runs[0].sources.some(s => s.id === out.runs[0].audio_mux.source_id), 'the named source is one of the downloads');
});
test('the chosen render quality reaches the renderer', async () => {
    const out = await harness({ join: { ...fixture(), resolution: '1080p' } });
    assert.equal(out.result.started, 1);
    assert.equal(out.runs[0].calls[0].method, 'project.create');
    assert.equal(out.runs[0].calls[0].params.video.width, 1080);
    assert.equal(out.runs[0].calls[0].params.video.height, 1920);
});
test('a pre-quality join defaults to the original 720p renderer', async () => {
    const join = fixture(); delete join.resolution;
    const out = await harness({ join });
    assert.equal(out.result.started, 1);
    assert.equal(out.runs[0].calls[0].params.video.width, 720);
    assert.equal(out.runs[0].calls[0].params.video.height, 1280);
});
test('busy releases for 120 seconds; ordinary launch failures refund, cancel and clean', async () => {
    const busy = await harness({ answer: { ok: false, error: 'render_busy' } });
    assert.equal(busy.calls.at(-1)[0], 'music_video_release_join'); assert.equal(busy.calls.at(-1)[1].p_retry_seconds, 120);
    assert.ok(!busy.calls.some(([n]) => n === 'fail_server_render' || n === 'cancel'));
    assert.equal(busy.result.held, true, 'a busy renderer is asked again next minute');
    for (const options of [{ answer: { ok: false, error: 'other' } }, { throwRunner: true }]) {
        const out = await harness(options);
        assert.deepEqual(out.calls.slice(-3).map(([n]) => n), ['fail_server_render', 'cancel', 'cleanup_server_render']);
        assert.equal(out.result.failed, 1, 'an outage refunds one order a minute, not one every few seconds');
    }
});
for (const seconds of [null, 1]) test(`unrenderable shots (${seconds}) refund waiting join without runner`, async () => {
    const out = await harness({ seconds });
    assert.equal(out.runs.length, 0); assert.equal(out.calls.at(-1)[0], 'music_video_fail_waiting_join');
});
test('invalid document uses the waiting refund path', async () => {
    const out = await harness({ join: { ...fixture(), aspect: 'invalid' } });
    assert.equal(out.calls.at(-1)[1].p_error_code, 'music_video_document_invalid'); assert.equal(out.runs.length, 0);
});
test('an invalid output resolution uses the waiting refund path', async () => {
    const out = await harness({ join: { ...fixture(), resolution: '4k' } });
    assert.equal(out.calls.at(-1)[1].p_error_code, 'music_video_document_invalid'); assert.equal(out.runs.length, 0);
});
test('R2 transport/stream failure waits, without a refund or start', async () => {
    const out = await harness({ readError: true }); assert.equal(out.result.skipped, 'source_read_unavailable');
    assert.deepEqual(out.calls.map(([n]) => n), ['music_video_settle_joins', 'music_video_next_join', 'music_video_defer_join']);
});
for (const key of ['EDITOR_SERVER_RENDER_ENABLED', 'EDITOR_SERVER_RENDER_RECOVERY_ENABLED', 'EDITOR_RENDER_RUNNER_BASE', 'EDITOR_RENDER_SIGNING_SECRET']) {
    test(`${key} absent/off still settles`, async () => {
        const out = await harness({ env: { [key]: '' } });
        assert.deepEqual(out.calls.map(([n]) => n), ['music_video_settle_joins']); assert.equal(out.runs.length, 0);
    });
}
test('no service credentials does nothing; missing migration quietly skips returned and thrown errors', async () => {
    assert.equal((await harness({ env: { SUPABASE_SERVICE_ROLE_KEY: '' } })).calls.length, 0);
    for (const rpc of [async () => ({ code: 'PGRST202' }), async () => { throw { body: { code: 'PGRST202' } }; }]) {
        assert.equal((await harness({ rpc })).result.skipped, 'migration_missing');
    }
});
test('deadline crossed after selection settles again and never calls runner; losing a start also never launches', async () => {
    for (const code of ['JOIN_EXPIRED', 'JOIN_NOT_READY', 'RENDER_LIMIT', 'INVALID_RENDER']) {
        const out = await harness({ rpc: async name => name === 'music_video_start_join' ? { ok: false, code } : undefined });
        assert.equal(out.runs.length, 0);
        assert.equal(out.calls.filter(([n]) => n === 'music_video_settle_joins').length, code === 'JOIN_EXPIRED' ? 2 : 1);
        assert.equal(out.calls.filter(([n]) => n === 'music_video_defer_join').length, code === 'JOIN_EXPIRED' ? 0 : 1);
    }
});
for (const source of ['shot', 'song']) for (const failure of ['404', 'size_mismatch', 'invalid_size']) {
    test(`${source} ${failure} refunds through the waiting path once and never starts`, async () => {
        const join = fixture(); let state = 'DEBITED', refunds = 0;
        const rpc = async name => {
            if (name === 'music_video_next_join') return state === 'DEBITED' ? join : null;
            if (name === 'music_video_fail_waiting_join') {
                const idempotent = state === 'REFUNDED';
                if (!idempotent) { state = 'REFUNDED'; refunds++; }
                return { ok: true, idempotent };
            }
        };
        const options = { join, rpc };
        if (source === 'shot') {
            if (failure === 'size_mismatch') options.head = async () => ({ ok: true,
                response: new Response(null, { headers: { 'content-length': '3' } }) });
            if (failure === 'invalid_size') join.shots[0].size_bytes = 52428801;
            else options.get = async () => failure === '404' ? { ok: false, error: 'R2 GET 404' }
                : { ok: true, response: new Response(new Uint8Array(3)) };
        } else options.head = async () => failure === '404' ? { ok: false, status: 404 }
            : { ok: true, response: new Response(null, { headers: { 'content-length': failure === 'invalid_size' ? 'bad' : '99' } }) };
        const first = await harness(options), second = await harness(options);
        assert.equal(refunds, 1); assert.equal(first.runs.length + second.runs.length, 0);
        assert.equal(first.calls.at(-1)[0], 'music_video_fail_waiting_join');
        assert.equal(first.calls.at(-1)[1].p_error_code, `music_video_source_${failure === '404' ? 'missing' : failure}`);
        assert.equal(first.calls.some(([name]) => name === 'music_video_defer_join'), false);
    });
}
for (const get of [
    async () => ({ ok: false, status: 503 }),
    async () => ({ ok: false, error: 'R2 GET transport: TypeError' }),
    async () => ({ ok: true, response: new Response(new ReadableStream({ start(c) { c.error(new TypeError('terminated')); } })) }),
]) test('genuine storage transport failures defer without refunding', async () => {
    const out = await harness({ get });
    assert.equal(out.calls.at(-1)[0], 'music_video_defer_join');
    assert.equal(out.calls.at(-1)[1].p_retry_seconds, 120); assert.equal(out.runs.length, 0);
});
for (const [label, get] of [
    ['GET 401', async () => ({ ok: false, error: 'R2 GET 401' })],
    ['GET 403', async () => ({ ok: false, error: 'R2 GET 403' })],
    ['R2 not configured', async () => ({ ok: false, error: 'R2 not configured' })],
    ['unknown error', async () => { throw new Error('unexpected read failure'); }],
    ['unverified size error', async () => { throw new Error('size_mismatch'); }],
    ['unknown result', async () => undefined],
]) test(`${label} defers and never refunds the waiting join`, async () => {
    const out = await harness({ get });
    assert.equal(out.calls.at(-1)[0], 'music_video_defer_join');
    assert.equal(out.calls.at(-1)[1].p_retry_seconds, 120);
    assert.equal(out.calls.some(([name]) => name === 'music_video_fail_waiting_join'), false);
    assert.equal(out.runs.length, 0);
});
for (const length of ['4', null, 'bad']) test(`GET size mismatch with HEAD length ${length} defers without refund`, async () => {
    const join = fixture();
    const out = await harness({ join, get: async () => ({ ok: true, response: new Response(new Uint8Array(3)) }),
        head: async () => ({ ok: true, response: new Response(null, { headers: length === null ? {} : { 'content-length': length } }) }) });
    assert.deepEqual(out.heads, [join.shots[0].r2_key], 'confirm the affected shot with exactly one HEAD');
    assert.equal(out.calls.at(-1)[0], 'music_video_defer_join');
    assert.equal(out.calls.some(([name]) => name === 'music_video_fail_waiting_join'), false);
    assert.equal(out.runs.length, 0);
});
for (const head of [async () => ({ ok: false, status: 403 }), async () => { throw new Error('HEAD unavailable'); }]) {
    test('GET size mismatch with an unavailable HEAD defers without refund', async () => {
        const out = await harness({ get: async () => ({ ok: true, response: new Response(new Uint8Array(3)) }), head });
        assert.equal(out.heads.length, 1);
        assert.equal(out.calls.at(-1)[0], 'music_video_defer_join');
        assert.equal(out.calls.some(([name]) => name === 'music_video_fail_waiting_join'), false);
        assert.equal(out.runs.length, 0);
    });
}
for (const kind of ['shot transport', 'song transport', 'shot signer', 'song signer', 'RENDER_LIMIT', 'INVALID_RENDER', 'JOIN_NOT_READY', 'start transport']) {
    test(`oldest join with persistent ${kind} yields to younger join on the next tick`, async () => {
        const first = fixture(), second = fixture();
        const queue = [first, second], waiting = new Set(queue.map(j => j.join_job_id)), retry = new Map(); let now = 0, current;
        const rpc = async (name, args) => {
            if (name === 'music_video_next_join') return queue.find(j => waiting.has(j.join_job_id) && (retry.get(j.join_job_id) || 0) <= now) || null;
            if (name === 'music_video_defer_join') { retry.set(args.p_join_job_id, now + args.p_retry_seconds); return { ok: true }; }
            if (name === 'music_video_start_join') {
                if (args.p_join_job_id === first.join_job_id && kind === 'start transport') throw new TypeError('fetch failed');
                if (args.p_join_job_id === first.join_job_id && ['RENDER_LIMIT', 'INVALID_RENDER', 'JOIN_NOT_READY'].includes(kind)) return { ok: false, code: kind };
                waiting.delete(args.p_join_job_id); return { ok: true };
            }
        };
        const tick = async join => {
            current = join;
            return harness({ join, rpc,
                get: async () => {
                    if (current === first && kind === 'shot transport') throw new TypeError('fetch failed');
                    return { ok: true, response: new Response(new Uint8Array(4)) };
                },
                head: async () => {
                    if (current === first && kind === 'song transport') return { ok: false, error: 'R2 GET transport: TimeoutError' };
                    return { ok: true, response: new Response(null, { headers: { 'content-length': '100' } }) };
                },
                signGet: async key => {
                    if (current === first && ((kind === 'shot signer' && key !== first.song.r2_key) || (kind === 'song signer' && key === first.song.r2_key))) throw new Error('signer unavailable');
                    return { url: `https://signed.test/${key}` };
                },
            });
        };
        const blocked = await tick(first);
        assert.equal(blocked.runs.length, 0); assert.equal(retry.get(first.join_job_id), 120);
        now = 60; const younger = await tick(second);
        assert.equal(younger.runs.length, 1); assert.equal(younger.runs[0].job_id, second.join_job_id);
        now = 120; const again = await tick(first);
        assert.equal(again.runs.length, 0); assert.equal(retry.get(first.join_job_id), 240);
    });
}
test('deferral encountering expiry settles instead; a missing retry RPC quietly skips', async () => {
    const expired = await harness({ readError: true, rpc: async name => name === 'music_video_defer_join' ? { ok: false, code: 'JOIN_EXPIRED' } : undefined });
    assert.equal(expired.calls.at(-1)[0], 'music_video_settle_joins');
    for (const throws of [false, true]) {
        const absent = await harness({ readError: true, rpc: async name => {
            if (name === 'music_video_defer_join') {
                if (throws) throw { code: 'PGRST202' };
                return { code: 'PGRST202' };
            }
        } });
        assert.equal(absent.result.skipped, 'migration_missing');
    }
});
test('50 MiB is music-only; editor cancel refusal is 409 without cancellation or cleanup', async () => {
    assert.equal(outputByteLimit('720p'), 26214400); assert.equal(outputByteLimit('1080p'), 26214400);
    assert.equal(outputByteLimit('2160p'), 52428800);
    for (const inputs of [{ music_video: true }, { music_video: 'true' }, { kind: 'music-video-join' }]) assert.equal(outputByteLimit('720p', inputs), 52428800);
    const calls = [], join = fixture();
    const h = editorServerRenderHandlers({ rpc: async name => { calls.push(name); return name === 'get_user_job'
        ? { ok: true, provider: 'concat-render', state: 'SUBMITTED' } : { ok: false, code: 'NOT_CANCELLABLE' }; },
    runner: { cancel: () => assert.fail('must not cancel') } });
    const response = await h.cancel(new Request(`https://app.test/api/v1/editor/server-render?job_id=${join.join_job_id}`,
        { method: 'DELETE', headers: { 'x-veyrnox-auth-id': join.auth_id, 'x-request-id': randomUUID() } }));
    assert.equal(response.status, 409); assert.deepEqual(await response.json(), { error: 'not_cancellable' });
    assert.deepEqual(calls, ['get_user_job', 'fail_server_render']);
});
test('sweep clock starts at render start for music; ordinary age stays created_at', async () => {
    const now = Date.now(), old = new Date(now - 80 * 60000).toISOString(), recent = new Date(now - 60000).toISOString();
    for (const music of [true, false]) {
        const calls = [], job = { id: randomUUID(), provider: 'concat-render', state: 'SUBMITTED', inputs: {}, created_at: old,
            ...(music ? { editor_render_started_at: recent } : {}) };
        await sweepEditorServerRender({ enabled: true, now, deps: { jobs: async () => [job],
            runner: { states: async () => ({ ok: true, data: { runs: { [job.id]: 'running' } } }), cancel: async () => {} },
            rpc: async name => { calls.push(name); return { ok: true, state: 'REFUNDED', lost: false }; } } });
        assert.equal(calls.includes('fail_server_render'), !music);
    }
});
test('callback grant and finalization honor music-only byte caps', async () => {
    for (const music of [true, false]) for (const size of [52428800, 52428801]) {
        const join = fixture(5), built = buildMusicVideoTimeline(join, [8]), calls = [];
        const job = { id: join.join_job_id, state: 'SUBMITTED', inputs: { music_video: music, resolution: '720p', upload_size: size,
            output_key: 'output', document: built.document, seconds: 5 } };
        const deps = { secret: env.EDITOR_RENDER_SIGNING_SECRET, job: async () => job,
            rpc: async (name, args) => { calls.push([name, args]); return { ok: true, r2_key: 'output', size_bytes: size }; },
            signPut: async () => ({ url: 'https://signed.test/output', headers: {} }),
            get: async () => ({ ok: true, response: new Response(null, { headers: { 'content-length': String(size), 'content-type': 'video/mp4' } }) }),
            readBytes: async () => ({ byteLength: size }), inspect: async () => ({ seconds: 5, width: 720, height: 1280, frame_rate: 30 }), sha256: async () => 'a'.repeat(64) };
        const body = JSON.stringify({ job_id: job.id, event: 'upload_grant', size_bytes: size }), timestamp = Math.floor(Date.now() / 1000);
        const signature = await signEditorRenderBody(deps.secret, CALLBACK_PATH, body, timestamp);
        const response = await editorServerRenderWebhook(deps)(new Request('https://app.test/api/webhook/editor-render', {
            method: 'POST', body, headers: { 'x-runner-timestamp': String(timestamp), 'x-runner-signature': signature } }));
        const allowed = music && size === 52428800;
        assert.equal(response.status, allowed ? 200 : 400);
        calls.length = 0; await finalizeUploadedRender(job, deps);
        assert.equal(calls.at(-1)[0], allowed ? 'finalize_server_render' : 'fail_server_render');
    }
});
