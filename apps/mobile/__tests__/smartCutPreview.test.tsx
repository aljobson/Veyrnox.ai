import { act } from 'react';
import { AccessibilityInfo } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { SmartCutPreview } from '../src/components/smart-cut/SmartCutPreview';
import { rawText, t } from '../src/lib/i18n';
import { HELD_S, makeOldLinkPlayer as mockMakePlayer, MINUTE_MS, type Conditions } from './helpers/oldLinkPlayer';

// The cut inside the clip. Its first seconds come with the sheet, the rest still has to load.
const START_S = 5, END_S = 50;
const mockNow: Conditions = { stopsAs: 'loading', fileFails: false, isOffline: false, fileArrives: Promise.resolve() };
let mockPlayer: any, root: Root;
jest.mock('expo-video', () => ({
    VideoView: 'VideoView',
    useVideoPlayer: (url: string, setup: (p: any) => void) => jest.requireActual('react').useMemo(() => { mockPlayer = mockMakePlayer(url, mockNow); setup(mockPlayer); return mockPlayer; }, [url]),
}));

const link = () => `https://assets.example/clip/file?asked=${Date.now()}`;
const renew = jest.fn<Promise<string | null>, []>();
const open = () => act(async () => root.render(<SmartCutPreview url={link()} renew={renew} label="Take One" start={START_S} end={END_S} onClose={jest.fn()} />));
// The sheet has the phone's own controls, and it does not hear from them that someone taps Play or Pause.
const tapPlay = () => act(async () => mockPlayer.play()), tapPause = () => act(async () => mockPlayer.pause());
const moveTo = (seconds: number) => act(async () => { mockPlayer.currentTime = seconds; mockPlayer.watch(0); });
const watch = (seconds: number) => act(async () => mockPlayer.watch(seconds));
const leaveOpenFor = (ms: number) => jest.setSystemTime(Date.now() + ms);
const aMomentLater = () => act(async () => { jest.advanceTimersByTime(5000); });
const says = (text: string) => root.container.queryAll((n) => n.children.includes(text)).length > 0;
const tryAgain = () => act(async () => root.container.queryAll((n) => n.props.accessibilityLabel === rawText(t('recovery.retry')) && typeof n.props.onClick === 'function')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const isPlayingAt = (seconds: number) => { expect(mockPlayer.playing).toBe(true); expect(mockPlayer.currentTime).toBe(seconds); expect(says(t('preview.error'))).toBe(false); };

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers();
    Object.assign(mockNow, { stopsAs: 'loading', fileFails: false, isOffline: false });
    renew.mockReset().mockImplementation(async () => link()); jest.mocked(AccessibilityInfo.announceForAccessibility).mockClear();
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });

test('opens paused at the start of the cut', async () => {
    await open();
    expect(mockPlayer.playing).toBe(false); expect(mockPlayer.currentTime).toBe(START_S);
});

test('stops at the end of the cut, and Play then starts the cut again', async () => {
    await open(); await tapPlay(); await watch(END_S - START_S);
    expect(mockPlayer.playing).toBe(false); expect(mockPlayer.currentTime).toBe(END_S);
    await tapPlay(); isPlayingAt(START_S);
});

test('plays the cut from its start when it was moved to before that', async () => {
    await open(); await moveTo(1); await tapPlay(); isPlayingAt(START_S);
});

test('plays on from the same place when the connection is slow for a moment', async () => {
    await open(); await tapPlay(); await watch(20);
    mockNow.isOffline = true; await watch(1); expect(mockPlayer.status).toBe('loading');
    mockNow.isOffline = false; await watch(1);
    isPlayingAt(START_S + 21);
});

test('stays where it was moved to when that part still has to load', async () => {
    await open(); await tapPlay();
    mockNow.isOffline = true; await moveTo(30); expect(mockPlayer.status).toBe('loading');
    mockNow.isOffline = false; await watch(1);
    isPlayingAt(31);
});

