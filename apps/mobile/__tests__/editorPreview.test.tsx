import { createFrameStore } from '../src/components/editor/editorFrameStore';
import { act } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { EditorMediaPreview } from '../src/components/editor/EditorMediaPreview';
import { editorClipGain, activeEditorMedia, editorSourceTimeSeconds, resolveEditorMediaSource, safeEditorMediaUrl } from '../src/lib/editorPreview';
import { emptyTimeline, type Clip, type Media, type Timeline } from '../src/lib/nativeEditorModel';

void [ActivityIndicator, StyleSheet, Text, View];

const mockPlayer = {
    loop: false, keepScreenOnWhilePlaying: false, timeUpdateEventInterval: 0, currentTime: 0, playbackRate: 1, volume: 1,
    play: jest.fn(), pause: jest.fn(), addListener: jest.fn(() => ({ remove: jest.fn() })),
};

jest.mock('expo-image', () => ({ Image: (props: any) => require('react').createElement(require('react-native').View, props) }));
jest.mock('expo-video', () => ({
    useVideoPlayer: (_source: string, setup: (value: typeof mockPlayer) => void) => { setup(mockPlayer); return mockPlayer; },
    VideoView: (props: any) => require('react').createElement(require('react-native').View, props),
}));

const projectId = '11111111-1111-1111-1111-111111111111';
const assetId = '22222222-2222-2222-2222-222222222222';
const jobId = '33333333-3333-3333-3333-333333333333';
const clip: Clip = { id: 'v1', mediaId: 'media', start: 30, in: 15, len: 90, trackId: 'video-0', rate: 2 };

test('finds the top visible visual clip at the playhead', () => {
    const timeline: Timeline = {
        ...emptyTimeline(),
        media: {
            hidden: { id: 'hidden', kind: 'video', frames: 90 },
            image: { id: 'image', kind: 'image', frames: 90 },
        },
        tracks: [
            { id: 'video-0', kind: 'video', name: 'Video 1', locked: false, muted: false, hidden: false },
            { id: 'video-1', kind: 'video', name: 'Video 2', locked: false, muted: false, hidden: true },
        ],
        video: [
            { id: 'v1', mediaId: 'image', start: 0, len: 60, trackId: 'video-0' },
            { id: 'v2', mediaId: 'hidden', start: 0, len: 60, trackId: 'video-1' },
        ],
    };
    expect(activeEditorMedia(timeline, 30)?.media.id).toBe('image');
    expect(activeEditorMedia(timeline, 60)).toBeNull();
});

test('resolves owned project and Library media without persisting the signed URL', async () => {
    const request = jest.fn()
        .mockResolvedValueOnce({ url: 'https://assets.example/project.mp4', content_type: 'video/mp4' })
        .mockResolvedValueOnce({ url: 'https://assets.example/library.png', mime_type: 'image/png' });
    await expect(resolveEditorMediaSource({ request }, { id: `p-${assetId}`, kind: 'video', assetSource: { projectId, assetId } })).resolves.toEqual({ uri: 'https://assets.example/project.mp4',
        kind: 'video' });
    await expect(resolveEditorMediaSource({ request }, { id: `j-${jobId}`, kind: 'image' })).resolves.toEqual({ uri: 'https://assets.example/library.png', kind: 'image' });
    expect(request.mock.calls.map(([path]) => path)).toEqual([
        `/api/v1/projects/${projectId}/assets/${assetId}/download`,
        `/api/v1/jobs/${jobId}/asset`,
    ]);
});

test('resolves Library music and one separated part of a song as sound', async () => {
    const request = jest.fn().mockResolvedValue({ url: 'https://assets.example/song.mp3', mime_type: 'audio/mpeg' });
    const sound = { uri: 'https://assets.example/song.mp3', kind: 'audio' };
    await expect(resolveEditorMediaSource({ request }, { id: `j-${jobId}`, kind: 'audio' })).resolves.toEqual(sound);
    await expect(resolveEditorMediaSource({ request }, { id: `j-${jobId}--vocals`, kind: 'audio' })).resolves.toEqual(sound);
    await expect(resolveEditorMediaSource({ request }, { id: `j-${jobId}--vocals`, kind: 'video' })).resolves.toBeNull();
    await expect(resolveEditorMediaSource({ request }, { id: `j-${jobId}`, kind: 'video' })).resolves.toBeNull();
    expect(request.mock.calls.map(([path]) => path)).toEqual([`/api/v1/jobs/${jobId}/asset`, `/api/v1/jobs/${jobId}/asset?stem=vocals`, `/api/v1/jobs/${jobId}/asset`]);
});

