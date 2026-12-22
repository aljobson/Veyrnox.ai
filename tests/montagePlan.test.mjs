import test from 'node:test';
import assert from 'node:assert/strict';

import { mintPlanToken, verifyPlanToken, planIdempotencyKey, publicPlan, BRIEF_RE, PLAN_TTL_SECONDS } from '../lib/montagePlan.js';
import { providerFor } from '../packages/provider-sdk/registry.js';
import { capabilityFor } from '../lib/modelCapabilities.js';
import { normaliseNarration } from '../lib/montageNarration.js';

const SECRET = 'plan-secret';
const A = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';
const BRIEF = 'a calm ocean timelapse at dusk';
const NOW = 1_800_000_000;
const ask = (over = {}) => ({ secret: SECRET, authId: A, brief: BRIEF, aspect: '9:16', credits: 90, now: NOW + 10, ...over });

test('a minted plan verifies for the same caller, brief, aspect and price', async () => {
    const m = await mintPlanToken({ ...ask(), now: NOW });
    const v = await verifyPlanToken({ ...ask(), token: m.token });
    assert.deepEqual(v, { ok: true, nonce: m.nonce });
    assert.match(planIdempotencyKey(m.nonce), /^[A-Za-z0-9._-]{8,128}$/);
    assert.ok(m.token.length < 600);
});

test('a plan is refused for another user, another brief, another aspect, and after the price moved', async () => {
    const { token } = await mintPlanToken({ ...ask(), now: NOW });
    assert.equal((await verifyPlanToken({ ...ask({ authId: B }), token })).error, 'plan_mismatch');
    assert.equal((await verifyPlanToken({ ...ask({ brief: BRIEF + '!' }), token })).error, 'plan_mismatch');
    assert.equal((await verifyPlanToken({ ...ask({ aspect: '16:9' }), token })).error, 'plan_mismatch');
    assert.equal((await verifyPlanToken({ ...ask({ credits: 91 }), token })).error, 'plan_price_changed');
});

test('a plan expires after 30 minutes', async () => {
    const { token } = await mintPlanToken({ ...ask(), now: NOW });
    assert.equal((await verifyPlanToken({ ...ask({ now: NOW + PLAN_TTL_SECONDS }), token })).ok, true);
    assert.equal((await verifyPlanToken({ ...ask({ now: NOW + PLAN_TTL_SECONDS + 1 }), token })).error, 'plan_expired');
});

test('tampered, foreign-secret, malformed and oversized tokens are plan_invalid', async () => {
    const { token } = await mintPlanToken({ ...ask(), now: NOW });
    const [p, s] = token.split('.');
    // Tamper with a character that is guaranteed to change. Swapping the LAST one for a fixed letter failed at random:
    // about 1 time in 16 it already was that letter, the "tampered" token was the real one, and it verified (ci on 1122862).
    const flip = (c) => (c === 'A' ? 'B' : 'A');
    const badSig = flip(s[0]) + s.slice(1);
    const badPayload = flip(p[0]) + p.slice(1);
    assert.notEqual(badSig, s);
    assert.notEqual(badPayload, p);
    for (const bad of [`${p}x.${s}`, `${p}.${badSig}`, `${badPayload}.${s}`, 'nodot', `${p}.${s}.extra`, '', 'a'.repeat(700), null, 42]) {
        assert.equal((await verifyPlanToken({ ...ask(), token: bad })).error, 'plan_invalid', String(bad).slice(0, 20));
    }
    assert.equal((await verifyPlanToken({ ...ask({ secret: 'other' }), token })).error, 'plan_invalid');
    assert.equal((await verifyPlanToken({ ...ask({ secret: '' }), token })).error, 'plan_invalid');
});

test('two plans for the same brief carry different nonces, so each buys one run', async () => {
    const a = await mintPlanToken({ ...ask(), now: NOW });
    const b = await mintPlanToken({ ...ask(), now: NOW });
    assert.notEqual(a.nonce, b.nonce);
});

test('briefs: 3 to 500 characters, no control characters except line breaks', () => {
    assert.equal(BRIEF_RE.test('ab'), false);
    assert.equal(BRIEF_RE.test('abc'), true);
    assert.equal(BRIEF_RE.test('x'.repeat(500)), true);
    assert.equal(BRIEF_RE.test('x'.repeat(501)), false);
    assert.equal(BRIEF_RE.test('line\u0000break'), false);
    assert.equal(BRIEF_RE.test('bell\u0007char'), false);
    assert.equal(BRIEF_RE.test('two\nlines'), true); // multi-line briefs are fine
});

test('publicPlan drops a fixed typical-length claim; length follows the brief (UAT I-1)', () => {
    assert.equal(publicPlan({ seconds: 30, summary: 'Three scenes of a city at dawn. Most videos come out at about 15 seconds.' }).summary, 'Three scenes of a city at dawn.');
    assert.equal(publicPlan({ summary: 'Most videos come out at about 15 seconds. Then a slow pan.' }).summary, 'Then a slow pan.');
    assert.equal(publicPlan({ summary: 'A 30 second tour with five cuts.' }).summary, 'A 30 second tour with five cuts.');
    // Shot lengths and other lengths are the plan, not the fixed claim (QA INFO-1).
    assert.equal(publicPlan({ summary: 'Typically 4 shots, around 7 secs each.' }).summary, 'Typically 4 shots, around 7 secs each.');
    assert.equal(publicPlan({ summary: 'Usually 15 seconds per shot. Then a slow pan.' }).summary, 'Usually 15 seconds per shot. Then a slow pan.');
    assert.equal(publicPlan({ summary: 'Most of it runs about 30 seconds.' }).summary, 'Most of it runs about 30 seconds.');
});

