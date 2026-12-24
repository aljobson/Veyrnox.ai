import test from 'node:test';
import assert from 'node:assert/strict';

import { start, onStepOutcome, parentRef } from '../lib/autoShort.js';
import { parseScript, captionsVtt, buildScriptRequest, NARRATION_WORDS, NARRATION_SPOKEN_CHARS, SYSTEM_PROMPT, FICTION_SYSTEM_PROMPT, FICTION_LABEL, spokenChars, spokenWords, trimNarration } from '../lib/autoShortScript.js';
import { publicErrorCode } from '../lib/jobState.js';
import { copyUrlToR2 } from '../packages/adapters/r2Copy.js';

const NARRATION = Array.from({ length: 78 }, (_, i) => (i === 77 ? 'end.' : `w${i}`)).join(' ');
const SCRIPT = { title: 'Octopus facts', narration: NARRATION, scenes: ['a reef shot, vertical framing', 'skin macro, vertical framing', 'arm on a shell, vertical framing', 'open water, vertical framing'] };

/** In-memory stand-in for the parent job, job_steps (0091 rules) and the providers. */
function world({ chat = { ok: true, content: JSON.stringify(SCRIPT) }, submitFails = () => false } = {}) {
    const job = { id: 'job-1', user_id: 'u-1', credits: 110, state: 'DEBITED', provider_job_id: null };
    const steps = [];
    const calls = { refunds: [], submits: [], puts: [], presigned: [], stored: null };
    let n = 0;
    const find = (a) => steps.find((s) => s.step === a.p_step && s.ordinal === a.p_ordinal);
    const rpc = async (name, a) => {
        switch (name) {
            case 'job_submitted':
                if (job.state !== 'DEBITED') return { ok: false };
                Object.assign(job, { state: 'SUBMITTED', provider: a.p_provider, provider_job_id: a.p_provider_job_id });
                return { ok: true };
            // 0101: UNIQUE (job_id, step, ordinal) decides who submits.
            case 'job_step_claim': {
                if (find(a)) return { ok: true, claimed: false };
                steps.push({ job_id: job.id, step: a.p_step, ordinal: a.p_ordinal, provider: a.p_provider, provider_endpoint: a.p_provider_endpoint, provider_job_id: null, state: 'SUBMITTED', attempts: 1 });
                return { ok: true, claimed: true };
            }
            case 'job_step_submitted': {
                const s = find(a);
                if (!s) { steps.push({ job_id: job.id, step: a.p_step, ordinal: a.p_ordinal, provider: a.p_provider, provider_endpoint: a.p_provider_endpoint, provider_job_id: a.p_provider_job_id, state: 'SUBMITTED', attempts: 1 }); return { ok: true }; }
                if (s.state !== 'SUBMITTED') return { ok: false, code: 'STEP_FINISHED' };
                // A claimed row takes the id without spending an attempt.
                if (s.provider_job_id == null) { s.provider_job_id = a.p_provider_job_id; return { ok: true }; }
                if (s.attempts >= 2) return { ok: false, code: 'ATTEMPTS_EXHAUSTED' };
                Object.assign(s, { provider_job_id: a.p_provider_job_id, attempts: s.attempts + 1 });
                return { ok: true };
            }
            case 'job_step_stored': {
                const s = find(a);
                if (!s) { steps.push({ job_id: job.id, step: a.p_step, ordinal: a.p_ordinal, provider: a.p_provider, state: 'STORED', attempts: 1, output_text: a.p_output_text, output_r2_key: a.p_output_r2_key }); return { ok: true }; }
                if (s.state === 'STORED') return { ok: true, replay: true };
                Object.assign(s, { state: 'STORED', output_r2_key: a.p_output_r2_key, output_text: a.p_output_text });
                return { ok: true };
            }
            case 'job_step_failed': { const s = find(a); if (s && s.state === 'SUBMITTED') s.state = 'FAILED'; return { ok: true }; }
            case 'job_failed':
                if (a.p_provider_job_id !== job.provider_job_id || job.state !== 'SUBMITTED') return { ok: false };
                job.state = 'FAILED';
                job.error_code = a.p_error_code;
                return { ok: true, user_id: job.user_id, credits: job.credits };
            case 'ledger_refund':
                if (!calls.refunds.includes(a.p_job_id)) calls.refunds.push(a.p_job_id);
                assert.equal(a.p_credits, 110);
                return { ok: true };
            case 'job_stored':
                assert.equal(a.p_provider_job_id, parentRef(job.id));
                job.state = 'STORED';
                calls.stored = a;
                return { ok: true };
            default: throw new Error(`unexpected rpc ${name}`);
        }
    };
    const deps = {
        rpc,
        steps: async () => steps.map((s) => ({ ...s })),
        job: async () => ({ ...job }),
        chat: async () => chat,
        submit: async (provider, endpoint, inputs) => {
            calls.submits.push({ provider, endpoint, inputs });
            return submitFails(provider, inputs) ? { ok: false, error: 'boom' } : { ok: true, providerJobId: `p${(n += 1)}` };
        },
        copy: async (url, key, provider, opts) => ({ ok: true, r2Key: key, size: 10, mimeType: opts.expectMp4 ? 'video/mp4' : 'audio/mpeg', sha256: 'ab'.repeat(32) }),
        put: async (key, text, type) => { calls.puts.push({ key, text, type }); return { ok: true }; },
        presign: async (key) => { calls.presigned.push(key); return `https://r2.example/${key}`; },
    };
    const step = (name, ordinal = 0) => ({ ...steps.find((s) => s.step === name && s.ordinal === ordinal) });
    return { job, steps, calls, deps, step };
}

