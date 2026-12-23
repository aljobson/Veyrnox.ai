import test from 'node:test';
import assert from 'node:assert/strict';

import { start, onStepOutcome } from '../lib/autoShort.js';
import { stepSpec } from '../lib/autoShortSteps.js';
import { pollCrun } from '../lib/autoShortSweep.js';
import { SYSTEM_PROMPT, FICTION_SYSTEM_PROMPT, FICTION_LABEL } from '../lib/autoShortScript.js';
import { capabilityFor } from '../lib/modelCapabilities.js';
import { COMPOSITE_MODELS } from '../lib/compositeRefunds.js';
import { rowHasDetailPage } from '../lib/modelDetailPages.js';
import { providerFor } from '../packages/provider-sdk/registry.js';
import { buildRequest, parseEndpoint, classifyTaskInfoResponse } from '../packages/adapters/crun.js';

const STORY_SCENE = 'crun:bytedance/seedance2-0-mini-t2v';
const NARRATION = Array.from({ length: 62 }, (_, i) => (i === 61 ? 'end.' : `w${i}`)).join(' ');
const SCRIPT = { fiction: true, title: 'The baker', narration: NARRATION, scenes: Array(4).fill('a cartoon baker at an oven, vertical framing') };

function world({ fiction = true, attempts = 1, endpoint = STORY_SCENE, provider = 'crun' } = {}) {
    const calls = { chats: [], claims: [], submits: [], stored: null, failedStep: null, refunds: 0 };
    const deps = {
        fiction,
        crunScenes: false,
        rpc: async (name, args) => {
            if (name === 'job_step_claim') { calls.claims.push(args); return { ok: true, claimed: true }; }
            if (name === 'job_step_stored') calls.stored = args.p_output_text;
            if (name === 'job_step_failed') calls.failedStep = args.p_error_code;
            if (name === 'job_failed') return { ok: true, user_id: 'u', credits: 341 };
            if (name === 'ledger_refund') calls.refunds += 1;
            return { ok: true };
        },
        steps: async () => [{ step: 'script', state: 'STORED', output_text: SCRIPT }],
        job: async () => ({ id: 'j', user_id: 'u', credits: 341, state: 'SUBMITTED' }),
        chat: async (body) => { calls.chats.push(body); return { ok: true, content: JSON.stringify(SCRIPT) }; },
        submit: async (p, e, inputs) => { calls.submits.push({ provider: p, endpoint: e, inputs }); return { ok: true, providerJobId: `t${calls.submits.length}` }; },
    };
    const step = { job_id: 'j', step: 'scene', ordinal: 1, state: 'SUBMITTED', attempts, provider, provider_endpoint: endpoint, provider_job_id: 't0' };
    return { calls, deps, step };
}

test('a story uses the fiction rules, its label and four Seedance Mini scenes', async () => {
    const w = world();
    assert.deepEqual(await start({ jobId: 'j', topic: 'a film star bakes', story: true }, w.deps), { ok: true });
    assert.equal(w.calls.chats[0].messages[0].content, FICTION_SYSTEM_PROMPT);
    assert.ok(w.calls.stored.narration.startsWith(FICTION_LABEL));
    const scenes = w.calls.claims.filter((c) => c.p_step === 'scene');
    assert.deepEqual(scenes.map((c) => c.p_provider_endpoint), Array(4).fill(STORY_SCENE));
    assert.equal(w.calls.submits.filter((s) => s.endpoint === STORY_SCENE).length, 4);
});

test('an ordinary short keeps the no-real-people rules even with the switch on', async () => {
    const w = world();
    const result = await start({ jobId: 'j', topic: 'a film star bakes' }, w.deps);
    assert.equal(w.calls.chats[0].messages[0].content, SYSTEM_PROMPT);
    assert.equal(result.error, 'script_refused');
    assert.equal(w.calls.submits.length, 0);
    assert.equal(w.calls.refunds, 1);
});

test('a story with the switch off spends nothing and is refunded', async () => {
    const w = world({ fiction: false });
    const result = await start({ jobId: 'j', topic: 'a film star bakes', story: true }, w.deps);
    assert.equal(result.error, 'story_unavailable');
    assert.equal(w.calls.chats.length + w.calls.submits.length, 0);
    assert.equal(w.calls.refunds, 1);
});

