import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { collections, motionTemplates, shotPrompt, startMotion } from '../../../app/veyrnox/_lib/motionTemplates.mjs';
import { motionMedia } from '../../../app/veyrnox/_lib/motionMedia.mjs';
import { HOME_MOTION_TEMPLATES, MOTION_COLLECTIONS, MOTION_TEMPLATES, motionById, motionOffer, motionPosterUrl, motionRatio, motionShotHref, motionShots, motionVideoUrl, searchMotion } from '../src/lib/motionTemplates';
import type { CatalogModel } from '../src/lib/media';

const model = (id: string, credits: number, over: Partial<CatalogModel> = {}, inputs: object = {}): CatalogModel => ({
    id, name: id.toUpperCase(), modality: 'text-to-video', credits, gated: false, durations: [5, 10],
    capabilities: { inputs: { prompt: { max: 2500 }, aspect_ratio: { values: ['9:16', '16:9'] }, ...inputs } }, ...over,
});
const first = MOTION_TEMPLATES[0];

test('the app lists every website motion template, in the same order', () => {
    expect(MOTION_TEMPLATES.map((item) => item.id)).toEqual(motionTemplates.map((item: { id: string }) => item.id));
    expect(MOTION_TEMPLATES.length).toBeGreaterThanOrEqual(127);
    expect(MOTION_COLLECTIONS).toEqual(collections);
});

test('every template has a picture and a clip published on the site', () => {
    for (const item of MOTION_TEMPLATES) {
        const base = motionMedia(item.id);
        expect(base).toBe(`/motion-previews/${item.id}`);
        expect(motionPosterUrl(item.id, 'https://x.test')).toBe(`https://x.test${base}.jpg`);
        expect(motionVideoUrl(item.id, 'https://x.test')).toBe(`https://x.test${base}.mp4`);
        for (const type of ['jpg', 'mp4']) expect(existsSync(resolve(__dirname, `../../../public${base}.${type}`))).toBe(true);
        expect(motionRatio(item)).toBeGreaterThan(0);
    }
});

test('Home leads with one template from each collection', () => {
    expect(HOME_MOTION_TEMPLATES.map((item) => item.group)).toEqual(MOTION_COLLECTIONS.map((item) => item.id));
});

test('finds a template by id, and filters by collection and words', () => {
    expect(motionById('first-light')?.name).toBe('First light');
    expect(motionById('nope')).toBeNull();
    expect(motionById(undefined)).toBeNull();
    expect(searchMotion('', '')).toHaveLength(MOTION_TEMPLATES.length);
    expect(searchMotion('fashion', '').every((item) => item.group === 'fashion')).toBe(true);
    expect(searchMotion('', ' SEASONAL lookbook ').map((item) => item.id)).toContain('lookbook');
    expect(searchMotion('', 'zzzz-none')).toEqual([]);
});

test('the shots carry the same words the website sends, with the person\'s own subject when given', () => {
    const shots = motionShots(first, '');
    expect(shots.map((shot) => shot.prompt)).toEqual(first.steps.map((_, i) => shotPrompt(startMotion(first), i)));
    expect(shots.map((shot) => shot.number)).toEqual([1, 2, 3]);
    const mine = motionShots(first, '  My red kettle ');
    expect(mine.every((shot) => shot.prompt.startsWith('My red kettle.'))).toBe(true);
});

describe('the price', () => {
    test('is the cheapest open text-to-video model that can make every shot in the template\'s shape', () => {
        const offer = motionOffer(first, [
            model('dear', 90), model('cheap', 23),
            model('gated', 1, { gated: true }),
            model('photo', 2, { modality: 'image-to-video' }),
            model('square', 3, {}, { aspect_ratio: { values: ['1:1'] } }),
            model('short', 4, {}, { prompt: { max: 20 } }),
            model('topic', 5, { capabilities: { inputs: { topic: { max: 200 } } } }),
        ]);
        expect(offer).toMatchObject({ model: { id: 'cheap' }, duration: 5, credits: 23, total: 69 });
    });

    test('is priced for the length each clip starts at', () => {
        expect(motionOffer(first, [model('long', 10, { durations: [10] })])).toMatchObject({ duration: 10, credits: 20, total: 60 });
    });

    test('is missing when nothing can make it', () => {
        expect(motionOffer(first, [])).toBeNull();
        expect(motionOffer(first, [model('nolength', 9, { durations: [] }), model('unlisted', 9, { durations: undefined })])).toBeNull();
    });
});

test('a shot opens Create on the priced model with its words, shape, length and picture', () => {
    const offer = motionOffer(first, [model('cheap', 23)])!;
    const shot = motionShots(first, '')[1];
    expect(motionShotHref(first, shot, offer, 'First light, shot 2')).toEqual({ pathname: '/create/[modelId]', params: {
        modelId: 'cheap', tmodel: 'cheap', prompt: shot.prompt, aspect: first.ratio, duration: '5',
        tpl: 'First light, shot 2', tratio: first.ratio, tposter: motionPosterUrl(first.id),
    } });
});
