import { act } from 'react';
import { AppState, AccessibilityInfo, StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { AppearanceContext } from '../src/components/ui/AppearanceContext';
import { GoalImageExample } from '../src/components/GoalImageExample';
import { FIRST_RUN_PREVIEW_ASPECT_RATIO, GoalPreviewStage } from '../src/components/GoalPreviewStage';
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
    expect(mockPlayers[1].source).toContain('viral-flash-comic');
});

test.each(FIRST_RUN_SHOWCASE_CLIPS)('pins $id without a title or extra controls', async clip => {
    jest.useFakeTimers();
    mockShowcaseCredits = { [clip.id]: 42 };
    await act(async () => root.render(<GoalPreviewStage firstRun selectedChoice={clip.goalChoice}
        lockedClipId={clip.goalChoice ? undefined : FIRST_RUN_CLOSING_SHOWCASE_CLIP.id} hideCredits={clip.goalChoice === 'audio'} />));
    act(() => jest.advanceTimersByTime(GOAL_PREVIEW_CYCLE_MS));
    expect(mockPlayers).toHaveLength(1);
    expect(mockPlayers[0].source.endsWith(clip.video)).toBe(true);
    // Chanel (a portrait video with a square poster) is shown whole; the others still fill the frame.
    const fit = clip.id === FIRST_RUN_CLOSING_SHOWCASE_CLIP.id ? 'contain' : 'cover';
    expect(nodes('VideoView')[0].props.contentFit).toBe(fit);
    expect(nodes('Image')[0].props.contentFit).toBe(fit);
    expect(byTestId('goal-preview-caption')).toHaveLength(0);
    expect(root.container.queryAll(n => !!n.props.onClick)).toHaveLength(clip.hasSound ? 2 : 1);
    expect(root.container.queryAll(n => n.children.includes('42 credits')).length > 0).toBe(clip.goalChoice !== 'audio');
});

// A clip that does not fill the frame sits on a backing that can be told apart from the page.
test.each(['light', 'dark'] as const)('the preview frame stands out from the page in %s mode', async theme => {
    const settings = { ...DEFAULT_APPEARANCE, theme };
    const palette = tokensForScheme(theme, settings);
    await act(async () => root.render(
        <AppearanceContext.Provider value={settings}>
            <GoalPreviewStage firstRun lockedClipId={FIRST_RUN_CLOSING_SHOWCASE_CLIP.id} />
        </AppearanceContext.Provider>,
    ));
    const backing = StyleSheet.flatten(byTestId('goal-preview-frame')[0].props.style).backgroundColor;
    expect(backing).toBe(palette.surface);
    expect(backing).not.toBe(palette.bg);
});

const soundButton = () => byTestId('goal-preview-sound');
const pressSound = () => act(() => { soundButton()[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }); });

test.each(FIRST_RUN_SHOWCASE_CLIPS)('$id starts muted and offers sound only when its file has audio', async clip => {
    await act(async () => root.render(<GoalPreviewStage firstRun lockedClipId={clip.id} />));
    expect(mockPlayers[0].muted).toBe(true);
    expect(soundButton()).toHaveLength(clip.hasSound ? 1 : 0);
    // Checked with ffprobe: Chanel Dance is the only first-run file with an audio track.
    expect(!!clip.hasSound).toBe(clip.id === FIRST_RUN_CLOSING_SHOWCASE_CLIP.id);
});

test('the sound button turns sound on and off on the same player and says which it will do', async () => {
    await act(async () => root.render(<GoalPreviewStage firstRun lockedClipId={FIRST_RUN_CLOSING_SHOWCASE_CLIP.id} />));
    expect(soundButton()[0].props.accessibilityLabel).toBe('Turn sound on');
    pressSound();
    expect(mockPlayers[0].muted).toBe(false);
    expect(soundButton()[0].props.accessibilityLabel).toBe('Turn sound off');
    pressSound();
    expect(mockPlayers[0].muted).toBe(true);
    expect(mockPlayers).toHaveLength(1);
});

test('a failed clip hides the sound button and leaving pauses a clip with sound on', async () => {
    const show = async (presented: boolean) => { await act(async () => root.render(<GoalPreviewStage firstRun presented={presented} lockedClipId={FIRST_RUN_CLOSING_SHOWCASE_CLIP.id} />)); };
    await show(true);
    act(() => nodes('VideoView')[0].props.onFirstFrameRender());
    pressSound();
    await show(false);
    expect(mockPlayers[0].pause).toHaveBeenCalled();
    await show(true);
    act(() => mockPlayers[0].emitStatus('error'));
    expect(soundButton()).toHaveLength(0);
});

test('sound is off again after moving to another clip or leaving the screen', async () => {
    const [other] = FIRST_RUN_MENU_SHOWCASE_CLIPS;
    const show = async (lockedClipId: string, presented = true) => { await act(async () => root.render(<GoalPreviewStage firstRun presented={presented} lockedClipId={lockedClipId} />)); };
    const expectMuted = () => {
        expect(mockPlayers[mockPlayers.length - 1].muted).toBe(true);
        expect(soundButton()[0].props.accessibilityLabel).toBe('Turn sound on');
    };
    await show(FIRST_RUN_CLOSING_SHOWCASE_CLIP.id);
    pressSound();
    await show(other.id);
    await show(FIRST_RUN_CLOSING_SHOWCASE_CLIP.id);
    expectMuted();
    pressSound();
    await show(FIRST_RUN_CLOSING_SHOWCASE_CLIP.id, false);
    await show(FIRST_RUN_CLOSING_SHOWCASE_CLIP.id);
    expectMuted();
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
    expect(mockPlayers[2].source).toContain('viral-flash-comic');
});
