import { act } from 'react';
import { StyleSheet } from 'react-native';
import { createRoot } from 'test-renderer';
import { PlaybackPreview } from '../src/components/editor/EditorPlayback';
import { createFrameStore, type FrameStore } from '../src/components/editor/editorFrameStore';
import { emptyTimeline, type Timeline } from '../src/lib/nativeEditorModel';

type Player = { uri: string; status: string; currentTime: number; playing: boolean; heard: boolean; volume: number; playbackRate: number;
    preservesPitch: boolean; play: jest.Mock; pause: jest.Mock; addListener: jest.Mock; generateThumbnailsAsync: jest.Mock };
const mockPlayers: Player[] = [];
const mockDraw = new Map<string, () => void>();
jest.mock('expo-video', () => ({
    useVideoPlayer: (uri: string, setup?: (player: Player) => void) => jest.requireActual('react').useState(() => {
        let volume = 1, rate = 1;
        const start = () => { player.playing = true; if (volume > 0) player.heard = true; };
        const player: Player = { uri, status: 'readyToPlay', currentTime: 0, playing: false, heard: false, preservesPitch: false,
            get volume() { return volume; }, set volume(next) { volume = next; if (player.playing && next > 0) player.heard = true; },
            // Assigning a positive rate starts AVPlayer.
            get playbackRate() { return rate; }, set playbackRate(next) { rate = next; start(); },
            play: jest.fn(start), pause: jest.fn(() => { player.playing = false; }),
            addListener: jest.fn(() => ({ remove: jest.fn() })), generateThumbnailsAsync: jest.fn().mockResolvedValue([]) };
        setup?.(player);
        mockPlayers.push(player);
        return player;
    })[0],
    VideoView: ({ player, onFirstFrameRender }: { player: Player; onFirstFrameRender?: () => void }) => {
        const { createElement } = jest.requireActual('react');
        mockDraw.set(player.uri, () => onFirstFrameRender?.());
        return createElement(jest.requireActual('react-native').View, { testID: `video:${player.uri}` });
    },
}));
jest.mock('../src/components/editor/EditorAudioPreview', () => ({ EditorAudioPreview: () => null }));

const FPS = 30;
const uris = { a: 'file:///a.mp4', b: 'file:///b.mp4', c: 'file:///c.mp4' };
function twoClips(change: Partial<Timeline['video'][number]> = {}, firstLen = 60): Timeline {
    const base = emptyTimeline();
    const media = (id: string) => ({ id, kind: 'video' as const, frames: 900, hasAudio: true, width: 720, height: 1280 });
    const clip = (id: string, start: number, len: number, from: number) => ({ id: `clip-${id}`, mediaId: id, start, in: from, len, trackId: 'video-0', volume: 1 });
    return { ...base, seq: 3, media: { a: media('a'), b: media('b'), c: media('c') },
        video: [clip('a', 0, firstLen, 0), { ...clip('b', firstLen, 60, 90), ...change }, clip('c', firstLen + 60, 60, 0)] };
}
const draw = (id: keyof typeof uris) => act(async () => mockDraw.get(uris[id])!());
const loaded = (id: keyof typeof uris) => root.container.queryAll(item => item.props.testID === `video:${uris[id]}`).length;
const onScreen = (id: keyof typeof uris) => loaded(id) > 0 && opacityOf(id) > 0;
const player = (id: keyof typeof uris) => mockPlayers.find(item => item.uri === uris[id]);
let root: ReturnType<typeof createRoot>;
const show = (timeline: Timeline, store: FrameStore, playing: boolean, props: object = {}) => act(async () => root.render(
    <PlaybackPreview frameStore={store} timeline={timeline} api={{ request: jest.fn() }} playing={playing} localMediaUris={uris} {...props} />));
function opacityOf(id: keyof typeof uris) {
    let node = root.container.queryAll(item => item.props.testID === `video:${uris[id]}`)[0] as { props: { style?: object }; parent: typeof node | null } | null;
    let opacity = 1;
    for (; node; node = node.parent) opacity *= (StyleSheet.flatten(node.props.style as object) as { opacity?: number } | undefined)?.opacity ?? 1;
    return opacity;
}
beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; mockPlayers.length = 0; mockDraw.clear(); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('the next clip is already loaded on its first frame when the first clip ends', async () => {
    const store = createFrameStore();
    await show(twoClips(), store, true);
    expect(player('b')?.currentTime).toBeCloseTo(90 / FPS);
    expect(opacityOf('a')).toBe(1);
    expect(opacityOf('b')).toBe(0);

    const prepared = player('b');
    await act(async () => store.set(60));
    expect(mockPlayers.filter(item => item.uri === uris.b)).toEqual([prepared]);
    expect(prepared).toMatchObject({ playing: true, volume: 1 });
    expect(opacityOf('b')).toBe(1);
});

