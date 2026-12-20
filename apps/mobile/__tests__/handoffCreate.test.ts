jest.mock('expo-crypto', () => ({ randomUUID: () => `film-${Math.random()}` }));
import { acceptedSettings, createHandoff, leaveType, nearestDuration, returnToType, type FormSnapshot } from '../src/lib/createHandoff';
import { readCreativeSourceHandoff } from '../src/lib/creativeSourceHandoff';
import { DEFAULT_CINEMA } from '../src/lib/cinemaCamera';
import { fetchCatalog, mediaApi, type CatalogModel } from '../src/lib/media';
import { bindCacheUser, resetCacheUser, wipeCache } from '../src/lib/appCache';
import { createMemoryStorage, createCache } from '../src/lib/cache';
import { rememberSubmitted, submittedHref } from '../src/lib/submittedRequests';
import { activeTemplate, normalizeTemplateCarry, templateOnOriginalModel } from '../src/lib/templateHandoff';
import { accountHandoffStore } from '../src/lib/accountHandoffStore';
import { filmReturnParams, rememberFilmJob, settleFilmJob, returnMatches, filmReturns, markFilmSwitch } from '../src/lib/filmGenerationReturns';
import { localFilmId, inheritFilmIdentity } from '../src/lib/filmHandoffIdentity';
import { emptyFilm, promptContext, type Film, type Shot } from '../src/lib/filmStudio';

jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => undefined, hasAgreed: async () => true } }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn() }));
const model: CatalogModel = { id: 'video', name: 'Video', modality: 'text-to-video', durations: [5, 10], credits: 3, gated: false,
    capabilities: { inputs: { prompt: { max: 2000 }, seed: {}, negative_prompt: { max: 100 }, aspect_ratio: { values: ['9:16', '16:9'] } }, media: { image: { maxFiles: 2 } } } };
const snapshot: FormSnapshot = { opts: { aspect: '9:16', count: 4, seed: '42', negative: 'rain', voice: 'soft', audioSeconds: '', resolution: undefined, audio: undefined },
    cameraOn: true, cinema: DEFAULT_CINEMA, characterOn: true, character: { character_type: 'Human' } };
const carry = { prompt: 'A bird', duration: '8', aspect: '9:16', tpl: 'Paper', tid: 'paper', tmodel: 'video', tneeds: 'picture', tsource: '9:16', tratio: '9/16', tposter: 'https://veyrnox.ai/p.jpg', recipe: 'faceless-reel', followup: 'generated-sound', startOddling: 'fox', kind: 'video', sourceJob: 'original' };
const refs = [{ slot: 'image', origin: 'asset', asset_id: 'asset-1' }, { slot: 'endImage', origin: 'upload', key: 'upload-1' }, { slot: 'audio', origin: 'upload', key: 'sound' }] as const;
const storage = createMemoryStorage(), cache = createCache(storage);
beforeEach(async () => { resetCacheUser(); await bindCacheUser('person', cache, storage, createMemoryStorage()); jest.mocked(fetchCatalog).mockResolvedValue([model]); });
const read = (href: ReturnType<typeof createHandoff>) => readCreativeSourceHandoff(href.params.sourceHandoff, href.params.recipe, href.params.modelId)!;

