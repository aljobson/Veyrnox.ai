import test from 'node:test';
import assert from 'node:assert/strict';
import { minimumRetail, samples, nativeSamples, seedSamples, report } from '../scripts/check-crun-media-estimates.mjs';

test('exact price floors use whole retail credits and reject ambiguous values', () => {
    for (const [raw, expected] of [[65.73, 99], [391.69, 588], [2, 3], [2.000001, 4], [0.01, 1]]) {
        assert.equal(minimumRetail(raw), expected);
        assert.ok(expected * 3245 * 206 >= raw * 1e6);
    }
    for (const value of [null, '65.73', 0, -1, NaN, Infinity, 1e-10, 1e30]) assert.equal(minimumRetail(value), null);
});

test('the standard calculation covers every Lite length and keeps reference and multi-shot variants distinct', () => {
    const all = [...samples()];
    const byModel = model => all.filter(item => item.model === model).map(item => item.input);
    assert.deepEqual(byModel('google/veo3-1-lite-t2v').map(x => [x.duration, x.resolution]),
        [[4, '4k'], [6, '4k'], [8, '4k']]);
    const photos = byModel('google/veo3-1-lite-i2v');
    assert.equal(photos.length, 9);
    assert.ok(photos.every(x => x.img_urls.length === 1 && x.img_urls[0].startsWith('https://veyrnox.ai/')));
    assert.deepEqual(byModel('minimax/hailuo-02').map(x => x.duration), [6, 10]);
    const shots = byModel('wan/2-5-preview-t2v');
    assert.equal(shots.length, 6);
    assert.ok(shots.every(x => x.shot_type === 'multi' && x.prompt_extend === true));
});

test('only estimates are sent, no prompts, keys or response strings in the report', async () => {
    const lines = [], tasks = [...samples()];
    assert.equal(new Set(tasks.map(task => JSON.stringify(task))).size, tasks.length);
    assert.ok(tasks.length < 100);
    assert.ok(tasks.some(({ input }) => input.img_urls?.length === 2 && input.duration === 25));
    let i = 0;
    const code = await report('private-token', async (url, options) => {
        assert.equal(url, 'https://api.crun.ai/api/v1/client/job/estimate-credits');
        assert.equal(options.redirect, 'manual');
        assert.equal(options.headers['X-API-KEY'], 'private-token');
        assert.deepEqual(JSON.parse(options.body), tasks[i++]);
        return Response.json({ code: 200, data: { credits: 65.73, estimated: false }, message: 'private-value' });
    }, line => lines.push(line), async () => {});
    assert.equal(code, 0);
    assert.equal(lines.length, tasks.length);
    assert.doesNotMatch(lines.join(''), /private|https|ceramic/);
    assert.ok(lines.every(line => JSON.parse(line.slice(12)).minimum === 99));
});

test('no guess or fallback price on partial, stale, unauthorised or estimated results', async () => {
    for (const data of [{ credits: 20 }, { credits: 20, estimated: true }, { credits: '1', estimated: false }]) {
        const lines = [];
        const code = await report('test', async () => Response.json({ code: 200, data }), line => lines.push(line), async () => {});
        assert.equal(code, 1);
        assert.ok(lines.length);
        assert.doesNotMatch(lines.join(''), /credits|minimum/);
    }
    for (const status of [401, 403, 429, 503]) {
        let n = 0;
        assert.equal(await report('test', async () => { n++; return new Response(null, { status }); }), 1);
        assert.equal(n, 1);
    }
    assert.equal(await report('', async () => assert.fail()), 1);
});

