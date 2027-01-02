import { audioFamily, GOALS, hasAnyOption, hasSettings, resolveTier, resolveAudio, resolveResolution, audioLengthInvalid, voiceIsMissing, SAVED_DRAFT_VERSION, batchCost, draftIsEmpty, filterByTier, freeLeftFor, imageCount, inputsForIndex, modelsForGoal, optionsFor, pickerModels, modelChoices, starterModel, parseDraft, seedIsInvalid, settingsInputs, takesImageCount, tierById } from '../src/lib/createOptions';
import { DEFAULT_CINEMA } from '../src/lib/cinemaCamera';
import { loadDraft, saveDraft, clearDraft } from '../src/lib/createDraftStore';
import { createCache, createMemoryStorage } from '../src/lib/cache';
import { freeLines } from '../src/lib/freeAllowance';
import { estimateCredits, mediaApi, type CatalogModel } from '../src/lib/media';
import type { ApiClient } from '../src/lib/api';

jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => undefined, hasAgreed: async () => true } }));

const model = (over: Partial<CatalogModel> = {}): CatalogModel => ({
    id: 'm', name: 'M', modality: 'text-to-image', credits: 3, gated: false, durations: [],
    capabilities: { inputs: { prompt: { type: 'string' } }, media: {} }, ...over,
});
const rich = model({
    capabilities: { inputs: { prompt: {}, seed: { type: 'int' }, negative_prompt: { type: 'string', max: 500 }, aspect_ratio: { type: 'enum', values: ['16:9', '1:1'] } }, media: {} },
});

describe('goals and tiers', () => {
    const list = [model({ id: 'a', credits: 1 }), model({ id: 'b', credits: 2, modality: 'text-to-video' }), model({ id: 'c', credits: 3 }), model({ id: 'd', credits: 9, modality: 'text-to-speech' })];
    test('Create exposes image and video goals while dedicated audio filtering still works', () => {
        expect(GOALS.map(({ goal }) => goal)).toEqual(['image', 'video']);
        expect(modelsForGoal(list, 'image').map((m) => m.id)).toEqual(['a', 'c']);
        expect(modelsForGoal(list, 'audio').map((m) => m.id)).toEqual(['d']);
        expect(modelsForGoal(list, 'all').map((m) => m.id)).toEqual(['a', 'b', 'c']);
    });
    test('default Create keeps photo animation but excludes utility and performance workflows', () => {
        const photo = model({ id: 'kling-3.0-i2v', modality: 'image-to-video', capabilities: { inputs: { prompt: {} }, media: { image: { required: true } } } });
        const upscale = model({ id: 'topaz-upscale', modality: 'image-to-image', capabilities: { inputs: {}, media: { image: { required: true } } } });
        const lip = model({ id: 'latentsync', modality: 'video-to-video', capabilities: { inputs: {}, media: { video: { required: true }, audio: { required: true } } } });
        expect(modelsForGoal([photo, upscale, lip], 'all').map((m) => m.id)).toEqual(['kling-3.0-i2v']);
        expect(modelChoices([model({ id: 'prompt' }), upscale], model({ id: 'prompt' }), true).map((m) => m.id)).toEqual(['prompt']);
        expect(modelChoices([upscale, model({ id: 'other-tool', modality: 'image-to-image', capabilities: { inputs: {}, media: { image: { required: true } } } })], upscale).map((m) => m.id)).toContain('topaz-upscale');
    });
    test('tiers are thirds of the distinct prices, equal prices share a tier', () => {
        const six = [1, 1, 2, 3, 4, 5].map((c, i) => model({ id: `x${i}`, credits: c }));
        const tiers = tierById(six);
        expect(tiers.get('x0')).toBe('low');
        expect(tiers.get('x1')).toBe('low');
        expect(tiers.get('x5')).toBe('high');
        expect(filterByTier(six, 'high').map((m) => m.id)).toEqual(['x5']);
        expect(filterByTier(six, null)).toHaveLength(6);
    });
});

