import { act } from 'react';
import { createRoot } from 'test-renderer';
import { PlaybackPreview } from '../src/components/editor/EditorPlayback';
import { createFrameStore, type FrameStore } from '../src/components/editor/editorFrameStore';
import { t } from '../src/lib/i18n';
import { emptyTimeline, type Timeline } from '../src/lib/nativeEditorModel';

type Player = { uri: string; status: string; currentTime: number; playing: boolean; muted: boolean; volume: number; playbackRate: number; preservesPitch: boolean;
    play: jest.Mock; pause: jest.Mock; addListener: jest.Mock; released: boolean; emit(status: string): void };
const mockPlayers: Player[] = [];
let mockInitialStatus = 'readyToPlay';
const mockReleased = (player: Player) => {
    jest.requireActual('react').useEffect(() => () => { player.released = true; }, [player]);
    return player;
};
jest.mock('expo-video', () => ({
    useVideoPlayer: (uri: string, setup?: (player: Player) => void) => mockReleased(jest.requireActual('react').useState(() => {
        let listeners: ((event: { status: string }) => void)[] = [];
        const player: Player = { uri, status: mockInitialStatus, currentTime: 0, playing: false, released: false, muted: false, volume: 1, playbackRate: 1, preservesPitch: false,
            play: jest.fn(() => { player.playing = true; }), pause: jest.fn(() => { player.playing = false; }),
            addListener: jest.fn((name: string, listener: (event: { status: string }) => void) => {
                if (name === 'statusChange') listeners = [...listeners, listener];
                return { remove: () => { listeners = listeners.filter(item => item !== listener); } };
            }),
            emit(status) { player.status = status; listeners.forEach(listener => listener({ status })); } };
        setup?.(player);
        mockPlayers.push(player);
        return player;
    })[0]),
    VideoView: () => null,
}));
jest.mock('../src/components/editor/EditorMediaPreview', () => ({ EditorMediaPreview: () => null }));

const JOB = '11111111-1111-4111-8111-111111111111';
const SONG = 'file:///song.mp3';
function musicTimeline(change: Partial<Timeline['audio'][number]> = {}, muted = false): Timeline {
    const base = emptyTimeline();
    return { ...base, seq: 2,
        media: { v: { id: 'v', kind: 'video', frames: 150, hasAudio: true, width: 720, height: 1280 }, m: { id: 'm', kind: 'audio', frames: 3000, hasAudio: true, name: 'Song' } },
        video: [{ id: 'v1', mediaId: 'v', start: 0, in: 0, len: 150, trackId: 'video-0', volume: 1 }],
        audio: [{ id: 'a2', mediaId: 'm', start: 0, in: 0, len: 150, trackId: 'audio-0', volume: 1, ...change }],
        tracks: base.tracks.map(track => track.kind === 'audio' ? { ...track, muted } : track) };
}
const song = () => mockPlayers.find(player => player.uri === SONG);
const problem = () => root.container.queryAll(node => node.children.includes(t('editorAudioTools.prepareFailed'))).length;
let root: ReturnType<typeof createRoot>;
const show = (timeline: Timeline, store: FrameStore, playing: boolean, props: object = {}) => act(async () => root.render(
    <PlaybackPreview frameStore={store} timeline={timeline} api={{ request: jest.fn() }} playing={playing}
        localMediaUris={{ v: 'file:///clip.mp4', m: SONG }} {...props} />));
