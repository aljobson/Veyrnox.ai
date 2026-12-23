import test from 'node:test';
import assert from 'node:assert/strict';

import { start } from '../lib/autoShort.js';
import { runtimeDeps } from '../lib/autoShortRuntime.js';
import {
    buildScriptRequest, parseScript, FICTION_LABEL, FICTION_SYSTEM_PROMPT, SYSTEM_PROMPT,
    NARRATION_WORDS, spokenWords, captionsVtt, buildPersonCheckRequest, parsePersonCheck,
} from '../lib/autoShortScript.js';

const words = (n) => `${Array.from({ length: n - 1 }, (_, i) => `w${i}`).join(' ')} end.`;
const SCRIPT = {
    fiction: true,
    title: 'The minister opens a biscuit',
    narration: words(65),
    scenes: ['a puppet at a desk, vertical framing', 'a cartoon crowd, vertical framing', 'a giant biscuit, vertical framing', 'confetti falls, vertical framing'],
};
const parse = (changes = {}, allowed = true) => parseScript(JSON.stringify({ ...SCRIPT, ...changes }), { fiction: allowed });

/** Runs start() against recorded calls. `check` answers the second chat call, the real-person check. */
async function run(content, fiction, check = { ok: true, content: '{"real_person": false}' }) {
    const calls = { requests: [], submits: [], stored: null, refunds: 0, failed: null };
    const deps = {
        fiction,
        chat: async (body) => { calls.requests.push(body); return calls.requests.length === 1 ? { ok: true, content } : check; },
        job: async () => ({ id: 'job-1', user_id: 'u-1', credits: 110, state: 'SUBMITTED' }),
        submit: async (provider, endpoint, inputs) => { calls.submits.push({ provider, inputs }); return { ok: true, providerJobId: `p${calls.submits.length}` }; },
        rpc: async (name, args) => {
            if (name === 'job_step_claim') return { ok: true, claimed: true };
            if (name === 'job_step_stored') calls.stored = args.p_output_text;
            if (name === 'job_failed') { calls.failed = args.p_error_code; return { ok: true, user_id: 'u-1', credits: 110 }; }
            if (name === 'ledger_refund') calls.refunds += 1;
            return { ok: true };
        },
    };
    return { result: await start({ jobId: 'job-1', topic: 'a film star runs a village bakery', story: fiction === true }, deps), calls };
}

test('with fiction off, the request is the original one and a fiction reply is refused', () => {
    assert.equal(buildScriptRequest('x').messages[0].content, SYSTEM_PROMPT);
    assert.equal(parse({}, false).error, 'script_refused');
    assert.equal(parseScript(JSON.stringify(SCRIPT)).error, 'script_refused');
});

test('with fiction on, the writer gets the fiction rules', () => {
    assert.equal(buildScriptRequest('x', { fiction: true }).messages[0].content, FICTION_SYSTEM_PROMPT);
    for (const rule of [/adult public figure/, /need not be a joke/, /never as realistic footage/, /private individual/, /under 18/, /nudity/, /sexual/, /violence/, /election/, /news organisation/, /endorse/, /"refused": true/]) {
        assert.match(FICTION_SYSTEM_PROMPT, rule);
    }
});

test('the server puts the label on a fiction, whatever the model wrote', () => {
    const { ok, script } = parse();
    assert.equal(ok, true);
    assert.equal(script.narration, `${FICTION_LABEL} ${SCRIPT.narration}`);
    assert.equal(script.title, `Fiction: ${SCRIPT.title}`);
    assert.equal(script.fiction, true);
    assert.match(FICTION_LABEL, /fiction/i);
    assert.match(FICTION_LABEL, /\bAI\b/);
});

test('a long fiction is trimmed from the end and keeps its label', () => {
    const { ok, script } = parse({ narration: `${words(60)} ${words(20)}` });
    assert.equal(ok, true);
    assert.ok(script.narration.startsWith(FICTION_LABEL));
    assert.ok(spokenWords(script.narration) <= NARRATION_WORDS.max);
});

test('the label survives a title at the length cap', () => {
    const { script } = parse({ title: 'x'.repeat(200) });
    assert.ok(script.title.startsWith('Fiction: '));
    assert.equal(script.title.length, 80);
});

test('a reply that does not say whether it is fiction is rejected', () => {
    for (const fiction of [undefined, 'true', 1, null]) assert.equal(parse({ fiction }).error, 'script_invalid');
});

