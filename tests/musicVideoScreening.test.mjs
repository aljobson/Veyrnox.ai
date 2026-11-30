import test from 'node:test';
import assert from 'node:assert/strict';
import { musicVideoPrompt, screenMusicVideoText } from '../lib/musicVideoScreening.js';
import { buildRequest } from '../packages/adapters/crun.js';

const env = { OPENAI_API_KEY: 'test-key' };
const input = { look: 'secret look', shots: [{ ordinal: 2, text: 'secret two' }, { ordinal: 4, text: 'secret four' }] };
const strings = ['secret look', 'secret two', 'secret four', 'secret look\nsecret two', 'secret look\nsecret four'];
const clean = (n = strings.length) => Array.from({ length: n }, () => ({ flagged: false, categories: { x: false } }));
async function run(answer, over = {}) {
    const calls = [], logs = [], saved = { ...console };
    for (const level of ['error', 'warn', 'log', 'info']) console[level] = (...args) => logs.push(args.join(' '));
    try {
        const result = await screenMusicVideoText(over.input || input, { env: over.env || env, fetcher: async (...args) => {
            calls.push(args); return typeof answer === 'function' ? answer() : answer;
        } });
        assert.ok(!logs.join('').includes('secret'), 'text is never logged');
        return { result, calls, logs };
    } finally { Object.assign(console, saved); }
}

test('one request, plain strings: the look, each text and each composed prompt', async () => {
    const { result, calls, logs } = await run(Response.json({ results: clean() }));
    assert.deepEqual(result, { ok: true }); assert.equal(calls.length, 1); assert.deepEqual(logs, []);
    const [url, init, timeout] = calls[0];
    assert.equal(url, 'https://api.openai.com/v1/moderations'); assert.equal(timeout, 10000);
    assert.deepEqual(JSON.parse(init.body), { model: 'omni-moderation-latest', input: strings });
    assert.equal(init.headers.Authorization, 'Bearer test-key');
});
for (const [index, field] of [[0, { field: 'look' }], [1, { field: 'shot', ordinal: 2 }], [2, { field: 'shot', ordinal: 4 }],
    [3, { field: 'shot', ordinal: 2 }], [4, { field: 'shot', ordinal: 4 }]]) {
    test(`flagged input ${index} names only the field`, async () => {
        const results = clean().map((r, i) => (i === index ? { flagged: true, categories: { sexual: true } } : r));
        const { result, logs } = await run(Response.json({ results }));
        assert.deepEqual(result, { ok: false, error: 'text_refused', ...field });
        assert.equal(logs.length, 1); assert.ok(!logs[0].includes('sexual'));
    });
}
for (const [name, answer, over] of [
    ['network error', () => { throw new Error('secret'); }],
    ['timeout', () => { throw new DOMException('secret', 'AbortError'); }],
    ...[201, 400, 401, 403, 429, 500, 503].map((status) => [`status ${status}`, Response.json({ results: clean() }, { status })]),
    ['not JSON', new Response('secret')], ['null body', Response.json(null)], ['no results', Response.json({})],
    ['too few results', Response.json({ results: clean(4) })], ['too many results', Response.json({ results: clean(6) })],
    ['no results at all', Response.json({ results: [] })],
    ['flagged missing', Response.json({ results: [...clean(4), {}] })], ['null result', Response.json({ results: [...clean(4), null] })],
    ['flagged not boolean', Response.json({ results: [...clean(4), { flagged: 'false' }] })],
]) test(`fails closed: ${name}`, async () => {
    const { result } = await run(answer, over);
    assert.deepEqual(result, { ok: false, error: 'screening_unavailable' });
});
test('fails closed without a key or with empty text, and sends nothing', async () => {
    for (const over of [{ env: {} }, { input: { ...input, look: '' } }, { input: { look: 'x', shots: [{ ordinal: 1, text: '' }] } },
        { input: { look: 'x', shots: [{ ordinal: 1, text: undefined }] } }]) {
        const { result, calls } = await run(Response.json({ results: clean() }), over);
        assert.deepEqual(result, { ok: false, error: 'screening_unavailable' }); assert.equal(calls.length, 0);
    }
});
test('the longest composed prompt (1001 characters) reaches the supplier unchanged', () => {
    const prompt = musicVideoPrompt('l'.repeat(200), 's'.repeat(800));
    assert.equal(prompt.length, 1001);
    const payload = { model: 'google/veo3-1-lite-t2v', input: { prompt, duration: 8, resolution: '720p', aspect_ratio: '9:16' } };
    assert.deepEqual(buildRequest({ model: payload.model }, payload.input), { ok: true, body: payload });
});