test('allows only the exact configured loopback HTTP origin for development preview media', () => {
    const local = 'http://localhost:8799';
    expect(safeEditorMediaUrl(`${local}/clip.mp4`, local)).toBe(`${local}/clip.mp4`);
    expect(safeEditorMediaUrl('http://127.0.0.1:8799/clip.mp4', local)).toBeNull();
    expect(safeEditorMediaUrl('http://localhost:8800/clip.mp4', local)).toBeNull();
    expect(safeEditorMediaUrl('http://localhost.evil.test:8799/clip.mp4', local)).toBeNull();
    expect(safeEditorMediaUrl('http://example.test/clip.mp4', local)).toBeNull();
    expect(safeEditorMediaUrl('http://localhost:8799/clip.mp4')).toBeNull();
    expect(safeEditorMediaUrl('https://assets.example/clip.mp4')).toBe('https://assets.example/clip.mp4');
});

test('maps the timeline playhead into source time', () => {
    expect(editorSourceTimeSeconds(clip, 45, 30)).toBe(1.5);
    expect(editorSourceTimeSeconds({ ...clip, in: 75, reverse: true }, 45, 30)).toBe(1.5);
});

describe('EditorMediaPreview', () => {
    let root: Root;
    let frameStore = createFrameStore();
    beforeEach(() => {
        (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
        jest.clearAllMocks();
        mockPlayer.currentTime = 0;
        root = createRoot();
        frameStore = createFrameStore();
    });
    afterEach(async () => { await act(async () => root.unmount()); });

    test('announces unresolved media loading as progress', async () => {
        const media: Media = { id: `j-${jobId}`, kind: 'video', name: 'Loading clip', frames: 90 };
        const request = <T,>() => new Promise<T>(() => {});
        await act(async () => root.render(<EditorMediaPreview api={{ request }} clip={{ ...clip, mediaId: media.id }} media={media}
            frameStore={frameStore} fps={30} playing={false} />));
        expect(root.container.queryAll((node) => node.props.accessibilityRole === 'progressbar'
            && node.props.accessibilityLabel === 'Loading media preview')).toHaveLength(1);
    });

    test('renders a picked device image immediately from its session URI', async () => {
        const media: Media = { id: 'l-local', kind: 'image', name: 'Device image', frames: 90 };
        frameStore.set(30);
        await act(async () => root.render(<EditorMediaPreview api={{ request: jest.fn() }} clip={{ ...clip, mediaId: media.id }} media={media} frameStore={frameStore} fps={30} playing={false}
        localUri="file:///device/photo.jpg" />));
        await act(async () => Promise.resolve());
        expect(root.container.queryAll((node) => node.props.accessibilityLabel === 'Preview Device image')).toHaveLength(1);
    });

    test('renders resolved video and follows the editor transport', async () => {
        const media: Media = { id: `j-${jobId}`, kind: 'video', name: 'Library clip', frames: 90 };
        const request = jest.fn().mockResolvedValue({ url: 'https://assets.example/clip.mp4', mime_type: 'video/mp4' });
        const api = { request };
        frameStore.set(45);
        await act(async () => root.render(<EditorMediaPreview api={api} clip={{ ...clip, mediaId: media.id }} media={media} frameStore={frameStore} fps={30} playing />));
        await act(async () => Promise.resolve());
        expect(root.container.queryAll((node) => node.props.accessibilityLabel === 'Preview Library clip')).toHaveLength(1);
        expect(mockPlayer.play).toHaveBeenCalled();
        expect(mockPlayer.currentTime).toBe(1.5);
        await act(async () => frameStore.set(46));
        expect(request).toHaveBeenCalledTimes(1);
    });
    test.each([
        [1, false, 1, 31, 31 / 30],
        [2, false, 1, 16, 32 / 30],
        [2, false, 1.02, 15, 1.02],
        [1, true, 0.9, 30, 0.9],
    ])('seek threshold at rate %s playing %s from %s to timeline frame %s', async (rate, playing, current, frame, expected) => {
        const media: Media = { id: 'l-preview', kind: 'video', name: 'Preview', frames: 300 };
        const api = { request: jest.fn() };
        const sourceClip = { ...clip, start: 0, in: 0, rate, mediaId: media.id };
        await act(async () => root.render(<EditorMediaPreview api={api} clip={sourceClip} media={media} frameStore={frameStore} fps={30} playing={playing} localUri="file:///preview.mp4" />));
        mockPlayer.currentTime = current;
        await act(async () => frameStore.set(frame));
        expect(mockPlayer.currentTime).toBeCloseTo(expected);
    });

    test('reverse playback follows each subscribed frame and keeps the player paused', async () => {
        const media: Media = { id: 'l-reverse', kind: 'video', frames: 120 };
        const reverse = { ...clip, start: 0, in: 90, rate: 2, reverse: true };
        await act(async () => root.render(<EditorMediaPreview api={{ request: jest.fn() }} clip={reverse} media={media} frameStore={frameStore} fps={30} playing localUri="file:///reverse.mp4" />));
        expect(mockPlayer.currentTime).toBe(3);
        for (const frame of [1, 2, 15]) {
            await act(async () => frameStore.set(frame));
            expect(mockPlayer.currentTime).toBeCloseTo((90 - frame * 2) / 30);
        }
        expect(mockPlayer.play).not.toHaveBeenCalled();
        expect(mockPlayer.pause).toHaveBeenCalled();
    });

});

test('pulse source time follows the shared integral at each offset', () => {
    const { SPEED_PRESETS, sourceFrame } = require('../../../app/veyrnox/_lib/editorSpeed.mjs');
    const pulse = { ...clip, speedCurve: SPEED_PRESETS.pulse.map((p: any) => ({ frame: p.position * 90, rate: p.rate })) };
    for (const offset of [0, 37, 89]) expect(editorSourceTimeSeconds(pulse, pulse.start + offset, 30)).toBe(sourceFrame(pulse, offset) / 30);
});
test.each([false, true])('ramps use timeline offset and pitch; freezes seek and pause (playing=%s)', async playing => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const root = createRoot(), store = createFrameStore();
    const media: Media = { id: 'm', kind: 'video', frames: 900 };
    const { speedAt } = require('../../../app/veyrnox/_lib/editorSpeed.mjs');
    const ramp = { ...clip, start: 100, in: 200, speedCurve: [{ frame: 0, rate: .5 }, { frame: 90, rate: 2 }] };
    store.set(137);
    try {
        for (const preservePitch of [false, true]) {
            await act(async () => root.render(<EditorMediaPreview api={{ request: jest.fn() }} clip={{ ...ramp, preservePitch }}
                media={media} frameStore={store} fps={30} playing localUri="file:///ramp.mp4" />));
            expect(mockPlayer.playbackRate).toBe(speedAt(ramp, 37));
            expect((mockPlayer as any).preservesPitch).toBe(preservePitch);
        }
        mockPlayer.play.mockClear(); mockPlayer.pause.mockClear();
        const freeze = { ...ramp, freezeFrame: 895, volume: 0, preservePitch: undefined };
        await act(async () => root.render(<EditorMediaPreview api={{ request: jest.fn() }} clip={freeze}
            media={media} frameStore={store} fps={30} playing={playing} localUri="file:///ramp.mp4" />));
        for (const frame of [100, 137, 189]) {
            await act(async () => store.set(frame));
            expect(editorSourceTimeSeconds(freeze, frame, 30)).toBe(895 / 30);
            expect(mockPlayer.currentTime).toBe(895 / 30);
            expect(mockPlayer.playbackRate).toBeGreaterThanOrEqual(.1);
        }
        expect(mockPlayer.play).not.toHaveBeenCalled(); expect(mockPlayer.pause).toHaveBeenCalled();
        expect((mockPlayer as any).preservesPitch).toBe(false);
    } finally { await act(async () => root.unmount()); }
});