const TIMESTAMPS = [{ characters: [...'Hi there.'], character_start_times_seconds: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8], character_end_times_seconds: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 25.263] }];

test('happy path: script, voice + four scenes, stitch, parent stored, no refund', async () => {
    const w = world();
    assert.deepEqual(await start({ jobId: 'job-1', topic: 'octopuses' }, w.deps), { ok: true });
    assert.equal(w.job.state, 'SUBMITTED');
    assert.equal(w.job.provider, 'veyrnox');
    assert.deepEqual(w.calls.submits.map((s) => s.endpoint).sort(),
        ['fal-ai/elevenlabs/tts/turbo-v2.5', 'veo:veo3_lite', 'veo:veo3_lite', 'veo:veo3_lite', 'veo:veo3_lite']);
    assert.equal(w.calls.submits.find((s) => s.provider === 'fal').inputs.text, NARRATION);
    assert.ok(w.calls.submits.filter((s) => s.provider === 'kie').every((s) => s.inputs.aspect_ratio === '9:16'));

    await onStepOutcome({ step: w.step('voice'), outcome: { state: 'success', outputUrl: 'https://v3b.fal.media/v.mp3', timestamps: TIMESTAMPS } }, w.deps);
    assert.equal(w.step('voice').output_text.voice_ms, 25263);
    assert.match(w.calls.puts[0].text, /^WEBVTT\n\n00:00:00\.000 --> 00:00:25\.263\nHi there\.\n$/);
    for (let i = 0; i < 3; i += 1) {
        await onStepOutcome({ step: w.step('scene', i), outcome: { state: 'success', outputUrl: `https://x.aiquickdraw.com/${i}.mp4` } }, w.deps);
    }
    assert.equal(w.steps.some((s) => s.step === 'stitch'), false, 'stitch waits for the last scene');
    await onStepOutcome({ step: w.step('scene', 3), outcome: { state: 'success', outputUrl: 'https://x.aiquickdraw.com/3.mp4' } }, w.deps);

    const stitch = w.calls.submits.find((s) => s.endpoint === 'fal-ai/ffmpeg-api/compose');
    assert.deepEqual(stitch.inputs.tracks[0].keyframes.map((k) => k.url),
        [0, 1, 2, 3].map((i) => `https://r2.example/auto-short/job-1/scene-${i}.mp4`));
    assert.equal(stitch.inputs.tracks[1].keyframes[0].duration, 25263);

    const done = await onStepOutcome({ step: w.step('stitch'), outcome: { state: 'success', outputUrl: 'https://v3b.fal.media/out.mp4' } }, w.deps);
    assert.deepEqual(done, { ok: true, stored: true });
    assert.equal(w.job.state, 'STORED');
    assert.equal(w.calls.stored.p_r2_key, 'auto-short/job-1/stitch-0.mp4');
    assert.equal(w.calls.stored.p_mime_type, 'video/mp4');
    assert.deepEqual(w.calls.refunds, []);
});