describe('model options from the catalog', () => {
    test('reads seed, negative prompt limit and aspect ratios', () => {
        expect(optionsFor(rich)).toEqual({ seed: true, negativeMax: 500, aspects: ['16:9', '1:1'], voice: false, audioLength: null, resolutions: [], audioChoice: false, tiers: [], tierBase: null, loop: false });
        expect(optionsFor(model())).toEqual({ seed: false, negativeMax: null, aspects: [], voice: false, audioLength: null, resolutions: [], audioChoice: false, tiers: [], tierBase: null, loop: false });
    });
    test('negative prompt defaults to the 2000 character limit', () => {
        expect(optionsFor(model({ capabilities: { inputs: { negative_prompt: {} }, media: {} } })).negativeMax).toBe(2000);
    });
    test('image count is for image models only, never an Auto Short', () => {
        expect(takesImageCount(model())).toBe(true);
        expect(takesImageCount(model({ modality: 'text-to-video' }))).toBe(false);
        expect(takesImageCount(model({ capabilities: { inputs: { topic: {} }, media: {} } }))).toBe(false);
        expect(imageCount(model(), 4)).toBe(4);
        expect(imageCount(model(), 9)).toBe(1);
        expect(imageCount(model({ modality: 'text-to-video' }), 3)).toBe(1);
    });
    test('sends only what the model takes and the person set', () => {
        const o = optionsFor(rich);
        expect(settingsInputs(o, { seed: '42', negative: ' blur ', aspect: '1:1' })).toEqual({ seed: 42, negative_prompt: 'blur', aspect_ratio: '1:1' });
        expect(settingsInputs(o, { seed: '', negative: '', aspect: null })).toEqual({});
        expect(settingsInputs(o, { seed: '2147483648', negative: '', aspect: '4:3' })).toEqual({});
        expect(settingsInputs(optionsFor(model()), { seed: '5', negative: 'x', aspect: '1:1' })).toEqual({});
        expect(settingsInputs(o, { seed: '1', negative: 'a'.repeat(900), aspect: null }).negative_prompt).toHaveLength(500);
    });
    test('flags a seed that would be dropped', () => {
        expect(seedIsInvalid('')).toBe(false);
        expect(seedIsInvalid('123')).toBe(false);
        expect(seedIsInvalid('12a')).toBe(true);
        expect(seedIsInvalid('2147483648')).toBe(true);
    });
    test('a set seed moves by one per image and wraps', () => {
        expect(inputsForIndex({ seed: 10 }, 2, 3)).toEqual({ seed: 12 });
        expect(inputsForIndex({ seed: 2147483647 }, 1, 2)).toEqual({ seed: 0 });
        const same = { aspect_ratio: '1:1' };
        expect(inputsForIndex(same, 1, 3)).toBe(same);
        const one = { seed: 5 };
        expect(inputsForIndex(one, 0, 1)).toBe(one);
    });
});

describe('price including count and free runs', () => {
    test('count multiplies the unit price', () => expect(batchCost(3, 4, 0)).toBe(12));
    test('the first free runs of a batch cost nothing', () => {
        expect(batchCost(3, 4, 1)).toBe(9);
        expect(batchCost(3, 2, 5)).toBe(0);
        expect(batchCost(3, 1, 0)).toBe(3);
    });
    test('reads free runs left defensively', () => {
        expect(freeLeftFor({ a: 2 }, 'a')).toBe(2);
        expect(freeLeftFor({ a: 0 }, 'a')).toBe(0);
        expect(freeLeftFor({ a: 1.5 }, 'a')).toBe(0);
        expect(freeLeftFor({}, 'a')).toBe(0);
    });
    test('free lines still skip models the catalog does not list', () => {
        expect(freeLines({ a: 1, z: 3 }, [{ id: 'a', name: 'A' }])).toEqual(['A: 1 free run left today']);
    });
});

