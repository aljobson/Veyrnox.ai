import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { projects } from '../../../app/veyrnox/_lib/motionProjects.mjs';
import { directoryEntries, findSeries, seriesList } from '../../../app/veyrnox/_lib/projectKits.mjs';
import { studioCards } from '../../../app/veyrnox/_lib/studioCards.mjs';
import { NO_PHOTO_IDEAS } from '../../../app/veyrnox/_lib/noPhotoIdeas.js';
import { portraits } from '../../../app/veyrnox/_lib/studioPortraits.mjs';
import { storySkills } from '../../../app/veyrnox/_lib/storySkills.mjs';
import { shotPrompt } from '../../../app/veyrnox/_lib/motionTemplates.mjs';
import { MOTION_SUBJECT_MAX, motionById, motionOffer, motionPosterUrl, motionRatio, motionShotHref, motionShots, motionShotsRequest, motionVideoUrl } from '../src/lib/motionTemplates';
import { STUDIO_GROUPS, STUDIO_PROJECTS, searchStudioProjects, studioProjectById } from '../src/lib/studioProjects';
import type { CatalogModel } from '../src/lib/media';
import webEnglish from '../../../lib/i18n/messages/en.mjs';

type Entry = { token: string; name: string; slug: string; project: { subject: string; ratio: string; scenes: { step: string }[] }; brief: { kind?: string } | null };
const entries = directoryEntries('', '') as Entry[];
const aspects = ['9:16', '16:9', '1:1', '4:5', '3:4'];
const model = (id: string, modality: string, credits: number, over: Partial<CatalogModel['capabilities']> = {}): CatalogModel => ({
    id, name: id, modality, credits, gated: false, durations: [5], capabilities: { inputs: { prompt: { max: 20000 }, aspect_ratio: { values: aspects } }, ...over },
});
const catalog = [
    model('film', 'text-to-video', 23), model('still', 'text-to-image', 3),
    model('film-photo', 'image-to-video', 99, { inputs: { prompt: { max: 20000 } }, media: { image: { required: true, maxFiles: 1 } } }),
    model('still-photo', 'image-to-image', 5, { media: { image: { required: true, maxFiles: 4 } } }),
];
const byId = (id: string) => studioProjectById(id)!;

describe('the app lists what the website\'s Studio lists', () => {
    test('every directory template, in the same collections and order', () => {
        for (const series of seriesList as { id: string }[]) {
            const names = (directoryEntries(series.id, '') as Entry[]).map((entry) => entry.name);
            expect(searchStudioProjects(series.id, '').map((item) => item.name)).toEqual(names);
        }
        expect(entries.length).toBeGreaterThanOrEqual(459);
    });

    test('the project drafts, studio cards and story plans outside the directory too', () => {
        const listed = new Set(STUDIO_PROJECTS.map((item) => item.id.split(':').pop()));
        for (const { slug } of projects as { slug: string }[]) expect(listed).toContain(slug);
        for (const { id } of studioCards as { id: string }[]) expect(listed).toContain(id);
        for (const { id } of storySkills as { id: string }[]) expect(listed).toContain(id);
        expect(STUDIO_PROJECTS.length).toBeGreaterThanOrEqual(563);
    });

    test('ids are unique and open the same project, and a plain motion template keeps its own id', () => {
        expect(new Set(STUDIO_PROJECTS.map((item) => item.id)).size).toBe(STUDIO_PROJECTS.length);
        for (const item of STUDIO_PROJECTS) expect(studioProjectById(item.id)).toBe(item);
        for (const item of STUDIO_PROJECTS.filter((entry) => !entry.project && !entry.prompt)) expect(motionById(item.id)).toBe(item);
        expect(studioProjectById('kit:nope')).toBeNull();
        expect(studioProjectById(undefined)).toBeNull();
    });

    test('every collection has a name and something in it', () => {
        for (const { id, name } of STUDIO_GROUPS) {
            expect(name).toMatch(/^[A-Z]/);
            expect(name).not.toMatch(/^guide/);
            expect(searchStudioProjects(id, '').length).toBeGreaterThan(0);
        }
        for (const { id } of seriesList as { id: string }[]) expect(findSeries(id) && STUDIO_GROUPS.some((group) => group.id === id)).toBe(true);
    });

    test('words narrow the list across names and subjects', () => {
        expect(searchStudioProjects('', '')).toHaveLength(STUDIO_PROJECTS.length);
        expect(searchStudioProjects('', ' ramadan ').map((item) => item.name)).toContain('Shared Evening Meal');
        expect(searchStudioProjects('', 'zzzz-none')).toEqual([]);
    });
});

