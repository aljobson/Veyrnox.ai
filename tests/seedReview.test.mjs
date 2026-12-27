import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewDefaults, reviewFields, reviewModels, reviewModes, checkSettings } from '../lib/seedSettings.mjs';
import { prepareSeedReview } from '../lib/seedReview.mjs';
import { seedSamples } from '../scripts/check-crun-media-estimates.mjs';

const still = { url: 'https://example.test/still.png' };
const clip = { url: 'https://example.test/clip.mp4' };
const sound = { url: 'https://example.test/sound.wav' };
const plan = (id, mode, extra = {}) => ({
    id, mode, values: { ...reviewDefaults(id, mode, extra), ...extra },
    ...(mode === 'upscale' ? {} : { prompt: 'Turn slowly.' }),
});

test('each review mode starts with valid options and rejects fields outside that exact version', () => {
    assert.equal(Object.keys(reviewModels).length, 4);
    for (const id of Object.keys(reviewModels)) {
        for (const mode of Object.keys(reviewModes(id))) {
            const values = reviewDefaults(id, mode);
            assert.equal(checkSettings(id, mode, values), '');
            for (const extra of ['', 'endpoint', 'content_moderation', 'direct_byteplus', 'model']) {
                assert.ok(checkSettings(id, mode, { ...values, [extra]: false }));
            }
            for (const key of Object.keys(values)) assert.ok(checkSettings(id, mode, { ...values, [key]: null }));
        }
    }
    for (const id of ['seedance-2.6-flash', 'seedream-5', 'constructor', 'muse-image', 'kling-image', 'mai-image']) {
        assert.equal(prepareSeedReview(plan(id, 'text')).ok, false);
    }
});

test('all 90 calculation examples round trip through the same settings and media rules', () => {
    const samples = [...seedSamples()];
    assert.equal(samples.length, 90);
    for (const { model, input } of samples) {
        const { prompt, task_type, img_urls, reference_images, reference_videos, layer_decomposition, ...fields } = input;
        const video = model.includes('seedance');
        const id = video ? (model.includes('2-5') ? 'seedance-2.5' : 'seedance-2.6')
            : (model.endsWith('pro') ? 'seedream-5-pro' : 'seedream-5.5');
        const mode = task_type || (layer_decomposition ? 'layers' : img_urls ? (video ? 'frames' : 'image') : 'text');
        if (mode === 'edit') delete fields.duration; // derived from the source, never user-supplied
        const images = (img_urls || reference_images || []).map(url => ({ url }));
        const videos = (reference_videos || []).map(url => ({ url }));
        if (images.length) fields.images = images.length;
        if (videos.length) fields.videos = videos.length;
        const draft = { ...plan(id, mode, fields), prompt };
        const result = prepareSeedReview(draft, { images, videos });
        assert.equal(result.ok, true, JSON.stringify(draft));
        assert.equal(result.model, model);
        for (const [key, value] of Object.entries(input)) assert.deepEqual(result.input[key], value, key);
    }
});

test('Seedance keeps frames ordered, references distinct and edit duration tied to the source', () => {
    for (const id of ['seedance-2.5', 'seedance-2.6']) {
        for (let duration = 4; duration <= 30; duration++) {
            assert.equal(prepareSeedReview(plan(id, 'text', { duration, audio: false })).input.duration, duration);
        }
        for (const duration of [3, 4.5, 31, -1]) assert.equal(prepareSeedReview(plan(id, 'text', { duration })).ok, false);
        const frames = plan(id, 'frames', { images: 2 });
        assert.equal(prepareSeedReview(frames, { images: [still] }).ok, false);
        const end = { url: 'https://example.test/end.png' };
        assert.deepEqual(prepareSeedReview(frames, { images: [still, end] }).input.img_urls, [still.url, end.url]);
        const edit = plan(id, 'edit', { output_format: 'mov', return_last_frame: true });
        assert.equal(prepareSeedReview(edit).ok, false);
        assert.equal(prepareSeedReview(edit, { videos: [clip] }).input.duration, -1);
        assert.equal(prepareSeedReview(plan(id, 'extend', { aspect_ratio: '1:1' }), { videos: [clip] }).ok, false);
        const track = plan(id, 'reference', { images: 0, audios: 1 });
        assert.deepEqual(prepareSeedReview(track, { audios: [sound] }).input.reference_audios, [sound.url]);
        const max = plan(id, 'auto', { images: 30, videos: 10, audios: 10 });
        assert.equal(prepareSeedReview(max, {
            images: Array(30).fill(still), videos: Array(10).fill(clip), audios: Array(10).fill(sound),
        }).ok, true);
    }
    assert.equal(prepareSeedReview(plan('seedance-2.6', 'text', { resolution: '480p' })).ok, false);
    assert.equal(prepareSeedReview(plan('seedance-2.5', 'text', { draft: true })).ok, false);
});

