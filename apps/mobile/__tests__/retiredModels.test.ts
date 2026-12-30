// @ts-ignore shared plain JavaScript
import { audioHalf } from '../../../lib/audioHalf.mjs';
import { RETIRED_MODELS } from '../../../lib/retiredModels.js';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { createCache, createMemoryStorage } from '../src/lib/cache';
import { libraryImageJobs } from '../src/lib/chatAttach';
import { DEFAULT_CINEMA } from '../src/lib/cinemaCamera';
import { resolveJobNames } from '../src/lib/creditHistory';
import { libraryChoices } from '../src/lib/librarySource';
import { canReuse, canSchedule, filterJobs, kindMap } from '../src/lib/libraryView';
import { fetchCatalog, kindOf, type CatalogModel, type Job, type Kind } from '../src/lib/media';
import { publishPick, resolvePublishPick } from '../src/lib/publishHandoff';
import { rememberSubmitted, submittedHref } from '../src/lib/submittedRequests';

jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: jest.fn() }));

const model = (id: string, modality: string, credits: number, over: Partial<CatalogModel> = {}): CatalogModel => ({ id, name: `Name ${id}`, modality, credits, gated: false,
    durations: modality.includes('video') ? [5] : [], capabilities: { inputs: { prompt: {} } }, ...over });
const live = [model('img-dear', 'text-to-image', 9), model('img', 'text-to-image', 5), model('vid', 'text-to-video', 20), model('ace-step-1.5', 'text-to-audio', 4),
    model('suno-sounds', 'text-to-audio', 3, { name: 'Suno Sound Effects' }), model('qwen3-tts', 'text-to-speech', 2)];
const kinds = kindMap(live);
const retired = Object.entries(RETIRED_MODELS as Record<string, { name: string; kind: Kind }>);
const old = (id: string, name: string, kind: Kind): Job => ({ job_id: `job-${id.replace(/\W/g, '-')}`, state: 'succeeded', credits: 1, model_id: id, created_at: '2026-10-01T00:00:00Z', has_asset: true, output_kind: kind, model_name: name });
const all = { state: 'all', favourites: null } as const;

describe.each(retired)('%s is retired', (id, { name, kind }) => {
    const job = old(id, name, kind);
    test('the Library keeps its filter and buttons', () => {
        const shelf = kind === 'audio' ? audioHalf(job) : kind;
        for (const k of ['image', 'video', 'music', 'sound'] as const) expect(filterJobs([job], { ...all, kind: k }, kinds)).toHaveLength(k === shelf ? 1 : 0);
        expect(canReuse(job, kinds)).toBe(true);
        expect(canSchedule(job, kinds)).toBe(kind !== 'audio');
        expect(canReuse({ ...job, held: true }, kinds)).toBe(false);
    });
    test('every picker and the publish list keep it, under a readable name', async () => {
        for (const k of ['image', 'video', 'audio'] as const) expect(libraryChoices([job], live, k).map((c) => c.name)).toEqual(k === kind ? [name] : []);
        expect(libraryImageJobs([job], live)).toHaveLength(kind === 'image' ? 1 : 0);
        expect(publishPick(job, live)).toEqual(kind === 'audio' ? null : { kind: 'job', job, mediaType: kind, name });
        // The publish screen can open it from the job record alone, which carries no has_asset.
        const request = jest.fn().mockResolvedValueOnce({ state: 'succeeded', credits: 1, model_id: id, output_kind: kind, model_name: name }).mockResolvedValueOnce({ mime_type: `${kind}/x` });
        const picked = await resolvePublishPick({ request } as never, job.job_id, [], live, () => true);
        expect(picked).toEqual(kind === 'audio' ? { error: 'handoff.publishUnsupported' } : { pick: expect.objectContaining({ mediaType: kind, name }) });
        const names = await resolveJobNames({ request: jest.fn().mockResolvedValue({ jobs: [job], next: null }) } as never, [{ jobId: job.job_id } as never], new Map(), new Map());
        expect(names.get(job.job_id)).toBe(name);
    });
});

test('the stored type wins over the catalog, and an older server still answers by the catalog', () => {
    const job = old('img', '', 'video');
    expect(filterJobs([job], { ...all, kind: 'video' }, kinds)).toHaveLength(1);
    const { output_kind: _kind, model_name: _name, ...before } = old('img', '', 'image');
    expect(filterJobs([before], { ...all, kind: 'image' }, kinds)).toHaveLength(1);
    expect(canReuse({ ...before, model_id: 'unknown' }, kinds)).toBe(false);
    expect(publishPick({ ...before, model_id: 'unknown' }, live)).toBeNull();
});