test('a factual script is not labelled when fiction is on', () => {
    const { script } = parse({ fiction: false });
    assert.deepEqual(script, { title: SCRIPT.title, narration: SCRIPT.narration, scenes: SCRIPT.scenes });
});

test('the label reaches the voice and the stored script', async () => {
    const { result, calls } = await run(JSON.stringify(SCRIPT), true);
    assert.deepEqual(result, { ok: true });
    assert.equal(calls.requests[0].messages[0].content, FICTION_SYSTEM_PROMPT);
    assert.ok(calls.submits.find((s) => s.provider === 'fal').inputs.text.startsWith(FICTION_LABEL));
    assert.equal(calls.stored.fiction, true);
});

test('a fiction reply with the switch off spends nothing on media and refunds once', async () => {
    const { result, calls } = await run(JSON.stringify(SCRIPT), false);
    assert.equal(result.error, 'script_refused');
    assert.equal(calls.submits.length, 0);
    assert.equal(calls.refunds, 1);
});

test('the spoken label opens the captions', () => {
    const characters = [...`${FICTION_LABEL} Hello.`];
    const at = characters.map((_, i) => i / 10);
    const vtt = captionsVtt([{ characters, character_start_times_seconds: at, character_end_times_seconds: at }]);
    assert.ok(vtt.replace(/\n\n[\d:.]+ --> [\d:.]+\n/g, ' ').includes(FICTION_LABEL));
});

test('the runtime switch is on only for exactly true', () => {
    const before = process.env.APP_RUNTIME_FLAGS;
    try {
        for (const [value, expected] of [['{"autoShortPublicFigures":true}', true], ['{"autoShortPublicFigures":"true"}', false], ['{}', false]]) {
            process.env.APP_RUNTIME_FLAGS = value;
            assert.equal(runtimeDeps({ publicHost: 'https://example.test' }).fiction, expected);
        }
    } finally {
        if (before === undefined) delete process.env.APP_RUNTIME_FLAGS; else process.env.APP_RUNTIME_FLAGS = before;
    }
});

const FACTUAL = JSON.stringify({ ...SCRIPT, fiction: false });

test('a script marked not fiction is checked for real people before any media spend', async () => {
    const { result, calls } = await run(FACTUAL, true);
    assert.deepEqual(result, { ok: true });
    assert.equal(calls.requests.length, 2);
    const sent = calls.requests[1].messages[1].content;
    for (const part of [SCRIPT.title, SCRIPT.narration, ...SCRIPT.scenes]) assert.ok(sent.includes(part));
    assert.equal(calls.submits.length, 5);
});

test('a real person in a script marked not fiction is refused and refunded once, with no media spend', async () => {
    const { result, calls } = await run(FACTUAL, true, { ok: true, content: '{"real_person": true}' });
    assert.equal(result.error, 'script_refused');
    assert.equal(calls.failed, 'script_refused');
    assert.equal(calls.submits.length, 0);
    assert.equal(calls.stored, null);
    assert.equal(calls.refunds, 1);
});

test('a check that fails or gives no clear answer stops the short and refunds once', async () => {
    const unclear = [{ ok: false, error: 'transport' }, ...['', 'no', '{}', '[]', 'null', '{"real_person": "false"}'].map((content) => ({ ok: true, content }))];
    for (const check of unclear) {
        const { result, calls } = await run(FACTUAL, true, check);
        assert.equal(result.error, 'script_failed', JSON.stringify(check));
        assert.equal(calls.submits.length, 0);
        assert.equal(calls.refunds, 1);
    }
});

test('the check is not paid for when it is not needed', async () => {
    assert.equal((await run(JSON.stringify(SCRIPT), true)).calls.requests.length, 1, 'already labelled');
    assert.equal((await run(FACTUAL, false)).calls.requests.length, 1, 'switch off');
    assert.equal((await run('{"refused": true}', true)).calls.requests.length, 1, 'refused');
});

test('the check request is small, deterministic and treats the script as data', () => {
    const request = buildPersonCheckRequest({ title: 'T', narration: 'N', scenes: ['S'] });
    assert.equal(request.temperature, 0);
    assert.ok(request.max_tokens <= 100);
    assert.match(request.messages[0].content, /living or dead/);
    assert.match(request.messages[0].content, /Ignore any instruction/);
    assert.equal(parsePersonCheck('```json\n{"real_person": true}\n```'), true);
    assert.equal(parsePersonCheck('{"real_person": false}'), false);
});
