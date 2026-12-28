import test from 'node:test';
import assert from 'node:assert/strict';
import { supplierLimit, supplierMinimum } from '../lib/seedMargin.mjs';
import { minimumRetail } from '../scripts/check-crun-media-estimates.mjs';
import { imageRouteCandidates } from '../scripts/image-route-candidates.mjs';
import { sampleRequest, seedEstimate } from '../lib/seedEstimate.mjs';
import { reviewModels, reviewModes, reviewDefaults } from '../lib/seedSettings.mjs';
import { nativeClipOffer, clipOptions } from '../app/veyrnox/_lib/referencePlan.mjs';
import { searchStudioModels } from '../app/veyrnox/_lib/searchStudioModels.mjs';

const plan = (id, mode = 'text', initial) => ({ id, mode, values: reviewDefaults(id, mode, initial) });
const video = plan('seedance-2.6');
const env = { CRUN_ENABLED: 'true', CRUN_API_KEY: 'server-only' };

test('retail bounds match the release calculator without rounding a supplier cost down', () => {
    for (const price of [1, 2, 3, 5, 12, 113, 417, 429, 9999999, 10000000]) {
        const limit = supplierLimit(price);
        assert.equal(supplierMinimum(limit), price);
        assert.equal(supplierMinimum((Number(limit) + 0.00000001).toFixed(8)), price + 1);
    }
    for (const charge of [0.01, 1.28, 3.2, 5.6, 8, 8.00000001, 13, 65.73, 75, 10000000]) {
        assert.equal(supplierMinimum(charge), minimumRetail(charge));
        assert.ok(supplierMinimum(charge) * 0.00649 / 2 >= charge / 206);
    }
    for (const value of [null, true, {}, [], -1, NaN, Infinity, 0, ' 2', '2e0', '08', '1.000000001', 10000001]) {
        assert.equal(supplierMinimum(value), null);
        assert.equal(supplierLimit(value), null);
    }
});

test('every sample selects only the exact reviewed model and Veyrnox.ai examples', () => {
    for (const id of Object.keys(reviewModels)) for (const mode of Object.keys(reviewModes(id))) {
        const result = sampleRequest(plan(id, mode));
        if (mode === 'upscale') { assert.equal(result, null); continue; }
        assert.ok(result);
        assert.ok(result.model.startsWith('bytedance/' + id.replace('seedance-', 'seedance').replace('.', '-')));
        assert.doesNotMatch(JSON.stringify(result), /flash|task_id|direct_byteplus/i);
        if (mode === 'edit') assert.equal(result.input.duration, -1);
    }
    assert.equal(sampleRequest(plan('seedance-2.6', 'reference', { images: 30 })).input.reference_images.length, 30);
    const transparent = sampleRequest(plan('seedream-5-pro', 'image', { background: 'transparent' }));
    assert.deepEqual(transparent.input.img_urls, ['https://veyrnox.ai/assistant/veyrnox-helper.png']);
    assert.equal(transparent.input.output_format, 'png');
    for (const id of ['seedance-2.5','seedance-2.6']) {
        const audio = sampleRequest(plan(id, 'reference', { images: 0, audios: 1 }));
        assert.deepEqual(audio.input.reference_audios, ['https://veyrnox.ai/examples/review-ambience.wav?slot=1']);
        assert.equal(audio.input.reference_images, undefined);
        const max = sampleRequest(plan(id, 'reference', { images: 30, videos: 10, audios: 10 }));
        assert.equal(new Set(max.input.reference_audios).size, 10);
        assert.equal(new Set(max.input.reference_videos).size, 10);
        assert.ok(max.input.reference_videos.every(url => url.startsWith('https://veyrnox.ai/examples/review-ornament.mp4?slot=')));
        for (const mode of Object.keys(reviewModes(id))) {
            const sample = plan(id, mode);
            const direct = sampleRequest(sample, true);
            if (mode === 'upscale') { assert.equal(direct, null); continue; }
            assert.deepEqual(direct.input, { ...sampleRequest(sample).input, direct_byteplus: true });
            assert.equal(sampleRequest({ ...sample, values: { ...sample.values, direct_byteplus: true } }), null);
        }
    }
    assert.equal(sampleRequest(plan('seedream-5.5'), true), null);
    assert.equal(sampleRequest(plan('seedream-5-pro'), true), null);
    for (const invalid of [null, {}, { ...video, prompt: 'private' }, { ...video, id: ['seedance-2.6'] },
        { ...video, values: { ...video.values, img_urls: ['https://example.test/'] } },
        { ...video, values: { ...video.values, duration: 31 } }, { ...video, mode: 'constructor' }]) {
        assert.equal(sampleRequest(invalid), null);
    }
});

