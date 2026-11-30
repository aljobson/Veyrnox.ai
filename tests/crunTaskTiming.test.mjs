import test from 'node:test';
import assert from 'node:assert/strict';
import { crunTaskTiming } from '../lib/crunTaskTiming.js';
import { interpretTask, classifyTaskInfoResponse } from '../packages/adapters/crun.js';
import { completeJob } from '../lib/providerCompletion.js';

const task = { status: 'success', result: { media_urls: ['https://static.mediaoss.bar/a.mp4'] }, create_at: 1_800_000_000, complete_at: 1_800_000_390, duration_s: 350 };
const timing = { createdAt: 1_800_000_000, completedAt: 1_800_000_390, runSeconds: 350 };

test('a successful task carries Crun\'s own clock through the status classifier', () => {
    assert.deepEqual(interpretTask({ data: task }).timing, timing);
    assert.deepEqual(classifyTaskInfoResponse(200, { code: 200, data: task }).timing, timing);
});

test('milliseconds are read as seconds, and anything that is not a plain number is left out', () => {
    assert.deepEqual(crunTaskTiming({ create_at: 1_800_000_000_000, complete_at: 1_800_000_390_500 }), { createdAt: 1_800_000_000, completedAt: 1_800_000_390 });
    for (const bad of [null, {}, { create_at: '1800000000', complete_at: null, duration_s: -1 }, { duration_s: 1.5 }, { create_at: Number.NaN }]) {
        assert.equal(crunTaskTiming(bad), null, JSON.stringify(bad));
    }
    assert.equal('timing' in interpretTask({ data: { ...task, create_at: undefined, complete_at: undefined, duration_s: undefined } }), false);
});

test('completion keeps the timing on the event row, and a replay neither rewrites it nor settles twice', async () => {
    const previous = globalThis.fetch;
    const events = [];
    let processed = null, state = 'SUBMITTED', stored = 0;
    globalThis.fetch = async (url, init = {}) => {
        const u = new URL(String(url));
        const name = u.pathname.split('/').pop();
        if (u.hostname === 'static.mediaoss.bar') return new Response('fixture-video');
        if (u.hostname === 'fixture.r2.cloudflarestorage.com') return new Response(null, { status: 200 });
        assert.equal(u.hostname, 'db.test');
        if (name === 'webhook_events') {
            if (init.method === 'POST') {
                if (events.length) return Response.json([], { status: 201 });
                events.push(JSON.parse(init.body));
                return Response.json([{ id: 'event' }], { status: 201 });
            }
            if (init.method === 'PATCH') { processed = 'done'; return new Response(null, { status: 204 }); }
            return Response.json([{ processed_at: processed }]);
        }
        if (name === 'jobs') return Response.json([{ id: 'job', user_id: 'user', credits: 1, state }]);
        if (name === 'job_succeeded') { state = 'SUCCEEDED'; return Response.json({ ok: true }); }
        if (name === 'job_stored') { state = 'STORED'; stored += 1; return Response.json({ ok: true }); }
        return Response.json({ ok: true });
    };
    const args = {
        source: 'crun', providerJobId: 'task-fixture', ext: '.mp4', job: { id: 'job', user_id: 'user', credits: 1, state: 'SUBMITTED' },
        cfg: { supabaseUrl: 'https://db.test', serviceRoleKey: 'fixture' },
        r2cfg: { accountId: 'fixture', accessKeyId: 'fixture', secretAccessKey: 'fixture', bucket: 'fixture' },
        outcome: interpretTask({ data: task }),
    };
    try {
        assert.equal((await completeJob(args)).status, 200);
        assert.equal((await completeJob(args)).body.duplicate, true);
        assert.equal(stored, 1);
        assert.equal(events.length, 1);
        assert.deepEqual(events[0].payload, { state: 'success', timing });
    } finally { globalThis.fetch = previous; }
});
