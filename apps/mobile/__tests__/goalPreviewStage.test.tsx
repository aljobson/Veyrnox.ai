import { act } from 'react';
import { AppState, AccessibilityInfo, StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { AppearanceContext } from '../src/components/ui/AppearanceContext';
import { GoalImageExample } from '../src/components/GoalImageExample';
import { FIRST_RUN_PREVIEW_ASPECT_RATIO, GoalPreviewStage } from '../src/components/GoalPreviewStage';
import { FIRST_RUN_CLOSING_SHOWCASE_CLIP, FIRST_RUN_MENU_SHOWCASE_CLIPS, FIRST_RUN_SHOWCASE_CLIPS, GOAL_PREVIEW_CYCLE_MS } from '../src/lib/firstRunShowcaseClips';
import { internalModelId } from '../../../lib/publicModelIds.js';
import { t } from '../src/lib/i18n';
import type { CatalogModel } from '../src/lib/media';
import { DEFAULT_APPEARANCE, tokensForScheme } from '../src/theme';


function mockCreatePlayer(source: string) {
    const listeners = new Set<(event: { status: string }) => void>();
    return {
        source, status: 'loading', muted: false, loop: false,
        play: jest.fn(), pause: jest.fn(), release: jest.fn(),
        addListener: jest.fn((_event: string, listener: (event: { status: string }) => void) => {
            listeners.add(listener);
            return { remove: () => listeners.delete(listener) };
        }),
        emitStatus(status: string) {
            this.status = status;
            listeners.forEach(listener => listener({ status }));
        },
    };
}
const mockPlayers: ReturnType<typeof mockCreatePlayer>[] = [];
jest.mock('expo-video', () => ({
    useVideoPlayer: (source: string, setup?: (player: ReturnType<typeof mockCreatePlayer>) => void) => {
        const React = jest.requireActual('react');
        const [player] = React.useState(() => {
            const instance = mockCreatePlayer(source);
            setup?.(instance);
            mockPlayers.push(instance);
            return instance;
        });
        React.useEffect(() => () => player.release(), [player]);
        return player;
    },
    VideoView: 'VideoView',
}));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));

let mockCatalogModels: CatalogModel[] = [];
jest.mock('../src/lib/useExampleCatalog', () => ({ useExampleCatalog: () => mockCatalogModels }));
let root: Root;
let reduceMotion = false;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    AppState.currentState = 'active';
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    mockPlayers.length = 0;
    mockCatalogModels = [];
    reduceMotion = false;
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(async () => reduceMotion);
    root = createRoot();
});
afterEach(() => { act(() => root.unmount()); jest.useRealTimers(); });

const nodes = (type: string) => root.container.queryAll(n => n.type === type);
const byTestId = (id: string) => root.container.queryAll(n => n.props.testID === id);
const textOf = (node: { children: unknown[] }): string =>
    node.children.map(child => (typeof child === 'string' || typeof child === 'number' ? String(child) : textOf(child as { children: unknown[] }))).join('');

test('the first question cycles through the three make films, and the other three wait for their answer', async () => {
    jest.useFakeTimers();
    expect(FIRST_RUN_SHOWCASE_CLIPS.map(c => c.id)).toEqual([
        'create-a-video',
        'create-an-image',
        'create-a-song',
        'edit-a-video',
        'edit-music',
        'publish-a-video',
    ]);
    expect(FIRST_RUN_MENU_SHOWCASE_CLIPS.map(c => c.id)).toEqual([
        'create-a-video',
        'create-an-image',
        'create-a-song',
    ]);
    await act(async () => root.render(<GoalPreviewStage firstRun />));
    expect(byTestId('goal-preview-caption')).toHaveLength(0);
    expect(byTestId('goal-preview-chips')).toHaveLength(0);
    expect(nodes('VideoView')[0].props.contentFit).toBe('cover');
    expect(StyleSheet.flatten(byTestId('goal-preview-stage')[0].props.style).aspectRatio).toBe(FIRST_RUN_PREVIEW_ASPECT_RATIO);
    expect(root.container.queryAll(n => n.props.accessibilityLabel === 'Pause preview')).toHaveLength(1);
    act(() => nodes('VideoView')[0].props.onFirstFrameRender());
    toggle();
    expect(mockPlayers[0].pause).toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(GOAL_PREVIEW_CYCLE_MS));
    expect(mockPlayers).toHaveLength(1);
    toggle();
    act(() => jest.advanceTimersByTime(GOAL_PREVIEW_CYCLE_MS));
    expect(mockPlayers[1].source).toContain('create-an-image');
});

