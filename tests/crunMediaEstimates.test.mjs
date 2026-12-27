import test from 'node:test';
import assert from 'node:assert/strict';
import { minimumRetail, samples, report } from '../scripts/check-crun-media-estimates.mjs';

test('exact price floors use whole retail credits and reject ambiguous values', () => {
    for (const [raw, expected] of [[65.73, 99], [391.69, 588], [2, 3], [2.000001, 4], [0.01, 1]]) {
        assert.equal(minimumRetail(raw), expected);
        assert.ok(expected * 3245 * 206 >= raw * 1e6);
    }
    for (const value of [null, '65.73', 0, -1, NaN, Infinity, 1e-10, 1e30]) assert.equal(minimumRetail(value), null);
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
