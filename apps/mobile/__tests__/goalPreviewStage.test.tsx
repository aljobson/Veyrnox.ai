import { act } from 'react';
import { AppState, AccessibilityInfo, StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { AppearanceContext } from '../src/components/ui/AppearanceContext';
import { FirstRunQuestion } from '../src/components/FirstRunQuestion';
import { GoalImageExample } from '../src/components/GoalImageExample';
import { chipScrollOffset, FIRST_RUN_PREVIEW_ASPECT_RATIO, GoalPreviewStage } from '../src/components/GoalPreviewStage';
import { FIRST_RUN_CLOSING_SHOWCASE_CLIP, FIRST_RUN_MENU_SHOWCASE_CLIPS, FIRST_RUN_SHOWCASE_CLIPS, GOAL_PREVIEW_CYCLE_MS } from '../src/lib/firstRunShowcaseClips';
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
let mockShowcaseCredits: Record<string, number> = {};
jest.mock('../src/lib/useExampleCatalog', () => ({ useExampleCatalog: () => mockCatalogModels }));
jest.mock('../src/lib/firstRunShowcaseClips', () => ({
    ...jest.requireActual('../src/lib/firstRunShowcaseClips'),
    useFirstRunShowcaseCredits: () => mockShowcaseCredits,
}));
let root: Root;
let reduceMotion = false;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    AppState.currentState = 'active';
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    mockPlayers.length = 0;
    mockCatalogModels = [];
    mockShowcaseCredits = {};
    reduceMotion = false;
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(async () => reduceMotion);
    root = createRoot();
});
afterEach(() => { act(() => root.unmount()); jest.useRealTimers(); });

const nodes = (type: string) => root.container.queryAll(n => n.type === type);
const byTestId = (id: string) => root.container.queryAll(n => n.props.testID === id);
const textOf = (node: { children: unknown[] }): string =>
    node.children.map(child => (typeof child === 'string' || typeof child === 'number' ? String(child) : textOf(child as { children: unknown[] }))).join('');