describe('draft', () => {
    const draft = { v: SAVED_DRAFT_VERSION, modelId: 'm', prompt: 'a cat', duration: null, aspect: '1:1', count: 2, seed: '7', negative: 'blur', voice: '', audioSeconds: '', cinemaOn: false, cinema: DEFAULT_CINEMA, characterOn: false, character: {}, loop: false } as const;
    test('a draft saved before the camera and voice reads back with their defaults', () => {
        const { voice, audioSeconds, cinemaOn, cinema, characterOn, character, loop, ...old } = draft;
        expect(parseDraft(old, 'm')).toEqual(draft);
    });
    test('reads back only a well formed draft for the same model', () => {
        expect(parseDraft(draft, 'm')).toEqual(draft);
        expect(parseDraft(draft, 'other')).toBeNull();
        expect(parseDraft({ ...draft, v: 9 }, 'm')).toBeNull();
        expect(parseDraft({ ...draft, prompt: 4 }, 'm')).toBeNull();
        expect(parseDraft(null, 'm')).toBeNull();
    });
    test('an empty form is not a draft', () => {
        expect(draftIsEmpty({ prompt: ' ', seed: '', negative: '' })).toBe(true);
        expect(draftIsEmpty({ prompt: 'x', seed: '', negative: '' })).toBe(false);
    });
    test('saved per account, restored, and cleared', async () => {
        const cache = createCache(createMemoryStorage());
        await saveDraft(draft, cache, 'u1');
        expect(await loadDraft('m', cache, 'u1')).toEqual(draft);
        expect(await loadDraft('m', cache, 'u2')).toBeNull();
        expect(await loadDraft('other', cache, 'u1')).toBeNull();
        await clearDraft(cache, 'u1');
        expect(await loadDraft('m', cache, 'u1')).toBeNull();
    });
    test('an empty form clears the saved draft, and nothing is saved with no account', async () => {
        const cache = createCache(createMemoryStorage());
        await saveDraft(draft, cache, 'u1');
        await saveDraft({ ...draft, prompt: '', seed: '', negative: '' }, cache, 'u1');
        expect(await loadDraft('m', cache, 'u1')).toBeNull();
        await saveDraft(draft, cache, undefined);
        expect(await loadDraft('m', cache, undefined)).toBeNull();
    });
    test('wiping the cache removes the draft', async () => {
        const cache = createCache(createMemoryStorage());
        await saveDraft(draft, cache, 'u1');
        await cache.clear();
        expect(await loadDraft('m', cache, 'u1')).toBeNull();
    });
});

describe('request carries the options', () => {
    test('extra inputs are sent beside the prompt and cannot replace it', async () => {
        const request = jest.fn().mockResolvedValue({ job_id: 'j' });
        await mediaApi({ request } as unknown as ApiClient).createGeneration({
            modelId: 'm', prompt: 'a cat', durationSeconds: null, confirmedCredits: 3, idempotencyKey: 'k',
            extraInputs: { seed: 5, aspect_ratio: '1:1', prompt: 'smuggled' },
        });
        const body = JSON.parse(request.mock.calls[0][1].body);
        expect(body.inputs).toEqual({ seed: 5, aspect_ratio: '1:1', prompt: 'a cat' });
        expect(body.confirmed_credits).toBe(3);
    });
});

describe('voice and audio length', () => {
    const speech = model({ modality: 'text-to-speech', capabilities: { inputs: { prompt: {}, voice_description: { type: 'string', max: 500 }, duration: { type: 'int', min: 5, max: 60, default: 30 } }, media: {} } });
    test('reads the voice requirement and the length range', () => {
        expect(optionsFor(speech)).toMatchObject({ voice: true, audioLength: { min: 5, max: 60, def: 30 } });
        expect(optionsFor(model()).voice).toBe(false);
        expect(optionsFor(model()).audioLength).toBeNull();
    });
    test('a default outside the range falls back to the top; a bad range is no control', () => {
        const odd = (d: unknown) => model({ modality: 'text-to-speech', capabilities: { inputs: { duration: d as never }, media: {} } });
        expect(optionsFor(odd({ type: 'int', min: 5, max: 60, default: 99 })).audioLength?.def).toBe(60);
        expect(optionsFor(odd({ type: 'int', min: 9, max: 5 })).audioLength).toBeNull();
        expect(optionsFor(odd({ type: 'string' })).audioLength).toBeNull();
    });
    test('a described voice is required and sent trimmed', () => {
        const o = optionsFor(speech);
        expect(voiceIsMissing(o, '  ')).toBe(true);
        expect(voiceIsMissing(o, 'warm and slow')).toBe(false);
        expect(voiceIsMissing(optionsFor(model()), '')).toBe(false);
        expect(settingsInputs(o, { seed: '', negative: '', aspect: null, voice: ' warm ' })).toMatchObject({ voice_description: 'warm' });
    });
    test('length: empty means the default, a whole number in range is sent, anything else is refused', () => {
        const o = optionsFor(speech);
        expect(audioLengthInvalid(o, '')).toBe(false);
        expect(audioLengthInvalid(o, '4')).toBe(true);
        expect(audioLengthInvalid(o, '61')).toBe(true);
        expect(audioLengthInvalid(o, '1.5')).toBe(true);
        expect(audioLengthInvalid(o, '45')).toBe(false);
        expect(settingsInputs(o, { seed: '', negative: '', aspect: null, voice: 'v', audioSeconds: '45' }).duration).toBe(45);
        expect(settingsInputs(o, { seed: '', negative: '', aspect: null, voice: 'v' }).duration).toBe(30);
        expect(settingsInputs(o, { seed: '', negative: '', aspect: null, voice: 'v', audioSeconds: '4' }).duration).toBeUndefined();
    });
});