test('a waiting clip never moves or makes a sound', async () => {
    const store = createFrameStore();
    await show(twoClips(), store, true);
    for (const frame of [10, 30, 59]) await act(async () => store.set(frame));
    expect(player('b')).toMatchObject({ playing: false, heard: false });
    expect(player('b')!.play).not.toHaveBeenCalled();
    expect(player('b')!.currentTime).toBeCloseTo(90 / FPS);
});

test('only the next clip is prepared, and only shortly before it starts', async () => {
    const store = createFrameStore();
    await show(twoClips({}, 300), store, true);
    expect(mockPlayers.map(item => item.uri)).toEqual([uris.a]);
    await act(async () => store.set(210));
    expect(mockPlayers.map(item => item.uri)).toEqual([uris.a, uris.b]);
});

test('a very short clip does not leave the one after it unprepared', async () => {
    const timeline = twoClips({ len: 15 });
    const [a, b, c] = timeline.video;
    const store = createFrameStore();
    await show({ ...timeline, video: [a, b, { ...c, start: 75 }] }, store, true);
    expect(mockPlayers.map(item => item.uri)).toEqual([uris.a, uris.b, uris.c]);
    for (const [frame, visible] of [[60, 'b'], [75, 'c']] as const) {
        await act(async () => store.set(frame));
        expect(opacityOf(visible)).toBe(1);
    }
    expect(mockPlayers).toHaveLength(3);
    expect(player('c')).toMatchObject({ playing: true, volume: 1 });
});

test('the wrapper around a clip is never flattened, so revealing it cannot move its native video view', async () => {
    const store = createFrameStore();
    await show(twoClips(), store, true);
    await act(async () => store.set(60));
    const video = root.container.queryAll(item => item.props.testID === `video:${uris.b}`)[0];
    const kept = [];
    for (let node = video.parent; node; node = node.parent) if (node.props.collapsable === false) kept.push(node);
    expect(kept.length).toBeGreaterThan(0);
});

test('a clip on a hidden track is not prepared', async () => {
    const timeline = twoClips({ trackId: 'video-hidden' });
    const hidden = { ...timeline.tracks.find(track => track.kind === 'video')!, id: 'video-hidden', hidden: true };
    await show({ ...timeline, tracks: [...timeline.tracks, hidden] }, createFrameStore(), true);
    expect(player('b')).toBeUndefined();
});

test('a still preview that never plays loads no extra clip', async () => {
    await show(twoClips(), createFrameStore(), false);
    expect(mockPlayers.map(item => item.uri)).toEqual([uris.a]);
});

test('the clip that ended stays on screen, still and silent, until the next one has drawn a picture', async () => {
    const store = createFrameStore();
    await show(twoClips(), store, true);
    await draw('a');
    await act(async () => store.set(60));
    expect(onScreen('a')).toBe(true);
    expect(opacityOf('a')).toBe(1);
    expect(player('a')).toMatchObject({ playing: false, volume: 0 });
    const parked = player('a')!.currentTime;
    await act(async () => store.set(66));
    expect(player('a')!.currentTime).toBe(parked);

    await draw('b');
    expect(onScreen('a')).toBe(false);
    expect(opacityOf('b')).toBe(1);
});

test('a clip that has already drawn takes over at once', async () => {
    const store = createFrameStore();
    await show(twoClips(), store, true);
    await draw('a');
    await draw('b');
    await act(async () => store.set(60));
    expect(onScreen('a')).toBe(false);
    expect(opacityOf('b')).toBe(1);
});

test('the clip that ended is held for at most two seconds', async () => {
    const store = createFrameStore();
    await show(twoClips(), store, true);
    await draw('a');
    await act(async () => store.set(60 + FPS + 15));
    expect(onScreen('a')).toBe(true);
    await act(async () => store.set(60 + 2 * FPS + 1));
    expect(onScreen('a')).toBe(false);
});

test('a gap between clips stays empty', async () => {
    const timeline = twoClips();
    const [a, b, c] = timeline.video;
    const store = createFrameStore();
    await show({ ...timeline, video: [a, { ...b, start: 70 }, { ...c, start: 130 }] }, store, true);
    await draw('a');
    for (const frame of [62, 70]) {
        await act(async () => store.set(frame));
        expect(onScreen('a')).toBe(false);
    }
});

test('a clip whose video was replaced has to draw again before it takes over', async () => {
    const store = createFrameStore();
    const timeline = twoClips();
    await show(timeline, store, true);
    await draw('a');
    await draw('b');
    await show(timeline, store, true, { localMediaUris: { ...uris, b: 'file:///replaced.mp4' } });
    await act(async () => store.set(60));
    expect(onScreen('a')).toBe(true);
    await act(async () => mockDraw.get('file:///replaced.mp4')!());
    expect(onScreen('a')).toBe(false);
});

