import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Create from '../src/app/(app)/create/[modelId]';
import { ModelPickerSheet } from '../src/components/create/ModelPickerSheet';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { createCache, createMemoryStorage } from '../src/lib/cache';
import { modelChoices } from '../src/lib/createOptions';
import { plural, t } from '../src/lib/i18n';
import { estimateCredits, fetchCatalog, type CatalogModel } from '../src/lib/media';
import { allMusicVideoModels, modelForShape, musicVideoModelCredits, musicVideoModelsEnabled, videoRequestWithModel } from '../src/lib/music/video/shared';
import { slotsFor } from '../src/lib/sources';

jest.setTimeout(25000);

const mockReplace = jest.fn();
const mockPost = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
    useFocusEffect: (effect: () => void | (() => void)) => {
        const React = jest.requireActual('react');
        React.useEffect(() => effect(), [effect]);
    },
    Stack: { Screen: () => null },
    useRouter: () => ({ replace: mockReplace, push: jest.fn() }),
    useLocalSearchParams: () => mockParams,
}));
jest.mock('../src/auth/AuthProvider', () => ({
    useAuth: () => ({
        beginSessionTask: () => ({ user: 'matrix-user', current: () => true }),
        api: {
            post: mockPost,
            get: jest.fn().mockResolvedValue({}),
            request: (path: string, init?: { method?: string; body?: unknown }) => mockPost(path, init?.body ?? init),
        },
    }),
}));
jest.mock('../src/lib/media', () => ({
    ...jest.requireActual('../src/lib/media'),
    fetchCatalog: jest.fn(),
    mediaApi: () => ({
        createGeneration: (req: unknown) => mockPost('/api/v1/generations', req),
    }),
}));
jest.mock('../src/lib/premiumModels', () => ({ fetchPremiumModels: jest.fn().mockResolvedValue([]) }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 5000 }));
jest.mock('../src/lib/useFreeLeft', () => ({ useFreeLeft: () => ({}), useFreeLeftState: () => ({ left: {}, loading: false }) }));
jest.mock('../src/lib/creatorProfileStore', () => ({ loadVibe: jest.fn().mockResolvedValue(null) }));
jest.mock('../src/lib/createDraftStore', () => ({
    restoreSignupDraft: jest.fn().mockResolvedValue(null),
    loadDraft: jest.fn().mockResolvedValue(null),
    saveDraft: jest.fn().mockResolvedValue(undefined),
    clearDraft: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/lib/aiConsentStore', () => ({
    aiConsent: { agreed: jest.fn().mockResolvedValue(true), ensure: jest.fn().mockResolvedValue(true) },
}));
jest.mock('../src/components/CharacterPanel', () => ({ CharacterPanel: () => null }));
jest.mock('../src/components/CameraPanel', () => ({ CameraPanel: () => null }));
jest.mock('../src/components/SourcePicker', () => ({ SourcePicker: () => null }));
void [RN.View, RN.Text, RN.TextInput, RN.Pressable];

const event = { nativeEvent: {}, currentTarget: 1, target: 1 };

const makeModel = (
    id: string,
    name: string,
    modality: string,
    credits: number,
    durations: number[],
    needsImage = false,
): CatalogModel => ({
    id,
    name,
    modality,
    credits,
    gated: false,
    durations,
    capabilities: {
        inputs: { prompt: { max: 20000 } },
        ...(needsImage ? { media: { image: { required: true, maxFiles: 1, label: 'Image' } } } : {}),
    },
});

const VIDEO_MODELS: readonly CatalogModel[] = [
    makeModel('veo-3.1-fast-kie', 'Veo 3.1 Fast (8s)', 'text-to-video', 45, [5]),
    makeModel('veo-3.1-lite-kie', 'Veo 3.1 Lite (8s)', 'text-to-video', 23, [8]),
    makeModel('hailuo-02-kie', 'MiniMax Hailuo 02', 'text-to-video', 47, [5]),
    makeModel('kling-2.6-pro-kie', 'Kling 2.6 Pro', 'text-to-video', 83, [5, 10]),
    makeModel('wan-2.5-kie', 'Wan 2.5', 'text-to-video', 93, [5, 10]),
    makeModel('seedance-2.0-fast', 'Seedance 2.0 (Fast)', 'text-to-video', 101, [5]),
    makeModel('kling-3.0-standard-i2v', 'Kling 3.0 Standard · I2V', 'image-to-video', 105, [5, 10], true),
    makeModel('kling-3.0-i2v', 'Kling 3.0 (image-to-video)', 'image-to-video', 135, [5, 10], true),
    makeModel('kling-3.0-i2v-kie', 'Kling 3.0 Pro I2V', 'image-to-video', 135, [5, 10], true),
    makeModel('magi-2', 'MAGI-2', 'text-to-video', 128, [5]),
    makeModel('seedance-2.0-photo-kie', 'Seedance 2.0 · Photo', 'image-to-video', 317, [5, 10], true),
    makeModel('seedance-2.0-reference', 'Seedance 2.0 · Reference', 'image-to-video', 290, [5], true),
];

