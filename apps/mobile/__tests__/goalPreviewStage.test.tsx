import { act } from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { GOAL_PREVIEW_CYCLE_MS, GoalPreviewStage, goalPreviewMedia, nextPreviewGoal } from '../src/components/GoalPreviewStage';
import { t } from '../src/lib/i18n';

const mockPlayer = { muted: false, loop: false, play: jest.fn(), pause: jest.fn(), replaceAsync: jest.fn(async () => undefined) };
jest.mock('expo-video', () => ({
    useVideoPlayer: (_source: string, setup?: (player: typeof mockPlayer) => void) => { setup?.(mockPlayer); return mockPlayer; },
    VideoView: 'VideoView',
}));
jest.mock('expo-image', () => ({ Image: 'Image' }));

let root: Root;
let reduceMotion = false;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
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
    expect(goalPreviewMedia('video', 'https://veyrnox.ai').video).toBe('https://veyrnox.ai/showcase/viral-modern-montage.mp4');
});

test('the preview rotates video, image, audio, edit-video, edit-music and back', () => {
    expect(nextPreviewGoal('video')).toBe('image');
    expect(nextPreviewGoal('image')).toBe('audio');
    expect(nextPreviewGoal('audio')).toBe('edit-video');
    expect(nextPreviewGoal('edit-video')).toBe('edit-music');
    expect(nextPreviewGoal('edit-music')).toBe('video');
});

test('with motion allowed it plays the video clip muted and looping, then moves to the next goal', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage />));
    expect(nodes('VideoView')).toHaveLength(1);
    expect(mockPlayer.muted).toBe(true);
    expect(mockPlayer.loop).toBe(true);
    expect(mockPlayer.play).toHaveBeenCalled();
    expect(caption('video').length).toBeGreaterThan(0);
    await act(async () => { await jest.advanceTimersByTimeAsync(GOAL_PREVIEW_CYCLE_MS); });
    expect(caption('image').length).toBeGreaterThan(0);
    expect(mockPlayer.replaceAsync).toHaveBeenLastCalledWith(expect.stringMatching(/\/showcase\/viral-flash-comic\.mp4$/));
    await act(async () => { await jest.advanceTimersByTimeAsync(GOAL_PREVIEW_CYCLE_MS * 2); });
    expect(caption('editVideo').length).toBeGreaterThan(0);
    expect(mockPlayer.replaceAsync).toHaveBeenLastCalledWith(expect.stringMatching(/\/showcase\/creator-edit-the-sky\.mp4$/));
    await act(async () => { await jest.advanceTimersByTimeAsync(GOAL_PREVIEW_CYCLE_MS); });
    expect(caption('editMusic').length).toBeGreaterThan(0);
    expect(mockPlayer.replaceAsync).toHaveBeenLastCalledWith(expect.stringMatching(/\/showcase\/creator-community-music-video-duo\.mp4$/));
});

test('pausing holds the caption and video across cycles, and pressing again resumes both', async () => {
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage />));
    await act(async () => { await jest.advanceTimersByTimeAsync(GOAL_PREVIEW_CYCLE_MS); });
    expect(caption('image').length).toBeGreaterThan(0);
    mockPlayer.pause.mockClear();
    mockPlayer.play.mockClear();
    mockPlayer.replaceAsync.mockClear();

    await act(async () => pauseButton().props.onClick(pressEvent));
    expect(mockPlayer.pause).toHaveBeenCalledTimes(1);
    expect(pauseButton().props.accessibilityLabel).toBe(t('oddlings.puppet.play'));
    expect(pauseButton().props.accessibilityState.selected).toBe(true);
    for (let cycle = 0; cycle < 7; cycle++) {
        await act(async () => { await jest.advanceTimersByTimeAsync(GOAL_PREVIEW_CYCLE_MS); });
        expect(caption('image').length).toBeGreaterThan(0);
        expect(caption('audio')).toHaveLength(0);
    }
    expect(mockPlayer.replaceAsync).not.toHaveBeenCalled();
    expect(mockPlayer.play).not.toHaveBeenCalled();

    await act(async () => pauseButton().props.onClick(pressEvent));
    expect(pauseButton().props.accessibilityLabel).toBe(t('oddlings.puppet.pause'));
    expect(pauseButton().props.accessibilityState.selected).toBe(false);
    expect(mockPlayer.play).toHaveBeenCalled();
    await act(async () => { await jest.advanceTimersByTimeAsync(GOAL_PREVIEW_CYCLE_MS - 1); });
    expect(caption('image').length).toBeGreaterThan(0);
    await act(async () => { await jest.advanceTimersByTimeAsync(1); });
    expect(caption('audio').length).toBeGreaterThan(0);
    expect(mockPlayer.replaceAsync).toHaveBeenLastCalledWith(expect.stringMatching(/\/showcase\/creator-community-nightlife-dj-set\.mp4$/));
});

test('with reduced motion it shows only the still poster and does not rotate or offer a pause button', async () => {
    reduceMotion = true;
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage />));
    expect(nodes('VideoView')).toHaveLength(0);
    expect(nodes('Image')).toHaveLength(1);
    expect(pauseButton()).toBeUndefined();
    expect(mockPlayer.play).not.toHaveBeenCalled();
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
