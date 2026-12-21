import { ApiError, type ApiClient } from '../src/lib/api';
import { createMusicPlayer, type PlaybackStatus, type PlayerState } from '../src/lib/music/player';
import { createPlaylistPlayback } from '../src/lib/music/playlistPlayback';
import { playlist, deferred, songId, secondId } from './fixtures/musicPlaylists';
import { song, JOB } from './fixtures/music';
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
function setup(initial: string | null = 'active') {
    let current = initial;
    const getAppState = jest.fn(() => current);
    const request = jest.fn(async (path: string) => ({ ...song, id: path.split('/').at(-1) }));
    const getAsset = jest.fn(async () => ({ url: 'https://signed.test/private', mime_type: 'audio/wav' }));
    const callbacks: ((value: string | null) => void)[] = [];
    const subscribe = (cb: (value: string | null) => void) => { callbacks.push(cb); return jest.fn(); };
    const ports: { play: jest.Mock; pause: jest.Mock; seekTo: jest.Mock; emit(s: Partial<PlaybackStatus>): void }[] = [];
    let onState!: (state: PlayerState) => void;
    const playback = createPlaylistPlayback({ api: { request } as unknown as ApiClient, songs: playlist.songs, getAppState,
        subscribeAppState: subscribe, onState: jest.fn(), makePlayer: callback => {
            onState = callback;
            return createMusicPlayer({ getAsset, recordListen: jest.fn(async () => {}), setAudioMode: jest.fn(async () => {}),
                subscribeAppState: subscribe, onState: callback,
                factory: () => {
                    let listener!: (s: PlaybackStatus) => void;
                    const port = { isLoaded: true, play: jest.fn(), pause: jest.fn(), remove: jest.fn(), seekTo: jest.fn(async () => {}),
                        addListener: (_: string, cb: (s: PlaybackStatus) => void) => { listener = cb; return { remove: jest.fn() }; },
                        emit: (s: Partial<PlaybackStatus>) => listener({ isLoaded: true, playing: true, currentTime: 0, duration: 30, didJustFinish: false, playbackState: 'ready', ...s }) };
                    ports.push(port); return port;
                },
            });
        },
    });
    return { playback, request, getAsset, ports, getAppState, setCurrent: (s: string | null) => { current = s; },
        change: (s: string | null) => { current = s; callbacks.forEach(cb => cb(s)); }, emit: (s: PlayerState) => onState(s) };
}
test.each([false, true])('song resolution preserves crop provenance; canonical=%p', async canonical => {
    const s = setup(); s.request.mockResolvedValue({ ...song, id: songId, provenance: { crop: { start_seconds: 2, end_seconds: 7 }, ...(canonical ? { render_state: 'canonical' } : {}) } });
    await s.playback.start(0);
    expect(s.getAsset).toHaveBeenCalledWith(JOB); // Song detail job, never the playlist row audio_url.
    expect(s.ports[0].seekTo).toHaveBeenCalledWith(canonical ? 0 : 2);
    expect(s.ports[0].play).toHaveBeenCalledTimes(1); s.playback.dispose();
});
test('ends advance in order and unavailable songs have visible skipped ids', async () => {
    const s = setup(); await s.playback.start(0); s.ports[0].emit({ didJustFinish: true }); await flush();
    expect(s.request.mock.calls.map(([path]) => path.split('/').at(-1))).toEqual([songId, secondId]);
    expect(s.ports[1].play).toHaveBeenCalledTimes(1); s.playback.dispose();
    const other = setup(); other.request.mockRejectedValueOnce(new ApiError(404, 'not_found')); await other.playback.start(0);
    expect(other.playback.snapshot().skipped).toEqual([songId]); expect(other.playback.snapshot().index).toBe(1); other.playback.dispose();
});
test('Play all clears transient skips before resolving and plays the recovered song', async () => {
    const s = setup(); s.request.mockRejectedValueOnce(new Error('offline'));
    await s.playback.start(0); expect(s.playback.snapshot().skipped).toEqual([songId]);
    const wait = deferred<typeof song>(); s.request.mockReturnValueOnce(wait.promise);
    const replay = s.playback.start(0);
    expect(s.playback.snapshot().skipped).toEqual([]);
    wait.resolve({ ...song, id: songId }); await replay;
    expect(s.playback.snapshot().skipped).toEqual([]);
    expect(s.playback.snapshot().index).toBe(0);
    expect(s.ports.at(-1)!.play).toHaveBeenCalledTimes(1); s.playback.dispose();
});
test('successfully reloading a skipped track removes only its id without restarting Play all', async () => {
    const s = setup(); s.request.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
    await s.playback.start(0); expect(s.playback.snapshot().skipped).toEqual([songId, secondId]);
    await s.playback.start(1);
    expect(s.playback.snapshot().skipped).toEqual([songId]);
    expect(s.ports[0].play).toHaveBeenCalledTimes(1); s.playback.dispose();
});
test.each(['inactive', 'background', null])('no audio starts if app becomes %p during initial audio load', async state => {
    const s = setup(), wait = deferred<{ url: string; mime_type: string }>(); s.getAsset.mockReturnValueOnce(wait.promise);
    const playing = s.playback.start(0); await flush(); s.change(state); wait.resolve({ url: 'https://signed.test', mime_type: 'audio/wav' }); await playing;
    expect(s.ports.every(port => port.play.mock.calls.length === 0)).toBe(true);
    s.change('active'); await flush(); expect(s.ports.every(port => port.play.mock.calls.length === 0)).toBe(true); s.playback.dispose();
});
test('inactive during advancement load prevents the next song starting', async () => {
    const s = setup(); await s.playback.start(0); const wait = deferred<{ url: string; mime_type: string }>(); s.getAsset.mockReturnValueOnce(wait.promise);
    s.ports[0].emit({ didJustFinish: true }); await flush(); s.change('inactive'); wait.resolve({ url: 'https://signed.test', mime_type: 'audio/wav' }); await flush();
    expect(s.ports[1].play).not.toHaveBeenCalled(); s.playback.dispose();
});
test.each(['inactive', 'pause', 'dispose', 'track'])('%s invalidates delayed song resolution', async action => {
    const s = setup(), wait = deferred<typeof song>(); s.request.mockReturnValueOnce(wait.promise);
    const playing = s.playback.start(0); await flush();
    if (action === 'inactive') s.change('inactive');
    if (action === 'pause') s.playback.pause();
    if (action === 'dispose') s.playback.dispose();
    if (action === 'track') await s.playback.start(1);
    const before = s.getAsset.mock.calls.length;
    wait.resolve(song); await playing; expect(s.getAsset).toHaveBeenCalledTimes(before); s.playback.dispose();
});
test('an old ended event during a new track resolve cannot advance past the requested track', async () => {
    const s = setup(); await s.playback.start(0); const wait = deferred<typeof song>(); s.request.mockReturnValueOnce(wait.promise);
    const next = s.playback.next(); await flush(); s.ports[0].emit({ didJustFinish: true }); await flush();
    wait.resolve({ ...song, id: secondId }); await next;
    expect(s.playback.snapshot().index).toBe(1); expect(s.ports[1].play).toHaveBeenCalledTimes(1); s.playback.dispose();
});