describe('Make another on a retired model', () => {
    const storage = createMemoryStorage(), cache = createCache(storage);
    const settings = { opts: { aspect: null, count: 1, seed: '', negative: '', voice: '', audioSeconds: '' }, cameraOn: false, cinema: DEFAULT_CINEMA, characterOn: false, character: {} };
    const api = { request: jest.fn() };
    beforeEach(async () => {
        resetCacheUser(); await cache.clear(); await bindCacheUser('retired-owner', cache, storage, createMemoryStorage());
        jest.mocked(fetchCatalog).mockResolvedValue(live); api.request.mockReset();
    });
    const modelOf = (href: unknown) => (href as { params: { modelId?: string } }).params.modelId;

    test.each(retired)('%s opens the current default of the same kind, never itself, and submits nothing', async (id, { name, kind }) => {
        const href = await submittedHref(api as never, 'not-saved', id, () => true, undefined, { name, kind });
        const target = modelOf(href);
        if (target) {
            expect(kindOf(live.find((m) => m.id === target)!.modality)).toBe(kind);
            if (kind === 'image') expect(target).toBe('img');
        } else if ((href as { pathname: string }).pathname !== '/speech') expect(href).toEqual({ pathname: '/create', params: {} });
        expect(target).not.toBe(id);
        expect(api.request).not.toHaveBeenCalled();
    });
    test('the words come along, and the form says which model it opened', async () => {
        await rememberSubmitted('saved', { modelId: 'sana-1.5-4.8b', prompt: 'a red kite', durationSeconds: null, confirmedCredits: 4 } as never, { prompt: 'a red kite' }, settings as never);
        const href = await submittedHref(api as never, 'saved', 'sana-1.5-4.8b', () => true, undefined, { name: 'Sana 1.5 4.8B', kind: 'image' }) as { params: Record<string, string> };
        expect(href.params).toMatchObject({ modelId: 'img', prompt: 'a red kite', switched: '1' });
    });
    test('a saved speech script goes along, marked as retired', async () => {
        await rememberSubmitted('spoken', { modelId: 'minimax-speech-2.6-hd', prompt: 'Read me', durationSeconds: null, confirmedCredits: 4 } as never, { prompt: 'Read me' }, settings as never);
        expect(await submittedHref(api as never, 'spoken', 'minimax-speech-2.6-hd', () => true, undefined, { name: 'MiniMax Speech 2.6 HD', kind: 'audio' }))
            .toEqual({ pathname: '/speech', params: { reopen: 'spoken', retired: '1' } });
    });
    test('audio stays in its own job: speech opens Speech, an effect opens effects, music opens music', async () => {
        const go = (id: string) => submittedHref(api as never, 'not-saved', id, () => true, undefined, retired.find(([key]) => key === id)![1]);
        expect(await go('elevenlabs-dialogue')).toEqual({ pathname: '/speech', params: {} });
        expect(await go('minimax-speech-2.6-hd')).toEqual({ pathname: '/speech', params: {} });
        expect(modelOf(await go('elevenlabs-sfx-v2'))).toBe('suno-sounds');
        expect(modelOf(await go('ace-step'))).toBe('ace-step-1.5');
        // Nothing live splits a song from words alone, so the person chooses.
        expect(await go('demucs-stems')).toEqual({ pathname: '/create', params: {} });
    });
    test('a model that is live again, an unreadable catalog and an unmarked job behave as before', async () => {
        const made = { name: 'Name img', kind: 'image' as const };
        expect(modelOf(await submittedHref(api as never, 'not-saved', 'img-dear', () => true, undefined, made))).toBe('img-dear');
        jest.mocked(fetchCatalog).mockRejectedValue(new Error('offline'));
        expect(modelOf(await submittedHref(api as never, 'not-saved', 'sana-1.5-4.8b', () => true, undefined, made))).toBe('sana-1.5-4.8b');
        jest.mocked(fetchCatalog).mockResolvedValue(live);
        expect(modelOf(await submittedHref(api as never, 'not-saved', 'other', () => true))).toBe('other');
    });
});