test('timeline gain handles fade midpoints, overlapping ramps and volume clamp', () => {
    const c = { ...clip, volume: 1, fadeIn: 60, fadeOut: 60 };
    expect(editorClipGain(c, 60)).toBe(.5); expect(editorClipGain(c, 90)).toBe(.5);
    expect(editorClipGain(c, 75)).toBe(.75 * .75);
    expect(editorClipGain({ ...clip, volume: 1.5 }, 45)).toBe(1);
    expect(editorClipGain({ ...clip, volume: .7 }, 45)).toBe(.7);
});
test('player gain follows timeline frames with in-point and speed curve', async () => {
    const root = createRoot(), store = createFrameStore();
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; store.set(45);
    const c = { ...clip, in: 120, fadeIn: 30, fadeOut: 60, speedCurve: [{ frame: 0, rate: .5 }, { frame: 89, rate: 2 }] };
    await act(async () => root.render(<EditorMediaPreview api={{ request: jest.fn() }} clip={c}
        media={{ id: 'media', kind: 'video' }} frameStore={store} fps={30} playing localUri="file://clip" />));
    expect(mockPlayer.volume).toBe(.5);
    await act(async () => store.set(90)); expect(mockPlayer.volume).toBe(.5);
    await act(async () => root.unmount());
});
