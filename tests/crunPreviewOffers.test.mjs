import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, endpointKind, parseEndpoint } from '../packages/adapters/crun.js';
import { capabilityFor, checkInputs, publicCapabilities, lengthsFor } from '../lib/modelCapabilities.js';
import { MODELS, modelAspectRatios } from '../app/veyrnox/_lib/tokens.js';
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
    test(endpoint + ' offers every supported ratio at the original duration and resolution', () => {
        const target = parseEndpoint(endpoint);
        const record = capabilityFor(endpoint);
        const menu = publicCapabilities(record);
        const image = record.kind === 'image';
        const aspect = image ? '1:1' : '16:9';
        const expected = ['16:9', '9:16', '1:1', '4:3', '3:4', 'auto'];
        if (target.model !== 'muse-video-2-t2v') expected.push('21:9');
        if (image) expected.push('2:3', '3:2', '4:5', '5:4');
        assert.deepEqual([...menu.inputs.aspect_ratio.values].sort(), expected.sort());
        if (target.model === 'muse-video-2-t2v') {
            const fallback = MODELS.find(m => m.id === 'muse-video-2');
            assert.deepEqual(modelAspectRatios(fallback).sort(), expected);
        }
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
        for (const aspect_ratio of expected) {
            const inputs = { ...order, aspect_ratio };
            assert.deepEqual(checkInputs(record, inputs), { ok: true });
            assert.deepEqual(buildRequest(target, inputs), {
                ok: true, body: { model: target.model, input: { ...exact.body.input, aspect_ratio } },
            });
        }
        const unsupported = image ? '2:1' : target.model === 'muse-video-2-t2v' ? '21:9' : '4:5';
        assert.equal(checkInputs(record, { ...order, aspect_ratio: unsupported }).ok, false);
        for (const change of [{ aspect_ratio: unsupported }, { aspect_ratio: null },
            { resolution: '1440p' }, { resolution: '4k' }, { duration_seconds: 15 }, { duration_seconds: null },
            { audio: false }, { n: 2 }, { img_urls: [] }, { output_format: 'mov' }]) {
            assert.equal(buildRequest(target, { ...order, ...change }).ok, false, JSON.stringify(change));
        }
    });
}
