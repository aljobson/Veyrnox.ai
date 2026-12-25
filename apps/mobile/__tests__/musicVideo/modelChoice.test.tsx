import { readVideoDraft, saveVideoDraft } from '../../src/lib/music/video/drafts';
import { act, type ReactElement } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { VideoForm } from '../../src/components/music/video/VideoForm';
import { ApiError } from '../../src/lib/api';
import { bindCacheUser, resetCacheUser } from '../../src/lib/appCache';
import { t } from '../../src/lib/i18n';
import { videoGateway } from '../../src/lib/music/video/client';
import {
    MUSIC_VIDEO_MODEL,
    MUSIC_VIDEO_MODELS,
    MUSIC_VIDEO_MODELS_FLAG,
    SHOT_MAX,
    buildStoryboard,
    chosenModelId,
    modelForShape,
    musicVideoModelCredits,
    musicVideoModelsEnabled,
    shotCount,
    videoRequestWithModel,
} from '../../src/lib/music/video/shared';
import { number } from '../../src/lib/music/video/text';
import { ID, quote as fixedQuote } from '../fixtures/musicVideo';

const mockRequest = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockApi = { request: mockRequest, getBalance: async () => ({ balance: 321, free_credits: 0, free_expires_at: null }) };
const mockKeychain = new Map<string, string>();
let mockCatalog: unknown[] = [];

jest.mock('../../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('../../src/lib/media', () => ({
    ...jest.requireActual('../../src/lib/media'),
    fetchAllCatalog: jest.fn(async () => mockCatalog),
}));
jest.mock('expo-router', () => ({
    Stack: { Screen: () => null },
    Link: ({ children }: any) => children,
    useRouter: () => ({ push: mockPush, replace: mockReplace }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void) => require('react').useEffect(() => cb(), [cb]),
}));
jest.mock('expo-secure-store', () => ({
    getItem: (k: string) => mockKeychain.get(k) ?? null,
    setItem: (k: string, v: string) => { mockKeychain.set(k, v); },
    getItemAsync: async () => null,
    setItemAsync: async () => undefined,
    deleteItemAsync: async () => undefined,
}));
let mockKeys = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `00000000-0000-4000-8000-${String(++mockKeys).padStart(12, '0')}` }));
jest.mock('../../src/lib/chatPhotos', () => ({ pickPhotos: jest.fn() }));
jest.mock('../../src/lib/cacheFiles', () => ({ discardCacheCopy: jest.fn() }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('../../src/components/music/MusicPlayer', () => ({ MusicPlayer: () => null }));
jest.mock('../../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.TextInput];

const SONG = { id: ID(4), title: 'Salt', version_id: ID(5), audio_url: `/api/v1/jobs/${ID(6)}/asset`, job_id: ID(6) };
let root: Root;
let n = 0;

const flush = async () => { for (let i = 0; i < 15; i++) await act(async () => { await Promise.resolve(); }); };
const render = async (element: ReactElement) => {
    await act(async () => root.render(element));
    await flush();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    await flush();
};
const waitForQuote = async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 1250)); });
    await flush();
};
const nodes = (predicate: (p: any) => boolean) => root.container.queryAll(node => predicate(node.props));
const byTestId = (id: string) => nodes(p => p.testID === id);
// The list of models closes after a choice, so it is opened again to look at it.
const openModels = async () => {
    const chip = nodes(p => p.accessibilityRole === 'button' && String(p.accessibilityLabel ?? '').startsWith(`${t('app.music.video.model.label')}: `))[0];
    if (!chip.props.accessibilityState?.expanded) { await act(async () => { chip.props.onClick({ nativeEvent: {} }); }); await flush(); }
};
const textOf = (node: { children: unknown[] }): string =>
    node.children.map(c => (typeof c === 'string' || typeof c === 'number' ? String(c) : textOf(c as { children: unknown[] }))).join('');