test.each(['inactive', 'background'])('start re-reads %s without a delivered event and reports refusal', async current => {
    const s = setup(); s.setCurrent(current); await s.playback.start(0);
    expect(s.request).not.toHaveBeenCalled(); expect(s.playback.snapshot().refused).toBe(true);
    s.setCurrent('active'); await s.playback.start(0);
    expect(s.playback.snapshot().refused).toBe(false); expect(s.ports[0].play).toHaveBeenCalledTimes(1); s.playback.dispose();
});
test.each([null, 'unknown'])('explicit start tolerates initial %p but automatic advance requires active', async current => {
    const s = setup(current); await s.playback.start(0); expect(s.ports[0].play).toHaveBeenCalledTimes(1);
    s.ports[0].emit({ didJustFinish: true }); await flush(); expect(s.request).toHaveBeenCalledTimes(1); s.playback.dispose();
});
test('start re-reads active after an initial unknown state without requiring an event', async () => {
    const s = setup(null); s.setCurrent('active'); await s.playback.start(0);
    expect(s.ports[0].play).toHaveBeenCalledTimes(1); s.playback.dispose();
});
test('resume plays the paused current track without reloading or seeking', async () => {
    const s = setup(); await s.playback.start(0); s.ports[0].emit({ currentTime: 5 }); s.playback.pause();
    await s.playback.resume(); expect(s.request).toHaveBeenCalledTimes(1);
    expect(s.ports[0].play).toHaveBeenCalledTimes(2); expect(s.ports[0].seekTo).toHaveBeenCalledTimes(1);
    expect(s.playback.snapshot().player.position).toBe(5);
    s.change('inactive'); await s.playback.resume(); expect(s.playback.snapshot().refused).toBe(true);
    expect(s.ports[0].play).toHaveBeenCalledTimes(2);
    s.change('active'); await s.playback.resume(); expect(s.ports[0].play).toHaveBeenCalledTimes(3); s.playback.dispose();
});
test('resume during delayed resolution is invalidated by a later pause', async () => {
    const s = setup(), first = deferred<typeof song>(), second = deferred<typeof song>();
    s.request.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const start = s.playback.start(0); await flush(); s.playback.pause();
    const resume = s.playback.resume(); await flush(); s.playback.pause();
    first.resolve(song); second.resolve(song); await Promise.all([start, resume]);
    expect(s.getAsset).not.toHaveBeenCalled(); s.playback.dispose();
});
test.each(['resolve', 'load'])('current app state is re-read after awaited %s even without events', async step => {
    const s = setup(), wait = deferred<any>();
    if (step === 'resolve') s.request.mockReturnValueOnce(wait.promise); else s.getAsset.mockReturnValueOnce(wait.promise);
    const start = s.playback.start(0); await flush(); s.setCurrent('inactive');
    wait.resolve(step === 'resolve' ? song : { url: 'https://signed.test', mime_type: 'audio/wav' }); await start;
    expect(s.ports.every(port => port.play.mock.calls.length === 0)).toBe(true); s.playback.dispose();
});
test('inactive during resume URL renewal cancels playback', async () => {
    let now = 0;
    const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
    const s = setup();
    try {
        await s.playback.start(0); s.playback.pause(); now = 13 * 60_000;
        const wait = deferred<{ url: string; mime_type: string }>(); s.getAsset.mockReturnValueOnce(wait.promise);
        const resume = s.playback.resume(); await flush(); s.change('inactive');
        wait.resolve({ url: 'https://signed.test/renewed', mime_type: 'audio/wav' }); await resume;
        expect(s.ports[1].play).not.toHaveBeenCalled();
    } finally { s.playback.dispose(); clock.mockRestore(); }
});