const IMAGE_MODELS: readonly CatalogModel[] = [
    makeModel('nano-banana-kie', 'Nano Banana', 'text-to-image', 5, []),
    makeModel('seedream-4', 'Seedream v4', 'text-to-image', 5, []),
    makeModel('flux-2-pro', 'Flux.2 [pro]', 'text-to-image', 8, []),
    makeModel('flux-2-pro-1k-kie', 'Flux.2 Pro 1K', 'text-to-image', 8, []),
    makeModel('nano-banana-pro-grsai', 'Nano Banana Pro', 'text-to-image', 12, []),
    makeModel('nano-banana-pro-edit-grsai', 'Nano Banana Pro Edit Lite', 'image-to-image', 12, [], true),
    makeModel('nano-banana-pro-edit', 'Nano Banana Pro Edit', 'image-to-image', 47, [], true),
];

const FULL_CATALOG: readonly CatalogModel[] = [...VIDEO_MODELS, ...IMAGE_MODELS];

let root: Root;
const byLabel = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label);
const modelChipLabel = (name: string) => `${t('create.model')}: ${name}`;
const render = async () => act(async () => root.render(<Create />));

beforeEach(async () => {
    resetCacheUser();
    const storage = createMemoryStorage();
    await bindCacheUser('matrix-user', createCache(storage), storage, createMemoryStorage());
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    root = createRoot();
    mockReplace.mockClear();
    mockPost.mockReset().mockResolvedValue({ job_id: 'job-mock-1', state: 'queued', credits: 45 });
    jest.mocked(fetchCatalog).mockResolvedValue([...FULL_CATALOG]);
});

afterEach(async () => {
    await act(async () => root.unmount());
});

describe('Create a Video full model-switch matrix (including Kling)', () => {
    test('every video model can switch to every other video model without greying out', async () => {
        for (const start of VIDEO_MODELS) {
            const choices = modelChoices(FULL_CATALOG, start, false);
            expect(choices.map(m => m.id)).toEqual(expect.arrayContaining(VIDEO_MODELS.map(m => m.id)));
            const picked: string[] = [];
            await act(async () => root.render(
                <ModelPickerSheet visible models={choices} currentId={start.id} freeLeft={{}} onPick={id => picked.push(id)} onClose={() => undefined} />,
            ));
            for (const target of VIDEO_MODELS) {
                const from = plural('create.from', estimateCredits(target, target.durations[0] ?? null));
                const row = byLabel(`${target.name}, ${from}`);
                expect(row).toHaveLength(1);
                expect(row[0].props.accessibilityState).toMatchObject({ disabled: false });
                if (target.id !== start.id) {
                    await act(async () => row[0].props.onClick(event));
                }
            }
            expect(picked).toHaveLength(VIDEO_MODELS.length - 1);
            await act(async () => root.unmount());
            root = createRoot();
        }
    });

    test('switching from Kling 2.6 Pro to Veo 3.1 Lite updates the model and Create button price', async () => {
        mockParams = { modelId: 'kling-2.6-pro-kie', prompt: 'Ocean waves at sunrise' };
        await render();
        const klingChip = byLabel(modelChipLabel('Kling 2.6 Pro'));
        expect(klingChip).toHaveLength(1);
        const klingButton = root.container.queryAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.includes('83 credits'));
        expect(klingButton.length).toBeGreaterThan(0);

        await act(async () => klingChip[0].props.onClick(event));
        await act(async () => byLabel(`Veo 3.1 Lite (8s), ${plural('create.from', 46)}`)[0].props.onClick(event));
        expect(mockReplace).toHaveBeenCalledTimes(1);
        expect(mockReplace.mock.calls[0][0].params).toMatchObject({ modelId: 'veo-3.1-lite-kie', prompt: 'Ocean waves at sunrise' });

        await act(async () => root.unmount());
        root = createRoot();
        mockParams = { modelId: 'veo-3.1-lite-kie', prompt: 'Ocean waves at sunrise' };
        await render();
        const veoButton = root.container.queryAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.includes('46 credits'));
        expect(veoButton.length).toBeGreaterThan(0);
    });

    test('each prompt-driven video model displays its exact catalog price and submits with that modelId (mocked server)', async () => {
        const promptVideoModels = VIDEO_MODELS.filter(m => !slotsFor(m).some(s => s.required));
        for (const m of promptVideoModels) {
            mockPost.mockClear();
            mockParams = { modelId: m.id, prompt: 'Golden hour street scene' };
            await render();
            const expectedCredits = estimateCredits(m, m.durations[0] ?? null);
            const createBtn = root.container.queryAll(
                n => n.props.accessibilityRole === 'button'
                    && typeof n.props.accessibilityLabel === 'string'
                    && n.props.accessibilityLabel.includes(`${expectedCredits} credits`),
            );
            expect(createBtn.length).toBeGreaterThan(0);
            expect(createBtn[0].props.accessibilityState?.disabled).toBe(false);
            await act(async () => createBtn[0].props.onClick(event));
            expect(mockPost).toHaveBeenCalled();
            const genCall = mockPost.mock.calls.find(c => String(c[0]).includes('generate')) ?? mockPost.mock.calls[0];
            const rawBody = genCall[1];
            const payload = (typeof rawBody === 'string' ? JSON.parse(rawBody) : rawBody) as { model_id?: string; modelId?: string };
            expect(payload.model_id ?? payload.modelId).toBe(m.id);
            await act(async () => root.unmount());
            root = createRoot();
        }
    });
});