const quoteBodies = () => mockRequest.mock.calls
    .filter(([path]) => path === '/api/v1/music/videos/quote')
    .map(([, init]) => JSON.parse(init.body));

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    mockKeychain.clear();
    mockCatalog = [
        { id: 'veo-3.1-lite-kie', name: 'Veo 3.1 Lite', modality: 'text-to-video', credits: 23, durations: [8], gated: false, capabilities: { inputs: { prompt: {} } } },
        { id: 'kling-2.6-pro-kie', name: 'Kling 2.6 Pro', modality: 'text-to-video', credits: 83, durations: [5], gated: false, capabilities: { inputs: { prompt: {} } } },
        { id: 'seedance-2.0-fast', name: 'Seedance 2.0 Fast', modality: 'text-to-video', credits: 28, durations: [5], gated: false, capabilities: { inputs: { prompt: {} } } },
        { id: 'magi-2', name: 'MAGI-2', modality: 'text-to-video', credits: 128, durations: [5], gated: false, capabilities: { inputs: { prompt: {} } } },
    ];
    resetCacheUser();
    await bindCacheUser(`mv-model-${++n}`);
    mockRequest.mockImplementation(async (path: string) => {
        if (path.startsWith('/api/v1/music/songs')) return { songs: [SONG], next_before: null };
        if (path.startsWith('/api/v1/music/videos/song?')) return { duration_ms: 45000, lyrics: null };
        if (path === '/api/v1/music/videos/quote') return fixedQuote({ expires_at: new Date(Date.now() + 60_000).toISOString() });
        throw new ApiError(404, 'not_found');
    });
    root = createRoot();
});

afterEach(async () => {
    await act(async () => { root.unmount(); resetCacheUser(); });
});

