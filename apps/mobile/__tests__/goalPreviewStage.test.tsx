import { act } from 'react';
import { AccessibilityInfo } from 'react-native';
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

test('with reduced motion it shows only the still poster and does not rotate', async () => {
    reduceMotion = true;
    jest.useFakeTimers();
    await act(async () => root.render(<GoalPreviewStage />));
    expect(nodes('VideoView')).toHaveLength(0);
    expect(nodes('Image')).toHaveLength(1);
    expect(mockPlayer.play).not.toHaveBeenCalled();
    await act(async () => { await jest.advanceTimersByTimeAsync(GOAL_PREVIEW_CYCLE_MS * 5); });
    expect(caption('video').length).toBeGreaterThan(0);
    expect(caption('image')).toHaveLength(0);
});

test('the stage is decorative: screen readers skip it', async () => {
    await act(async () => root.render(<GoalPreviewStage />));
    const stage = root.container.queryAll(n => n.props.testID === 'goal-preview-stage')[0];
    expect(stage.props.accessibilityElementsHidden).toBe(true);
    expect(stage.props.importantForAccessibility).toBe('no-hide-descendants');
});