test('P1: changing models carries template, workflow metadata, closest settings and compatible re-staged references', () => {
    const href = createHandoff(model, carry, snapshot, refs);
    expect(href.params).toMatchObject({ ...carry, modelId: 'video' });
    const target = read(href);
    expect(target.references).toEqual([{ ...refs[0] }, { ...refs[1], slot: 'image' }]);
    expect(target.adjusted).toBe(2);
    expect(target.removed).toBe(1);
    expect(target.unavailable).toBe(0);
    expect(target.settings).toMatchObject({ cameraOn: true, characterOn: false, opts: { aspect: '9:16', seed: '42', count: 1, voice: '' } });
    expect(nearestDuration(model, 8)).toBe(10);
    expect(acceptedSettings({ ...model, capabilities: { inputs: { aspect_ratio: { values: ['1:1', '16:9'] } } } }, snapshot).opts.aspect).toBe('1:1');
});
// QA: switching 720p/1080p on Kling 3.0 image-to-video reset the frame chip to Original while the held photo was still cropped.
test('a model switch keeps the frame choice for models that take one, and drops it for others', () => {
    const kling: CatalogModel = { ...model, id: 'kling-3.0-standard-i2v', modality: 'image-to-video' };
    expect(acceptedSettings(kling, { ...snapshot, frame: '9:16' }).frame).toBe('9:16');
    expect(acceptedSettings(kling, { ...snapshot, frame: '' }).frame).toBeUndefined();
    expect(acceptedSettings(kling, { ...snapshot, frame: 'not-a-ratio' }).frame).toBeUndefined();
    expect(acceptedSettings(model, { ...snapshot, frame: '9:16' }).frame).toBeUndefined();
    expect(read(createHandoff(kling, carry, { ...snapshot, frame: '1:1' }, refs)).settings?.frame).toBe('1:1');
});
// Seamless loop: every settings handoff rebuilds the form choices, so the switch has to be carried on purpose.
const loopVideo = (id: string, loop: boolean): CatalogModel => ({ ...model, id, capabilities: { inputs: { prompt: { max: 2000 }, ...(loop ? { loop: { type: 'bool' } } : {}) } } as CatalogModel['capabilities'] });
const loopOn: FormSnapshot = { ...snapshot, opts: { ...snapshot.opts, loop: true } };
test('Seamless loop stays on when a submitted job is reopened', async () => {
    const looping = loopVideo('loop-video', true);
    jest.mocked(fetchCatalog).mockResolvedValue([looping]);
    await rememberSubmitted('loop-job', { modelId: looping.id, prompt: 'Waves', durationSeconds: 5, confirmedCredits: 3 }, { prompt: 'Waves' }, loopOn);
    const href = await submittedHref(api, 'loop-job', looping.id, () => true);
    expect(read(href as ReturnType<typeof createHandoff>).settings?.opts.loop).toBe(true);
});
test('a model switch keeps Seamless loop on for a model that takes it, and drops it for one that does not', () => {
    expect(read(createHandoff(loopVideo('other-loop', true), carry, loopOn, [])).settings?.opts.loop).toBe(true);
    expect(read(createHandoff(loopVideo('no-loop', false), carry, loopOn, [])).settings?.opts).not.toHaveProperty('loop');
});
test('a snapshot saved before Seamless loop existed reads as off', () => {
    expect(snapshot.opts).not.toHaveProperty('loop');
    expect(acceptedSettings(loopVideo('loop-video', true), snapshot).opts.loop).toBe(false);
});
test.each([false, true])('P2: attaching with model change=%s preserves a settings snapshot and Faceless sound continuation', changed => {
    const target = changed ? { ...model, id: 'different', modality: 'text-to-image' } : model;
    const href = createHandoff(target, carry, snapshot, [...refs, refs[0], { slot: 'image', origin: 'upload', key: 'new-file' }], { followup: 'generated-sound' });
    expect(href.params).toMatchObject({ recipe: 'faceless-reel', followup: 'generated-sound', startOddling: 'fox', tid: 'paper', tmodel: 'video' });
    expect(activeTemplate(href.params, target.id, ['veyrnox.ai'])?.id).toBe('paper');
    expect(templateOnOriginalModel(href.params, target.id)).toBe(!changed);
    expect(read(href)).toMatchObject({ recipe: 'faceless-reel', followup: 'generated-sound', settings: { cameraOn: true, characterOn: changed, opts: { seed: '42', negative: 'rain', count: changed ? 4 : 1 } } });
    expect(read(href).references?.filter(r => r.origin === 'asset')).toEqual([refs[0]]);
});
const api = { request: jest.fn().mockResolvedValue({ mime_type: 'image/png' }) } as any;
async function submit() {
    await rememberSubmitted('job-1', { modelId: 'video', prompt: 'A bird', durationSeconds: 8, confirmedCredits: 3, references: refs, sourceRights: true }, carry, snapshot);
}
test('P3: Retry uses the request saved for that job, with available references by asset id', async () => {
    await submit();
    const href = await submittedHref(api, 'job-1', model.id, () => true);
    expect(href?.params).toMatchObject({ prompt: 'A bird', duration: '8', aspect: '9:16', tid: 'paper' });
    const restored = read(href as ReturnType<typeof createHandoff>);
    expect(restored.references).toEqual([refs[0]]);
    expect(restored).toMatchObject({ removed: 0, unavailable: 2 });
    expect(JSON.stringify(restored)).not.toContain('upload-1');
});

