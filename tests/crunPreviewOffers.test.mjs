import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, endpointKind, parseEndpoint } from '../packages/adapters/crun.js';
import { capabilityFor, publicCapabilities, lengthsFor } from '../lib/modelCapabilities.js';
import { tieredCredits } from '../lib/resolutionTiers.js';
import { previewOffers, buildEstimateSample } from '../lib/crunPreviewOffers.js';

for (const model of ['openai/gpt-image-2-5', 'openai/gpt-image-2-6']) {
    test(model + ' checks every estimated image size offline', () => {
        const endpoint = 'crun:' + model, target = parseEndpoint(endpoint), record = previewOffers[endpoint];
        assert.equal(endpointKind(endpoint), 'image');
        const options = publicCapabilities(record).resolutionTiers.options;
        assert.deepEqual(options.map(row => row.label), ['1K', '2K', '4K']);
        assert.deepEqual(options.map(row => tieredCredits(3, record, row.id)), [3, 11, 14]);
        for (const size of options) {
            const result = buildEstimateSample(model, { prompt: ' An oak ', resolution: size.id });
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
    assert.deepEqual(lengthsFor(previewOffers[endpoint]), seconds);
    for (const duration of seconds) assert.deepEqual(buildEstimateSample(model, { prompt: 'Lake', duration_seconds: duration, aspect_ratio: '16:9' }),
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
            assert.equal(buildEstimateSample(target.model, { prompt: 'Lake', aspect_ratio }).body.input.aspect_ratio, aspect_ratio);
    }
});

for (const [endpoint, offer] of Object.entries(previewOffers)) {
    test(endpoint + ' keeps Create and dispatch aligned with the private delivery settings', () => {
        const target = parseEndpoint(endpoint);
        const record = capabilityFor(endpoint);
        const menu = publicCapabilities(record);
        const image = record.kind === 'image';
        const aspect = image ? '1:1' : '16:9';
        assert.deepEqual(menu.inputs.aspect_ratio.values, [aspect]);
        assert.deepEqual(menu.media, {});
        assert.deepEqual(menu.lengths, [5]);
        assert.equal(menu.resolutionTiers, undefined);
        assert.equal(menu.presentation.resolutionLabel, offer.fixed.resolution);
        if (offer.fixed.audio || offer.fixed.generate_audio) assert.equal(menu.presentation.audioIncluded, true);
        const order = { prompt: 'Lake', aspect_ratio: aspect, ...(image ? {} : { duration_seconds: 5 }) };
        const exact = buildEstimateSample(target.model, order);
        assert.equal(exact.ok, true);
        assert.deepEqual(buildRequest(target, order), exact);
        assert.deepEqual(buildRequest(target, { prompt: 'Lake' }), exact);
        for (const change of [{ aspect_ratio: 'auto' }, { aspect_ratio: '9:16' }, { aspect_ratio: null },
            { resolution: '1440p' }, { resolution: '4k' }, { duration_seconds: 15 }, { duration_seconds: null },
            { audio: false }, { n: 2 }, { img_urls: [] }, { output_format: 'mov' }]) {
            assert.equal(buildRequest(target, { ...order, ...change }).ok, false, JSON.stringify(change));
        }
    });
}
