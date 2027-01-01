import { act } from 'react';
import { createRoot } from 'test-renderer';
import { PlaybackPreview } from '../src/components/editor/EditorPlayback';
import { createFrameStore, type FrameStore } from '../src/components/editor/editorFrameStore';
import { emptyTimeline, type Timeline } from '../src/lib/nativeEditorModel';

// Every assignment crosses to the native player, so the test counts them.
type Player = { status: string; at: number; playing: boolean; writes: string[]; play(): void; pause(): void };
const mockPlayers: Player[] = [];
jest.mock('expo-video', () => ({
    useVideoPlayer: (_uri: string, setup?: (player: unknown) => void) => jest.requireActual('react').useState(() => {
        const values: Record<string, unknown> = { volume: 1, playbackRate: 1, preservesPitch: true };
        const player = { status: 'readyToPlay', at: 0, playing: false, writes: [] as string[],
            get currentTime() { return player.at; }, set currentTime(next: number) { player.writes.push('seek'); player.at = next; },
            play() { player.writes.push('play'); player.playing = true; }, pause() { player.writes.push('pause'); player.playing = false; },
            addListener: () => ({ remove() {} }), generateThumbnailsAsync: async () => [] };
        // The native player keeps speed and volume in single precision.
        for (const name of Object.keys(values)) Object.defineProperty(player, name, {
            get: () => typeof values[name] === 'number' ? Math.fround(values[name] as number) : values[name],
            set: next => { player.writes.push(name); values[name] = next; } });
        setup?.(player);
        mockPlayers.push(player);
        return player;
    })[0],
    VideoView: () => null,
}));
jest.mock('../src/components/editor/EditorAudioPreview', () => ({ EditorAudioPreview: () => null }));

const FPS = 30;
const FRAME_MS = 1000 / FPS;
const timeline: Timeline = { ...emptyTimeline(), seq: 2, media: { a: { id: 'a', kind: 'video', frames: 3000, hasAudio: true, width: 720, height: 1280 } },
    video: [{ id: 'clip-a', mediaId: 'a', start: 0, in: 0, len: 1800, trackId: 'video-0', volume: 0.3, rate: 1.1 }] };
let root: ReturnType<typeof createRoot>, now = 0;
const show = (store: FrameStore, playing: boolean, props: object = {}) => act(async () => root.render(<PlaybackPreview frameStore={store} timeline={timeline}
    api={{ request: jest.fn() }} playing={playing} localMediaUris={{ a: 'file:///a.mp4' }} {...props} />));
const writesOf = (name: string) => mockPlayers[0].writes.filter(item => item === name).length;
/** Moves the playhead one frame at a time in real time. The picture follows unless it is stuck. */
async function run(store: FrameStore, frames: number, stuck = false) {
    for (let index = 0; index < frames; index += 1) {
        now += FRAME_MS;
        if (!stuck) mockPlayers[0].at += 1.1 / FPS;
        await act(async () => store.set(store.get() + 1));
    }
}
beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    now = 1000; mockPlayers.length = 0; root = createRoot();
    jest.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

test('steady playback leaves the player alone', async () => {
    const store = createFrameStore();
    await show(store, true);
    await run(store, 1);
    mockPlayers[0].writes.length = 0;
    await run(store, 30);
    expect(mockPlayers[0].writes).toEqual([]);
});

test('a player that stopped by itself is started again', async () => {
    const store = createFrameStore();
    await show(store, true);
    await run(store, 2);
    mockPlayers[0].playing = false;
    await run(store, 1);
    expect(mockPlayers[0].playing).toBe(true);
});

test('a slow video gets time to land a seek before it is asked again', async () => {
    const store = createFrameStore();
    await show(store, true);
    await run(store, 2);
    mockPlayers[0].at = 0;
    Object.defineProperty(mockPlayers[0], 'currentTime', { get: () => 0, set: () => { mockPlayers[0].writes.push('seek'); } });
    mockPlayers[0].writes.length = 0;
    await run(store, 30, true);
    expect(writesOf('seek')).toBeGreaterThanOrEqual(1);
    expect(writesOf('seek')).toBeLessThanOrEqual(2);
});

test('moving the playhead during playback seeks at once, even just after another seek', async () => {
    const store = createFrameStore();
    await show(store, true);
    await run(store, 2);
    for (const frame of [600, 1200]) {
        now += FRAME_MS;
        await act(async () => store.set(frame));
        expect(mockPlayers[0].at).toBeCloseTo(frame * 1.1 / FPS);
    }
});

test('the preview hidden behind full screen does no work, then catches up when it returns', async () => {
    const store = createFrameStore();
    await show(store, true);
    await show(store, false, { surfaceActive: false });
    mockPlayers[0].writes.length = 0;
    await run(store, 60, true);
    expect(mockPlayers[0].writes).toEqual([]);

    await show(store, false, { surfaceActive: true });
    expect(mockPlayers[0].at).toBeCloseTo(60 * 1.1 / FPS);
});

test('the preview hidden behind full screen still loads the clip the playhead has moved on to', async () => {
    const store = createFrameStore();
    const two: Timeline = { ...timeline, media: { ...timeline.media, b: { ...timeline.media.a, id: 'b' } },
        video: [{ ...timeline.video[0], len: 900 }, { ...timeline.video[0], id: 'clip-b', mediaId: 'b', start: 900, len: 900 }] };
    const uris = { a: 'file:///a.mp4', b: 'file:///b.mp4' };
    await show(store, false, { timeline: two, localMediaUris: uris });
    await show(store, false, { timeline: two, localMediaUris: uris, surfaceActive: false });
    expect(mockPlayers).toHaveLength(1);
    await act(async () => store.set(1000));
    expect(mockPlayers).toHaveLength(2);

    await show(store, false, { timeline: two, localMediaUris: uris, surfaceActive: true });
    expect(mockPlayers).toHaveLength(2);
    expect(mockPlayers[1].at).toBeCloseTo(100 * 1.1 / FPS);
});

test('a preview behind full screen opens only its main video, and the others when it is shown again', async () => {
    const store = createFrameStore(), names = ['a', 'b', 'c'];
    const tracks = names.map((name, n) => ({ ...timeline.tracks.find(track => track.kind === 'video')!, id: `row-${name}`, name: `Row ${n}` }));
    const stack: Timeline = { ...timeline, tracks, media: Object.fromEntries(names.map(name => [name, { ...timeline.media.a, id: name }])),
        video: names.map(name => ({ ...timeline.video[0], id: `clip-${name}`, mediaId: name, trackId: `row-${name}` })) };
    const localMediaUris = Object.fromEntries(names.map(name => [name, `file:///${name}.mp4`]));
    await show(store, false, { timeline: stack, localMediaUris, surfaceActive: false });
    expect(mockPlayers).toHaveLength(1);
    await show(store, false, { timeline: stack, localMediaUris, surfaceActive: true });
    expect(mockPlayers).toHaveLength(3);
});

test('stopping always pauses the player, even one that has not reported yet that it started', async () => {
    const store = createFrameStore();
    await show(store, true);
    mockPlayers[0].playing = false;
    mockPlayers[0].writes.length = 0;
    await show(store, false);
    expect(mockPlayers[0].writes).toContain('pause');
});