describe('output resolution and audio (flat catalog price)', () => {
    const seedance = model({
        modality: 'text-to-video', credits: 12, durations: [5, 10],
        capabilities: {
            inputs: { prompt: {}, output_resolution: { type: 'enum', values: ['480p', '720p'] }, audio_enabled: { type: 'enum', values: [true, false] } },
            media: {}, presentation: { resolutionLabel: '720p', audioIncluded: true },
        } as CatalogModel['capabilities'],
    });
    test('offered only when the model declares more than one choice', () => {
        const o = optionsFor(seedance);
        expect(o.resolutions).toEqual(['480p', '720p']);
        expect(o.audioChoice).toBe(true);
        expect(hasAnyOption(o)).toBe(true);
        const plain = optionsFor(rich);
        expect(plain.resolutions).toEqual([]);
        expect(plain.audioChoice).toBe(false);
        expect(settingsInputs(plain, { seed: '', negative: '', aspect: null, resolution: '480p', audio: false })).toEqual({});
    });
    test('defaults to the priced tier and sends what was chosen', () => {
        const o = optionsFor(seedance);
        expect(resolveResolution(seedance, o, null)).toBe('720p');
        expect(resolveResolution(seedance, o, '1080p')).toBe('720p');
        expect(resolveAudio(seedance, o, undefined)).toBe(true);
        expect(resolveAudio(seedance, o, false)).toBe(false);
        expect(settingsInputs(o, { seed: '', negative: '', aspect: null, resolution: '480p', audio: false })).toEqual({ output_resolution: '480p', audio_enabled: false });
        expect(settingsInputs(o, { seed: '', negative: '', aspect: null, resolution: '4k', audio: null })).toEqual({});
    });
    test('the price does not depend on the choice', () => {
        expect(estimateCredits(seedance, 5)).toBe(12);
        expect(estimateCredits(seedance, 10)).toBe(24);
    });
});

