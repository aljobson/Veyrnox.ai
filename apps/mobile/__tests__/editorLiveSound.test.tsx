import { act } from 'react';
import { createRoot } from 'test-renderer';
import { PlaybackPreview } from '../src/components/editor/EditorPlayback';
import { createFrameStore } from '../src/components/editor/editorFrameStore';
import { emptyTimeline, type Clip, type Timeline } from '../src/lib/nativeEditorModel';

type Player = { uri: string; volume: number };
const mockPlayers: Player[] = [];
jest.mock('expo-file-system', () => ({ File: class {}, Directory: class {}, Paths: {} }));
jest.mock('expo-video', () => ({
    useVideoPlayer: (source: string | { uri: string }) => jest.requireActual('react').useState(() => {
        const player = { uri: typeof source === 'string' ? source : source.uri, status: 'readyToPlay', currentTime: 0, playing: false, volume: 1, playbackRate: 1,
            play() {}, pause() {}, generateThumbnailsAsync: async () => [], addListener: () => ({ remove() {} }) };
        mockPlayers.push(player);
        return player;
    })[0],
    VideoView: () => null,
}));
jest.mock('../src/components/editor/EditorAudioPreview', () => ({ EditorAudioPreview: () => null }));

const video = (id: string, start: number, patch: Partial<Clip> = {}) => ({ id, mediaId: id, start, in: 0, len: 60, trackId: 'video-0', ...patch }) as Clip;
/** `a` slides into `b` over the first 20 frames after the cut at 60. */
const timeline = (first: Partial<Clip> = {}, second: Partial<Clip> = {}): Timeline => ({ ...emptyTimeline(),
    media: Object.fromEntries(['a', 'b'].map(id => [id, { id, kind: 'video', frames: 300, hasAudio: true, width: 1280, height: 720 }])),
    video: [video('a', 0, first), video('b', 60, { transition: 20, transitionType: 'slide-left', ...second } as Partial<Clip>)] }) as Timeline;
const withTrack = (value: Timeline, patch: object): Timeline =>
    ({ ...value, tracks: value.tracks.map(track => track.id === 'video-0' ? { ...track, ...patch } : track) });

let root: ReturnType<typeof createRoot>;
async function volumes(value: Timeline, frame: number) {
    await act(async () => root.render(<PlaybackPreview frameStore={createFrameStore(frame)} timeline={value}
        api={{ request: jest.fn() }} playing localMediaUris={{ a: 'file:///a.mp4', b: 'file:///b.mp4' }} />));
    const of = (id: string) => mockPlayers.filter(player => player.uri.endsWith(`${id}.mp4`)).at(-1)?.volume;
    return { a: of('a'), b: of('b') };
}
beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    mockPlayers.length = 0; root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); });

test('a clip on its own plays at its own volume', async () => {
    expect((await volumes(timeline({ volume: .7 }), 30)).a).toBeCloseTo(.7);
});

test('a muted video track is silent, as it is in the export', async () => {
    expect((await volumes(withTrack(timeline(), { muted: true }), 30)).a).toBe(0);
});

test('a video track is silent while another track is soloed', async () => {
    const value = timeline();
    const solo = { ...value, tracks: value.tracks.map(track => track.kind === 'audio' ? { ...track, solo: true } : track) } as Timeline;
    expect((await volumes(solo, 30)).a).toBe(0);
});

test('at a join the ending sound fades out as the new one fades in', async () => {
    const { a, b } = await volumes(timeline(), 65);
    expect(a).toBeCloseTo(.75);
    expect(b).toBeCloseTo(.25);
    expect((await volumes(timeline(), 85)).b).toBeCloseTo(1);
});

test('a clip with its own fade in keeps that fade at a join', async () => {
    expect((await volumes(timeline({}, { fadeIn: 10 }), 65)).b).toBeCloseTo(.5);
});