beforeEach(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; mockPlayers.length = 0; mockInitialStatus = 'readyToPlay'; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('music added under a clip is heard when the preview plays, and stops when it pauses', async () => {
    const store = createFrameStore(), timeline = musicTimeline();
    await show(timeline, store, true);
    expect(song()).toMatchObject({ playing: true, volume: 1, muted: false });
    await show(timeline, store, false);
    expect(song()!.playing).toBe(false);
});

test('a muted sound track stays silent, and unmuting it mid-play is heard at once', async () => {
    const store = createFrameStore();
    await show(musicTimeline({}, true), store, true);
    expect(song()!.volume).toBe(0);
    await show(musicTimeline(), store, true);
    expect(song()).toMatchObject({ playing: true, volume: 1 });
});

test('soloing another track silences the music', async () => {
    const timeline = musicTimeline();
    await show({ ...timeline, tracks: timeline.tracks.map(track => track.kind === 'video' ? { ...track, solo: true } : track) }, createFrameStore(), true);
    expect(song()!.volume).toBe(0);
});

test('music follows its trim, start and fade, and stops at the end of its clip', async () => {
    const store = createFrameStore(20), timeline = musicTimeline({ start: 30, in: 60, len: 60, fadeIn: 30 });
    await show(timeline, store, true);
    expect(song()).toMatchObject({ playing: false, currentTime: 2 });
    await act(async () => store.set(45));
    expect(song()).toMatchObject({ playing: true, currentTime: 2.5, volume: .5 });
    await act(async () => store.set(90));
    expect(mockPlayers).toHaveLength(1);
    expect(song()!.currentTime).toBe(2.5);
});

test('small clock differences never interrupt the music', async () => {
    const store = createFrameStore();
    await show(musicTimeline(), store, true);
    song()!.currentTime = .15;
    await act(async () => store.set(1));
    expect(song()!.currentTime).toBe(.15);
    song()!.currentTime = 3;
    await act(async () => store.set(2));
    expect(song()!.currentTime).toBeCloseTo(2 / 30);
});

test('moving the playhead while paused lines the music up without playing it', async () => {
    const store = createFrameStore();
    await show(musicTimeline(), store, false, { preloadSound: true });
    await act(async () => store.set(60));
    expect(song()).toMatchObject({ playing: false, currentTime: 2 });
    expect(song()!.play).not.toHaveBeenCalled();
});

test('a still preview that never plays loads no sound', async () => {
    await show(musicTimeline(), createFrameStore(), false);
    expect(mockPlayers).toHaveLength(0);
});

test('Library music waits until it has loaded, then joins at the playhead', async () => {
    mockInitialStatus = 'loading';
    const store = createFrameStore(), request = jest.fn().mockResolvedValue({ url: 'https://assets.example/song.mp3', mime_type: 'audio/mpeg' });
    const base = musicTimeline({ mediaId: `j-${JOB}` });
    const timeline = { ...base, media: { ...base.media, [`j-${JOB}`]: { ...base.media.m, id: `j-${JOB}` } } };
    await show(timeline, store, true, { api: { request } });
    expect(request).toHaveBeenCalledWith(`/api/v1/jobs/${JOB}/asset`, expect.anything());
    const player = mockPlayers.find(item => item.uri === 'https://assets.example/song.mp3')!;
    expect(player.play).not.toHaveBeenCalled();
    await act(async () => store.set(30));
    await act(async () => player.emit('readyToPlay'));
    expect(player).toMatchObject({ playing: true, currentTime: 1, volume: 1 });
});

test('a sound that cannot load says so, and pressing Play again asks for a new address', async () => {
    mockInitialStatus = 'loading';
    const store = createFrameStore(), request = jest.fn()
        .mockResolvedValueOnce({ url: 'https://assets.example/old.mp3', mime_type: 'audio/mpeg' })
        .mockResolvedValueOnce({ url: 'https://assets.example/new.mp3', mime_type: 'audio/mpeg' });
    const api = { request }, base = musicTimeline({ mediaId: `j-${JOB}` });
    const timeline = { ...base, media: { ...base.media, [`j-${JOB}`]: { ...base.media.m, id: `j-${JOB}` } } };
    await show(timeline, store, true, { api });
    await act(async () => mockPlayers[0].emit('error'));
    expect(problem()).toBeGreaterThan(0);
    await show(timeline, store, false, { api });
    await show(timeline, store, true, { api });
    expect(problem()).toBe(0);
    const fresh = mockPlayers.find(item => item.uri === 'https://assets.example/new.mp3')!;
    await act(async () => fresh.emit('readyToPlay'));
    expect(fresh.playing).toBe(true);
});

const PHONE_SOUND = `l-${JOB}`;
function phoneSound(details: Partial<Timeline['media'][string]> = {}, change: Partial<Timeline['audio'][number]> = {}) {
    const base = musicTimeline({ mediaId: PHONE_SOUND, ...change }), store = createFrameStore();
    const timeline = { ...base, media: { ...base.media, [PHONE_SOUND]: { ...base.media.m, id: PHONE_SOUND, ...details } } };
    const api = { request: jest.fn().mockRejectedValue(new Error('offline')) };
    return { api, store, open: (playing: boolean, file?: string) => show(timeline, store, playing,
        { api, preloadSound: true, localMediaUris: { v: 'file:///clip.mp4', ...(file ? { [PHONE_SOUND]: file } : {}) } }) };
}

test.each([
    ["one of the Editor's own sounds", { originalAudio: { version: 1, presetId: 'soft-keys' } }],
    ['a song kept only on this phone', {}],
    ['a backed-up song opened offline', { assetSource: { projectId: JOB, assetId: JOB } }],
] as const)('%s is not called a failure while its file is on the way', async (_name, details) => {
    const { open } = phoneSound(details);
    await open(false);
    expect(problem()).toBe(0);
    await open(false, SONG);
    await open(true, SONG);
    expect(problem()).toBe(0);
    expect(song()!.playing).toBe(true);
    expect(mockPlayers).toHaveLength(1);
});

test('a file that arrives after Play takes the message away and joins in', async () => {
    const { open } = phoneSound();
    await open(true);
    expect(problem()).toBeGreaterThan(0);
    await open(true, SONG);
    expect(problem()).toBe(0);
    expect(song()!.playing).toBe(true);
});

test('a file that arrives but cannot be read is still called a failure', async () => {
    mockInitialStatus = 'error';
    const { open } = phoneSound();
    await open(true);
    await open(true, SONG);
    expect(problem()).toBeGreaterThan(0);
});

test('a sound that is missing says so when it is played, and keeps saying so after a pause until it is found', async () => {
    const { open } = phoneSound();
    await open(false);
    await open(true);
    expect(problem()).toBeGreaterThan(0);
    await open(false);
    expect(problem()).toBeGreaterThan(0);
    await open(false, SONG);
    expect(problem()).toBe(0);
});

test('a sound later in the film is tried again when the playhead gets there', async () => {
    const { api, store, open } = phoneSound({ assetSource: { projectId: JOB, assetId: JOB } }, { start: 60 });
    await open(true);
    expect(api.request).toHaveBeenCalledTimes(1);
    expect(problem()).toBe(0);
    await act(async () => store.set(60));
    expect(api.request).toHaveBeenCalledTimes(2);
    expect(problem()).toBeGreaterThan(0);
});

test('music stops when the preview is hidden, and when the editor closes', async () => {
    const store = createFrameStore();
    await show(musicTimeline(), store, true);
    const first = song()!;
    expect(first.playing).toBe(true);
    await show(musicTimeline(), store, true, { surfaceActive: false });
    expect(first.released).toBe(true);
    await show(musicTimeline(), store, true);
    const second = mockPlayers.filter(player => player.uri === SONG).at(-1)!;
    expect(second).toMatchObject({ playing: true, released: false });
    await act(async () => root.unmount());
    expect(second.released).toBe(true);
    root = createRoot();
});

test('pausing while the music is still loading leaves nothing to be heard when it arrives', async () => {
    const store = createFrameStore();
    await show(musicTimeline(), store, true);
    await act(async () => song()!.emit('loading'));
    await show(musicTimeline(), store, false);
    expect(song()!.playing).toBe(false);
});
