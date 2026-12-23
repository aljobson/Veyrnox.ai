import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { start, onStepOutcome } from '../lib/autoShort.js';
import { runtimeDeps, runtimeKeys } from '../lib/autoShortRuntime.js';
import { stepSpec } from '../lib/autoShortSteps.js';
import { sweepSteps, pollCrun } from '../lib/autoShortSweep.js';
import { buildRequest, parseEndpoint } from '../packages/adapters/crun.js';

const CRUN_SCENE = 'crun:google/veo3-1-lite-t2v';
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const NARRATION = Array.from({ length: 60 }, (_, i) => (i === 59 ? 'end.' : `w${i}`)).join(' ');
const SCRIPT = { title: 'Octopus', narration: NARRATION, scenes: ['a reef shot, vertical framing', 'skin macro, vertical framing', 'arm on a shell, vertical framing', 'open water, vertical framing'] };

function world({ crunScenes, attempts = 1, provider = 'crun', submitOk = true } = {}) {
    const calls = { claims: [], submits: [], rpc: [] };
    const deps = {
        crunScenes,
        rpc: async (name, args) => {
            calls.rpc.push(name);
            if (name === 'job_step_claim') { calls.claims.push(args); return { ok: true, claimed: true }; }
            if (name === 'job_failed') return { ok: true, user_id: 'u', credits: 110 };
            return { ok: true };
        },
        steps: async () => [{ step: 'script', state: 'STORED', output_text: SCRIPT }],
        job: async () => ({ id: 'j', user_id: 'u', credits: 110, state: 'SUBMITTED' }),
        chat: async () => ({ ok: true, content: JSON.stringify(SCRIPT) }),
        submit: async (p, endpoint, inputs) => { calls.submits.push({ provider: p, endpoint, inputs }); return submitOk ? { ok: true, providerJobId: `t${calls.submits.length}` } : { ok: false }; },
    };
    const step = { job_id: 'j', step: 'scene', ordinal: 2, state: 'SUBMITTED', attempts, provider,
        provider_endpoint: provider === 'crun' ? CRUN_SCENE : 'veo:veo3_lite', provider_job_id: 't0' };
    return { calls, deps, step };
}

test('scenes go to Crun only with the switch on, and the claim names the same supplier', async () => {
    for (const [crunScenes, expected] of [[true, 'crun'], [false, 'kie'], [undefined, 'kie'], ['true', 'kie']]) {
        const w = world({ crunScenes });
        assert.deepEqual(await start({ jobId: 'j', topic: 'octopuses' }, w.deps), { ok: true });
        const scenes = w.calls.claims.filter((c) => c.p_step === 'scene');
        assert.deepEqual(scenes.map((c) => c.p_provider), Array(4).fill(expected));
        assert.equal(w.calls.submits.filter((s) => s.provider === expected).length, 4);
        assert.equal(w.calls.submits.filter((s) => s.provider === 'fal').length, 1);
    }
});

test('the Crun scene is the same vertical 8 second 720p clip', () => {
    const { endpoint, preset } = stepSpec('scene', { crunScenes: true });
    assert.equal(endpoint, CRUN_SCENE);
    const built = buildRequest(parseEndpoint(endpoint), { prompt: 'a reef', ...preset });
    assert.equal(built.ok, true);
    assert.equal(built.body.input.aspect_ratio, '9:16');
    assert.equal(built.body.input.resolution, '720p');
});

test('a retry stays with the supplier its row names, whatever the switch says now', async () => {
    for (const [provider, crunScenes] of [['crun', false], ['kie', true]]) {
        const w = world({ crunScenes, provider });
        assert.equal((await onStepOutcome({ step: w.step, outcome: { state: 'fail' } }, w.deps)).retried, true);
        assert.deepEqual(w.calls.submits.map((s) => s.provider), [provider]);
    }
});