describe('AI Music Video model-switch parity', () => {
    test('picker is enabled by default, lists all video models with fastest first, switches from Kling, and sends selected model', () => {
        expect(musicVideoModelsEnabled(undefined)).toBe(true);
        const list = allMusicVideoModels(FULL_CATALOG);
        expect(list[0].id).toBe('veo-3.1-fast-kie');
        expect(list.some(m => m.id === 'veo-3.1-lite-kie')).toBe(true);
        expect(list.some(m => m.id === 'kling-2.6-pro-kie')).toBe(true);
        expect(list.some(m => m.id === 'hailuo-02-kie')).toBe(true);
        expect(list.some(m => m.id === 'wan-2.5-kie')).toBe(true);
        expect(list.some(m => m.id === 'seedance-2.0-fast')).toBe(true);
        expect(list.some(m => m.id === 'magi-2')).toBe(true);

        const kling = modelForShape('kling-2.6-pro-kie', '9:16', FULL_CATALOG);
        expect(kling.id).toBe('kling-2.6-pro-kie');
        expect(musicVideoModelCredits(kling, FULL_CATALOG)).toBe(83);

        for (const target of list) {
            const shape = target.aspects[0] ?? '9:16';
            const switched = modelForShape(target.id, shape, FULL_CATALOG);
            expect(switched.id).toBe(target.id);
            const price = musicVideoModelCredits(switched, FULL_CATALOG);
            expect(price).toBe(FULL_CATALOG.find(c => c.id === target.id)?.credits);
            const req = videoRequestWithModel(
                { versionId: '00000000-0000-4000-8000-000000000001', part: { startMs: 0, lengthSeconds: 15, aspect: shape, resolution: '720p' }, mvMode: 'story', singer: null, style: 'Cinematic', character: '', prompt: 'Neon rain', shots: ['Shot 1', 'Shot 2'] },
                target.id,
                FULL_CATALOG,
            );
            if (target.id === 'veo-3.1-lite-kie') {
                expect(req.model).toBeUndefined();
            } else {
                expect(req.model).toBe(target.id);
            }
        }
    });
});

describe('Create an Image with reference image attached', () => {
    test('every image model stays selectable when a reference image is attached, and text-only models show a clear reason', async () => {
        const editLite = IMAGE_MODELS.find(m => m.id === 'nano-banana-pro-edit-grsai')!;
        const choices = modelChoices(FULL_CATALOG, editLite, true);
        expect(choices.map(m => m.id)).toEqual(expect.arrayContaining(IMAGE_MODELS.map(m => m.id)));

        const picked: string[] = [];
        await act(async () => root.render(
            <ModelPickerSheet
                visible
                models={choices}
                currentId={editLite.id}
                freeLeft={{}}
                attachedKinds={['image']}
                onPick={id => picked.push(id)}
                onClose={() => undefined}
            />,
        ));

        for (const m of IMAGE_MODELS) {
            const from = plural('create.from', estimateCredits(m, null));
            const row = byLabel(`${m.name}, ${from}`);
            expect(row).toHaveLength(1);
            expect(row[0].props.accessibilityState).toMatchObject({ disabled: false });
            const hasNote = row[0].queryAll(n => typeof n.props.children === 'string' && n.props.children.includes("attached image won't be used")).length > 0;
            const acceptsImage = slotsFor(m).some(s => s.kind === 'image');
            expect(hasNote).toBe(!acceptsImage);
            await act(async () => row[0].props.onClick(event));
        }
        expect(picked).toHaveLength(IMAGE_MODELS.length);
    });

    test('switching across image models updates the Create button price to match each model', async () => {
        for (const m of IMAGE_MODELS.filter(x => !slotsFor(x).some(s => s.required))) {
            mockParams = { modelId: m.id, prompt: 'Portrait in warm light' };
            await render();
            const expectedCredits = estimateCredits(m, null);
            const btn = root.container.queryAll(
                n => n.props.accessibilityRole === 'button'
                    && typeof n.props.accessibilityLabel === 'string'
                    && n.props.accessibilityLabel.includes(`${expectedCredits} credits`),
            );
            expect(btn.length).toBeGreaterThan(0);
            await act(async () => root.unmount());
            root = createRoot();
        }
    });
});