test('failed Library lookup on the same model requires reattachment, not a type or space warning', async () => {
    await rememberSubmitted('lost', { modelId: model.id, prompt: 'Bird', durationSeconds: 8, confirmedCredits: 3, references: [refs[0]] }, carry, snapshot);
    const href = await submittedHref({ ...api, request: jest.fn().mockRejectedValue(new Error('offline')) }, 'lost', model.id, () => true);
    expect(read(href as ReturnType<typeof createHandoff>)).toMatchObject({ removed: 0, unavailable: 1, adjusted: 1 });

});
test('P4: Make another restores the same handoff; older jobs explicitly report the missing prompt', async () => {
    await submit();
    expect((await submittedHref(api, 'job-1', model.id, () => true))?.params).toMatchObject(carry);
    expect((await submittedHref(api, 'old-job', model.id, () => true))?.params).toEqual({ modelId: 'video', prompt: '', kind: 'prompt-unavailable' });
    await wipeCache(); await bindCacheUser('other', cache, storage, createMemoryStorage());
    expect((await submittedHref(api, 'job-1', model.id, () => true))?.params).toMatchObject({ kind: 'prompt-unavailable' });
});
test('per-account histories are bounded and revoke writes that outlive sign-out', async () => {
    const store = accountHandoffStore<{ id: string }>('bounded-test', 2, createMemoryStorage());
    await store.put({ id: '1' }); await store.put({ id: '2' }); await store.put({ id: '3' });
    expect(await store.list()).toEqual([{ id: '2' }, { id: '3' }]);
    const late = store.put({ id: 'late' }); resetCacheUser(); await late;
    expect(await store.list()).toEqual([]);
});
function filmWithPrompt(): Film {
    const shot = { id: 'S1', location: '', props: '', characters: '', oneAction: true } as Shot;
    const film = { ...emptyFilm(), name: 'Film', shots: [shot] };
    film.prompts = [{ shot: 'S1', version: 1, content: 'A bird', context: promptContext(film, shot), at: '' }];
    return film;
}
test('P9: film handoff records completion against the exact shot and prompt, without touching manual verdicts', async () => {
    const film = filmWithPrompt(), params = filmReturnParams(film, 'S1');
    expect(params).toMatchObject({ filmId: localFilmId(film), shotId: 'S1', promptVersion: '1', promptContext: film.prompts[0].context });
    film.attempts.push({ shot: 'S1', version: 1, verdict: 'accepted', result: 'manual', changed: 'manual', at: '' });
    const before = JSON.stringify(film);
    await rememberFilmJob('film-job', params, 'A bird'); await settleFilmJob('film-job', 'succeeded', localFilmId(film));
    const item = (await filmReturns.list()).find(i => i.id === 'film-job')!;
    expect(item.state).toBe('succeeded'); expect(returnMatches(film, item)).toBe(true);
    expect(JSON.stringify(film)).toBe(before); expect(film.attempts[0].verdict).toBe('accepted');
});
test('P9: switching films before completion keeps the result as unattached shot history', async () => {
    const first = filmWithPrompt(), second = { ...filmWithPrompt(), name: 'Other film' };
    await rememberFilmJob('switched-job', filmReturnParams(first, 'S1'), 'A bird');
    await markFilmSwitch(localFilmId(second)); await settleFilmJob('switched-job', 'succeeded', localFilmId(second));
    const item = (await filmReturns.list()).find(i => i.id === 'switched-job')!;
    expect(item.filmId).toBe(localFilmId(first)); expect(item.switched).toBe(true);
    expect(returnMatches(first, item)).toBe(false); expect(returnMatches(second, item)).toBe(false);
});
test('P9: a prompt revision leaves the older result in history and preserves newer autosaved state', async () => {
    const film = filmWithPrompt(); await rememberFilmJob('revised-job', filmReturnParams(film, 'S1'), 'A bird');
    const revised = { ...film, prompts: [...film.prompts, { ...film.prompts[0], version: 2, content: 'A second bird' }] };
    inheritFilmIdentity(film, revised);
    await settleFilmJob('revised-job', 'succeeded', localFilmId(revised));
    const item = (await filmReturns.list()).find(i => i.id === 'revised-job')!;
    expect(returnMatches(revised, item)).toBe(false); expect(revised.prompts.at(-1)?.content).toBe('A second bird');
});
test('P9: a film switch racing completion cannot be lost by a later history write', async () => {
    const first = filmWithPrompt(), second = { ...filmWithPrompt(), name: 'Switched during completion' };
    await rememberFilmJob('racing-job', filmReturnParams(first, 'S1'), 'A bird');
    await Promise.all([markFilmSwitch(localFilmId(second)), settleFilmJob('racing-job', 'succeeded')]);
    const item = (await filmReturns.list()).find(i => i.id === 'racing-job')!;
    expect(item.state).toBe('succeeded'); expect(item.switched).toBe(true); expect(returnMatches(first, item)).toBe(false);
    await rememberFilmJob('racing-job', filmReturnParams(first, 'S1'), 'A bird');
    expect((await filmReturns.list()).find(i => i.id === 'racing-job')?.state).toBe('succeeded');
});

