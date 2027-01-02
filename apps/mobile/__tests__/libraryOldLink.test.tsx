import { act } from 'react';
import { AppState } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { ApiError } from '../src/lib/api';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { createAssetLinks } from '../src/lib/libraryMedia';
import { useLibraryAudio, type LibraryAudio } from '../src/lib/useLibraryAudio';
import { makeOldLinkPlayer as mockMakePlayer, MINUTE_MS, type Conditions } from './helpers/oldLinkPlayer';

const mockNow: Conditions = { stopsAs: 'loading', fileFails: false, isOffline: false, fileArrives: Promise.resolve() };
let mockPlayer: any, mockLeave: () => void, background: (state: string) => void, root: Root, audio: LibraryAudio, links: ReturnType<typeof createAssetLinks>;
jest.mock('expo-video', () => ({
    VideoView: 'VideoView',
    useVideoPlayer: (url: string | null, setup: (p: any) => void) => jest.requireActual('react').useMemo(() => { mockPlayer = mockMakePlayer(url, mockNow); setup(mockPlayer); return mockPlayer; }, [url]),
}));
jest.mock('expo-router', () => ({ useFocusEffect: (fn: any) => jest.requireActual('react').useEffect(() => { mockLeave = fn(); return mockLeave; }, [fn]) }));

const getAsset = jest.fn();
const asset = (id: string) => ({ url: `https://assets.example/${id}/song?asked=${Date.now()}`, mime_type: 'audio/mpeg' });
function Library() { audio = useLibraryAudio(links); return null; }
const tap = (id: string) => act(async () => { void audio.toggle(id); });
const showRow = (id: string) => act(async () => { await links.request(id); });
const watch = (seconds: number) => act(async () => mockPlayer.watch(seconds));
const leaveOpenFor = (ms: number) => jest.setSystemTime(Date.now() + ms);
const aMomentLater = () => act(async () => { jest.advanceTimersByTime(5000); });
const upstreamError = () => { throw new ApiError(502, 'upstream_error'); };
const slowLink = (answer: (id: string) => object = asset) => { let go!: () => void; const wait = new Promise<void>((resolve) => { go = resolve; }); getAsset.mockImplementationOnce(async (id: string) => { await wait; return answer(id); }); return () => act(async () => go()); };
const slowFile = () => { let go!: () => void; mockNow.fileArrives = new Promise((resolve) => { go = resolve; }); return () => act(async () => go()); };
const plays = (id: string, seconds: number) => {
    expect({ shown: audio.playing, heard: mockPlayer.playing && !mockPlayer.muted, song: new URL(mockPlayer.url).pathname, at: audio.progress.get().position })
        .toEqual({ shown: id, heard: true, song: `/${id}/song`, at: seconds });
};
const isSilent = () => { expect(audio.playing).toBeNull(); expect(mockPlayer.asked).toBe(false); };

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers();
    Object.assign(mockNow, { stopsAs: 'loading', fileFails: false, isOffline: false, fileArrives: Promise.resolve() });
    getAsset.mockReset().mockImplementation(async (id: string) => asset(id)); links = createAssetLinks({ getAsset });
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_name, fn: any) => { background = fn; return { remove: jest.fn() } as any; });
    await bindCacheUser('owner'); root = createRoot(); await act(async () => root.render(<Library />));
});
afterEach(async () => { await act(async () => root.unmount()); resetCacheUser(); jest.mocked(AppState.addEventListener).mockRestore(); jest.useRealTimers(); });

describe.each(['loading', 'error'] as const)('a Library song whose link has run out, where the phone stops as "%s"', (how) => {
    beforeEach(() => { mockNow.stopsAs = how; });

    test('plays on after a long pause', async () => {
        await tap('a'); await watch(20); await tap('a'); leaveOpenFor(60 * MINUTE_MS);
        await tap('a'); await watch(5);
        plays('a', 25); expect(getAsset).toHaveBeenCalledTimes(2);
    });

    test('plays on when that happens on the way, counting from when its row was given the link', async () => {
        await showRow('a'); leaveOpenFor(11 * MINUTE_MS); await tap('a'); await watch(20); expect(getAsset).toHaveBeenCalledTimes(1);
        leaveOpenFor(5 * MINUTE_MS); await watch(1); await watch(5);
        plays('a', 25);
    });

    test('gets a link of its own, not the one that its row was given a while ago', async () => {
        await tap('a'); await watch(20); await tap('a'); leaveOpenFor(13 * MINUTE_MS); await showRow('a'); leaveOpenFor(10 * MINUTE_MS);
        await tap('a'); await watch(5); leaveOpenFor(6 * MINUTE_MS); await watch(5);
        plays('a', 30);
    });

    test.each([['has kept', () => {}], ['has lost', () => mockPlayer.loseFile()]])('plays from where it was moved to during a pause, when the phone %s its file', async (_what, happens) => {
        await tap('a'); await watch(20); await tap('a'); leaveOpenFor(60 * MINUTE_MS);
        await act(async () => happens()); await act(async () => audio.seek(100)); await tap('a');
        plays('a', 100);
    });

    test('plays on by itself when the phone has lost its file and then forgets that it was told to play', async () => {
        await tap('a'); await watch(20); await tap('a'); leaveOpenFor(60 * MINUTE_MS); await act(async () => mockPlayer.loseFile());
        const arrive = slowLink(); await tap('a'); mockPlayer.asked = false; await arrive(); await watch(5);
        plays('a', 25);
    });

    test('starts from the beginning when it is played again after it has ended', async () => {
        await tap('a'); await act(async () => mockPlayer.finish()); expect(audio.playing).toBeNull(); leaveOpenFor(60 * MINUTE_MS);
        await tap('a'); plays('a', 0);
    });

    test.each([
        ['no new link can be had', () => { getAsset.mockImplementationOnce(async () => upstreamError()); }], ['the new file does not load', () => { mockNow.fileFails = true; }],
    ])('goes back to Play at the same place when %s, every time', async (_why, breakIt) => {
        await tap('a'); await watch(20); await tap('a'); leaveOpenFor(60 * MINUTE_MS);
        breakIt(); await tap('a'); await aMomentLater(); isSilent();
        breakIt(); await tap('a'); await aMomentLater(); isSilent(); expect(audio.progress.get()).toEqual({ position: 20, duration: 180 });
        mockNow.fileFails = false; await tap('a'); await watch(5); plays('a', 25);
    });

    test('plays on from an old link that still works when no new one can be had', async () => {
        await tap('a'); await watch(20); leaveOpenFor(13 * MINUTE_MS); const arrive = slowLink(upstreamError);
        await act(async () => mockPlayer.dropLoaded()); expect(getAsset).toHaveBeenCalledTimes(2); await watch(5); await arrive();
        plays('a', 25);
    });
});