test('only a recent, delivered 480p draft on 2.5 can be finished', () => {
    const draft = { model: 'seedance-2.5', delivered: true, createdAt: 1000, id: 'a'.repeat(36), resolution: '480p', draft: true };
    const upscale = plan(draft.model, 'upscale', { resolution: '4k' });
    assert.equal(prepareSeedReview(upscale, { draft }, 2000).input.draft_task_id, draft.id);
    for (const now of [999, 1000 + 14 * 86400000]) assert.equal(prepareSeedReview(upscale, { draft }, now).ok, false);
    assert.equal(prepareSeedReview(upscale, { draft: { ...draft, delivered: false } }, 1000).ok, false);
    assert.equal(prepareSeedReview(plan('seedance-2.6', 'upscale'), { draft }, 1000).ok, false);
});

test('Seedream maintains transparency, layer and text constraints across changes', () => {
    const layers = plan('seedream-5.5', 'layers', { max_images: 100, text_recognition: true });
    const source = { images: [still] };
    assert.equal(prepareSeedReview(layers, source).input.text_recognition, true);
    assert.equal(prepareSeedReview({ ...layers, prompt: 'a'.repeat(5001) }, source).ok, false);
    assert.equal(prepareSeedReview(layers, { images: [{url:'file:///tmp/test'}] }).ok, false);
    assert.equal(prepareSeedReview(layers, { images: [still, still] }).ok, false);
    for (const extra of [{ max_images: 1 }, { max_images: 101 }, { aspect_ratio: '1:1' }]) {
        assert.equal(prepareSeedReview(plan(layers.id, 'layers', extra), source).ok, false);
    }
    const pro = plan('seedream-5-pro', 'image', { background: 'transparent' });
    assert.equal(pro.values.output_format, 'png');
    assert.equal(prepareSeedReview(pro, source).field, 'alpha');
    assert.equal(prepareSeedReview(pro, { images: [{ ...still, alpha: true }] }).input.content_moderation, true);
    assert.ok(!reviewFields(pro.id, 'layers').max_images);
    assert.ok(!reviewDefaults(pro.id, 'image', { ...pro.values, images: 2 }).background);
    assert.ok(!reviewFields(pro.id, 'text').background);
});

test('preflight rejects excess attachments, old values and edited reference counts', () => {
    const text = plan('seedance-2.6', 'text');
    assert.equal(prepareSeedReview(text, { images: [still] }).ok, false);
    for (const fields of [{ videos: 11 }, { audios: 11 }, { images: 31 }, { images: 0 }]) {
        assert.ok(checkSettings('seedance-2.6', 'reference', plan('seedance-2.6', 'reference', fields).values));
    }
    assert.equal(prepareSeedReview(plan('seedance-2.6', 'edit', { duration: -1 }), { videos: [clip] }).ok, false);
    assert.equal(prepareSeedReview(plan('seedance-2.5', 'text', { resolution: '480p', draft: true })).input.draft, true);
    assert.ok(!Object.hasOwn(reviewDefaults('seedance-2.5', 'text', { resolution: '720p', draft: true }), 'draft'));
});