test('an unusable script is asked for once more; a second one, a refusal or a failed call is not', async () => {
    const good = { ok: true, content: JSON.stringify(SCRIPT) };
    const run = async (...replies) => {
        const w = world();
        let asked = 0;
        const r = await start({ jobId: 'job-1', topic: 'octopuses' }, { ...w.deps, chat: async () => replies[asked++] });
        return { asked, error: r.error, refunds: w.calls.refunds.length, submits: w.calls.submits.length };
    };
    assert.deepEqual(await run({ ok: true, content: 'not json' }, good), { asked: 2, error: undefined, refunds: 0, submits: 5 });
    assert.deepEqual(await run({ ok: true, content: 'not json' }, { ok: true, content: '{}' }, good), { asked: 2, error: 'script_invalid', refunds: 1, submits: 0 });
    assert.deepEqual(await run({ ok: true, content: '{"refused":true,"reason":"unsafe"}' }, good), { asked: 1, error: 'script_refused_unsafe', refunds: 1, submits: 0 });
    assert.deepEqual(await run({ ok: false }, good), { asked: 1, error: 'script_failed', refunds: 1, submits: 0 });
});

test('a refusal keeps a known reason and drops anything else the model writes', () => {
    const why = (reason) => parseScript(JSON.stringify({ refused: true, reason })).error;
    for (const r of ['unsafe', 'person', 'not_factual']) {
        assert.equal(why(r), `script_refused_${r}`);
        assert.equal(publicErrorCode(why(r)), `topic_refused_${r}`);
    }
    assert.equal(publicErrorCode('script_invalid'), 'script_failed');
    for (const r of [undefined, 'Jane Doe', { a: 1 }, 'toString']) assert.equal(why(r), 'script_refused');
});

test('the writer may state facts about public figures but never shows a real person', () => {
    assert.match(SYSTEM_PROMPT, /may name a public figure, living or historical, only to state well-documented facts/);
    assert.match(SYSTEM_PROMPT, /Scenes never name, show or resemble a real person/);
    assert.match(SYSTEM_PROMPT, /Never include private people, children, violence, or sexual content/);
});

test('a refused script fails the parent and refunds once, with no provider spend', async () => {
    const w = world({ chat: { ok: true, content: '{"refused": true}' } });
    const r = await start({ jobId: 'job-1', topic: 'a famous person' }, w.deps);
    assert.equal(r.error, 'script_refused');
    assert.equal(w.job.state, 'FAILED');
    assert.equal(w.job.error_code, 'script_refused');
    assert.deepEqual(w.calls.refunds, ['job-1']);
    assert.equal(w.calls.submits.length, 0);
});

test('a submit failure at start refunds once', async () => {
    const w = world({ submitFails: (provider) => provider === 'kie' });
    const r = await start({ jobId: 'job-1', topic: 'octopuses' }, w.deps);
    assert.equal(r.failed, true);
    assert.deepEqual(w.calls.refunds, ['job-1']);
});