describe('AI Music Video model choice (musicVideoModels)', () => {
    test('flag is off by default and model registry exposes Lite and Kling with live catalog pricing', () => {
        expect(MUSIC_VIDEO_MODELS_FLAG).toBe('musicVideoModels');
        expect(musicVideoModelsEnabled(undefined)).toBe(false);
        expect(musicVideoModelsEnabled('false')).toBe(false);
        expect(musicVideoModelsEnabled('true')).toBe(true);

        expect(MUSIC_VIDEO_MODELS.map(m => [m.id, m.name])).toEqual([
            ['veo-3.1-lite-kie', 'Veo 3.1 Lite'],
            ['kling-2.6-pro-kie', 'Kling 2.6 Pro'],
            ['seedance-2.0-fast', 'Seedance 2.0 Fast'],
            ['magi-2', 'MAGI-2'],
            ['hailuo-02-kie', 'MiniMax Hailuo 02'],
            ['wan-2.5-kie', 'Wan 2.5'],
        ]);
        expect(chosenModelId(MUSIC_VIDEO_MODEL.id)).toBeNull();
        expect(chosenModelId('kling-2.6-pro-kie')).toBe('kling-2.6-pro-kie');
        expect(chosenModelId('veo-3.1-fast-kie')).toBeNull();
        expect(chosenModelId('veo-3.1-kie')).toBeNull();
        expect(chosenModelId('unknown-model')).toBeNull();

        // Reads prices strictly from the live catalog (never hardcoded in source).
        expect(musicVideoModelCredits(MUSIC_VIDEO_MODELS[0], [])).toBeNull();
        expect(musicVideoModelCredits(MUSIC_VIDEO_MODELS[1], [])).toBeNull();
        expect(musicVideoModelCredits(MUSIC_VIDEO_MODELS[0], mockCatalog as any)).toBe(23);
        expect(musicVideoModelCredits(MUSIC_VIDEO_MODELS[1], mockCatalog as any)).toBe(83);
        expect(musicVideoModelCredits(MUSIC_VIDEO_MODELS[2], mockCatalog as any)).toBe(28);
        expect(musicVideoModelCredits(MUSIC_VIDEO_MODELS[3], mockCatalog as any)).toBe(128);

        const baseInput = {
            versionId: ID(5),
            part: { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '720p' },
            mvMode: 'story',
            style: 'cinematic',
            prompt: 'rainy neon street',
            shots: ['shot 1', 'shot 2'],
        };
        expect(videoRequestWithModel(baseInput, null)).not.toHaveProperty('model');
        expect(videoRequestWithModel(baseInput, 'veo-3.1-lite-kie')).not.toHaveProperty('model');
        expect(videoRequestWithModel(baseInput, 'kling-2.6-pro-kie')).toHaveProperty('model', 'kling-2.6-pro-kie');
    });

    test('with musicVideoModels off (default), only Veo 3.1 Lite (23 credits) is shown and requests omit model', async () => {
        const account = `mv-model-${n}`;
        const who = { account, gateway: videoGateway(mockApi as any, account), api: mockApi as any };
        await render(<VideoForm who={who} initialSong={null} />);

        // Type a prompt so auto-quote runs.
        const promptInput = nodes(p => typeof p.onChangeText === 'function')[0];
        await act(async () => { promptInput.props.onChangeText('Neon skyline'); });
        await waitForQuote();

        expect(textOf(byTestId('video-receipt-settings')[0])).toContain('Veo 3.1 Lite');
        expect(quoteBodies().length).toBeGreaterThanOrEqual(1);
        expect(quoteBodies().at(-1)).not.toHaveProperty('model');

        // Open the list of models.
        const modelChip = nodes(p => p.accessibilityRole === 'button' && String(p.accessibilityLabel ?? '').includes(t('app.music.video.model.label')))[0];
        await act(async () => { modelChip.props.onClick({ nativeEvent: {} }); });
        await flush();

        expect(byTestId('video-model-veo-3.1-lite-kie')).toHaveLength(1);
        expect(textOf(byTestId('video-model-veo-3.1-lite-kie')[0])).toContain('23');
        expect(byTestId('video-model-kling-2.6-pro-kie')).toHaveLength(0);
    });

    test('with musicVideoModels on, user sees Lite (23) and Kling (83) and can switch between them', async () => {
        const account = `mv-model-${n}`;
        const who = { account, gateway: videoGateway(mockApi as any, account), api: mockApi as any };
        await render(<VideoForm who={who} initialSong={null} modelsEnabled />);

        const promptInput = nodes(p => typeof p.onChangeText === 'function')[0];
        await act(async () => { promptInput.props.onChangeText('Neon skyline'); });
        await waitForQuote();
        expect(quoteBodies().at(-1)).not.toHaveProperty('model');

        // Open the list of models.
        const modelChip = nodes(p => p.accessibilityRole === 'button' && String(p.accessibilityLabel ?? '').includes(t('app.music.video.model.label')))[0];
        await act(async () => { modelChip.props.onClick({ nativeEvent: {} }); });
        await flush();

        const liteOption = byTestId('video-model-veo-3.1-lite-kie')[0];
        const klingOption = byTestId('video-model-kling-2.6-pro-kie')[0];
        expect(liteOption.props.accessibilityRole).toBe('radio');
        expect(liteOption.props.accessibilityState).toEqual({ checked: true });
        expect(textOf(liteOption)).toContain('Veo 3.1 Lite');
        expect(textOf(liteOption)).toContain('23');

        expect(klingOption.props.accessibilityRole).toBe('radio');
        expect(klingOption.props.accessibilityState).toEqual({ checked: false });
        expect(textOf(klingOption)).toContain('Kling 2.6 Pro');
        expect(textOf(klingOption)).toContain('83');

        // Switch to Kling 2.6 Pro.
        await act(async () => { klingOption.props.onClick({ nativeEvent: {} }); });
        await waitForQuote();

        expect(byTestId('video-model-kling-2.6-pro-kie')).toHaveLength(0);
        await openModels();
        expect(byTestId('video-model-kling-2.6-pro-kie')[0].props.accessibilityState).toEqual({ checked: true });
        expect(byTestId('video-model-veo-3.1-lite-kie')[0].props.accessibilityState).toEqual({ checked: false });
        expect(textOf(byTestId('video-receipt-settings')[0])).toContain('Kling 2.6 Pro');
        expect(quoteBodies().at(-1)).toHaveProperty('model', 'kling-2.6-pro-kie');

        // Switch back to Veo 3.1 Lite (default).
        await act(async () => { byTestId('video-model-veo-3.1-lite-kie')[0].props.onClick({ nativeEvent: {} }); });
        await waitForQuote();
        await openModels();

        expect(byTestId('video-model-veo-3.1-lite-kie')[0].props.accessibilityState).toEqual({ checked: true });
        expect(textOf(byTestId('video-receipt-settings')[0])).toContain('Veo 3.1 Lite');
        expect(quoteBodies().at(-1)).not.toHaveProperty('model');
    });

    test('the prompt limit is the chosen model\'s, and a shot too long for that model asks no price', async () => {
        const account = `mv-model-${n}`;
        const who = { account, gateway: videoGateway(mockApi as any, account), api: mockApi as any };
        await render(<VideoForm who={who} initialSong={null} modelsEnabled />);
        const box = () => nodes(p => p.testID === 'video-look' && typeof p.onChangeText === 'function')[0];
        const type = async (words: string) => { await act(async () => { box().props.onChangeText(words); }); await waitForQuote(); };
        const pick = async (id: string) => { await openModels(); await act(async () => { byTestId(`video-model-${id}`)[0].props.onClick({ nativeEvent: {} }); }); await flush(); };
        await type('a');
        const longest = Math.max(...quoteBodies().at(-1).shots.map((shot: string) => [...shot].length));
        // The longest shot is now exactly as long as a shot may be, so only the look beside it is too much for Wan.
        const words = 'a'.repeat(SHOT_MAX - longest + 1);
        await type(words);
        expect(quoteBodies().at(-1).shots.some((shot: string) => shot.endsWith(words))).toBe(true);
        expect(textOf(root.container as any)).toContain(`${number(words.length)}/${number(3500)}`);
        const modelChip = nodes(p => p.accessibilityRole === 'button' && String(p.accessibilityLabel ?? '').includes(t('app.music.video.model.label')))[0];
        await act(async () => { modelChip.props.onClick({ nativeEvent: {} }); });
        await flush();
        await pick('kling-2.6-pro-kie');
        expect(textOf(root.container as any)).toContain(`${number(words.length)}/${number(2500)}`);
        await pick('wan-2.5-kie');
        await waitForQuote();
        expect(textOf(root.container as any)).toContain(`${number(words.length)}/${number(800)}`);
        expect(quoteBodies().filter(body => body.model === 'wan-2.5-kie')).toHaveLength(0);
        expect(box().props.value).toBe(words);
    }, 30000);

    test('words kept from a model with a larger limit lose only what the person deletes', async () => {
        const account = `mv-model-${n}`;
        const who = { account, gateway: videoGateway(mockApi as any, account), api: mockApi as any };
        await render(<VideoForm who={who} initialSong={null} modelsEnabled />);
        const box = (id = 'video-look') => nodes(p => p.testID === id && typeof p.onChangeText === 'function')[0];
        const type = async (words: string, id?: string) => { await act(async () => { box(id).props.onChangeText(words); }); await flush(); };
        const open = async (label: string) => { await act(async () => { nodes(p => p.accessibilityRole === 'button' && String(p.accessibilityLabel ?? '').startsWith(label))[0].props.onClick({ nativeEvent: {} }); }); await flush(); };
        await type('a'.repeat(3000));
        await open(t('app.music.video.model.label'));
        await act(async () => { byTestId('video-model-kling-2.6-pro-kie')[0].props.onClick({ nativeEvent: {} }); });
        await flush();
        await type('a'.repeat(2999));
        expect(box().props.value).toHaveLength(2999);
        await open(t('app.music.video.step.look'));
        await type('a'.repeat(2998));
        expect(box().props.value).toHaveLength(2998);
        // Back under the limit, the box holds to it again.
        await type('a'.repeat(2400));
        await type('a'.repeat(2600));
        expect(box().props.value).toHaveLength(2500);
    }, 30000);

    test.each(['open', 'switch', 'rotate', 'quality', 'dismiss'])('late Kling draft respects only explicit edits (%s)', async action => {
        const account = `mv-model-${n}`;
        saveVideoDraft(account, {
            song: { versionId: ID(5), songId: ID(4), jobId: ID(6), title: 'Salt' },
            part: { startMs: 0, lengthSeconds: 15, aspect: '16:9', resolution: '1080p' },
            modelId: 'kling-2.6-pro-kie', lookId: null, look: '', mvMode: 'story', character: '', lyricGuide: true,
            board: { shots: ['a', 'b'], edited: [false, false] },
        });
        const original = readVideoDraft(account);
        let finish!: () => void;
        const loading = new Promise<void>(resolve => { finish = resolve; });
        const request = mockRequest.getMockImplementation()!;
        mockRequest.mockImplementation(async (path: string, init: unknown) => {
            if (path.startsWith('/api/v1/music/videos/song?')) await loading;
            return request(path, init);
        });
        const who = { account, gateway: videoGateway(mockApi as any, account), api: mockApi as any };
        await render(<VideoForm who={who} initialSong={null} modelsEnabled />);
        expect(mockRequest.mock.calls.some(([path]) => path.startsWith('/api/v1/music/videos/song?'))).toBe(true);
        const chip = (label: string) => nodes(p => p.accessibilityRole === 'button' && String(p.accessibilityLabel).startsWith(t(label) + ': '))[0];
        const press = async (node: ReturnType<typeof chip>) => { await act(async () => { node.props.onClick({ nativeEvent: {} }); }); };
        const model = () => chip('app.music.video.model.label');
        const checkLite = () => {
            expect(textOf(model())).toContain('Lite');
            expect(textOf(model())).toContain('23');
            expect(byTestId('video-model-veo-3.1-lite-kie')[0].props.accessibilityState.checked).toBe(true);
            expect(byTestId('video-model-kling-2.6-pro-kie')[0].props.accessibilityState.checked).toBe(false);
        };
        if (action === 'rotate' || action === 'quality') {
            await press(chip(action === 'rotate' ? 'app.music.video.part.shape' : 'app.music.video.output.quality'));
            const label = action === 'rotate' ? t('app.music.video.part.portrait') : '720p';
            await press(nodes(p => p.accessibilityRole === 'radio' && p.accessibilityLabel === label)[0]);
        } else {
            await press(model());
            checkLite();
            if (action === 'switch') {
                await press(byTestId('video-model-kling-2.6-pro-kie')[0]);
                expect(textOf(model())).toContain('83');
                await openModels();
                await press(byTestId('video-model-veo-3.1-lite-kie')[0]);
            }
            if (action === 'dismiss') { await press(model()); expect(byTestId('video-model-veo-3.1-lite-kie')).toHaveLength(0); }
        }
        await act(async () => { finish(); });
        await flush();
        const restored = readVideoDraft(account);
        if (action === 'dismiss' || action === 'open') expect(restored).toBe(original);
        expect(restored?.part).toMatchObject({ aspect: action === 'rotate' ? '9:16' : '16:9', resolution: action === 'quality' ? '720p' : '1080p' });
        expect(textOf(chip('app.music.video.part.shape'))).toContain(restored!.part.aspect);
        expect(textOf(chip('app.music.video.output.quality'))).toContain(restored!.part.resolution);
        await openModels();
        if (action === 'switch') checkLite();
        else {
            expect(textOf(model())).toContain('Kling');
            expect(byTestId('video-model-kling-2.6-pro-kie')[0].props.accessibilityState.checked).toBe(true);
        }
    });

    test('a choice made during song loading survives the response and updates the per-shot price', async () => {
        const account = `mv-model-${n}`;
        const who = { account, gateway: videoGateway(mockApi as any, account), api: mockApi as any };
        let finish!: () => void;
        const loading = new Promise<void>(resolve => { finish = resolve; });
        const request = mockRequest.getMockImplementation()!;
        mockRequest.mockImplementation(async (path: string, init: unknown) => {
            if (path.startsWith('/api/v1/music/videos/song?')) await loading;
            return request(path, init);
        });
        await render(<VideoForm who={who} initialSong={null} modelsEnabled />);
        const chip = () => nodes(p => p.accessibilityRole === 'button' && String(p.accessibilityLabel).includes(t('app.music.video.model.label')))[0];
        await act(async () => { chip().props.onClick({ nativeEvent: {} }); });
        const select = async (id: string) => {
            await openModels();
            await act(async () => { byTestId(`video-model-${id}`)[0].props.onClick({ nativeEvent: {} }); });
        };
        await select('kling-2.6-pro-kie');
        await act(async () => { finish(); });
        await flush();
        expect(textOf(byTestId('video-receipt-settings')[0])).toContain('Kling 2.6 Pro');
        expect(textOf(chip())).toContain('83');
        await select('veo-3.1-lite-kie');
        expect(textOf(chip())).toContain('23');
        await openModels();
        expect(byTestId('video-model-veo-3.1-lite-kie')[0].props.accessibilityState.checked).toBe(true);
        expect(byTestId('video-model-kling-2.6-pro-kie')[0].props.accessibilityState.checked).toBe(false);
    });

    test.each(['9:16', '16:9'] as const)('only the chosen model and its catalog price are selected in %s', async aspect => {
        const account = `mv-model-${n}`;
        const who = { account, gateway: videoGateway(mockApi as any, account), api: mockApi as any };
        const catalog = MUSIC_VIDEO_MODELS.map((model, index) => ({ id: model.id, credits: 101 + index, gated: false }));
        mockCatalog = catalog;
        await render(<VideoForm who={who} initialSong={null} modelsEnabled />);
        const chip = (label: string) => nodes(p => p.accessibilityRole === 'button' && String(p.accessibilityLabel).startsWith(label + ': '))[0];
        const press = async (node: ReturnType<typeof chip>) => {
            await act(async () => { node.props.onClick({ nativeEvent: {} }); });
            await flush();
        };
        if (aspect === '16:9') {
            await press(chip(t('app.music.video.part.shape')));
            await press(nodes(p => p.accessibilityRole === 'radio' && p.accessibilityLabel === t('app.music.video.part.landscape'))[0]);
        }
        const modelChip = () => chip(t('app.music.video.model.label'));
        await press(modelChip());
        const offered = MUSIC_VIDEO_MODELS.filter(m => m.aspects.includes(aspect));
        for (const model of [...offered.slice(1), MUSIC_VIDEO_MODEL]) {
            await openModels();
            await press(byTestId(`video-model-${model.id}`)[0]);
            await openModels();
            const selected = offered.filter(m => byTestId(`video-model-${m.id}`)[0].props.accessibilityState.checked);
            expect(selected.map(m => m.id)).toEqual([model.id]);
            expect(textOf(modelChip())).toContain(model.name);
            expect(textOf(modelChip())).toContain(String(catalog.find(row => row.id === model.id)!.credits));
            expect(textOf(byTestId('video-receipt-settings')[0])).toContain(model.name);
        }
    });

    test('switching from an 8s model (Veo 3.1 Lite) to a 5s model (Kling 2.6 Pro) refits shot count and storyboard', async () => {
        // Pure shot-length contract: 30s -> 4 shots at 8s, 6 shots at 5s.
        expect(MUSIC_VIDEO_MODELS.map(m => [m.id, m.shotSeconds])).toEqual([
            ['veo-3.1-lite-kie', 8],
            ['kling-2.6-pro-kie', 5],
            ['seedance-2.0-fast', 5],
            ['magi-2', 5],
            ['hailuo-02-kie', 6],
            ['wan-2.5-kie', 5],
        ]);
        expect(shotCount(30, 8)).toBe(4);
        expect(shotCount(30, 5)).toBe(6);
        expect(modelForShape('kling-2.6-pro-kie', '9:16').shotSeconds).toBe(5);
        expect(modelForShape('unknown-model', '9:16').id).toBe(MUSIC_VIDEO_MODEL.id);

        const part30 = { startMs: 0, lengthSeconds: 30, aspect: '9:16' as const, resolution: '720p' as const, durationMs: 45000 };
        const shots8s = buildStoryboard((key, vars) => t(key as any, vars as any), { lyrics: null, part: part30, mode: 'story', shotSeconds: 8 });
        const shots5s = buildStoryboard((key, vars) => t(key as any, vars as any), { lyrics: null, part: part30, mode: 'story', shotSeconds: 5 });
        expect(shots8s).toHaveLength(4);
        expect(shots5s).toHaveLength(6);
        // 6-shot order uses frames 5 and 6 without missing translation keys.
        expect(shots5s.every(s => !s.includes('app.music.video.frame'))).toBe(true);

        // Live form: 15s default part starts at 2 shots (8s Veo 3.1 Lite), refits to 3 shots when switching to 5s Kling 2.6 Pro.
        const account = `mv-model-${n}`;
        const who = { account, gateway: videoGateway(mockApi as any, account), api: mockApi as any };
        await render(<VideoForm who={who} initialSong={null} modelsEnabled />);

        const promptInput = nodes(p => typeof p.onChangeText === 'function')[0];
        await act(async () => { promptInput.props.onChangeText('Neon skyline'); });
        await waitForQuote();
        expect(quoteBodies().at(-1).shots).toHaveLength(2);
        expect(quoteBodies().at(-1)).not.toHaveProperty('model');

        const modelChip = nodes(p => p.accessibilityRole === 'button' && String(p.accessibilityLabel ?? '').includes(t('app.music.video.model.label')))[0];
        await act(async () => { modelChip.props.onClick({ nativeEvent: {} }); });
        await flush();

        const klingOption = byTestId('video-model-kling-2.6-pro-kie')[0];
        expect(textOf(klingOption)).toContain('Kling 2.6 Pro');
        expect(textOf(klingOption)).toContain('5');
        expect(textOf(klingOption)).toContain('1080p');
        expect(textOf(klingOption)).toContain('83');

        await act(async () => { klingOption.props.onClick({ nativeEvent: {} }); });
        await waitForQuote();

        expect(quoteBodies().at(-1)).toHaveProperty('model', 'kling-2.6-pro-kie');
        expect(quoteBodies().at(-1).shots).toHaveLength(3);

        // Switching back to 8s Veo 3.1 Lite refits back to 2 shots and omits model.
        await openModels();
        await act(async () => { byTestId('video-model-veo-3.1-lite-kie')[0].props.onClick({ nativeEvent: {} }); });
        await waitForQuote();

        expect(quoteBodies().at(-1)).not.toHaveProperty('model');
        expect(quoteBodies().at(-1).shots).toHaveLength(2);
    });
});
