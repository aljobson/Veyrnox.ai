import { estimateCredits, fetchAllCatalog, fetchCatalog, isSupported, kindOf, promptRequired, textInput, mediaApi, waitForJob, type CatalogModel } from '../src/lib/media';
import type { ApiClient } from '../src/lib/api';

jest.mock('../src/lib/aiConsentStore', () => ({ aiConsent: { ensure: async () => undefined, hasAgreed: async () => true } }));

const model = (over: Partial<CatalogModel> = {}): CatalogModel => ({
    id: 'm', name: 'M', modality: 'text-to-video', credits: 3, gated: false, durations: [5, 10],
    capabilities: { inputs: { prompt: { type: 'string' } }, media: {} }, ...over,
});

describe('catalog helpers', () => {
    test('classifies modalities', () => {
        expect(kindOf('text-to-video')).toBe('video');
        expect(kindOf('image')).toBe('image');
        expect(kindOf('text-to-speech')).toBe('audio');
        expect(kindOf('mystery')).toBeNull();
    });
    test('estimates per 5 seconds of video and flat otherwise', () => {
        expect(estimateCredits(model(), 10)).toBe(6);
        expect(estimateCredits(model(), null)).toBe(3);
        expect(estimateCredits(model({ modality: 'image' }), 10)).toBe(3);
    });

    // Read through the catalog loader: it turns the public id (-a1) into the catalog key, which is what the price sees.
    it('quotes Veo Lite as the server does: its fixed 8s clip is one pricing unit', async () => {
        const listed = [
            model({ id: 'veo-3.1-lite-a1', credits: 23, durations: [8] }),
            model({ id: 'another-video-a1', credits: 23, durations: [8] }),
        ];
        const realFetch = global.fetch;
        global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ models: listed }) })) as unknown as typeof fetch;
        try {
            const [veoLite, other] = await fetchAllCatalog();
            expect(estimateCredits(veoLite, 8)).toBe(23);
            expect(estimateCredits(veoLite, null)).toBe(23);
            expect(estimateCredits(other, 8)).toBe(46);
        } finally { global.fetch = realFetch; }
    });
    test('supports prompt models, file-only models and models with optional files', () => {
        expect(isSupported(model())).toBe(true);
        expect(isSupported(model({ modality: 'image-to-image', capabilities: { inputs: {}, media: { image: { required: true } } } }))).toBe(true);
        expect(isSupported(model({ capabilities: { inputs: { prompt: {} }, media: { image: { required: false } } } }))).toBe(true);
    });
    test('refuses gated, unknown, unknown-slot and capability-less models', () => {
        expect(isSupported(model({ gated: true }))).toBe(false);
        expect(isSupported(model({ modality: 'mystery' }))).toBe(false);
        expect(isSupported(model({ capabilities: null }))).toBe(false);
        expect(isSupported(model({ capabilities: { inputs: { prompt: {} }, media: { mask: { required: true } } } }))).toBe(false);
        expect(isSupported(model({ capabilities: { inputs: {}, media: {} } }))).toBe(false);
    });
    test('supports stem splitting; the catalog gates it while the server flag is off', () => {
        const stems = model({ modality: 'audio-to-audio', capabilities: { inputs: {}, media: { audio: { required: true } }, outputStems: ['vocals'] } });
        expect(isSupported(stems)).toBe(true);
        expect(isSupported({ ...stems, gated: true })).toBe(false);
    });
    test('a prompt is required only when there is no required file', () => {
        expect(promptRequired(model())).toBe(true);
        expect(promptRequired(model({ capabilities: { inputs: { prompt: {} }, media: { image: { required: true } } } }))).toBe(false);
        expect(promptRequired(model({ capabilities: { inputs: {}, media: { image: { required: true } } } }))).toBe(false);
    });
    test('finds the one text input a model takes: prompt, or topic for Auto Short', () => {
        expect(textInput(model())).toEqual({ key: 'prompt', max: 30000 });
        expect(textInput(model({ capabilities: { inputs: { topic: { max: 200 } }, media: {} } }))).toEqual({ key: 'topic', max: 200 });
        expect(textInput(model({ capabilities: { inputs: { prompt: { max: 500 } }, media: {} } }))).toEqual({ key: 'prompt', max: 500 });
        expect(textInput(model({ capabilities: { inputs: {}, media: { image: { required: true } } } }))).toBeNull();
    });
    test('supports a topic-only model and still refuses the plan-based video agent', () => {
        expect(isSupported(model({ capabilities: { inputs: { topic: { max: 200 } }, media: {} } }))).toBe(true);
        expect(promptRequired(model({ capabilities: { inputs: { topic: { max: 200 } }, media: {} } }))).toBe(true);
        // video-agent takes brief + plan_id and needs the plan step first.
        expect(isSupported(model({ capabilities: { inputs: { brief: {}, plan_id: {}, aspect_ratio: {} }, media: {} } }))).toBe(false);
    });
    test('offer counts ignore a fallback catalog without changing the ordinary list', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue(new Response(JSON.stringify({ stale: true, models: [model({ id: 'a' })] }))) as unknown as typeof fetch;
        const [offer, ordinary] = await Promise.all([fetchAllCatalog({ freshOnly: true }), fetchAllCatalog()]);
        expect(offer).toEqual([]);
        expect(ordinary.map(row => row.id)).toEqual(['a']);
        expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    });
    test('catalog keeps open, supported, known kinds', async () => {
        const fileOnly = model({ id: 'd', modality: 'image-to-image', capabilities: { inputs: {}, media: { image: { required: true } } } });
        const rows = [model({ id: 'a' }), model({ id: 'b', gated: true }), model({ id: 'c', modality: 'x' }), fileOnly];
        globalThis.fetch = jest.fn().mockResolvedValue(new Response(JSON.stringify({ models: rows }))) as unknown as typeof fetch;
        expect((await fetchCatalog()).map((m) => m.id)).toEqual(['a', 'd']);
    });
});