test('first run menu shows only the first three locked clips while keeping all six defined in code', async () => {
    jest.useFakeTimers();
    mockCatalogModels = [
        { id: 'veo-3.1-lite-kie', name: 'Veo 3.1 Lite', modality: 'text-to-video', credits: 23, durations: [8], gated: false, capabilities: { inputs: { prompt: {} } } },
        { id: 'flux-2-pro', name: 'Flux 2 Pro', modality: 'text-to-image', credits: 8, durations: [5], gated: false, capabilities: { inputs: { prompt: {} } } },
        { id: 'ace-step-1.5', name: 'ACE-Step 1.5', modality: 'text-to-audio', credits: 18, durations: [5], gated: false, capabilities: { inputs: { prompt: {} } } },
        { id: 'clip-edit', name: 'Clip Edit', modality: 'video-to-video', credits: 2, durations: [5], gated: false, capabilities: { inputs: { prompt: {} } } },
        { id: 'kling-3.0-i2v', name: 'Kling 3.0', modality: 'image-to-video', credits: 135, durations: [5, 10], gated: false, capabilities: { inputs: { prompt: {} } } },
        { id: 'nano-banana-pro-edit', name: 'Nano Banana Pro Edit', modality: 'image-to-image', credits: 47, durations: [], gated: false, capabilities: { inputs: { prompt: {} } } },
    ];
    mockShowcaseCredits = { 'kling:3:36:chanel_dance': 170 };
    // All six locked clips remain defined in code so the remaining three can return later.
    expect(FIRST_RUN_SHOWCASE_CLIPS.map(c => c.id)).toEqual([
        'viral-modern-montage',
        'viral-flash-comic',
        'creator-community-nightlife-dj-set',
        'creator-edit-the-sky',
        'creator-community-music-video-duo',
        'kling:3:36:chanel_dance',
    ]);
    // Only the first three appear on the first-run menu.
    expect(FIRST_RUN_MENU_SHOWCASE_CLIPS.map(c => c.id)).toEqual([
        'viral-modern-montage',
        'viral-flash-comic',
        'creator-community-nightlife-dj-set',
    ]);

    await act(async () => root.render(<GoalPreviewStage firstRun />));
    expect(byTestId('goal-preview-clip-viral-modern-montage')).toHaveLength(1);
    expect(byTestId('goal-preview-clip-viral-flash-comic')).toHaveLength(1);
    expect(byTestId('goal-preview-clip-creator-community-nightlife-dj-set')).toHaveLength(1);
    expect(byTestId('goal-preview-clip-creator-edit-the-sky')).toHaveLength(0);
    expect(byTestId('goal-preview-clip-creator-community-music-video-duo')).toHaveLength(0);
    expect(byTestId('goal-preview-clip-kling:3:36:chanel_dance')).toHaveLength(0);

    const firstPlayer = mockPlayers[0];
    expect(firstPlayer.source).toMatch(/showcase\/viral-modern-montage\.mp4$/);
    expect(firstPlayer.muted && firstPlayer.loop).toBe(true);
    expect(firstPlayer.play).toHaveBeenCalled();
    // Preview pricing matches the Create a video tool quote (Veo 3.1 Lite 8s = 46 credits), not Kling 135.
    expect(textOf(byTestId('goal-preview-caption')[0])).toContain('Modern Montage');
    expect(textOf(byTestId('goal-preview-caption')[0])).toContain('46');
    expect(textOf(byTestId('goal-preview-caption')[0])).not.toContain('135');
    // Fixed Flash Comic (1080:604) landscape frame and cover fit across all three menu clips.
    const expectFixedCoverFrame = () => {
        expect(byTestId('goal-preview-frame')[0].props.style.aspectRatio).toBeCloseTo(FIRST_RUN_PREVIEW_ASPECT_RATIO);
        expect(byTestId('goal-preview-frame')[0].props.style.aspectRatio).toBeCloseTo(1080 / 604);
        expect(nodes('VideoView')[0].props.contentFit).toBe('cover');
        if (nodes('Image').length > 0) expect(nodes('Image')[0].props.contentFit).toBe('cover');
    };
    expectFixedCoverFrame();
    // Poster stays visible until first frame renders, then disappears, and returns on error.
    expect(nodes('Image')).toHaveLength(1);
    act(() => nodes('VideoView')[0].props.onFirstFrameRender());
    expect(nodes('Image')).toHaveLength(0);

    // Auto-rotates through the three menu clips every 5s and wraps back to Modern Montage.
    // Each preview caption matches its tool's catalog price (Image: 8, Song: 18).
    act(() => { jest.advanceTimersByTime(GOAL_PREVIEW_CYCLE_MS); });
    expect(mockPlayers[1].source).toMatch(/showcase\/viral-flash-comic\.mp4$/);
    expect(textOf(byTestId('goal-preview-caption')[0])).toContain('Flash Comic');
    expect(textOf(byTestId('goal-preview-caption')[0])).toContain('8');
    expectFixedCoverFrame();
    act(() => { jest.advanceTimersByTime(GOAL_PREVIEW_CYCLE_MS); });
    expect(mockPlayers[2].source).toMatch(/showcase\/creator-community-nightlife-dj-set\.mp4$/);
    expect(textOf(byTestId('goal-preview-caption')[0])).toContain('Nightlife DJ Set');
    expect(textOf(byTestId('goal-preview-caption')[0])).toContain('18');
    expectFixedCoverFrame();
    act(() => { jest.advanceTimersByTime(GOAL_PREVIEW_CYCLE_MS); });
    expect(mockPlayers[3].source).toMatch(/showcase\/viral-modern-montage\.mp4$/);

    // Selecting Nightlife DJ Set chip directly switches to it and recovers poster on error.
    act(() => { byTestId('goal-preview-clip-creator-community-nightlife-dj-set')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
    expect(mockPlayers[4].source).toMatch(/showcase\/creator-community-nightlife-dj-set\.mp4$/);
    expectFixedCoverFrame();
    act(() => nodes('VideoView')[0].props.onFirstFrameRender());
    expect(nodes('Image')).toHaveLength(0);
    act(() => mockPlayers[4].emitStatus('error'));
    expect(nodes('Image')).toHaveLength(1);
});

test('selectedChoice locks first-run preview to the matching menu clip without auto-cycling', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage firstRun selectedChoice="image" />));
    expect(mockPlayers[0].source).toMatch(/showcase\/viral-flash-comic\.mp4$/);
    expect(textOf(byTestId('goal-preview-caption')[0])).toContain('Flash Comic');
    act(() => { jest.advanceTimersByTime(GOAL_PREVIEW_CYCLE_MS * 2); });
    expect(mockPlayers).toHaveLength(1);
});