test('a failed scene is re-submitted once, then fails the parent and refunds once', async () => {
    const w = world();
    await start({ jobId: 'job-1', topic: 'octopuses' }, w.deps);
    const first = await onStepOutcome({ step: w.step('scene', 2), outcome: { state: 'fail', errorCode: 'kie_timeout' } }, w.deps);
    assert.equal(first.retried, true);
    assert.equal(w.step('scene', 2).attempts, 2);
    assert.equal(w.calls.submits.at(-1).inputs.prompt, SCRIPT.scenes[2]);
    await onStepOutcome({ step: w.step('scene', 2), outcome: { state: 'fail', errorCode: 'Vendor <said> no' } }, w.deps);
    assert.equal(w.step('scene', 2).state, 'FAILED');
    assert.equal(w.job.state, 'FAILED');
    assert.equal(w.job.error_code, 'scene_failed');
    // Late results for other steps neither re-submit (spend) nor refund twice.
    const spent = w.calls.submits.length;
    assert.deepEqual(await onStepOutcome({ step: w.step('voice'), outcome: { state: 'fail' } }, w.deps), { ok: true, parentDone: true });
    assert.deepEqual(await onStepOutcome({ step: w.step('scene', 0), outcome: { state: 'success', outputUrl: 'https://x.aiquickdraw.com/0.mp4' } }, w.deps), { ok: true, parentDone: true });
    assert.equal(w.calls.submits.length, spent);
    assert.deepEqual(w.calls.refunds, ['job-1']);
});

test('a failed stitch is retried on freshly signed URLs', async () => {
    const w = world();
    await start({ jobId: 'job-1', topic: 'octopuses' }, w.deps);
    await onStepOutcome({ step: w.step('voice'), outcome: { state: 'success', outputUrl: 'https://v3b.fal.media/v.mp3', timestamps: TIMESTAMPS } }, w.deps);
    for (let i = 0; i < 4; i += 1) await onStepOutcome({ step: w.step('scene', i), outcome: { state: 'success', outputUrl: `https://x.aiquickdraw.com/${i}.mp4` } }, w.deps);
    const signedBefore = w.calls.presigned.length;
    const r = await onStepOutcome({ step: w.step('stitch'), outcome: { state: 'fail' } }, w.deps);
    assert.equal(r.retried, true);
    assert.equal(w.calls.presigned.length, signedBefore + 5);
    assert.equal(w.step('stitch').attempts, 2);
});

test('an outcome for a step that is no longer SUBMITTED is a no-op', async () => {
    const w = world();
    await start({ jobId: 'job-1', topic: 'octopuses' }, w.deps);
    await onStepOutcome({ step: w.step('scene', 0), outcome: { state: 'success', outputUrl: 'https://x.aiquickdraw.com/0.mp4' } }, w.deps);
    const replay = await onStepOutcome({ step: w.step('scene', 0), outcome: { state: 'fail' } }, w.deps);
    assert.deepEqual(replay, { ok: true, replay: true });
    assert.deepEqual(w.calls.refunds, []);
});

test('parseScript accepts a valid script and refuses bad ones', () => {
    assert.deepEqual(parseScript(JSON.stringify(SCRIPT)), { ok: true, script: SCRIPT });
    assert.equal(parseScript('```json\n' + JSON.stringify(SCRIPT) + '\n```').ok, true);
    assert.equal(parseScript('not json').error, 'script_invalid');
    assert.equal(parseScript(JSON.stringify({ ...SCRIPT, scenes: SCRIPT.scenes.slice(0, 3) })).error, 'script_invalid');
    assert.equal(parseScript(JSON.stringify({ ...SCRIPT, narration: 'too short' })).error, 'script_invalid');
    assert.equal(parseScript(JSON.stringify({ refused: true })).error, 'script_refused');
    assert.equal(buildScriptRequest('x').model, 'anthropic/claude-haiku-4.5');
});

// UAT 22 Dec I-5: an 80+ word narration ran 34.2 s over a 32 s video. About 2.4 words a second is the measured pace.
test('the narration fits the 32 s video: 58-62 words asked, 78 the most accepted', () => {
    const words = (n) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');
    assert.equal(NARRATION_WORDS.max, 78);
    assert.ok(NARRATION_WORDS.max / 2.4 <= 32.5, 'the longest narration still ends with the video');
    assert.match(SYSTEM_PROMPT, /narration: 58 to 62 words/);
    assert.equal(parseScript(JSON.stringify({ ...SCRIPT, narration: words(78) })).ok, true);
    assert.equal(parseScript(JSON.stringify({ ...SCRIPT, narration: words(79) })).error, 'script_invalid');
});

