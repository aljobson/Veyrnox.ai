import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STEPS, CREDIT_CAP, chooseSteps, runSteps } from '../scripts/probe-crun-tools.mjs';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const MP4 = Buffer.concat([Buffer.alloc(4), Buffer.from('ftypisom'), Buffer.alloc(32)]);

/** A stand-in for Crun: records submits, finishes each task on the first poll, charges what the test says. */
function fakeCrun({ charge = () => 6, submit, output } = {}) {
    const submits = [];
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
    const fetch = async (url, init = {}) => {
        const u = new URL(url);
        if (u.pathname.endsWith('/account/balance')) return json({ code: 200, data: { balance: 500 } });
        if (u.pathname.endsWith('/CreateTask')) {
            submits.push({ body: JSON.parse(init.body), headers: init.headers });
            return submit ? submit() : json({ code: 200, data: { task_id: `t${submits.length}` } });
        }
        if (u.pathname.endsWith('/TaskInfo')) {
            const i = Number(u.searchParams.get('task_id').slice(1)) - 1;
            const video = submits[i].body.model === 'video-enhance';
            return json({ code: 200, data: { status: 'success', credits: charge(i), result: { media_urls: [`https://out.example/${i}.${video ? 'mp4' : 'png'}`] } } });
        }
        return new Response(output ? output(u) : u.pathname.endsWith('.mp4') ? MP4 : PNG);
    };
    return { fetch, submits };
}
const run = async (fake, steps = STEPS) => {
    const outDir = await mkdtemp(join(tmpdir(), 'crun-tools-test-'));
    const lines = [];
    const result = await runSteps(steps, { apiKey: 'secret-key-value', fetch: fake.fetch, sleep: async () => {}, log: (...a) => lines.push(a.join(' ')), outDir, measure: async () => 'measured' });
    return { result, lines, files: await readdir(outDir) };
};

test('the four steps list under the credit cap and send our own public media', () => {
    assert.deepEqual(STEPS.map((s) => s.name), ['upscale-high', 'upscale-ultra', 'expand', 'video-enhance']);
    assert.ok(STEPS.reduce((sum, s) => sum + s.listCredits, 0) <= CREDIT_CAP);
    for (const s of STEPS) assert.match(JSON.stringify(s.input), /https:\/\/veyrnox\.ai\/showcase\//);
});

test('--only picks one step and an unknown name or flag is refused', () => {
    assert.equal(chooseSteps([]).run, false);
    assert.equal(chooseSteps(['--run']).steps.length, 4);
    assert.deepEqual(chooseSteps(['--run', '--only', 'expand']).steps.map((s) => s.name), ['expand']);
    assert.equal(chooseSteps(['--only', 'nope']).ok, false);
    assert.equal(chooseSteps(['--rnu']).ok, false);
});

test('a full run submits each step once, saves each output and never prints the key', async () => {
    const fake = fakeCrun();
    const { result, lines, files } = await run(fake);
    assert.equal(result.ok, true);
    assert.equal(fake.submits.length, 4);
    assert.equal(result.charged, 24);
    assert.deepEqual(files.sort(), ['expand.png', 'upscale-high.png', 'upscale-ultra.png', 'video-enhance.mp4']);
    assert.doesNotMatch(lines.join('\n'), /secret-key-value/);
});

test('it stops before the next submit once the charge passes the cap', async () => {
    const fake = fakeCrun({ charge: () => 40 });
    const { result } = await run(fake);
    assert.equal(result.ok, false);
    assert.equal(fake.submits.length, 1);
});

test('a refused submit stops the run and is not retried', async () => {
    const fake = fakeCrun({ submit: () => new Response(JSON.stringify({ code: 401, message: 'Unauthorized' }), { status: 401 }) });
    const { result, lines } = await run(fake);
    assert.equal(result.ok, false);
    assert.equal(fake.submits.length, 1);
    assert.match(lines.join('\n'), /401/);
});

test('a download that is not an image or MP4 is not written', async () => {
    const { result, files } = await run(fakeCrun({ output: () => Buffer.from('<html>no</html>') }), [STEPS[0]]);
    assert.equal(result.ok, false);
    assert.deepEqual(files, []);
});