test('A → B → A retains template origin and serializes preset only for its original model', async () => {
    const request = jest.fn().mockResolvedValue({ job_id: 'round-trip' });
    const other = { ...model, id: 'other' };
    const away = createHandoff(other, carry, snapshot, []);
    const back = createHandoff(model, away.params, snapshot, []);
    for (const params of [{ ...carry, modelId: model.id }, away.params, back.params] as Array<Record<string, string>>) {
        expect(params).toMatchObject(carry);
        const template = activeTemplate(params, params.modelId, ['veyrnox.ai']);
        const original = params.modelId === model.id;
        // The card stays on every model; only the preset id belongs to the original one.
        expect(template?.title).toBe('Paper');
        expect(templateOnOriginalModel(params, params.modelId)).toBe(original);
        await mediaApi({ request } as any).createGeneration({ modelId: params.modelId, prompt: params.prompt, durationSeconds: Number(params.duration), confirmedCredits: 3, idempotencyKey: 'round-trip', preset: templateOnOriginalModel(params, params.modelId) ? template?.id ?? undefined : undefined });
        const serialized = JSON.parse(request.mock.calls.at(-1)[1].body);
        expect(serialized.preset).toBe(original ? 'paper' : undefined);
        expect(Object.hasOwn(serialized, 'preset')).toBe(original);
        expect(serialized.inputs.prompt).toBe(carry.prompt);
        expect(serialized).not.toHaveProperty('template_id');
    }
});
test('legacy no-tmodel arrival is normalized before moving to another model', () => {
    const { tmodel, ...legacy } = carry;
    const arrival = normalizeTemplateCarry(legacy, model.id);
    expect(arrival.tmodel).toBe(model.id);
    const away = createHandoff({ ...model, id: 'other' }, arrival, snapshot, []);
    expect(away.params).toMatchObject({ tid: 'paper', tpl: 'Paper', tmodel: model.id });
    expect(activeTemplate(away.params, 'other', ['veyrnox.ai'])?.title).toBe('Paper');
    expect(templateOnOriginalModel(away.params, 'other')).toBe(false);
    expect(activeTemplate(legacy, model.id, ['veyrnox.ai'])?.id).toBe('paper');
});
test('replay uses the stored origin even when submitted on another model', async () => {
    const other = { ...model, id: 'other' };
    jest.mocked(fetchCatalog).mockResolvedValue([model, other]);
    await rememberSubmitted('other-job', { modelId: other.id, prompt: carry.prompt, durationSeconds: 8, confirmedCredits: 3 }, carry, snapshot);
    const href = await submittedHref(api, 'other-job', 'irrelevant-current-model', () => true);
    expect(href?.params).toMatchObject({ ...carry, modelId: other.id });
    expect(activeTemplate(href!.params, other.id, ['veyrnox.ai'])?.title).toBe('Paper');
    expect(templateOnOriginalModel(href!.params, other.id)).toBe(false);
    const back = createHandoff(model, href!.params as Record<string, string>, snapshot, []);
    expect(activeTemplate(back.params, model.id, ['veyrnox.ai'])?.id).toBe('paper');
});