test.each(FIRST_RUN_SHOWCASE_CLIPS)('pins $id, says what it shows and adds no title or extra controls', async clip => {
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage firstRun selectedChoice={clip.goalChoice}
        lockedClipId={clip.goalChoice ? undefined : FIRST_RUN_CLOSING_SHOWCASE_CLIP.id} />));
    act(() => jest.advanceTimersByTime(GOAL_PREVIEW_CYCLE_MS));
    expect(mockPlayers).toHaveLength(1);
    expect(mockPlayers[0].source.endsWith(clip.video)).toBe(true);
    expect(mockPlayers[0].muted).toBe(true);
    expect(nodes('VideoView')[0].props.contentFit).toBe('cover');
    expect(nodes('Image')[0].props.contentFit).toBe('cover');
    expect(byTestId('goal-preview-caption')).toHaveLength(0);
    const controls = root.container.queryAll(n => !!n.props.onClick);
    expect(controls).toHaveLength(1);
    expect(controls[0].props.accessibilityHint).toBe(t(clip.hintKey));
});

// The price on a film is the price of the model that made what it shows, not of the model Create would start with. The catalog
// is the live one's public ids through the app's own mapping. Editing is free, and no model made the song.
test.each([['video', 23], ['image', 12], ['audio', null], ['edit-video', null], ['edit-music', null], [null, null]] as const)('the %s film shows %s credits', async (choice, credits) => {
    const model = (id: string, modality: string, price: number) => ({ id: internalModelId(id), name: id, modality, credits: price, durations: [5], gated: false, capabilities: { inputs: { prompt: {} } } });
    mockCatalogModels = [
        model('veo-3.1-lite-a1', 'text-to-video', 31), model('muse-video-2', 'text-to-video', 23),
        model('flux-2-pro', 'text-to-image', 8), model('nano-banana-pro-a2', 'text-to-image', 12), model('clip-edit', 'video-to-video', 2), model('ace-step-1.5', 'text-to-audio', 18),
    ];
    await act(async () => root.render(<GoalPreviewStage firstRun selectedChoice={choice} lockedClipId={choice ? undefined : FIRST_RUN_CLOSING_SHOWCASE_CLIP.id} />));
    const prices = root.container.queryAll(n => n.children.some(child => typeof child === 'string' && / credits$/.test(child))).map(textOf);
    expect(prices).toEqual(credits ? [`${credits} credits`] : []);
});

test.each([['not on sale', []], ['gated', [{ gated: true }]]] as const)('a film whose model is %s shows no price', async (_state, models) => {
    mockCatalogModels = models.map(({ gated }) => ({ id: 'muse-video-2', name: 'Muse Video 2.0', modality: 'text-to-video', credits: 23, durations: [5], gated, capabilities: { inputs: { prompt: {} } } }));
    await act(async () => root.render(<GoalPreviewStage firstRun selectedChoice="video" />));
    expect(root.container.queryAll(n => n.children.some(child => typeof child === 'string' && / credits$/.test(child)))).toHaveLength(0);
});

test.each(['light', 'dark'] as const)('the preview frame stands out from the page in %s mode', async theme => {
    const settings = { ...DEFAULT_APPEARANCE, theme };
    const palette = tokensForScheme(theme, settings);
    await act(async () => root.render(
        <AppearanceContext.Provider value={settings}><GoalPreviewStage firstRun /></AppearanceContext.Provider>,
    ));
    const backing = StyleSheet.flatten(byTestId('goal-preview-frame')[0].props.style).backgroundColor;
    expect(backing).toBe(palette.surface);
    expect(backing).not.toBe(palette.bg);
});

test('manual preview and retry stay on the same clip', async () => {
    reduceMotion = true;
    await act(async () => root.render(<GoalPreviewStage firstRun />));
    expect(mockPlayers).toHaveLength(0);
    toggle();
    act(() => mockPlayers[0].emitStatus('error'));
    expect(root.container.queryAll(n => n.props.accessibilityLabel === 'Retry preview')).toHaveLength(1);
    toggle();
    expect(mockPlayers[1].source).toBe(mockPlayers[0].source);
});

test('reduced motion never starts playback automatically', async () => {
    reduceMotion = true;
    await act(async () => root.render(<GoalPreviewStage />));
    expect(mockPlayers).toHaveLength(0);
    expect(nodes('Image')).toHaveLength(1);
    expect(nodes('VideoView')).toHaveLength(0);
});

const toggle = () => act(() => { root.container.queryAll(n => !!n.props.onClick)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
test('VoiceOver waits for manual play and dismissal releases the player', async () => {
    jest.mocked(AccessibilityInfo.isScreenReaderEnabled).mockResolvedValue(true);
    await act(async () => root.render(<GoalPreviewStage />));
    expect(mockPlayers).toHaveLength(0);
    toggle();
    expect(mockPlayers[0].play).toHaveBeenCalled();
    act(() => root.render(<></>));
    expect(mockPlayers[0].pause).toHaveBeenCalled();
    expect(mockPlayers[0].release).toHaveBeenCalledTimes(1);
});
test('stalls release each player and stop after two explicit retries', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage />));
    for (let i = 0; i < 3; i++) {
        if (i) toggle();
        const frame = nodes('VideoView')[0].props.onFirstFrameRender;
        act(() => {
            jest.advanceTimersByTime(9000);
            mockPlayers[i].emitStatus('loading');
            jest.advanceTimersByTime(1000);
        });
        act(() => frame());
        expect(mockPlayers[i].release).toHaveBeenCalledTimes(1);
        expect(nodes('Image')).toHaveLength(1);
    }
    expect(root.container.queryAll(n => !!n.props.onClick)).toHaveLength(0);
});