describe('media api', () => {
    test('creates a generation with the price pinned and the key', async () => {
        const request = jest.fn().mockResolvedValue({ job_id: 'j1' });
        await mediaApi({ request } as unknown as ApiClient).createGeneration({
            modelId: 'm', prompt: 'a cat', durationSeconds: 10, confirmedCredits: 6, idempotencyKey: 'key-abcdefgh',
        });
        const [path, init] = request.mock.calls[0];
        expect(path).toBe('/api/v1/generations');
        expect(JSON.parse(init.body)).toEqual({
            model_id: 'm', idempotency_key: 'key-abcdefgh', confirmed_credits: 6, inputs: { prompt: 'a cat', duration_seconds: 10 },
        });
    });
    test('sends uploaded files by slot with consent, and omits both when there are none', async () => {
        const request = jest.fn().mockResolvedValue({ job_id: 'j1' });
        await mediaApi({ request } as unknown as ApiClient).createGeneration({
            modelId: 'm', prompt: '', durationSeconds: null, confirmedCredits: 5, idempotencyKey: 'key-abcdefgh',
            sources: [{ key: 'uploads/u/1.jpg', slot: 'image' }],
        });
        expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
            model_id: 'm', idempotency_key: 'key-abcdefgh', confirmed_credits: 5, inputs: {}, source_keys: [{ key: 'uploads/u/1.jpg', slot: 'image' }], consent: true,
        });
    });
    test('sends the text under the key the model declares', async () => {
        const request = jest.fn().mockResolvedValue({ job_id: 'j1' });
        await mediaApi({ request } as unknown as ApiClient).createGeneration({
            modelId: 'auto-short-32s', prompt: 'how bees make honey', textKey: 'topic', durationSeconds: null, confirmedCredits: 110, idempotencyKey: 'key-abcdefgh',
        });
        expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
            model_id: 'auto-short-32s', idempotency_key: 'key-abcdefgh', confirmed_credits: 110, inputs: { topic: 'how bees make honey' },
        });
    });
    test('library pages with the cursor from the last page', async () => {
        const request = jest.fn().mockResolvedValue({ jobs: [], next: null });
        await mediaApi({ request } as unknown as ApiClient).listJobs({ before: '2026-10-17T10:00:00Z', before_id: 'id1' });
        expect(request.mock.calls[0][0]).toContain('before=2026-10-17T10%3A00%3A00Z');
        expect(request.mock.calls[0][0]).toContain('before_id=id1');
    });
});

describe('waitForJob', () => {
    test('polls until a terminal state', async () => {
        const states = ['queued', 'running', 'succeeded'];
        const api = { getJob: jest.fn(async () => ({ state: states.shift() })) } as unknown as ReturnType<typeof mediaApi>;
        const seen: string[] = [];
        const result = await waitForJob(api, 'j', (s) => seen.push(s), new AbortController().signal, async () => {});
        expect(result).toBe('succeeded');
        expect(seen).toEqual(['queued', 'running', 'succeeded']);
    });
    test('stops when aborted', async () => {
        const c = new AbortController();
        c.abort();
        const api = { getJob: jest.fn() } as unknown as ReturnType<typeof mediaApi>;
        await waitForJob(api, 'j', () => {}, c.signal, async () => {});
        expect(api.getJob).not.toHaveBeenCalled();
    });
});

test.each(['flux-2-pro-1k-kie', 'flux-2-pro'])('model %s sends both gross confirmation and a zero net ceiling; the server chooses enforcement', async modelId => {
    const api = { request: jest.fn().mockResolvedValue({ job_id: 'job' }) } as unknown as ApiClient;
    await mediaApi(api).createGeneration({ modelId, prompt: 'a cat', durationSeconds: null, confirmedCredits: 7, maxCharge: 0, idempotencyKey: 'key-abcdefgh' });
    const body = JSON.parse(jest.mocked(api.request).mock.calls[0][1]!.body as string);
    expect(body.max_charge_credits).toBe(0);
    expect(body.confirmed_credits).toBe(7);
    expect(body.model_id).toBe(modelId);
});