// 23 Dec: 70-75 words were asked for, but at the writer's 6.7 characters a word they never fit the 430-character cap.
test('the length asked for fits the spoken caps, for factual and fiction scripts', () => {
    const CHARS_PER_WORD = 6.7;
    // The style line is what keeps the words that short.
    for (const prompt of [SYSTEM_PROMPT, FICTION_SYSTEM_PROMPT]) assert.match(prompt, /short, everyday words and short sentences/);
    const asked = (prompt, re) => prompt.match(re).slice(1).map(Number);
    const factual = asked(SYSTEM_PROMPT, /narration: (\d+) to (\d+) words/);
    const mixed = asked(FICTION_SYSTEM_PROMPT, /(\d+) to (\d+) words, or/);
    const fiction = asked(FICTION_SYSTEM_PROMPT, /or (\d+) to (\d+) words when fiction is true/).map((n) => n + FICTION_LABEL.split(' ').length);
    for (const [min, max] of [factual, mixed, fiction]) {
        assert.ok(min >= NARRATION_WORDS.min, `${min}`);
        assert.ok(max * CHARS_PER_WORD <= NARRATION_SPOKEN_CHARS, `${max}`);
    }
});

test('an unusable script says which check it failed, and only that is logged', async () => {
    const why = (patch) => parseScript(JSON.stringify({ ...SCRIPT, ...patch })).reason;
    assert.equal(parseScript('not json').reason, 'not_json');
    assert.equal(why({ title: '' }), 'title');
    assert.equal(why({ narration: 'too short' }), 'narration_short');
    assert.equal(why({ narration: sentences(90) }), 'narration_long');
    assert.equal(why({ scenes: SCRIPT.scenes.slice(0, 3) }), 'scene_count');
    assert.equal(why({ scenes: [...SCRIPT.scenes.slice(0, 3), 'x'] }), 'scene_length');
    const warned = [];
    const warn = console.warn;
    console.warn = (...args) => warned.push(args);
    try {
        const w = world({ chat: { ok: true, content: JSON.stringify({ ...SCRIPT, scenes: [] }) } });
        await start({ jobId: 'job-1', topic: 'octopuses' }, w.deps);
    } finally {
        console.warn = warn;
    }
    assert.deepEqual(warned, [1, 2].map((attempt) => ['[auto-short] script_invalid', { job_id: 'job-1', attempt, reason: 'scene_count' }]));
});

// Review L-8: a narration over 78 words is cut back at its last sentence end, with no second paid call.
const sentences = (...lengths) => lengths.map((n, k) => Array.from({ length: n }, (_, i) => `${'abcdefgh'[k]}${i}`).join(' ') + '.').join(' ');

test('an 80-word narration is trimmed to its last sentence end at or below 78 words', () => {
    const narration = sentences(20, 20, 20, 15, 5); // 80 words; sentence ends at 20, 40, 60, 75, 80
    assert.equal(narration.split(' ').length, 80);
    const parsed = parseScript(JSON.stringify({ ...SCRIPT, narration }));
    assert.equal(parsed.ok, true);
    const kept = parsed.script.narration.split(' ');
    assert.equal(kept.length, 75);
    assert.ok(kept.length <= NARRATION_WORDS.max && kept.length >= NARRATION_WORDS.min);
    assert.match(parsed.script.narration, /\.$/, 'ends at a sentence end');
    assert.ok(narration.startsWith(parsed.script.narration));
    assert.deepEqual(parsed.trimmed, { from: 80, to: 75 });
    assert.deepEqual(Object.keys(parsed.script), ['title', 'narration', 'scenes'], 'only the trimmed text is stored');
    // A closing quote after the full stop still counts as a sentence end; 78 itself is kept.
    assert.equal(trimNarration(`${sentences(77)} "Wow." more words`).split(' ').length, 78);
    // Within the cap nothing changes and nothing is flagged.
    assert.equal(parseScript(JSON.stringify(SCRIPT)).trimmed, undefined);
});