test('native estimates preserve mode, ordered frames and sound with no generation calls', async () => {
    const cases = [...nativeSamples()], rows = [];
    assert.equal(new Set(cases.map(row => JSON.stringify(row))).size, cases.length);
    assert.ok(cases.length < 100);
    let index = 0;
    const result = await report('test', async (url, options) => {
        assert.equal(url, 'https://api.crun.ai/api/v1/client/job/estimate-credits');
        assert.deepEqual(JSON.parse(options.body), cases[index++]);
        return Response.json({ code: 200, data: { estimated: false, credits: 70 } });
    }, line => rows.push(JSON.parse(line.slice(12))), async () => {}, true);
    assert.equal(result, 0);
    assert.equal(rows.length, cases.length);
    assert.equal(rows.filter(row => row.mode === 'std' && row.images === 2 && row.audio === false).length, 3);
    assert.ok(rows.some(row => row.model === 'google/nano-banana-3' && row.resolution === '4K' && row.images === 1));
    assert.equal(rows.filter(row => row.resolution === '480P' && row.model === 'happywan-t2v').length, 9);
    assert.doesNotMatch(JSON.stringify(rows), /https:|jug|img_urls/);
});

test('unpriced settings identify the blocker without echoing untrusted response fields', async () => {
    const rows = [];
    const responses = [
        Response.json({ code: 200, data: { estimated: true, credits: 1 } }),
        Response.json({ code: 400, message: 'private' }),
        Response.json({ code: 'private', data: { estimated: false, credits: 'private' } }),
        new Response('private', { status: 422 }),
        new Response('private', { status: 429 }),
    ];
    const result = await report('private', async () => responses.shift(), line => rows.push(JSON.parse(line.slice(12))), async () => {});
    assert.equal(result, 1);
    assert.deepEqual(rows.map(row => [row.reason, row.http]), [
        ['provisional', 200], ['supplier', 200], ['malformed', 200], ['http', 422], ['http', 429],
    ]);
    assert.doesNotMatch(JSON.stringify(rows), /credits|minimum|private|prompt":/);
    for (const [reason, request] of [
        ['transport', async () => { throw new Error('private'); }],
        ['oversize', async () => new Response('private'.repeat(3000))],
        ['malformed', async () => new Response('private')],
    ]) {
        const lines = [];
        assert.equal(await report('private', request, line => lines.push(line), async () => {}), 1);
        assert.equal(lines.length, 1);
        assert.equal(JSON.parse(lines[0].slice(12)).reason, reason);
        assert.doesNotMatch(lines[0], /private|minimum|credits/);
    }
});

test('Seedance and Seedream quote checks distinguish each variant without creating a task', async () => {
    const cases = [...seedSamples()], rows = [];
    assert.equal(cases.length, 90);
    assert.equal(new Set(cases.map(sample => JSON.stringify(sample))).size, cases.length);
    let index = 0;
    const result = await report('private', async (url, options) => {
        assert.equal(url, 'https://api.crun.ai/api/v1/client/job/estimate-credits');
        assert.equal(options.redirect, 'manual');
        const sample = JSON.parse(options.body);
        assert.deepEqual(sample, cases[index++]);
        const { input, model } = sample;
        assert.ok(!model.endsWith('-d2v') && !('direct_byteplus' in input));
        for (const ref of [...(input.img_urls || []), ...(input.reference_images || []), ...(input.reference_videos || [])]) {
            assert.match(ref, /^https:\/\/veyrnox\.ai\/motion-previews\/(ornament|autumn)\.(jpg|mp4)$/);
        }
        if (model.startsWith('bytedance/seedance2-6')) assert.notEqual(input.resolution, '480p');
        if (input.draft) assert.equal(input.resolution, '480p');
        if (input.layer_decomposition) assert.ok(!('aspect_ratio' in input) && input.img_urls.length === 1);
        return Response.json({ code: 200, data: { estimated: input.duration === -1, credits: 2 } });
    }, line => rows.push(JSON.parse(line.slice(12))), async () => {}, 'seed');
    assert.equal(result, 1);
    assert.equal(rows.length, cases.length);
    assert.equal(new Set(rows.map(row => JSON.stringify(row))).size, cases.length);
    assert.equal(rows.filter(row => row.task === 'edit' && row.videos === 1 && row.reason === 'provisional' && !row.minimum).length, 2);
    assert.equal(rows.filter(row => row.minimum === 3).length, 88);
    assert.equal(rows.filter(row => row.layers).length, 2);
    assert.doesNotMatch(JSON.stringify(rows), /private|https|jug|reference_images|img_urls/);
});
