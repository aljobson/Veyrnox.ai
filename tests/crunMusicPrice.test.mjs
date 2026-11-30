import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkCrunMusicPrice } from '../scripts/check-crun-music-price.mjs';

const ESTIMATE_URL = 'https://api.crun.ai/api/v1/client/job/estimate-credits';
const KEY = 'crun-price-test-secret';
const BODY = { model: 'suno/music-generate', input: { mode: 'simple', model: 'v6', instrumental: true, prompt: 'A calm instrumental melody.' } };
const script = fileURLToPath(new URL('../scripts/check-crun-music-price.mjs', import.meta.url));
const stub = new URL('./fixtures/provider-balances-fetch.mjs', import.meta.url).href;
const exact = (credits = 12) => ({ code: 200, data: { credits, estimated: false } });

function run(answer, key = KEY) {
    const result = spawnSync(process.execPath, ['--import', stub, script], {
        env: { PATH: process.env.PATH, CRUN_BALANCE_API_KEY: key, PROVIDER_BALANCE_STUB: JSON.stringify({ [ESTIMATE_URL]: answer }) },
        encoding: 'utf8',
    });
    return { code: result.status, output: result.stdout + result.stderr };
}

test('Crun price: one fixed estimate POST uses the exact simple v6 task body, header only and a timeout', async () => {
    const calls = [];
    const code = await checkCrunMusicPrice(KEY, async (url, init) => {
        calls.push({ url, init });
        return new Response(JSON.stringify(exact()));
    }, () => {});
    assert.equal(code, 0);
    assert.equal(calls.length, 1, 'must never submit a CreateTask');
    const { url, init } = calls[0];
    assert.equal(url, ESTIMATE_URL);
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), BODY);
    assert.deepEqual(init.headers, { Accept: 'application/json', 'Content-Type': 'application/json', 'X-API-KEY': KEY });
    assert.equal(init.redirect, 'manual');
    assert.ok(init.signal instanceof AbortSignal);
});

test('Crun price CLI: exact equal exits 0; any exact difference exits 1', () => {
    for (const credits of [12, 11, 12.001, 13, 0]) {
        const r = run({ body: exact(credits) });
        assert.equal(r.code, credits === 12 ? 0 : 1, r.output);
        assert.match(r.output, credits === 12 ? /exact.*12/i : /differs/i);
    }
});

test('Crun price CLI: estimated, malformed, non-200 and failed reads exit 2 without vendor text or keys', () => {
    const answers = [
        ...[true, undefined, null, 'false', 0].map((estimated) => ({ body: { code: 200, data: { credits: 12, estimated } } })),
        ...['12', null, undefined, {}, true].map((credits) => ({ body: exact(credits === undefined ? null : credits) })),
        { body: { code: 200, data: { estimated: false } } },
        { body: '{"code":200,"data":{"credits":1e999,"estimated":false}}' },
        ...[201, 202, 204, 302, 401, 403, 429, 500].map((status) => ({ status, body: status === 204 ? undefined : exact() })),
        ...[401, 403, 429, 500, '200', undefined].map((code) => ({ body: { ...exact(), code, message: `vendor-private ${KEY}` } })),
        { body: '<html>vendor-private</html>' }, { body: [] }, { body: null },
        { body: 'x'.repeat(70 * 1024) },
        { throws: 'TimeoutError' }, { throws: 'AbortError' }, { throws: 'TypeError' },
    ];
    for (const answer of answers) {
        const r = run(answer);
        assert.equal(r.code, 2, `${JSON.stringify(answer).slice(0,180)}: ${r.output}`);
        assert.match(r.output, /could not verify/i);
        assert.doesNotMatch(r.output, /crun-price-test-secret|vendor-private/);
    }
});

test('Crun price: missing key never fetches, body-read failure is sanitized', async () => {
    for (const key of ['', '   ', undefined]) {
        assert.equal(await checkCrunMusicPrice(key, () => { assert.fail('must not fetch'); }, () => {}), 2);
    }
    assert.equal(run({ body: exact() }, '').code, 2);
    const output = [];
    assert.equal(await checkCrunMusicPrice(KEY, async () => ({ status: 200, text: async () => { throw new Error(KEY); } }), (line) => output.push(line)), 2);
    assert.doesNotMatch(output.join('\n'), new RegExp(KEY));
});