test('a trim that would leave fewer than 55 words, or a single 90-word sentence, still fails as script_invalid', () => {
    assert.equal(parseScript(JSON.stringify({ ...SCRIPT, narration: sentences(90) })).error, 'script_invalid');
    assert.equal(parseScript(JSON.stringify({ ...SCRIPT, narration: sentences(50, 40) })).error, 'script_invalid', '50 words is below the 55 floor');
    assert.equal(parseScript(JSON.stringify({ ...SCRIPT, narration: sentences(55, 35) })).ok, true, '55 words is kept');
});

// UAT 22 Dec INFO-6: a number-heavy topic ran 37.5 s. "1716" is read as two words, so the caps count spoken length.
test('spoken length counts numbers as they are read', () => {
    assert.equal(spokenWords('In 1716 the keeper lit it.'), 7, 'a year is two spoken words');
    assert.equal(spokenWords('About 1,200 ships and 50% of them.'), 12, '1,200 is four, 50% is three');
    assert.equal(spokenWords('word42 MP3 stays one word each.'), 6, 'digits inside a word do not count extra');
    assert.equal(spokenWords('plain words only here.'), 4);
    assert.equal(spokenChars('plain words.'), 'plain words.'.length);
    assert.equal(spokenChars('In 1716.'), 'In 1716.'.length + 12 - 4, 'a year counts as about twelve spoken characters');
    assert.equal(NARRATION_SPOKEN_CHARS, 430);
    assert.ok(NARRATION_SPOKEN_CHARS / 13.5 <= 32, 'about 13.5 spoken characters a second fits 32 s');
    assert.match(SYSTEM_PROMPT, /Write every number and year in words/);
});

test('a 78-word narration with seven years is over the spoken cap and is trimmed at a sentence end', () => {
    // Six sentences of 13 written words; seven carry a year: 78 written words, 85 spoken.
    const years = ['1716', '1759', '1801', '1848', '1879', '1912', '1953'];
    let y = 0;
    const narration = Array.from({ length: 6 }, (_, k) => Array.from({ length: 13 }, (_, i) => {
        if ((i === 3 || (k === 0 && i === 8)) && y < years.length) return years[y++];
        return `${'abcdef'[k]}${i}`;
    }).join(' ') + '.').join(' ');
    assert.equal(narration.split(' ').length, 78);
    assert.equal(spokenWords(narration), 85);
    const parsed = parseScript(JSON.stringify({ ...SCRIPT, narration }));
    assert.equal(parsed.ok, true);
    assert.match(parsed.script.narration, /\.$/);
    assert.ok(narration.startsWith(parsed.script.narration));
    assert.ok(spokenWords(parsed.script.narration) <= NARRATION_WORDS.max);
    assert.deepEqual(parsed.trimmed, { from: 85, to: spokenWords(parsed.script.narration) });
    // One long sentence with the same numbers has no sentence end to cut at, so it fails and refunds as before.
    assert.equal(parseScript(JSON.stringify({ ...SCRIPT, narration: narration.replace(/\.(?= )/g, '') })).error, 'script_invalid');
});

