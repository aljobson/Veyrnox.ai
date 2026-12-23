import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseProbe, failureReason } from '../scripts/probe-crun.mjs';
import { buildRequest, parseEndpoint } from '../packages/adapters/crun.js';

test('the public figure probe builds an 8 second vertical Seedance Mini request and names its price', () => {
    const { ok, probe } = chooseProbe(['seedance-mini-person']);
    assert.equal(ok, true);
    assert.equal(probe.usd, 0.25);
    const built = buildRequest(parseEndpoint(probe.endpoint), probe.inputs);
    assert.equal(built.ok, true);
    assert.deepEqual(built.body, {
        model: 'bytedance/seedance2-0-mini-t2v',
        input: { prompt: probe.inputs.prompt, duration: 8, resolution: '720p', aspect_ratio: '9:16', audio: true },
    });
});

test('a failed probe prints the reason Crun gave', () => {
    assert.equal(failureReason({ data: { result: { code: 'x', message: 'blocked' } } }), '{"code":"x","message":"blocked"}');
    assert.equal(failureReason({ message: 'no result' }), 'no result');
    assert.equal(failureReason(null), 'none given');
});