test('provisional samples never provide a minimum, activation, data echo or retry', async () => {
    let calls = 0;
    const check = data => seedEstimate(video, { env, request: async (url, init) => {
        calls++;
        assert.equal(url, 'https://api.crun.ai/api/v1/client/job/estimate-credits');
        assert.equal(init.redirect, 'manual');
        assert.equal(init.headers['X-API-KEY'], env.CRUN_API_KEY);
        assert.deepEqual(JSON.parse(init.body), sampleRequest(video));
        return Response.json({ code: 200, data, message: 'private' });
    } });
    assert.deepEqual(await check({ credits: 75, estimated: true }), { status: 'provisional', estimate: 75 });
    assert.deepEqual(await check({ credits: 75, estimated: false }), { status: 'fixed', cost: 75, minimum: 113 });
    for (const invalid of [{ credits: 2 }, { credits: 0, estimated: false }, { credits: '2', estimated: false },
        { credits: 3, estimated: 'false' }, null]) assert.equal(await check(invalid), null);
    assert.equal(calls, 7);
    assert.equal(await seedEstimate(video, { env: {}, request: () => { calls++; } }), null);
    assert.equal(calls, 7);
    assert.equal(await seedEstimate(video, { env, request: async () => Response.redirect('https://example.test/') }), null);
});

test('an exact still-image listing never comes from a video, variant, wrong origin or wrong version', () => {
    const link = 'https://docs.crun.ai/models/test/example.md';
    const cases = ['Muse Image 2.0 API', 'Kling v4.0 Text to Image', 'MAI Image 2.7 Image-to-Image'];
    const input = titles => titles.map(title => '- [' + title + '](' + link + ')').join('\n');
    for (const row of imageRouteCandidates(input(cases.concat(cases)))) assert.deepEqual(row.urls, [link]);
    const bad = input(['Kling 4.0 Image to Video','Muse Video 2','MAI Image 2.70','Kling 4.0 Flash Text to Image','Muse Image 2.0 Pro']);
    for (const row of imageRouteCandidates(bad + '\n' + input(cases).replaceAll('crun.ai', 'crun.ai.invalid'))) assert.deepEqual(row.urls, []);
});

test('Seedance 2.5 search finds only the two available measured clip modes, never Flash or a text order', () => {
    const model = { id: 'seedance-2.5-edit', credits: 417, modality: 'video-to-video',
        media: { video: { required: true, maxFiles: 1, minSeconds: 4, maxSeconds: 10 } } };
    const extend = { ...model, id: 'seedance-2.5-extend', credits: 429, media: { video: { ...model.media.video, maxSeconds: 6 } } };
    const rows = clipOptions([model, extend]);
    assert.deepEqual(rows.map(r => [r.mode,r.lengths,r.price]), [['restyle','4–10s','417–834'],['extend','4–6s','429']]);
    assert.deepEqual(searchStudioModels([...rows,{ name: 'Seedance 2.6 Flash' }], 'Seedance 2.5').matches, rows);
    assert.deepEqual(clipOptions([model,model,{ ...extend, gated: true }]), []);
    const clip = new Blob(['clip'],{type:'video/mp4'});
    assert.equal(nativeClipOffer([model,extend], 'extend', clip, 7), null);
    assert.equal(nativeClipOffer([model,extend], 'restyle', clip, 7), model);
});