test('the 430 spoken-character cap: under it passes unchanged, over it is trimmed at a sentence end', () => {
    // A plain 75-word narration of everyday words is untouched.
    const plain = Array.from({ length: 5 }, () => 'Most of the old lights stood on bare rocks far out at sea in winter.').join(' ');
    assert.equal(plain.split(' ').length, 75);
    assert.ok(plain.length <= NARRATION_SPOKEN_CHARS, `${plain.length}`);
    const kept = parseScript(JSON.stringify({ ...SCRIPT, narration: plain }));
    assert.equal(kept.ok, true);
    assert.equal(kept.script.narration, plain);
    assert.equal(kept.trimmed, undefined);
    // 70 long words are within 78 words but run past 430 characters. Cutting them under 430 leaves fewer
    // than 55 words, so the full text goes back and parseScript rejects it (script_invalid, refund as before).
    const long = Array.from({ length: 10 }, () => 'Lighthouse keepers maintained extraordinary lanterns throughout winter.').join(' ');
    assert.equal(long.split(' ').length, 70);
    assert.ok(long.length > NARRATION_SPOKEN_CHARS);
    assert.equal(trimNarration(long), long);
    assert.equal(parseScript(JSON.stringify({ ...SCRIPT, narration: long })).error, 'script_invalid');
    // 75 words over 430 characters with short sentences near the end: cut at the last sentence end that fits.
    const mixed = `${long.split(' ').slice(0, 21).join(' ')} ${Array.from({ length: 10 }, () => 'A cat sat.').join(' ')} Then the storms came. ${Array.from({ length: 5 }, () => 'Big waves hit hard.').join(' ')}`;
    assert.equal(mixed.split(' ').length, 75);
    assert.ok(mixed.length > NARRATION_SPOKEN_CHARS, `${mixed.length}`);
    const trimmedMixed = parseScript(JSON.stringify({ ...SCRIPT, narration: mixed }));
    assert.equal(trimmedMixed.ok, true, `${mixed.length} chars`);
    assert.ok(trimmedMixed.script.narration.length <= NARRATION_SPOKEN_CHARS);
    assert.ok(trimmedMixed.script.narration.length < mixed.length);
    assert.match(trimmedMixed.script.narration, /\.$/);
});

test('trimming adds no charge path: one script call, the usual steps, and a 90-word sentence refunds once', async () => {
    const warned = [];
    const warn = console.warn;
    console.warn = (...args) => warned.push(args);
    try {
        const trimmed = world({ chat: { ok: true, content: JSON.stringify({ ...SCRIPT, narration: sentences(20, 20, 20, 15, 5) }) } });
        let chats = 0;
        const rpcs = [];
        const chat = trimmed.deps.chat;
        const rpc = trimmed.deps.rpc;
        trimmed.deps.chat = async (req) => { chats += 1; return chat(req); };
        trimmed.deps.rpc = async (name, a) => { rpcs.push(name); return rpc(name, a); };
        const r = await start({ jobId: 'job-1', topic: 'octopuses' }, trimmed.deps);
        assert.equal(r.ok, true);
        assert.equal(chats, 1, 'no second script call');
        assert.equal(trimmed.calls.submits.length, 5, 'voice + four scenes, as for any script');
        assert.deepEqual(trimmed.calls.refunds, []);
        assert.ok(!rpcs.some((name) => /debit|charge|ledger/.test(name)), rpcs.join(','));
        assert.equal(trimmed.step('script').output_text.narration.split(' ').length, 75);
        assert.deepEqual(warned, [['[auto-short] narration_trimmed', { job_id: 'job-1', from: 80, to: 75 }]]);

        const long = world({ chat: { ok: true, content: JSON.stringify({ ...SCRIPT, narration: sentences(90) }) } });
        const failed = await start({ jobId: 'job-1', topic: 'octopuses' }, long.deps);
        assert.equal(failed.error, 'script_invalid');
        assert.equal(long.job.state, 'FAILED');
        assert.deepEqual(long.calls.refunds, ['job-1']);
        assert.equal(long.calls.submits.length, 0);
    } finally {
        console.warn = warn;
    }
});