describe.each(['loading', 'error'] as const)('left open until its link has run out, where the phone stops as "%s"', (how) => {
    beforeEach(async () => { mockNow.stopsAs = how; await open(); });

    test('plays on past the part that had loaded', async () => {
        leaveOpenFor(60 * MINUTE_MS); await tapPlay(); await watch(HELD_S); await watch(20);
        isPlayingAt(HELD_S + 20); expect(renew).toHaveBeenCalledTimes(1);
    });

    test('plays on after a long pause, and still stops at the end of the cut', async () => {
        await tapPlay(); await watch(20); await tapPause(); leaveOpenFor(60 * MINUTE_MS);
        await tapPlay(); await watch(5); isPlayingAt(START_S + 25);
        await watch(END_S); expect(mockPlayer.playing).toBe(false);
        await tapPlay(); isPlayingAt(START_S);
    });

    test('plays from where it was moved to, when that part had not loaded', async () => {
        leaveOpenFor(60 * MINUTE_MS); await moveTo(30); await tapPlay(); await watch(5);
        isPlayingAt(35); expect(renew).toHaveBeenCalledTimes(1);
    });

    test('still stands at the start of the cut when the phone loses its file before Play', async () => {
        leaveOpenFor(60 * MINUTE_MS); await act(async () => mockPlayer.loseFile()); expect(mockPlayer.currentTime).toBe(START_S); expect(mockPlayer.playing).toBe(false);
    });

    test('stays paused when the phone loses its file, and then plays from the same place', async () => {
        await tapPlay(); await watch(20); await tapPause(); leaveOpenFor(60 * MINUTE_MS);
        await act(async () => mockPlayer.loseFile()); expect(mockPlayer.playing).toBe(false); expect(mockPlayer.currentTime).toBe(START_S + 20);
        await tapPlay(); isPlayingAt(START_S + 20);
    });

    test.each([
        ['no new link can be had', () => { renew.mockRejectedValueOnce(new Error('upstream_error')); }], ['the new file does not load', () => { mockNow.fileFails = true; }],
    ])('says so and offers another try when %s', async (_why, breakIt) => {
        leaveOpenFor(60 * MINUTE_MS); breakIt(); await tapPlay(); await watch(HELD_S); await aMomentLater();
        expect(says(t('preview.error'))).toBe(true); expect(mockPlayer.playing).toBe(false);
        expect(AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(rawText(t('preview.error')));
        mockNow.fileFails = false; await tryAgain(); await watch(20); isPlayingAt(HELD_S + 20);
    });

    test('is left alone when it was closed before the new link arrived', async () => {
        let arrive!: (url: string) => void; renew.mockReturnValueOnce(new Promise((resolve) => { arrive = resolve; }));
        leaveOpenFor(60 * MINUTE_MS); await tapPlay(); await watch(HELD_S); expect(renew).toHaveBeenCalledTimes(1);
        const before = mockPlayer.url; await act(async () => root.render(<></>)); await act(async () => arrive(link()));
        expect(mockPlayer.url).toBe(before); expect(mockPlayer.asked).toBe(false);
    });
});

test('offers another try when the video does not load at all, and then plays the cut from its start', async () => {
    mockNow.fileFails = true; await open(); await aMomentLater(); expect(says(t('preview.error'))).toBe(true);
    let arrive!: (url: string) => void; renew.mockReturnValueOnce(new Promise((resolve) => { arrive = resolve; }));
    mockNow.fileFails = false; await tryAgain();
    // An iPhone can forget that it was told to play a file that had failed.
    mockPlayer.asked = false; await act(async () => arrive(link())); isPlayingAt(START_S);
});

test('takes its message away when the phone\'s own Play button works again', async () => {
    mockNow.stopsAs = 'error'; await open(); await tapPlay(); await watch(20);
    mockNow.isOffline = true; await watch(1); expect(says(t('preview.error'))).toBe(true);
    mockNow.isOffline = false; await tapPlay(); isPlayingAt(START_S + 20);
});