describe('Image and Video keep what the other could not take', () => {
    const photo = { slot: 'image' as const, origin: 'upload' as const, key: 'uploads/a/photo.jpg' };
    const starter = { ...model, id: 'cheap-image', modality: 'text-to-image', credits: 1, gated: false, durations: [], capabilities: { inputs: { prompt: { max: 800 } } } } as CatalogModel;
    const chosen = { ...starter, id: 'chosen-image', credits: 20, capabilities: { inputs: { prompt: { max: 800 } }, media: { image: { required: false, maxFiles: 2 } } } } as CatalogModel;
    const clip = { ...starter, id: 'clip', modality: 'text-to-video', credits: 7, durations: [5] } as CatalogModel;
    beforeEach(async () => { resetCacheUser(); const storage = createMemoryStorage(); await bindCacheUser('left-owner', createCache(storage), storage, createMemoryStorage()); });
    test('it travels in the private handoff, also over a change of the video model, and never in the address', () => {
        const first = createHandoff(clip, {}, undefined, [photo], { left: leaveType(chosen, clip, [photo]) });
        expect(JSON.stringify(first)).not.toContain(photo.key);
        const read = readCreativeSourceHandoff(first.params.sourceHandoff, first.params.recipe, clip.id)!;
        const other = { ...clip, id: 'clip-2' };
        const next = createHandoff(other, {}, undefined, [], read);
        const left = readCreativeSourceHandoff(next.params.sourceHandoff, next.params.recipe, other.id)!.left;
        expect(returnToType([starter, chosen, other], 'image', left)).toEqual({ model: chosen, held: [photo] });
    });
    test('a chosen model that left or is closed gives way to the starter; the files are still offered to it', () => {
        const left = leaveType(chosen, clip, [photo]);
        expect(returnToType([starter, clip], 'image', left)).toEqual({ model: starter, held: [photo] });
        expect(returnToType([starter, { ...chosen, gated: true }, clip], 'image', left).model).toBe(starter);
    });
    test('another type, another account or a fresh form gets only the starter', () => {
        const left = leaveType(chosen, clip, [photo]);
        expect(returnToType([starter, chosen, clip], 'video', left)).toEqual({ model: clip, held: [] });
        expect(returnToType([starter, chosen, clip], 'image', undefined)).toEqual({ model: starter, held: [] });
        resetCacheUser();
        expect(returnToType([starter, chosen, clip], 'image', left)).toEqual({ model: starter, held: [] });
    });
});