test('the first clip is ready again before playback ends, so the jump back to the start shows no black', async () => {
    const timeline = twoClips({ len: 240 }, 150);
    const [a, b] = timeline.video;
    const project = { ...timeline, video: [a, b] };
    const store = createFrameStore();
    await show(project, store, true);
    await draw('a');
    await act(async () => store.set(250));
    await draw('b');
    expect(loaded('a')).toBe(0);

    await act(async () => store.set(310));
    const prepared = mockPlayers.filter(item => item.uri === uris.a).at(-1)!;
    expect(loaded('a')).toBe(1);
    expect(opacityOf('a')).toBe(0);
    expect(prepared).toMatchObject({ currentTime: 0, playing: false, heard: false });

    await act(async () => store.set(0));
    await show(project, store, false);
    expect(mockPlayers.filter(item => item.uri === uris.a).at(-1)).toBe(prepared);
    expect(opacityOf('a')).toBe(1);
});

test('in a short project the first clip covers the join and is then kept for the jump back, loaded only once', async () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    const timeline = twoClips();
    const project = { ...timeline, video: timeline.video.slice(0, 2) };
    const store = createFrameStore();
    await show(project, store, true);
    await draw('a');
    await act(async () => store.set(60));
    expect(loaded('a')).toBe(1);
    expect(opacityOf('a')).toBe(1);

    await draw('b');
    expect(loaded('a')).toBe(1);
    expect(opacityOf('a')).toBe(0);
    expect(player('a')).toMatchObject({ playing: false, volume: 0 });
    expect(player('a')!.currentTime).toBe(0);

    await act(async () => store.set(0));
    expect(opacityOf('a')).toBe(1);
    expect(mockPlayers.filter(item => item.uri === uris.a)).toHaveLength(1);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
});

test('no video changes place as clips are prepared, held and kept, because moving a native view can blank it', async () => {
    const timeline = twoClips();
    const project = { ...timeline, video: timeline.video.slice(0, 2) };
    const order = () => root.container.queryAll(item => String(item.props.testID).startsWith('video:')).map(item => item.props.testID);
    const store = createFrameStore();
    await show(project, store, true);
    await draw('a');
    const first = order();
    expect(first).toEqual([`video:${uris.a}`, `video:${uris.b}`]);
    await act(async () => store.set(60));
    expect(order()).toEqual(first);
    await draw('b');
    expect(order()).toEqual(first);
    await act(async () => store.set(0));
    expect(order()).toEqual(first);
});

test('in a transition the ending clip is on screen once, even before the next one has drawn', async () => {
    const store = createFrameStore(), timeline = twoClips({ transition: 30, transitionType: 'dissolve' });
    store.set(50); await show(timeline, store, true); await draw('a');
    const before = [player('a'), player('b')];
    await act(async () => store.set(70));
    expect(loaded('a')).toBe(1); expect(loaded('b')).toBe(1);
    // The same players, not new ones. The third clip may be getting ready by now.
    expect(mockPlayers.filter(item => item.uri !== uris.c)).toEqual(before);
});

test('a flash whitens the join and not the pictures on the track above it', async () => {
    const store = createFrameStore(), base = twoClips({ transition: 30, transitionType: 'flash' });
    const above = { ...base.tracks.find(track => track.kind === 'video')!, id: 'video-1', name: 'Video 2' };
    const timeline = { ...base, tracks: [...base.tracks, above], video: [...base.video.slice(0, 2), { ...base.video[2], start: 0, len: 120, trackId: 'video-1' }] } as Timeline;
    store.set(74); await show(timeline, store, true);
    const order = root.container.queryAll(item => ['editor-live-flash', `video:${uris.b}`, `video:${uris.c}`].includes(item.props.testID as string)).map(item => item.props.testID);
    expect(order).toEqual([`video:${uris.b}`, 'editor-live-flash', `video:${uris.c}`]);
});

test('the picture is laid out left to right in every language', async () => {
    const timeline = { ...twoClips(), text: [{ id: 't1', text: 'Name', start: 0, len: 60, x: .08, y: .8, size: 6, trackId: 'text-0' }] } as Timeline;
    await show(timeline, createFrameStore(), false);
    let node = root.container.queryAll(item => item.props.testID === `video:${uris.a}`)[0] as unknown as { props: { style?: object }; parent: typeof node | null } | null;
    const directions: unknown[] = [];
    for (; node; node = node.parent) directions.push((StyleSheet.flatten(node.props.style as object) as { direction?: string } | undefined)?.direction);
    // The clip keeps its own, and the layer that also holds the titles has one.
    expect(directions.filter(value => value === 'ltr')).toHaveLength(2);
});