test('a refused Crun submit and a second scene failure both refund the short', async () => {
    const refused = world({ crunScenes: true, submitOk: false });
    assert.equal((await start({ jobId: 'j', topic: 'octopuses' }, refused.deps)).failed, true);
    assert.equal(refused.calls.rpc.filter((n) => n === 'ledger_refund').length, 1);
    const twice = world({ crunScenes: true, attempts: 2 });
    await onStepOutcome({ step: twice.step, outcome: { state: 'fail' } }, twice.deps);
    assert.equal(twice.calls.submits.length, 0);
    assert.equal(twice.calls.rpc.filter((n) => n === 'ledger_refund').length, 1);
});

test('the switch must be exactly true, and a missing Crun key never stops the other steps', () => {
    const before = process.env.APP_RUNTIME_FLAGS;
    try {
        for (const [value, expected] of [['{"autoShortCrun":true}', true], ['{"autoShortCrun":"true"}', false], ['{}', false]]) {
            process.env.APP_RUNTIME_FLAGS = value;
            assert.equal(runtimeDeps({ publicHost: 'https://example.test' }).crunScenes, expected);
        }
    } finally {
        if (before === undefined) delete process.env.APP_RUNTIME_FLAGS; else process.env.APP_RUNTIME_FLAGS = before;
    }
    const base = { FAL_KEY: 'a', KIE_API_KEY: 'b', OPENROUTER_API_KEY: 'c' };
    assert.equal(runtimeKeys(base).falKey, 'a');
    assert.equal(runtimeKeys({ ...base, CRUN_API_KEY: 'd' }).crunKey, 'd');
    assert.equal(runtimeKeys({ ...base, FAL_KEY: '' }), null);
});

test('pollCrun maps results and never fails a step on an unreadable answer', async () => {
    const step = { provider_job_id: 't1' };
    const run = (answer, pace = async () => true) => pollCrun(step, 'k', {}, { read: async () => answer, pace });
    assert.deepEqual(await run({ ok: true, state: 'success', outputUrl: 'https://tempfile.mediaoss.bar/a.mp4' }),
        { state: 'success', outputUrl: 'https://tempfile.mediaoss.bar/a.mp4' });
    assert.deepEqual(await run({ ok: true, state: 'fail', errorCode: 'vendor words' }), { state: 'fail', errorCode: 'provider_failed' });
    assert.deepEqual(await run({ ok: false }), { state: 'pending' });
    assert.deepEqual(await run({ ok: true, state: 'success', outputUrl: 'x' }, async () => false), { state: 'pending' });
});

test('the sweep reads Crun steps after one minute, other suppliers after twelve', async () => {
    const realFetch = globalThis.fetch;
    let asked = '';
    globalThis.fetch = async (url) => { asked = decodeURIComponent(String(url)); return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }); };
    try {
        await sweepSteps({ cfg: { supabaseUrl: 'https://db.example', serviceRoleKey: 'k' }, deps: {}, now: new Date('2026-12-23T12:00:00Z') });
    } finally { globalThis.fetch = realFetch; }
    assert.match(asked, /or=\(updated_at\.lt\."2026-12-23T11:48:00\.000Z",and\(provider\.eq\.crun,updated_at\.lt\."2026-12-23T11:59:00\.000Z"\)\)/);
});

test('the refusal message no longer tells people to avoid real people, in any language', () => {
    const langs = ['ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];
    const files = ['app/veyrnox/_lib/createErrors.js', 'apps/mobile/src/lib/i18n/phoneEnglish.ts', 'apps/mobile/src/lib/i18n/messages/en/app.ts',
        ...['en', ...langs].map((l) => `lib/i18n/messages/app/${l}/data-errors.mjs`), ...langs.map((l) => `apps/mobile/src/lib/i18n/messages/${l}.ts`)];
    const old = /real people|أشخاص حقيقيين|reale Personen|personas reales|personnes réelles|वास्तविक लोगों|実在の人物|실제 인물|pessoas reais|реальных людей|真实人物/;
    for (const file of files) {
        const line = read(file).split('\n').find((l) => /topic_refused['"]?:/.test(l));
        assert.ok(line, file);
        assert.doesNotMatch(line, old, file);
        if (!file.endsWith('phoneEnglish.ts')) assert.match(read(file), /story_unavailable['"]?:\s+['"].*Celebrity Story/, file);
    }
});