test('a voice longer than the 32 s video is logged, once, and the job carries on', async () => {
    const warned = [];
    const warn = console.warn;
    console.warn = (...args) => warned.push(args);
    try {
        const w = world();
        await start({ jobId: 'job-1', topic: 'octopuses' }, w.deps);
        const long = [{ ...TIMESTAMPS[0], character_end_times_seconds: [...TIMESTAMPS[0].character_end_times_seconds.slice(0, -1), 34.22] }];
        await onStepOutcome({ step: w.step('voice'), outcome: { state: 'success', outputUrl: 'https://v3b.fal.media/v.mp3', timestamps: long } }, w.deps);
        assert.equal(w.step('voice').output_text.voice_ms, 34220);
        assert.deepEqual(warned, [['[auto-short] voice_over_video', { job_id: 'job-1', voice_ms: 34220, video_ms: 32000 }]]);
        assert.deepEqual(w.calls.refunds, []);
        warned.length = 0;
        const fits = world();
        await start({ jobId: 'job-1', topic: 'octopuses' }, fits.deps);
        await onStepOutcome({ step: fits.step('voice'), outcome: { state: 'success', outputUrl: 'https://v3b.fal.media/v.mp3', timestamps: TIMESTAMPS } }, fits.deps);
        assert.deepEqual(warned, [], 'a voice inside the video says nothing');
    } finally {
        console.warn = warn;
    }
});

test('captions group words into cues of at most six, closing at sentence ends', () => {
    const chars = [...'One two three four five six seven. Eight'];
    const t = chars.map((_, i) => i / 10);
    const vtt = captionsVtt([{ characters: chars, character_start_times_seconds: t, character_end_times_seconds: t.map((x) => x + 0.1) }]);
    assert.deepEqual(vtt.split('\n\n').slice(1).map((c) => c.split('\n')[1].trim()),
        ['One two three four five six', 'seven.', 'Eight']);
});

test('copyUrlToR2 with expectMp4 refuses bytes that are not an MP4', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = async () => new Response(new TextEncoder().encode('<html>not a video</html>'), { status: 200, headers: { 'content-type': 'application/octet-stream' } });
    try {
        const r = await copyUrlToR2('https://v3b.fal.media/out.mp4', 'k', {}, { expectMp4: true });
        assert.deepEqual(r, { ok: false, error: 'source not mp4' });
    } finally {
        globalThis.fetch = real;
    }
});

test('fal results map to step outcomes: voice audio + timings, compose video_url, failures, pending', async () => {
    const { falOutcome } = await import('../lib/autoShortWebhook.js');
    const voice = { step: 'voice' };
    const stitch = { step: 'stitch' };
    assert.deepEqual(falOutcome(voice, { status: 'OK', payload: { audio: { url: 'https://v3b.fal.media/a.mp3' }, timestamps: [1] } }),
        { state: 'success', outputUrl: 'https://v3b.fal.media/a.mp3', timestamps: [1] });
    assert.deepEqual(falOutcome(stitch, { status: 'OK', payload: { video_url: 'https://v3b.fal.media/o.mp4', thumbnail_url: 'x' } }),
        { state: 'success', outputUrl: 'https://v3b.fal.media/o.mp4' });
    assert.equal(falOutcome(stitch, { status: 'OK', payload: {} }).errorCode, 'no_output');
    // Failure wins over a success status, as for normal jobs.
    assert.equal(falOutcome(voice, { status: 'OK', error: { code: 'x' } }).state, 'fail');
    assert.equal(falOutcome(voice, { status: 'IN_PROGRESS' }).state, 'pending');
});

test('the sellable Auto Short record takes only a topic', async () => {
    const { capabilityFor, publicCapabilities, checkInputs, declaredInputs } = await import('../lib/modelCapabilities.js');
    const record = capabilityFor('auto-short:v1');
    assert.equal(record.provider, 'veyrnox');
    assert.deepEqual(publicCapabilities(record), {
        kind: 'video',
        lengths: [5],
        inputs: { topic: { type: 'string', max: 200 } },
        media: {},
        presentation: { fixedDurationLabel: 'about 32s' },
    });
    assert.deepEqual(declaredInputs(record, { topic: 'octopuses', prompt: 'x', aspect_ratio: '16:9' }), { topic: 'octopuses' });
    assert.equal(checkInputs(record, {}).ok, false);
});