describe.each([['link', slowLink], ['file', slowFile]])('while the new %s for a Library song is on its way', (_what, slow) => {
    let arrive: () => Promise<void>;
    beforeEach(async () => { await tap('a'); await watch(20); leaveOpenFor(60 * MINUTE_MS); arrive = slow(); await watch(1); expect(getAsset).toHaveBeenCalledTimes(2); });

    test('another song can be started, and gets a new link of its own later', async () => {
        await tap('b'); await arrive(); plays('b', 0);
        await watch(5); leaveOpenFor(60 * MINUTE_MS); await watch(1); await watch(5); plays('b', 10);
    });

    test('the song can be paused, and then plays on from the same place', async () => {
        await tap('a'); await arrive(); isSilent();
        await tap('a'); await watch(5); plays('a', 25);
    });

    test.each([
        ['the Library is left', async () => mockLeave()], ['the app goes to the background', async () => background('background')],
        ['another account signs in', () => bindCacheUser('someone-else')],
    ])('the song stays stopped when %s', async (_when, stop) => {
        await act(stop); await arrive(); isSilent();
    });

    test('the song stays stopped when the page closes', async () => {
        await act(async () => root.render(<></>)); await arrive(); expect(mockPlayer.asked).toBe(false);
    });
});

test('a late link for one Library song leaves the next one alone, also while that gets a new file itself', async () => {
    await tap('a'); leaveOpenFor(5 * MINUTE_MS); await showRow('b'); leaveOpenFor(11 * MINUTE_MS);
    const arrive = slowLink(); await watch(1); await tap('b'); await watch(20); leaveOpenFor(5 * MINUTE_MS);
    const fileArrives = slowFile(); await watch(1); expect(getAsset).toHaveBeenCalledTimes(4);
    await arrive(); await fileArrives(); await watch(5); plays('b', 25);
});

test('a song is shown as started while it loads, also right after another one failed', async () => {
    mockNow.stopsAs = 'error'; mockNow.fileFails = true; await tap('a'); await aMomentLater(); isSilent();
    mockNow.fileFails = false; await showRow('b'); mockNow.stopsAs = 'loading'; mockNow.isOffline = true; await tap('b');
    expect(mockPlayer.playing).toBe(false); expect(audio.playing).toBe('b');
});

test('a late file for one Library song does not make the link of the next one look new', async () => {
    await tap('a'); leaveOpenFor(5 * MINUTE_MS); await showRow('b'); leaveOpenFor(11 * MINUTE_MS);
    const arrive = slowFile(); await watch(1); mockNow.fileArrives = Promise.resolve();
    await tap('b'); await arrive(); await watch(5); plays('b', 5); expect(getAsset).toHaveBeenCalledTimes(3);
    leaveOpenFor(5 * MINUTE_MS); await watch(1); await watch(5); plays('b', 10);
});

describe('a Library song that the phone itself has paused', () => {
    beforeEach(async () => { await tap('a'); await watch(20); await act(async () => mockPlayer.pause()); });

    test('shows Play, and one tap plays on from the same place', async () => {
        isSilent(); await tap('a'); await watch(5); plays('a', 25);
    });

    test('shows Pause again when the phone plays it on, and one tap pauses it', async () => {
        await act(async () => mockPlayer.play()); await watch(5); plays('a', 25);
        await tap('a'); isSilent();
    });

    test('stays silent when it is moved after its link has run out, and then plays from there', async () => {
        leaveOpenFor(60 * MINUTE_MS); await act(async () => { audio.seek(100); mockPlayer.dropLoaded(); }); isSilent();
        await tap('a'); plays('a', 100);
    });
});

test('a Library song that waits for the connection still shows Pause', async () => {
    await tap('a'); await watch(10); mockNow.isOffline = true; await watch(5);
    expect(mockPlayer.playing).toBe(false); expect(audio.playing).toBe('a');
    mockNow.isOffline = false; await watch(5); plays('a', 15);
});
