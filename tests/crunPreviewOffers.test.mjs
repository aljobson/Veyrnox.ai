import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, endpointKind, parseEndpoint } from '../packages/adapters/crun.js';
import { capabilityFor, publicCapabilities, lengthsFor } from '../lib/modelCapabilities.js';
import { tieredCredits } from '../lib/resolutionTiers.js';
import { previewOffers } from '../lib/crunPreviewOffers.js';

for (const model of ['openai/gpt-image-2-5', 'openai/gpt-image-2-6']) {
    test(model + ' exposes only priced text sizes and translates the public labels', () => {
        const endpoint = 'crun:' + model, target = parseEndpoint(endpoint), record = capabilityFor(endpoint);
        assert.equal(endpointKind(endpoint), 'image');
        const options = publicCapabilities(record).resolutionTiers.options;
        assert.deepEqual(options.map(row => row.label), ['1K', '2K', '4K']);
        assert.deepEqual(options.map(row => tieredCredits(3, record, row.id)), [3, 11, 14]);
        for (const size of options) {
            const result = buildRequest(target, { prompt: ' An oak ', resolution: size.id });
            assert.deepEqual(result.body, { model, input: { prompt: 'An oak', resolution: size.label.toLowerCase(),
                aspect_ratio: model.endsWith('2-5') ? '1:1' : 'auto', n: 1, model_variant: 'flare' } });
        }
        for (const bad of [{ resolution: '720p' }, { model_variant: 'sunburst' }, { n: 2 }, { duration_seconds: 5 }])
            assert.equal(buildRequest(target, { prompt: 'An oak', ...bad }).ok, false);
    });
}
for (const [model, seconds, fields] of [
    ['muse-video-2-t2v', [5, 15, 30], { resolution: '720p', generate_audio: true }],
    ['happywan-prime-t2v', [5, 15, 30, 45], { resolution: '720P', audio: true }],
    ['kling/4-5-preview-t2v', [5, 15, 30, 45], { resolution: '480p' }],
]) test(model + ' sends only priced lengths with the exact audio and size fields', () => {
    const endpoint = 'crun:' + model, target = parseEndpoint(endpoint);
    assert.equal(endpointKind(endpoint), 'video');
    assert.deepEqual(lengthsFor(capabilityFor(endpoint)), seconds);
    for (const duration of seconds) assert.deepEqual(buildRequest(target, { prompt: 'Lake', duration_seconds: duration, aspect_ratio: '16:9' }),
        { ok: true, body: { model, input: { prompt: 'Lake', aspect_ratio: '16:9', duration, ...fields } } });
    for (const bad of [{ duration_seconds: '5' }, { duration_seconds: 25 }, { audio_enabled: false }, { resolution: '1080p' }])
        assert.equal(buildRequest(target, { prompt: 'Lake', ...bad }).ok, false);
});
test('staged offers fail closed on missing prompts, foreign inputs, references and unsupported ratios', () => {
    assert.equal(Object.keys(previewOffers).length, 5);
    for (const [endpoint, record] of Object.entries(previewOffers)) {
        const target = parseEndpoint(endpoint);
        for (const bad of [{ prompt: ' ' }, { prompt: 'x'.repeat(record.inputs.prompt.max + 1) }, { aspect_ratio: '11:12' },
            { image_url: 'https://example.invalid/image' }, { img_urls: [] }, { video_url: 'https://example.invalid/video' }])
            assert.equal(buildRequest(target, { prompt: 'Lake', ...bad }).ok, false);
        for (const aspect_ratio of record.inputs.aspect_ratio.values)
            assert.equal(buildRequest(target, { prompt: 'Lake', aspect_ratio }).body.input.aspect_ratio, aspect_ratio);
    }
});
