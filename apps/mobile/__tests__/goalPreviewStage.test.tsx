import { act } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { GOAL_PREVIEW_CYCLE_MS, GoalPreviewStage, goalPreviewMedia, nextPreviewGoal } from '../src/components/GoalPreviewStage';
import { t } from '../src/lib/i18n';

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

let root: Root;
let reduceMotion = false;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    mockPlayers.length = 0;
    reduceMotion = false;
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(async () => reduceMotion);
    root = createRoot();
});
afterEach(() => { act(() => root.unmount()); jest.useRealTimers(); });

const nodes = (type: string) => root.container.queryAll(n => n.type === type);
const pauseButton = () => root.container.queryAll(n => n.props.testID === 'goal-preview-pause')[0];
const pressEvent = { nativeEvent: {}, currentTarget: 1, target: 1, stopPropagation() {} };
const caption = (goal: 'image' | 'video' | 'audio' | 'editVideo' | 'editMusic') => root.container.queryAll(n => n.children.includes(t(`create.firstGoal.${goal}`)));

test('each goal streams the same showcase clip and poster as the web first-run question', () => {
    const fs = require('fs'), path = require('path');
    const web = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'app', 'veyrnox', '_components', 'FirstRunQuestion.js'), 'utf8');
    for (const goal of ['image', 'video', 'audio', 'edit-video', 'edit-music'] as const) {
        const media = goalPreviewMedia(goal, 'https://veyrnox.ai');
        const clip = media.video.replace('https://veyrnox.ai', ''), poster = media.poster.replace('https://veyrnox.ai', '');
        expect(web).toContain(`src: '${clip}'`);
        expect(web).toContain(`poster: '${poster}'`);
    }
    expect(Object.fromEntries((['video', 'image', 'audio', 'edit-video', 'edit-music'] as const).map(goal => [goal, goalPreviewMedia(goal, 'https://veyrnox.ai').video]))).toEqual({
        video: 'https://veyrnox.ai/showcase/viral-modern-montage.mp4',
        image: 'https://veyrnox.ai/showcase/viral-flash-comic.mp4',
        audio: 'https://veyrnox.ai/showcase/creator-community-nightlife-dj-set.mp4',
        'edit-video': 'https://veyrnox.ai/showcase/creator-edit-the-sky.mp4',
        'edit-music': 'https://veyrnox.ai/showcase/creator-community-music-video-duo.mp4',
    });
});

test('the preview rotates video, image, audio, edit-video, edit-music and back', () => {
    expect(nextPreviewGoal('video')).toBe('image');
    expect(nextPreviewGoal('image')).toBe('audio');
    expect(nextPreviewGoal('audio')).toBe('edit-video');
    expect(nextPreviewGoal('edit-video')).toBe('edit-music');
    expect(nextPreviewGoal('edit-music')).toBe('video');
});

const advance = async (milliseconds = GOAL_PREVIEW_CYCLE_MS) => {
    await act(async () => { await jest.advanceTimersByTimeAsync(milliseconds); });
};
const showClip = async (index: number) => {
    await act(async () => nodes('VideoView')[index].props.onFirstFrameRender());
};
const togglePause = async () => { await act(async () => pauseButton().props.onClick(pressEvent)); };
const expectPoster = (goal: Parameters<typeof goalPreviewMedia>[0]) => {
    expect(nodes('Image')[0].props.source).toEqual({ uri: goalPreviewMedia(goal).poster });
};

test('the next source mounts above the old clip but only its first frame commits the caption and poster', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage />));
    const oldPlayer = mockPlayers[0];
    expect(oldPlayer).toMatchObject({ source: goalPreviewMedia('video').video, muted: true, loop: true });
    expect(oldPlayer.play).toHaveBeenCalled();
    await advance();
    expect(nodes('VideoView').map(node => node.props.player.source)).toEqual([
        goalPreviewMedia('video').video, goalPreviewMedia('image').video,
    ]);
    expect(caption('video').length).toBeGreaterThan(0);
    expect(caption('image')).toHaveLength(0);
    expectPoster('video');
    await showClip(0);
    expect(caption('video').length).toBeGreaterThan(0);
    expectPoster('video');
    expect(nodes('VideoView')).toHaveLength(2);
    // No sourceLoad/status event is needed, and the first frame can arrive immediately.
    const nextPlayer = mockPlayers[1];
    await showClip(1);
    expect(caption('image').length).toBeGreaterThan(0);
    expect(caption('video')).toHaveLength(0);
    expectPoster('image');
    expect(nodes('VideoView')).toHaveLength(1);
    expect(nodes('VideoView')[0].props.player).toBe(nextPlayer);
    expect(mockPlayers).toHaveLength(2);
    expect(oldPlayer.release).toHaveBeenCalledTimes(1);
    expect(nextPlayer.release).not.toHaveBeenCalled();
    await showClip(0);
    expect(caption('image').length).toBeGreaterThan(0);
});

test('a pending clip never times out into a caption swap or a third player', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage />));
    await advance();
    await advance(GOAL_PREVIEW_CYCLE_MS * 7);
    expect(mockPlayers).toHaveLength(2);
    expect(nodes('VideoView')).toHaveLength(2);
    expect(caption('video').length).toBeGreaterThan(0);
    expectPoster('video');
    await showClip(1);
    expect(caption('image').length).toBeGreaterThan(0);
    await advance(GOAL_PREVIEW_CYCLE_MS - 1);
    expect(mockPlayers).toHaveLength(2);
    await advance(1);
    expect(mockPlayers).toHaveLength(3);
    expect(mockPlayers[2].source).toBe(goalPreviewMedia('audio').video);
    expect(caption('image').length).toBeGreaterThan(0);
});