test('publicPlan keeps only seconds and a short clean summary', () => {
    assert.deepEqual(publicPlan({ seconds: 30, summary: 'Intro\u0000 and outro', provider: 'fal', r2_key: 'x' }), { seconds: 30, summary: 'Intro  and outro' });
    assert.deepEqual(publicPlan({ seconds: 9999, summary: 7 }), { seconds: null, summary: '' });
    assert.equal(publicPlan({ summary: 'y'.repeat(900) }).summary.length, 300);
    assert.deepEqual(publicPlan(null), { seconds: null, summary: '' });
});

test('the video-agent gateway entry refuses when AGENT_VIDEO_ENABLED is off, and checks the brief when on', () => {
    const veyrnox = providerFor('veyrnox');
    const record = capabilityFor('video-agent:v1');
    assert.equal(record.agent, true);
    const inputs = { brief: BRIEF, plan_id: 'tok' };
    const prev = process.env.AGENT_VIDEO_ENABLED;
    try {
        delete process.env.AGENT_VIDEO_ENABLED;
        assert.deepEqual(veyrnox.check(record, {}, inputs), { ok: false, error: 'video_agent_unavailable' });
        process.env.AGENT_VIDEO_ENABLED = 'true';
        assert.deepEqual(veyrnox.check(record, {}, inputs), { ok: true });
        assert.equal(veyrnox.check(record, {}, { ...inputs, brief: 'x' }).ok, false);
    } finally {
        if (prev === undefined) delete process.env.AGENT_VIDEO_ENABLED; else process.env.AGENT_VIDEO_ENABLED = prev;
    }
});

test('explicit narration is bound to the approval ticket; legacy native tickets cannot gain a script', async () => {
    const narrationText = 'This is a private quality assurance test.';
    const native = await mintPlanToken(ask());
    assert.equal((await verifyPlanToken({ ...ask(), token: native.token, narrationText })).error, 'plan_mismatch');
    const exact = await mintPlanToken({ ...ask(), narrationText });
    assert.ok(exact.token.length <= 600);
    assert.equal((await verifyPlanToken({ ...ask(), token: exact.token, narrationText })).ok, true);
    for (const changed of ['', narrationText + '!', 'Different words']) assert.equal((await verifyPlanToken({ ...ask(), token: exact.token, narrationText: changed })).error, 'plan_mismatch');
    assert.equal((await verifyPlanToken({ ...ask(), token: native.token, narrationText: '' })).ok, true);
});

test('the explicit narration capability accepts only bounded control-free canonical text', () => {
    const provider = providerFor('veyrnox'), record = capabilityFor('video-agent:v1');
    const prev = process.env.AGENT_VIDEO_ENABLED; process.env.AGENT_VIDEO_ENABLED = 'true';
    try {
        for (const narration_text of ['Exact words.', 'x'.repeat(300), '']) assert.equal(provider.check(record, {}, { brief: BRIEF, plan_id: 'tok', narration_text }).ok, true);
        for (const narration_text of ['x'.repeat(301), 'two\nlines', 'tab\tword', 'null\u0000word', 'next\u0085line', 7, null]) assert.deepEqual(provider.check(record, {}, { brief: BRIEF, plan_id: 'tok', narration_text }), { ok: false, error: 'inputs_invalid:narration_text' });
    } finally { if (prev === undefined) delete process.env.AGENT_VIDEO_ENABLED; else process.env.AGENT_VIDEO_ENABLED = prev; }
});

test('narration normalization trims only and preserves literal Unicode without accepting malformed text', () => {
    const literal = 'Café, blue sphere: αβγ. 😀';
    assert.deepEqual(normaliseNarration(`  ${literal}  `), { ok: true, text: literal });
    assert.deepEqual(normaliseNarration(undefined), { ok: true, text: '' });
    assert.deepEqual(normaliseNarration('   '), { ok: true, text: '' });
    for (const value of ['\uD800', '\uDC00', '\t', '\r', '\u007F', '\u009F', 'x'.repeat(301)]) assert.deepEqual(normaliseNarration(value), { ok: false, error: 'inputs_invalid:narration_text' });
    assert.equal(normaliseNarration('😀'.repeat(150)).ok, true);
    assert.equal(normaliseNarration('😀'.repeat(151)).ok, false);
});

test('publicPlan stays fast on a long hostile summary (QA LOW-1, CWE-1333)', () => {
    for (const unit of ['most 5 ', 'typically 15 s ', 'a'.repeat(7), '15 seconds most ']) {
        const summary = unit.repeat(Math.ceil(20_000 / unit.length));
        const start = performance.now();
        const { summary: out } = publicPlan({ summary });
        assert.ok(performance.now() - start < 50, `${JSON.stringify(unit)} took too long`);
        assert.ok(out.length <= 300);
    }
});