describe('starter and picker models', () => {
    const prompt = (id: string, credits: number, modality = 'text-to-image', over: Partial<CatalogModel> = {}) => model({ id, name: id, credits, modality, capabilities: { inputs: { prompt: {} } }, ...over });
    const upload = (id: string, credits: number) => model({ id, name: id, credits, modality: 'image-to-image', capabilities: { inputs: { prompt: {} }, media: { image: { required: true } } } });
    test('a goal starts with the cheapest open model that needs only a prompt', () => {
        const list = [prompt('dear', 9), prompt('cheap', 2), prompt('locked', 1, 'text-to-image', { gated: true }), upload('edit', 1), prompt('clip', 1, 'text-to-video')];
        expect(starterModel(list, 'image')?.id).toBe('cheap');
        expect(starterModel(list, 'video')?.id).toBe('clip');
        expect(starterModel(list, 'audio')).toBeNull();
    });
    test('equal prices fall back to the name, so the starter never flips between loads', () => {
        expect(starterModel([prompt('b', 2), prompt('a', 2)], 'image')?.id).toBe('a');
    });
    test('at the same price the faster measured video model comes first, in the picker and as the starter', () => {
        const list = [{ ...prompt('muse-video-2', 23, 'text-to-video'), name: 'Muse Video 2.0' }, { ...prompt('veo-3.1-lite-kie', 23, 'text-to-video'), name: 'Veo 3.1 Lite' }];
        expect(starterModel(list, 'video')?.id).toBe('veo-3.1-lite-kie');
        expect(pickerModels(list, list[0]).map(m => m.id)).toEqual(['veo-3.1-lite-kie', 'muse-video-2']);
    });
    test('the picker offers open models of the same kind that start the same way, cheapest first', () => {
        const list = [prompt('dear', 9), prompt('cheap', 2), upload('edit', 1), upload('edit-2', 4), prompt('clip', 1, 'text-to-video'), prompt('locked', 1, 'text-to-image', { gated: true })];
        expect(pickerModels(list, list[0]).map(m => m.id)).toEqual(['cheap', 'dear']);
        expect(pickerModels(list, list[2]).map(m => m.id)).toEqual(['edit', 'edit-2']);
    });
    test('the model row lists every open model of the kind, also those that ask for a photo, cheapest catalog price first', () => {
        const list = [prompt('dear', 9), prompt('cheap', 2), upload('edit', 1), prompt('clip', 1, 'text-to-video'), prompt('locked', 1, 'text-to-image', { gated: true })];
        // Like the website, a model that needs a photo is listed before one is attached; the form then asks for it.
        expect(modelChoices(list, list[0]).map(m => m.id)).toEqual(['edit', 'cheap', 'dear']);
        expect(modelChoices(list, list[0], true).map(m => m.id)).toEqual(['edit', 'cheap', 'dear']);
        expect(modelChoices(list, list[3]).map(m => m.id)).toEqual(['clip']);
        // A locked current model is still listed.
        expect(modelChoices(list, list[4]).map(m => m.id)).toEqual(['edit', 'locked', 'cheap', 'dear']);
        expect(modelChoices(list, list[2]).map(m => m.id)).toEqual(['edit', 'cheap', 'dear']);
    });
    test('an audio picker lists only the same job: music, effects, speech, voice clone or stems', () => {
        const a = (id: string, name: string, modality = 'text-to-audio') => ({ ...prompt(id, 3, modality), name });
        const list = [a('suno', 'Suno'), a('lyria', 'Lyria'), a('eleven-tts', 'Eleven speech', 'text-to-speech'), a('voice-clone', 'Voice clone', 'audio'), a('demucs', 'Stem splitter', 'audio-to-audio'), a('mmaudio', 'Sound effects', 'audio')];
        expect(modelChoices(list, list[0]).map(m => m.id)).toEqual(['lyria', 'suno']);
        expect(audioFamily(list[2])).toBe('speech');
        expect(audioFamily(list[3])).toBe('clone');
        expect(audioFamily(list[4])).toBe('stems');
        expect(audioFamily(list[5])).toBe('effects');
        expect(modelChoices(list, list[2]).map(m => m.id)).toEqual(['eleven-tts']);
    });
});

describe('seamless loop (m3c)', () => {
    const looping = model({ modality: 'text-to-audio', capabilities: { inputs: { prompt: { max: 800 }, loop: { type: 'bool' } } } as CatalogModel['capabilities'] });
    test('a model that declares a loop bool offers the switch; others do not', () => {
        expect(optionsFor(looping).loop).toBe(true);
        expect(optionsFor(model()).loop).toBe(false);
        expect(optionsFor(model({ capabilities: { inputs: { prompt: { max: 800 }, loop: { type: 'int' } } } as CatalogModel['capabilities'] })).loop).toBe(false);
        expect(hasSettings(optionsFor(looping))).toBe(true);
        expect(hasSettings(optionsFor(model()))).toBe(false);
    });
    test('loop is sent as true or false only when the model takes it', () => {
        const base = { seed: '', negative: '', aspect: null };
        expect(settingsInputs(optionsFor(looping), { ...base, loop: true })).toEqual({ loop: true });
        expect(settingsInputs(optionsFor(looping), { ...base, loop: false })).toEqual({ loop: false });
        expect(settingsInputs(optionsFor(looping), base)).toEqual({ loop: false });
        expect(settingsInputs(optionsFor(model()), { ...base, loop: true })).toEqual({});
    });
    test('a saved draft keeps loop, and an older draft reads back as off', () => {
        const saved = { v: SAVED_DRAFT_VERSION, modelId: 'm', prompt: 'p', duration: null, aspect: null, count: 1, seed: '', negative: '' };
        expect(parseDraft({ ...saved, loop: true }, 'm')?.loop).toBe(true);
        expect(parseDraft(saved, 'm')?.loop).toBe(false);
        expect(parseDraft({ ...saved, loop: 'yes' }, 'm')?.loop).toBe(false);
    });
});