test('a loading error commits that goal to poster-only immediately and retains the failed instance', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage />));
    await advance();
    await act(async () => mockPlayers[1].emitStatus('error'));
    expect(caption('image').length).toBeGreaterThan(0);
    expectPoster('image');
    expect(nodes('VideoView')).toHaveLength(0);
    expect(mockPlayers).toHaveLength(2);
    expect(mockPlayers[0].release).toHaveBeenCalledTimes(1);
    expect(mockPlayers[1].release).not.toHaveBeenCalled();
    await advance();
    expect(mockPlayers[2].source).toBe(goalPreviewMedia('audio').video);
    expect(caption('image').length).toBeGreaterThan(0);
});

test('an error on the shown clip exposes its matching poster without committing the loading clip', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage />));
    await advance();
    await act(async () => mockPlayers[0].emitStatus('error'));
    expect(caption('video').length).toBeGreaterThan(0);
    expectPoster('video');
    expect(nodes('VideoView').map(node => node.props.player.source)).toEqual([goalPreviewMedia('image').video]);
    await showClip(0);
    expect(caption('image').length).toBeGreaterThan(0);
});

test('pausing during loading pauses both players but still accepts the next first frame', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage />));
    await advance();
    await togglePause();
    expect(mockPlayers.every(player => player.pause.mock.calls.length === 1)).toBe(true);
    const nextPlayer = mockPlayers[1];
    nextPlayer.play.mockClear();
    await showClip(1);
    expect(caption('image').length).toBeGreaterThan(0);
    expect(nodes('VideoView')[0].props.player).toBe(nextPlayer);
    expect(nextPlayer.play).not.toHaveBeenCalled();
    await advance(GOAL_PREVIEW_CYCLE_MS * 7);
    expect(mockPlayers).toHaveLength(2);
    await togglePause();
    expect(nextPlayer.play).toHaveBeenCalledTimes(1);
});

test('pause after commit holds the caption, and Play resumes the visible player before the next timer', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage />));
    await advance();
    await showClip(1);
    const player = mockPlayers[1];
    player.pause.mockClear();
    player.play.mockClear();
    await togglePause();
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(pauseButton().props.accessibilityLabel).toBe(t('oddlings.puppet.play'));
    expect(pauseButton().props.accessibilityState?.selected).toBeUndefined();
    await advance(GOAL_PREVIEW_CYCLE_MS * 7);
    expect(caption('image').length).toBeGreaterThan(0);
    expect(mockPlayers).toHaveLength(2);
    expect(player.play).not.toHaveBeenCalled();
    await togglePause();
    expect(pauseButton().props.accessibilityLabel).toBe(t('oddlings.puppet.pause'));
    expect(pauseButton().props.accessibilityState?.selected).toBeUndefined();
    expect(player.play).toHaveBeenCalledTimes(1);
    await advance(GOAL_PREVIEW_CYCLE_MS - 1);
    expect(mockPlayers).toHaveLength(2);
    await advance(1);
    expect(mockPlayers[2].source).toBe(goalPreviewMedia('audio').video);
    expect(caption('image').length).toBeGreaterThan(0);
});

test('with reduced motion it shows only the still poster and does not rotate or offer a pause button', async () => {
    reduceMotion = true;
    jest.useFakeTimers();
    const timers = jest.spyOn(globalThis, 'setTimeout');
    await act(async () => root.render(<GoalPreviewStage />));
    expect(nodes('VideoView')).toHaveLength(0);
    expect(nodes('Image')).toHaveLength(1);
    expect(pauseButton()).toBeUndefined();
    expect(mockPlayers).toHaveLength(0);
    expect(timers).not.toHaveBeenCalledWith(expect.any(Function), GOAL_PREVIEW_CYCLE_MS);
    expectPoster('video');
    await act(async () => { await jest.advanceTimersByTimeAsync(GOAL_PREVIEW_CYCLE_MS * 5); });
    expect(caption('video').length).toBeGreaterThan(0);
    expect(caption('image')).toHaveLength(0);
    expect(pauseButton()).toBeUndefined();
});

test('screen readers skip the decorative media and caption but can reach the pause button', async () => {
    await act(async () => root.render(<GoalPreviewStage />));
    const stage = root.container.queryAll(n => n.props.testID === 'goal-preview-stage')[0];
    const media = stage.queryAll(n => n.props.testID === 'goal-preview-media')[0];
    expect(stage.props.accessibilityElementsHidden).not.toBe(true);
    expect(stage.props.importantForAccessibility).not.toBe('no-hide-descendants');
    expect(media.props.accessibilityElementsHidden).toBe(true);
    expect(media.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(media.queryAll(n => n.type === 'Image')).toHaveLength(1);
    expect(media.queryAll(n => n.type === 'VideoView')).toHaveLength(1);
    expect(media.queryAll(n => n.children.includes(t('create.firstGoal.video'))).length).toBeGreaterThan(0);
    expect(media.queryAll(n => n.props.testID === 'goal-preview-pause')).toHaveLength(0);
    const button = pauseButton();
    expect(button.props.accessible).toBe(true);
    expect(button.props.accessibilityRole).toBe('button');
    expect(button.props.accessibilityLabel).toBe(t('oddlings.puppet.pause'));
    expect(button.props.accessibilityElementsHidden).not.toBe(true);
    expect(button.props.importantForAccessibility).not.toBe('no-hide-descendants');
    expect(StyleSheet.flatten(button.props.style)).toMatchObject({ minWidth: 44, minHeight: 44 });
});