test('paywall shows its poster before the native modal is presented, without starting a stream', async () => {
    await act(async () => root.render(<GoalPreviewStage presented={false} />));
    expect(mockPlayers).toHaveLength(0);
    await act(async () => root.render(<GoalPreviewStage presented />));
    expect(mockPlayers).toHaveLength(1);
    expect(mockPlayers[0].source).toMatch(/examples\/ellis-dance-trio\.mp4$/);
});

test('the example under the plans waits for Play, so it never plays beside the tour', async () => {
    await act(async () => root.render(<GoalPreviewStage presented autoplay={false} />));
    expect(mockPlayers).toHaveLength(0);
    await act(async () => root.container.queryAll(n => n.props.accessibilityLabel === t('oddlings.puppet.play') && n.props.onClick)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(mockPlayers).toHaveLength(1);
});
test('a first-run film says when its first picture is on screen', async () => {
    const first = jest.fn();
    await act(async () => root.render(<GoalPreviewStage firstRun lockedClipId="edit-music" onFirstFrame={first} />));
    expect(first).not.toHaveBeenCalled();
    await act(async () => nodes('VideoView')[0].props.onFirstFrameRender());
    expect(first).toHaveBeenCalledTimes(1);
});
test('first-run GoalImageExample caption preserves themed primary text color instead of clobbering it with undefined', async () => {
    mockCatalogModels = [
        { id: 'nano-banana-pro-grsai', name: 'Nano Banana Pro', modality: 'text-to-image', credits: 12, durations: [], gated: false, capabilities: { inputs: { prompt: {} } } },
    ];
    const darkSettings = { ...DEFAULT_APPEARANCE, theme: 'dark' as const };
    const darkPalette = tokensForScheme('dark', darkSettings);
    await act(async () => root.render(
        <AppearanceContext.Provider value={darkSettings}>
            <GoalImageExample />
        </AppearanceContext.Provider>,
    ));
    const caption = byTestId('goal-image-example-caption')[0];
    expect(textOf(caption)).toContain('Nano Banana Pro');
    expect(textOf(caption)).toContain('12');
    expect(StyleSheet.flatten(caption.props.style).color).toBe(darkPalette.textPrimary);

    // Non-first-run (hard paywall) keeps explicit white text over the dark modal surface.
    await act(async () => root.render(
        <AppearanceContext.Provider value={darkSettings}>
            <GoalImageExample models={mockCatalogModels} />
        </AppearanceContext.Provider>,
    ));
    const paywallCaption = byTestId('goal-image-example-caption')[0];
    expect(StyleSheet.flatten(paywallCaption.props.style).color).toBe('white');
});

test('hiding a first-run preview pauses the same player and only resumes automatic playback', async () => {
    const present = async (visible: boolean) => { await act(async () => root.render(<GoalPreviewStage firstRun presented={visible} />)); };
    await present(true);
    act(() => nodes('VideoView')[0].props.onFirstFrameRender());
    const player = mockPlayers[0];
    await present(false);
    expect(player.pause).toHaveBeenCalled();
    await present(true);
    expect(player.play).toHaveBeenCalledTimes(2);
    toggle();
    await present(false);
    await present(true);
    expect(mockPlayers).toHaveLength(1);
    expect(player.play).toHaveBeenCalledTimes(2);
    expect(root.container.queryAll(n => n.props.accessibilityLabel === 'Resume preview')).toHaveLength(1);
});

test('stalled first frame announces once and retries the same clip before rotation', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage firstRun />));
    act(() => jest.advanceTimersByTime(9999));
    expect(mockPlayers).toHaveLength(1);
    act(() => jest.advanceTimersByTime(1));
    const alerts = () => root.container.queryAll(n => n.props.accessibilityRole === 'alert');
    expect(alerts()).toHaveLength(1);
    expect(textOf(alerts()[0])).toContain('Preview unavailable');
    act(() => jest.advanceTimersByTime(10000));
    expect(alerts()).toHaveLength(1);
    expect(root.container.queryAll(n => n.props.accessibilityLabel === 'Retry preview')).toHaveLength(1);
    toggle();
    expect(mockPlayers[1].source).toBe(mockPlayers[0].source);
    act(() => jest.advanceTimersByTime(6000));
    expect(mockPlayers).toHaveLength(2);
    act(() => nodes('VideoView')[0].props.onFirstFrameRender());
    act(() => jest.advanceTimersByTime(GOAL_PREVIEW_CYCLE_MS));
    expect(mockPlayers[2].source).toContain('create-an-image');
});