test('Create a Song shows its locked clip and the menu row without a credit cost, and the other screens keep theirs', async () => {
    mockCatalogModels = [
        { id: 'veo-3.1-lite-kie', name: 'Veo 3.1 Lite', modality: 'text-to-video', credits: 23, durations: [8], gated: false, capabilities: { inputs: { prompt: {} } } },
        { id: 'flux-2-pro', name: 'Flux 2 Pro', modality: 'text-to-image', credits: 8, durations: [5], gated: false, capabilities: { inputs: { prompt: {} } } },
        { id: 'ace-step-1.5', name: 'ACE-Step 1.5', modality: 'text-to-audio', credits: 18, durations: [5], gated: false, capabilities: { inputs: { prompt: {} } } },
    ];
    const press = (label: string) => act(async () => {
        root.container.queryAll(n => !!n.props.onClick && textOf(n).includes(label))[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 });
    });
    const caption = () => byTestId('goal-preview-caption')[0];
    await act(async () => root.render(<FirstRunQuestion onAnswer={jest.fn()} />));
    await press('Create a Song');
    expect(nodes('VideoView')[0].props.player.source).toMatch(/showcase\/creator-community-nightlife-dj-set\.mp4$/);
    expect(textOf(caption())).toBe('Nightlife DJ Set');
    expect(caption().props.accessibilityLabel).toBe('Nightlife DJ Set');
    expect(byTestId('goal-preview-chips')).toHaveLength(1);
    // Browsing the row on this screen never brings a cost back.
    act(() => { byTestId('goal-preview-clip-viral-flash-comic')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
    expect(textOf(caption())).toBe('Flash Comic');

    await press('Back');
    await press('Create a video');
    expect(textOf(caption())).toContain('46');
});

test('remaining three locked clips render on their selected screens in the 1080:604 cover frame without auto-cycling', async () => {
    jest.useFakeTimers();
    mockCatalogModels = [
        { id: 'clip-edit', name: 'Clip Edit', modality: 'video-to-video', credits: 2, durations: [5], gated: false, capabilities: { inputs: { prompt: {} } } },
        { id: 'kling-3.0-i2v', name: 'Kling 3.0', modality: 'image-to-video', credits: 135, durations: [5, 10], gated: false, capabilities: { inputs: { prompt: {} } } },
    ];
    mockShowcaseCredits = { 'kling:3:36:chanel_dance': 170 };

    // 4. Edit a video -> Edit the Sky (matches clip-edit tool price: 2 credits)
    await act(async () => root.render(<GoalPreviewStage key="edit-video" firstRun selectedChoice="edit-video" />));
    expect(mockPlayers[0].source).toMatch(/showcase\/creator-edit-the-sky\.mp4$/);
    expect(textOf(byTestId('goal-preview-caption')[0])).toContain('Edit the Sky');
    expect(textOf(byTestId('goal-preview-caption')[0])).toContain('2');
    expect(textOf(byTestId('goal-preview-caption')[0])).not.toContain('135');
    expect(byTestId('goal-preview-frame')[0].props.style.aspectRatio).toBeCloseTo(1080 / 604);
    expect(nodes('VideoView')[0].props.contentFit).toBe('cover');
    expect(byTestId('goal-preview-clip-viral-modern-montage')).toHaveLength(0);
    act(() => nodes('VideoView')[0].props.onFirstFrameRender());
    act(() => { jest.advanceTimersByTime(GOAL_PREVIEW_CYCLE_MS * 2); });
    expect(mockPlayers).toHaveLength(1);

    // 5. Edit music -> Music Video Duo (on-device studio: no misleading 135-credit label)
    await act(async () => root.render(<GoalPreviewStage key="edit-music" firstRun selectedChoice="edit-music" />));
    expect(mockPlayers[1].source).toMatch(/showcase\/creator-community-music-video-duo\.mp4$/);
    expect(textOf(byTestId('goal-preview-caption')[0])).toBe('Music Video Duo');
    expect(byTestId('goal-preview-frame')[0].props.style.aspectRatio).toBeCloseTo(1080 / 604);
    expect(nodes('VideoView')[0].props.contentFit).toBe('cover');
    expect(byTestId('goal-preview-clip-viral-modern-montage')).toHaveLength(0);
    act(() => nodes('VideoView')[0].props.onFirstFrameRender());
    act(() => { jest.advanceTimersByTime(GOAL_PREVIEW_CYCLE_MS * 2); });
    expect(mockPlayers).toHaveLength(2);

    // 6. Last screen in flow (Publish something) -> Chanel Dance
    await act(async () => root.render(<GoalPreviewStage key="publish" firstRun lockedClipId={FIRST_RUN_CLOSING_SHOWCASE_CLIP.id} />));
    expect(mockPlayers[2].source).toBe('https://v15-kling.klingai.com/kos/s101/nlav112372/kling-op/effects_video/chanel_dance.mp4');
    expect(textOf(byTestId('goal-preview-caption')[0])).toContain('Chanel Dance');
    expect(textOf(byTestId('goal-preview-caption')[0])).toContain('170');
    expect(byTestId('goal-preview-frame')[0].props.style.aspectRatio).toBeCloseTo(1080 / 604);
    expect(nodes('VideoView')[0].props.contentFit).toBe('cover');
    expect(byTestId('goal-preview-clip-viral-modern-montage')).toHaveLength(0);
    act(() => nodes('VideoView')[0].props.onFirstFrameRender());
    act(() => { jest.advanceTimersByTime(GOAL_PREVIEW_CYCLE_MS * 2); });
    expect(mockPlayers).toHaveLength(3);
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

test('active menu tab scrolls into view when a longer localized third tab overflows the row', async () => {
    // Spanish "Sesión de DJ nocturna" sits past a 345px phone row width; chipScrollOffset centers it into view.
    expect(chipScrollOffset({ x: 0, width: 140 }, 345)).toBe(0);
    expect(chipScrollOffset({ x: 270, width: 175 }, 345)).toBe(185);

    await act(async () => root.render(<GoalPreviewStage firstRun selectedChoice="audio" />));
    const chipsScroll = byTestId('goal-preview-chips')[0];
    const thirdChip = byTestId('goal-preview-clip-creator-community-nightlife-dj-set')[0];
    expect(chipsScroll.props.horizontal).toBe(true);
    expect(typeof chipsScroll.props.onLayout).toBe('function');
    expect(typeof thirdChip.props.onLayout).toBe('function');
    act(() => {
        chipsScroll.props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 345, height: 48 } } });
        thirdChip.props.onLayout({ nativeEvent: { layout: { x: 270, y: 0, width: 175, height: 44 } } });
    });
    expect(thirdChip.props.accessibilityState).toEqual({ selected: true });
});