describe('the ideas and portraits that come with their own words and model', () => {
    test('every no-photo idea and portrait is listed, with the website\'s exact prompt, model and shape', () => {
        for (const idea of NO_PHOTO_IDEAS as { id: string; model: string; prompt: string; video: string; poster: string }[]) {
            const item = byId(`idea:${idea.id}`);
            expect(item).toMatchObject({ model: idea.model, clip: idea.video, poster: idea.poster, ratio: '16:9' });
            expect(motionShots(item, 'ignored').map((shot) => shot.prompt)).toEqual([idea.prompt]);
            expect(item.name).toBe((webEnglish as Record<string, string>)[`app.noPhoto.idea.${idea.id}`]);
        }
        for (const portrait of portraits as { id: string; model: string; prompt: string; poster: string; slots: string[]; aspect: string }[]) {
            const item = byId(`portrait:${portrait.id}`);
            expect(item).toMatchObject({ model: portrait.model, kind: 'image', photos: portrait.slots.length, poster: portrait.poster, clip: null, ratio: portrait.aspect });
            expect(motionShots(item, '').map((shot) => shot.prompt)).toEqual([portrait.prompt]);
        }
    });

    test('they are priced on that model only', () => {
        const item = byId('idea:lantern-boat');
        expect(motionOffer(item, catalog)).toBeNull();
        // A longer clip at the same price is the better one: Veo Lite charges one price for 4, 6 and 8 seconds.
        const flat = { ...model('veo-3.1-lite-kie', 'text-to-video', 23), durations: [4, 6, 8] };
        expect(motionOffer(byId('idea:talking-cat'), [flat])).toMatchObject({ duration: 8, total: 23 });
        expect(motionOffer(item, [{ ...model(item.model!, 'text-to-video', 23), durations: [5, 10] }])).toMatchObject({ duration: 5, total: 23 });
        expect(motionOffer(item, [model('cheaper', 'text-to-video', 1), model(item.model!, 'text-to-video', 23)])).toMatchObject({ model: { id: item.model }, total: 23 });
    });
});

test('every picture and clip a card asks for is published on the site', () => {
    for (const item of STUDIO_PROJECTS) {
        const files = [motionPosterUrl(item, ''), motionVideoUrl(item, '')].filter((url): url is string => url !== null);
        expect(files.length).toBeGreaterThan(0);
        for (const file of files) expect([file, existsSync(resolve(__dirname, `../../../public${file}`))]).toEqual([file, true]);
        expect(motionRatio(item)).toBeGreaterThan(0);
    }
});

test('the shots carry the website\'s words, and the person\'s own subject when given', () => {
    for (const { token, project, brief } of entries.filter((entry) => entry.token !== 'brief:fitting')) {
        const item = byId(token.replace(/^motion:/, ''));
        expect(motionShots(item, '').map((shot) => shot.prompt)).toEqual(project.scenes.map((_, i) => shotPrompt(project, i, brief?.kind ?? 'video')));
    }
    const item = byId('brief:marketplace-pocket');
    expect(item.steps).toHaveLength(4);
    for (const { prompt } of motionShots(item, '  My red kettle ')) {
        expect(prompt).toMatch(/^My red kettle\./);
        expect(prompt).not.toContain('pocket clock inside');
    }
    for (const entry of STUDIO_PROJECTS) expect((entry.project?.subject ?? '').length).toBeLessThanOrEqual(MOTION_SUBJECT_MAX);
});

describe('the price', () => {
    test('every project can be made with a model of its own kind', () => {
        for (const item of STUDIO_PROJECTS.filter((entry) => !entry.model)) {
            const offer = motionOffer(item, catalog);
            const expected = item.photos ? (item.kind === 'image' ? 'still-photo' : 'film-photo') : item.kind === 'image' ? 'still' : 'film';
            expect([item.id, offer?.model.id]).toEqual([item.id, expected]);
            expect(offer?.total).toBe(offer!.credits * item.steps.length);
        }
    });

    test('a photo project is never priced on a model that takes none, or that needs something else as well', () => {
        const item = byId('brief:photo-ad');
        expect(item.photos).toBe(1);
        expect(motionOffer(item, [catalog[0], catalog[1]])).toBeNull();
        expect(motionOffer(item, [model('avatar', 'image-to-video', 1, { media: { image: { required: true }, audio: { required: true } } })])).toBeNull();
    });

    test('the fitting takes two photos, so its model must hold both', () => {
        const item = byId('brief:fitting');
        expect(item.photos).toBe(2);
        expect(motionShots(item, '')[0].prompt).toContain('Image 2 is the garment reference');
        expect(motionOffer(item, [model('one', `image-to-${item.kind}`, 1, { media: { image: { required: true, maxFiles: 1 } } })])).toBeNull();
    });
});

test('a picture project is sent and opened as pictures, with no length', () => {
    const item = byId('kit:car-detail');
    expect(item).toMatchObject({ kind: 'image', ratio: '4:5' });
    const offer = motionOffer(item, catalog)!;
    expect(offer).toMatchObject({ duration: null, credits: 3, total: 3 });
    const shots = motionShots(item, '');
    expect(motionShotsRequest(item, shots, offer)).toMatchObject({ analyticsKind: 'image', modelId: 'still', durationSeconds: null, confirmedCredits: 3, inputsByIndex: [{ prompt: shots[0].prompt, aspect_ratio: '4:5' }] });
    const { params } = motionShotHref(item, shots[0], offer, 'Shoes by the car');
    expect(params).toMatchObject({ modelId: 'still', aspect: '4:5', prompt: shots[0].prompt });
    expect(params).not.toHaveProperty('duration');
});

test('a photo project opens Create on the photo model, without a shape when the model takes it from the photo', () => {
    const item = byId('brief:photo-ad');
    const { params } = motionShotHref(item, motionShots(item, '')[0], motionOffer(item, catalog)!, 'Photo ad');
    expect(params).toMatchObject({ modelId: 'film-photo', duration: '5' });
    expect(params).not.toHaveProperty('aspect');
});