test('repeat replays the current song until disabled and never overrides a manual next', async () => {
    const s = setup();
    await s.playback.start(0);
    s.playback.toggleRepeat();
    s.ports[0].emit({ didJustFinish: true });
    await flush();
    expect(s.playback.snapshot().index).toBe(0);
    expect(s.ports[0].play).toHaveBeenCalledTimes(2);
    expect(s.request).toHaveBeenCalledTimes(1);
    await s.playback.next();
    expect(s.playback.snapshot().index).toBe(1);
    s.playback.toggleRepeat();
    s.ports[1].emit({ didJustFinish: true });
    await flush();
    expect(s.ports[1].play).toHaveBeenCalledTimes(1);
    s.playback.dispose();
});

test('playlist seeks respect crop bounds and keep paused transport paused', async () => {
    const s = setup();
    s.request.mockResolvedValue({ ...song, id: songId, provenance: { crop: { start_seconds: 2, end_seconds: 7 } } });
    await s.playback.start(0);
    s.playback.pause();
    await s.playback.seek(12);
    expect(s.ports[0].seekTo).toHaveBeenLastCalledWith(7);
    await s.playback.seek(-3);
    expect(s.ports[0].seekTo).toHaveBeenLastCalledWith(2);
    expect(s.playback.snapshot()).toMatchObject({ start: 2, end: 7, player: { state: 'paused' } });
    s.playback.dispose();
});

test('repeat survives a native paused status before finish but respects an explicit pause', async () => {
    const s = setup();
    await s.playback.start(0);
    s.playback.toggleRepeat();
    const finish = () => {
        s.ports[0].emit({ currentTime: 30, playing: false });
        s.ports[0].emit({ currentTime: 30, playing: false, didJustFinish: true });
    };
    finish();
    await flush();
    expect(s.ports[0].play).toHaveBeenCalledTimes(2);
    expect(s.ports[0].seekTo).toHaveBeenLastCalledWith(0);
    s.playback.pause();
    finish();
    await flush();
    expect(s.ports[0].play).toHaveBeenCalledTimes(2);
    s.playback.dispose();
});

test('a 7–33s crop loops across duplicate native end statuses during the seek back', async () => {
    const s = setup();
    s.request.mockResolvedValue({ ...song, id: songId, provenance: { crop: { start_seconds: 7, end_seconds: 33 } } });
    await s.playback.start(0);
    s.playback.toggleRepeat();
    const port = s.ports[0];
    await s.playback.seek(-3);
    expect(port.seekTo).toHaveBeenLastCalledWith(7);
    await s.playback.seek(43);
    expect(port.seekTo).toHaveBeenLastCalledWith(33);
    for (const count of [2, 3]) {
        const seek = deferred<void>();
        port.seekTo.mockImplementationOnce(() => seek.promise);
        port.emit({ currentTime: 33.03, duration: 44 });
        await flush();
        expect(port.seekTo).toHaveBeenLastCalledWith(7);
        port.emit({ currentTime: 33.03, duration: 44, playing: false });
        port.emit({ currentTime: 7, duration: 44, playing: false });
        seek.resolve();
        await flush();
        expect(port.play).toHaveBeenCalledTimes(count);
        expect(s.playback.snapshot()).toMatchObject({ index: 0, repeat: true, player: { state: 'playing', position: 7 } });
    }
    expect(s.getAsset).toHaveBeenCalledTimes(1);
    s.playback.dispose();
});