test('the story scene is a vertical 8 second 720p clip', () => {
    const { endpoint, preset } = stepSpec('scene', { story: true });
    const built = buildRequest(parseEndpoint(endpoint), { prompt: 'a cartoon baker', ...preset });
    assert.equal(built.ok, true, built.error);
    assert.equal(built.body.input.aspect_ratio, '9:16');
    assert.equal(built.body.input.resolution, '720p');
    assert.equal(built.body.input.duration, 8);
});

test('a retry stays on the model its row names', async () => {
    for (const [provider, endpoint] of [['crun', STORY_SCENE], ['crun', 'crun:google/veo3-1-lite-t2v'], ['kie', 'veo:veo3_lite']]) {
        const w = world({ provider, endpoint });
        assert.equal((await onStepOutcome({ step: w.step, outcome: { state: 'fail' } }, w.deps)).retried, true);
        assert.deepEqual(w.calls.submits.map((s) => [s.provider, s.endpoint]), [[provider, endpoint]]);
    }
});

test('Crun failure reasons are kept as fixed words, never as its text', async () => {
    const failed = (result, extra = {}) => classifyTaskInfoResponse(200, { code: 200, data: { status: 'failed', result, ...extra } });
    assert.equal(failed({ code: 451, message: 'Sensitive content: Jane Doe' }).reason, 'content_policy');
    assert.equal(failed({ code: 'E_1', message: 'secret https://x' }).reason, undefined);
    assert.equal(classifyTaskInfoResponse(200, { code: 501, message: 'blocked by moderation' }).reason, 'content_policy');
    assert.doesNotMatch(JSON.stringify(failed({ code: 1, message: 'policy: Jane Doe' })), /Jane/);

    const poll = (answer) => pollCrun({ provider_job_id: 't1' }, 'k', {}, { read: async () => answer, pace: async () => true });
    assert.deepEqual(await poll({ ok: true, state: 'fail', reason: 'content_policy' }), { state: 'fail', errorCode: 'provider_failed', reason: 'content_policy' });

    const w = world({ attempts: 2 });
    await onStepOutcome({ step: w.step, outcome: { state: 'fail', errorCode: 'provider_failed', reason: 'content_policy' } }, w.deps);
    assert.equal(w.calls.failedStep, 'content_policy');
    assert.equal(w.calls.refunds, 1);
});

test('a content refusal is not sent again: the first attempt fails and refunds the short', async () => {
    const w = world({ attempts: 1 });
    await onStepOutcome({ step: w.step, outcome: { state: 'fail', errorCode: 'provider_failed', reason: 'content_policy' } }, w.deps);
    assert.equal(w.calls.submits.length, 0);
    assert.equal(w.calls.failedStep, 'content_policy');
    assert.equal(w.calls.refunds, 1);
});

test('an unusable story script is asked for once more, under the story rules', async () => {
    const w = world();
    const asked = [];
    const chat = async (body) => { asked.push(body.messages[0].content); return { ok: true, content: asked.length === 1 ? 'not json' : JSON.stringify(SCRIPT) }; };
    const r = await start({ jobId: 'j', topic: 'a film star bakes', story: true }, { ...w.deps, chat });
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(asked, [FICTION_SYSTEM_PROMPT, FICTION_SYSTEM_PROMPT]);
});

test('the gateway refuses a story while the switch or the Crun key is missing', () => {
    const saved = { flags: process.env.APP_RUNTIME_FLAGS, key: process.env.CRUN_API_KEY };
    const record = capabilityFor('auto-short:story');
    const check = () => providerFor('veyrnox').check(record, { provider_endpoint: 'auto-short:story' }, { topic: 'a film star bakes' });
    try {
        process.env.APP_RUNTIME_FLAGS = '{"autoShortPublicFigures":true}';
        process.env.CRUN_API_KEY = 'k';
        assert.deepEqual(check(), { ok: true });
        delete process.env.CRUN_API_KEY;
        assert.deepEqual(check(), { ok: false, error: 'story_unavailable' });
        process.env.CRUN_API_KEY = 'k';
        process.env.APP_RUNTIME_FLAGS = '{}';
        assert.deepEqual(check(), { ok: false, error: 'story_unavailable' });
    } finally {
        for (const [name, value] of [['APP_RUNTIME_FLAGS', saved.flags], ['CRUN_API_KEY', saved.key]]) {
            if (value === undefined) delete process.env[name]; else process.env[name] = value;
        }
    }
});

test('a story shares the refund limit and has no detail page', () => {
    assert.ok(COMPOSITE_MODELS.includes('celebrity-story-32s'));
    assert.equal(rowHasDetailPage({ provider_endpoint: 'auto-short:story' }, true), false);
});
