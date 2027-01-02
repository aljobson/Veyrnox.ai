import { act, type ReactElement } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import JobScreen from '../src/app/(app)/job/[id]';
import { Preview } from '../src/components/canvas/Preview';
import { InlineMedia } from '../src/components/InlineMedia';
import { MakeResult } from '../src/components/chat/MakeResult';
import { CreateResult } from '../src/components/create/CreateResult';
import { VideoClip } from '../src/components/music/video/VideoClip';
import { ChosenMediaPreview } from '../src/components/publish/ChosenMediaPreview';
import { ApiError } from '../src/lib/api';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { claimAudioFocus, resetAudioFocusForTests } from '../src/lib/audioFocus';
import { t } from '../src/lib/i18n';
import { brandStore } from '../src/lib/publishBrand';

jest.setTimeout(30000);
const MINUTE_MS = 60_000, LENGTH_S = 180, HELD_S = 11, LATER_S = 150;
const mockClient = {}, mockApi = { getJob: jest.fn(), getAsset: jest.fn() }, mockBlurs = new Set<() => void>();
let mockPlayer: any, stopsAs: 'loading' | 'error', fileFails: boolean, isOffline: boolean, fileArrives: Promise<void>;
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockClient }) }));
jest.mock('expo-router', () => ({
    Stack: { Screen: () => null }, Link: () => null, useLocalSearchParams: () => ({ id: 'job-1' }), useRouter: () => ({ replace: jest.fn(), push: jest.fn() }),
    useFocusEffect: (fn: any) => jest.requireActual('react').useEffect(() => { const blur = fn(); if (blur) mockBlurs.add(blur); return () => { mockBlurs.delete(blur); blur?.(); }; }, [fn]),
    useNavigation: () => undefined,
}));
jest.mock('expo-video', () => ({
    VideoView: 'VideoView',
    useVideoPlayer: (url: string, setup?: (p: any) => void) => jest.requireActual('react').useMemo(() => { mockPlayer = mockMakePlayer(url); setup?.(mockPlayer); return mockPlayer; }, [url]),
}));
jest.mock('../src/lib/canvasExample', () => ({ resource: (src?: string) => (src ? `file://${src}` : '') }));
jest.mock('expo-image', () => ({ Image: jest.requireActual('react-native').Image }));
jest.mock('../src/components/JobProvenance', () => ({ JobProvenance: () => null }));
jest.mock('../src/components/FacelessSoundCard', () => ({ FacelessSoundCard: () => null }));
jest.mock('../src/lib/output', () => ({ ...jest.requireActual('../src/lib/output'), saveOutput: jest.fn(), shareOutput: jest.fn() }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), mediaApi: (api: unknown) => (api === mockClient ? mockApi : {}) }));
jest.mock('../src/lib/storeReview', () => ({ loadReviewAsk: async () => null }));
jest.mock('../src/lib/celebrate', () => ({ ...jest.requireActual('../src/lib/celebrate'), celebrateOutput: jest.fn(), afterCelebration: jest.fn() }));
void [RN.ActivityIndicator, RN.View, RN.Text, RN.StyleSheet, RN.ScrollView, RN.Pressable];

// Behaves as the real player was measured to. The first 11 seconds arrive with the page, and anything later needs a link
// under 15 minutes old: without one iOS stops as "loading", Android as "error", and neither starts again by itself.
// While the app is away iOS can drop the file, and the library's own reload then fails on the old link.
// When a new file will not load, iOS refuses it, has no time or length left and then claims to be ready. Android fails a
// moment later and has no length left. A clip that plays to its end reports that time last, and then that it has ended.
// A new player has no file at first. One that will not load takes two seconds to fail, and the page can miss that it was
// loading. iOS then also forgets that it was asked to play. A file that comes with the app has no link to run out.
function mockMakePlayer(url: string) {
    const listeners: Record<string, ((event: any) => void)[]> = {};
    let file: 'coming' | 'works' | 'failing' | 'failed' | 'broken' | 'none' = 'coming', at = 0, held = HELD_S;
    const emit = (name: string, event: object) => [...(listeners[name] ?? [])].forEach((fn) => fn(event));
    const become = (status: string) => { if (p.status !== status) { p.status = status; emit('statusChange', { status }); } };
    const linkWorks = () => { const asked = new URL(p.url).searchParams.get('asked'); return !isOffline && (!asked || Date.now() - Number(asked) < 15 * MINUTE_MS); };
    const settle = () => {
        if (file === 'coming') return;
        const going = p.asked && file === 'works' && (at < held || linkWorks());
        if (file === 'works') become(p.asked && !going ? stopsAs : 'readyToPlay');
        else become(file === 'failed' || file === 'broken' ? 'error' : file === 'failing' ? 'loading' : p.asked ? 'idle' : 'readyToPlay');
        if (p.playing !== going) { p.playing = going; emit('playingChange', { isPlaying: going }); }
        emit('timeUpdate', { currentTime: file === 'none' ? NaN : at });
    };
    const p: any = {
        url, status: 'idle', playing: false, asked: false,
        get duration() { return file === 'broken' || (file === 'works' && p.status !== 'error') ? LENGTH_S : 0; },
        get currentTime() { return file === 'none' ? 0 : at; }, set currentTime(to: number) { if (file !== 'none') at = to; },
        play: () => { p.asked = true; settle(); }, pause: () => { p.asked = false; settle(); },
        watch: (seconds: number) => { at = linkWorks() ? at + seconds : Math.min(at + seconds, Math.max(held, at)); settle(); },
        finish: () => { at = LENGTH_S; p.asked = false; settle(); emit('playToEnd', {}); }, dropLoaded: () => { held = 0; become('readyToPlay'); become('loading'); },
        loseFile: () => { become('loading'); file = 'none'; emit('sourceLoad', { duration: undefined }); emit('timeUpdate', { currentTime: NaN }); become('error'); },
        breakFile: () => { file = 'broken'; settle(); }, startLoading: () => { file = 'failing'; settle(); }, reloadFile: () => { file = 'works'; become('loading'); settle(); },
        replaceAsync: async (next: string) => {
            await fileArrives;
            p.url = next; at = 0; held = 0; file = 'works';
            if (!fileFails) { become('loading'); emit('sourceLoad', { duration: LENGTH_S }); settle(); return; }
            if (stopsAs === 'error') { file = 'failing'; settle(); setTimeout(() => { file = 'failed'; settle(); }, 3000); return; }
            file = 'none'; emit('sourceLoad', { duration: undefined }); become('error');
            throw new Error('The new file did not load');
        },
        generateThumbnailsAsync: async () => [{}],
        addListener: (name: string, fn: (event: any) => void) => { (listeners[name] ??= []).push(fn); return { remove: () => { listeners[name] = listeners[name].filter((other) => other !== fn); } }; },
    };
    void fileArrives.then(() => {
        if (file !== 'coming') return;
        file = fileFails || !linkWorks() ? 'failing' : 'works';
        if (file === 'works') { settle(); return; }
        p.status = 'loading'; setTimeout(() => { if (p.url === url) { file = 'failed'; if (stopsAs === 'loading') p.asked = false; settle(); } }, 2000);
    });
    return p;
}

let root: Root, background: (state: string) => void, creation: { mime_type: string; output_stems?: string[] }, page: () => ReactElement;
const asset = (id = 'job-1', stem = 'file') => ({ ...creation, url: `https://assets.example/${id}/${stem}?asked=${Date.now()}` });
const creationPage = () => <JobScreen />;
// In Chat and Create the clip comes second, after a job that failed.
const chat = () => <MakeResult api={mockClient as never} jobs={[{ id: 'job-6', state: 'failed' }, { id: 'job-7', state: 'succeeded', asset: asset('job-7') }]} count={2} canMakeAnother onOpen={jest.fn()} onMakeAnother={jest.fn()} />;
const create = () => <CreateResult api={mockClient as never} batch={{ ids: ['job-6', 'job-7'], modelId: 'm', kind: null, aspect: null, duration: null, count: 2 }} catalog={[]} onTerminal={jest.fn()} />;
const musicVideo = () => <VideoClip who={{ account: 'owner', api: mockClient } as never} jobId="job-7" label="Shot 1" />;
const publish = () => <ChosenMediaPreview api={mockClient as never} choice={{ kind: 'job', job: { job_id: 'job-7' } as never, mediaType: 'video', name: 'Clip' }} />;
const find = (match: (props: any) => boolean) => root.container.queryAll((n) => match(n.props))[0].props;
const press = (match: (props: any) => boolean) => act(async () => find((p) => match(p) && typeof p.onClick === 'function').onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const toggle = () => press((p) => p.testID === 'inline-audio-toggle'), tapPicture = () => press((p) => p.testID === 'inline-media-poster');
const skipTenSeconds = () => act(async () => find((p) => p.testID === 'inline-audio-position').onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
const watch = (seconds: number) => act(async () => mockPlayer.watch(seconds));
const playFrom = async (seconds: number) => { await act(async () => { mockPlayer.currentTime = seconds; mockPlayer.watch(0); }); await toggle(); };
const aMomentLater = () => act(async () => { jest.advanceTimersByTime(5000); });
const barSays = () => find((p) => p.testID === 'inline-audio-position').accessibilityValue.text;
const says = (text: string) => root.container.queryAll((n) => n.children.includes(text)).length > 0;
const leaveOpenFor = (ms: number) => jest.setSystemTime(Date.now() + ms);
const slowLink = (answer: () => object = asset) => { let go!: () => void; mockApi.getAsset.mockReturnValueOnce(new Promise<void>((resolve) => { go = resolve; }).then(() => answer())); return () => act(async () => go()); };
const slowFile = () => { let go!: () => void; fileArrives = new Promise((resolve) => { go = resolve; }); return () => act(async () => go()); };
const open = async () => {
    await act(async () => root.render(page()));
    if (creation.output_stems) await press((p) => p.accessibilityLabel === t('stems.play', { stem: t('stem.vocals') }));
    mockApi.getAsset.mockClear();
};
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); stopsAs = 'loading'; fileFails = false; isOffline = false; fileArrives = Promise.resolve(); creation = { mime_type: 'video/mp4' }; page = creationPage;
    jest.mocked(RN.AccessibilityInfo.announceForAccessibility).mockClear();
    mockApi.getJob.mockReset().mockImplementation(async (id: string) => ({ state: id === 'job-6' ? 'failed' : 'succeeded', refunded: true, model_id: 'm' }));
    mockApi.getAsset.mockReset().mockImplementation(async (id: string, stem?: string) => asset(id, stem));
    jest.spyOn(RN.AppState, 'addEventListener').mockImplementation((_name, fn: any) => { background = fn; return { remove: jest.fn() } as any; });
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); resetCacheUser(); brandStore.set(null); resetAudioFocusForTests(); jest.mocked(RN.AppState.addEventListener).mockRestore(); jest.useRealTimers(); });

describe.each([
    ['a video', 'loading', creationPage, { mime_type: 'video/mp4' }], ['a video', 'error', creationPage, { mime_type: 'video/mp4' }],
    ['a song', 'loading', creationPage, { mime_type: 'audio/mpeg' }], ['a separated voice', 'loading', creationPage, { mime_type: 'audio/mpeg', output_stems: ['vocals'] }],
    ['a video in Chat', 'loading', chat, { mime_type: 'video/mp4' }], ['a song in Chat', 'error', chat, { mime_type: 'audio/mpeg' }],
    ['a video in Create', 'loading', create, { mime_type: 'video/mp4' }], ['a song in Create', 'error', create, { mime_type: 'audio/mpeg' }],
    ['a music video', 'loading', musicVideo, { mime_type: 'video/mp4' }], ['a music video', 'error', musicVideo, { mime_type: 'video/mp4' }],
    ['a video in a Publish preview', 'loading', publish, { mime_type: 'video/mp4' }], ['a video in a Publish preview', 'error', publish, { mime_type: 'video/mp4' }],
])('%s on a page left open, where the player stops as "%s"', (_what, how, where, kind) => {
    beforeEach(() => { stopsAs = how as typeof stopsAs; page = where; creation = kind; });

    test('plays on past the part that had loaded', async () => {
        await open(); leaveOpenFor(60 * MINUTE_MS);
        await toggle(); await watch(HELD_S);
        expect(mockPlayer.currentTime).toBe(HELD_S); expect(mockPlayer.playing).toBe(true);
        await watch(20);
        expect(mockPlayer.currentTime).toBe(HELD_S + 20); expect(mockPlayer.playing).toBe(true);
    });

    test('plays the same file from a place that had not loaded', async () => {
        await open(); leaveOpenFor(60 * MINUTE_MS);
        const before = new URL(mockPlayer.url).pathname; await playFrom(LATER_S);
        expect(mockPlayer.currentTime).toBe(LATER_S); expect(mockPlayer.playing).toBe(true); expect(new URL(mockPlayer.url).pathname).toBe(before);
    });
});

test.each([
    ['once', async () => undefined], ['twice', async () => background('background')],
])('a clip half watched before the app was left %s carries on from there, also when iOS has dropped the file', async (_times, leaveAgain) => {
    await open(); await playFrom(LATER_S); await watch(5);
    await act(async () => background('background')); leaveOpenFor(60 * MINUTE_MS);
    await act(async () => mockPlayer.loseFile()); await act(leaveAgain); await toggle();
    expect(mockPlayer.playing).toBe(true); expect(mockPlayer.currentTime).toBe(LATER_S + 5);
});

test.each([
    ['Play', toggle], ['the picture', tapPicture],
])('a clip watched to its end starts again with one tap on %s, also when iOS has dropped the file', async (_what, tap) => {
    await open(); await toggle(); await act(async () => mockPlayer.finish());
    await watch(0); expect(barSays()).toBe('3:00 / 3:00');
    await act(async () => background('background')); leaveOpenFor(60 * MINUTE_MS);
    await act(async () => mockPlayer.loseFile()); await tap();
    expect(mockPlayer.playing).toBe(true); expect(mockPlayer.currentTime).toBe(0);
});

test('where no new link can be asked for, a clip that stops on an old link is left waiting as before', async () => {
    await act(async () => root.render(<InlineMedia url={asset().url} label="Clip" />)); leaveOpenFor(60 * MINUTE_MS);
    await toggle(); await watch(HELD_S);
    expect(mockPlayer.asked).toBe(true); expect(says(t('common.error'))).toBe(false);
});

test.each([
    ['is taken away', () => mockPlayer.loseFile()], ['stays but is broken', () => mockPlayer.breakFile()],
])('when the file %s soon after the page opened it says so, and the next tap on Play gets another link', async (_how, fail) => {
    await open(); leaveOpenFor(MINUTE_MS); await toggle(); await watch(5);
    await act(async () => fail());
    expect(says(t('common.error'))).toBe(true); expect(mockApi.getAsset).not.toHaveBeenCalled();
    await toggle();
    expect(mockPlayer.playing).toBe(true); expect(mockPlayer.currentTime).toBe(5); expect(says(t('common.error'))).toBe(false);
});

test('a file that the phone gets back by itself plays on, without another link', async () => {
    await open(); leaveOpenFor(MINUTE_MS); await act(async () => mockPlayer.loseFile());
    mockApi.getAsset.mockRejectedValueOnce(new ApiError(502, 'upstream_error')); await toggle(); expect(says(t('common.error'))).toBe(true);
    await act(async () => mockPlayer.reloadFile()); await toggle(); await watch(65);
    expect(mockPlayer.playing).toBe(true); expect(mockApi.getAsset).toHaveBeenCalledTimes(1);
    expect(barSays()).toContain('1:05');
});

test('a tap on Play while the page is still loading its file waits for that file', async () => {
    await open(); await act(async () => mockPlayer.startLoading()); await toggle();
    expect(mockApi.getAsset).not.toHaveBeenCalled();
    await act(async () => mockPlayer.reloadFile()); expect(mockPlayer.playing).toBe(true);
});

test('what had already loaded plays at once, without asking for a link', async () => {
    await open(); leaveOpenFor(60 * MINUTE_MS);
    await toggle(); await watch(5);
    expect(mockPlayer.playing).toBe(true); expect(mockApi.getAsset).not.toHaveBeenCalled();
});

test('a slow connection on a link that still works is left to load', async () => {
    await open(); leaveOpenFor(5 * MINUTE_MS); await toggle();
    await act(async () => mockPlayer.dropLoaded());
    expect(mockApi.getAsset).not.toHaveBeenCalled(); expect(says(t('common.error'))).toBe(false);
});

test('when no link can be had it says so, and waits for the next tap on Play to ask again', async () => {
    await open(); leaveOpenFor(60 * MINUTE_MS);
    mockApi.getAsset.mockRejectedValueOnce(new ApiError(502, 'upstream_error'));
    await playFrom(LATER_S); expect(says(t('common.error'))).toBe(true); expect(RN.AccessibilityInfo.announceForAccessibility).toHaveBeenCalledWith(t('common.error'));
    await act(async () => mockPlayer.dropLoaded());
    expect(mockPlayer.playing).toBe(false); expect(mockApi.getAsset).toHaveBeenCalledTimes(1);
    await toggle(); expect(says(t('common.error'))).toBe(false); expect(mockPlayer.playing).toBe(true); expect(mockPlayer.currentTime).toBe(LATER_S);
});

test('a player that may no longer have a link is stopped, and does not ask again by itself', async () => {
    const renew = jest.fn(async () => null);
    await act(async () => root.render(<InlineMedia url={asset().url} label="Clip" renew={renew} />)); leaveOpenFor(60 * MINUTE_MS);
    await playFrom(LATER_S); await act(async () => mockPlayer.dropLoaded());
    expect(renew).toHaveBeenCalledTimes(1); expect(mockPlayer.asked).toBe(false); expect(says(t('common.error'))).toBe(false);
});

test('where no new link can be asked for, the seek bar still follows a clip that the phone has loaded again after an error', async () => {
    fileFails = true; await act(async () => root.render(<InlineMedia url={asset().url} label="Clip" />)); await aMomentLater();
    await toggle(); await act(async () => mockPlayer.reloadFile()); await watch(65);
    expect(barSays()).toContain('1:05');
});

test('a file that did not load with the page gets another link on the next tap', async () => {
    fileFails = true; await open(); await aMomentLater(); fileFails = false; leaveOpenFor(MINUTE_MS);
    await toggle();
    expect(mockPlayer.playing).toBe(true);
});

describe.each(['loading', 'error'] as const)('when the new file does not load either, and the player stops as "%s"', (how) => {
    beforeEach(async () => { stopsAs = how; await open(); leaveOpenFor(60 * MINUTE_MS); fileFails = true; await playFrom(LATER_S); await aMomentLater(); });
    const carriesOnFrom = (seconds: number) => { expect(mockPlayer.playing).toBe(true); expect(mockPlayer.currentTime).toBe(seconds); expect(says(t('common.error'))).toBe(false); };

    test('it says so, and each tap on Play asks once more and keeps the place', async () => {
        expect(mockApi.getAsset).toHaveBeenCalledTimes(1); expect(says(t('common.error'))).toBe(true);
        await toggle(); await aMomentLater();
        expect(mockApi.getAsset).toHaveBeenCalledTimes(2); expect(says(t('common.error'))).toBe(true);
        fileFails = false; await toggle(); carriesOnFrom(LATER_S);
    });

    test('a tap on the picture keeps the place', async () => {
        fileFails = false; await tapPicture(); carriesOnFrom(LATER_S);
    });

    test('a move along the seek bar is kept', async () => {
        await skipTenSeconds(); fileFails = false; await toggle(); carriesOnFrom(LATER_S + 10);
    });
});

const waits = [
    ['the new link is on its way', slowLink, async () => { await toggle(); await watch(HELD_S); }],
    ['the new file is loading', slowFile, () => playFrom(LATER_S)],
] as const;
describe.each(waits)('while %s', (_wait, slow, start) => {
    test.each([
        ['the app is left', async () => background('background')],
        ['another page opens on top', async () => mockBlurs.forEach((blur) => blur())],
        ['other sound starts', async () => claimAudioFocus('music queue', jest.fn())],
        ['the page is closed', async () => root.render(<></>)],
        ['another account signs in', () => bindCacheUser('someone-else')],
    ])('stays stopped when %s', async (_when, leave) => {
        await bindCacheUser('owner'); await open(); leaveOpenFor(60 * MINUTE_MS);
        const arrive = slow(); await start(); expect(mockApi.getAsset).toHaveBeenCalledTimes(1);
        await act(leave); await arrive();
        expect(mockPlayer.playing).toBe(false); expect(mockPlayer.asked).toBe(false);
    });

    test('a second tap does not ask for another', async () => {
        await open(); leaveOpenFor(60 * MINUTE_MS);
        const arrive = slow(); await start(); await toggle(); await arrive();
        expect(mockApi.getAsset).toHaveBeenCalledTimes(1); expect(mockPlayer.playing).toBe(true);
    });
});

test('a new link that arrives after the app is left is not used, also when iOS has dropped the file', async () => {
    await open(); leaveOpenFor(60 * MINUTE_MS);
    const arrive = slowLink(); await playFrom(LATER_S); const before = mockPlayer.url;
    await act(async () => background('background')); await act(async () => mockPlayer.loseFile()); await arrive();
    expect(mockPlayer.url).toBe(before);
});

test('a move along the seek bar while the new file is loading is kept', async () => {
    await open(); leaveOpenFor(60 * MINUTE_MS);
    const arrive = slowFile(); await playFrom(LATER_S); await skipTenSeconds(); await arrive();
    expect(mockPlayer.playing).toBe(true); expect(mockPlayer.currentTime).toBe(LATER_S + 10);
});

test('a page that opens playing stays stopped when it is left while a file that had failed loads again', async () => {
    fileFails = true;
    await act(async () => root.render(<InlineMedia url={asset().url} label="Clip" autoplay renew={async () => asset().url} />)); await aMomentLater();
    fileFails = false; const arrive = slowFile(); await toggle();
    await act(async () => background('background')); await arrive();
    expect(mockPlayer.status).toBe('readyToPlay'); expect(mockPlayer.asked).toBe(false);
});

test.each([
    ['played to the end', () => act(async () => mockPlayer.finish())], ['been paused', toggle],
])('a clip that has %s does not start itself again when the phone lets go of what it had loaded', async (_how, stop) => {
    await open(); await toggle(); await stop(); leaveOpenFor(60 * MINUTE_MS);
    await act(async () => mockPlayer.dropLoaded());
    expect(mockPlayer.playing).toBe(false); expect(mockApi.getAsset).not.toHaveBeenCalled();
});

describe.each([
    ['another account signs in', () => bindCacheUser('someone-else')],
    ['another brand is chosen', async () => brandStore.set('22222222-2222-4222-8222-222222222222')],
])('in a Publish preview, when %s', (_when, change) => {
    beforeEach(async () => { await bindCacheUser('owner'); page = publish; await open(); leaveOpenFor(60 * MINUTE_MS); });

    test.each(waits)('while %s, the clip stays stopped', async (_wait, slow, start) => {
        const arrive = slow(); await start(); expect(mockApi.getAsset).toHaveBeenCalledTimes(1);
        await act(change); await arrive();
        expect(mockPlayer.playing).toBe(false); expect(mockPlayer.asked).toBe(false);
    });

    test('no new link is asked for, even before the page has redrawn', async () => {
        await toggle();
        await act(async () => { await change(); mockPlayer.watch(HELD_S); });
        expect(mockApi.getAsset).not.toHaveBeenCalled();
    });

    test('a new link that arrives before the page has redrawn does not reach the player', async () => {
        const arrive = slowLink(); await playFrom(LATER_S); const before = mockPlayer.url; expect(mockApi.getAsset).toHaveBeenCalledTimes(1);
        await act(async () => { await change(); await arrive(); });
        expect(mockPlayer.url).toBe(before);
    });
});

const onCanvas = (kind: 'video' | 'audio' | 'image', media: object = { jobId: 'job-7' }) => {
    const show = (active: boolean) => act(async () => root.render(<Preview active={active} node={{ id: 'tile', title: 'Clip', type: kind, body: '', x: 0, y: 0, media: { kind, ...media } }} />));
    // A video has the phone's own controls, which the page does not hear from. A song has a button.
    const tap = (song: string, video: () => void) => () => (kind === 'audio' ? press((p) => p.accessibilityLabel === t(song)) : act(async () => video()));
    return { open: () => show(false), start: () => show(true), stop: () => show(false), pause: tap('cinema.pause', () => mockPlayer.pause()), play: tap('cinemaBrowse.play', () => mockPlayer.play()) };
};
const offersRetry = () => says(t('canvas.unavailable')), retry = () => press((p) => p.accessibilityLabel === t('canvas.unavailable'));
const isPlayingAt = (seconds: number) => { expect(mockPlayer.playing).toBe(true); expect(mockPlayer.currentTime).toBe(seconds); expect(offersRetry()).toBe(false); };

describe.each([
    ['video', 'loading'], ['video', 'error'], ['audio', 'loading'], ['audio', 'error'],
] as const)('%s on a Canvas board left open, where the player stops as "%s"', (kind, how) => {
    const canvas = onCanvas(kind);
    beforeEach(async () => { stopsAs = how; await canvas.open(); });

    test('plays when it is started after the link has run out', async () => {
        leaveOpenFor(60 * MINUTE_MS); await canvas.start(); await watch(20);
        isPlayingAt(20); expect(mockApi.getAsset).toHaveBeenCalledTimes(2);
    });

    test('says that it is loading, and has no player, until the new link arrives', async () => {
        leaveOpenFor(60 * MINUTE_MS); const arrive = slowLink(); await canvas.start(); await aMomentLater(); expect(says(t('canvas.loading'))).toBe(true);
        await canvas.stop(); await canvas.start(); expect(mockApi.getAsset).toHaveBeenCalledTimes(2);
        await arrive(); expect(says(t('canvas.loading'))).toBe(false); await watch(5); isPlayingAt(5);
    });

    test('starts at once while its link is new, and asks again only when it is started on an old one', async () => {
        leaveOpenFor(11 * MINUTE_MS); await canvas.start(); await watch(5); isPlayingAt(5); expect(mockApi.getAsset).toHaveBeenCalledTimes(1);
        leaveOpenFor(MINUTE_MS + 1); await watch(1); await canvas.stop(); expect(mockApi.getAsset).toHaveBeenCalledTimes(1);
        await canvas.start(); expect(mockApi.getAsset).toHaveBeenCalledTimes(2);
        await canvas.stop(); await canvas.start(); await watch(5); isPlayingAt(5); expect(mockApi.getAsset).toHaveBeenCalledTimes(2);
    });

    test('plays on when the link runs out on the way, counting from when the board was opened', async () => {
        leaveOpenFor(10 * MINUTE_MS); await canvas.start(); await watch(5); expect(mockApi.getAsset).toHaveBeenCalledTimes(1);
        leaveOpenFor(6 * MINUTE_MS); await watch(HELD_S); await watch(20);
        isPlayingAt(HELD_S + 20); if (kind === 'audio') expect(says('0:31')).toBe(true);
    });

    test('does not ask again when the connection is slow on its new link', async () => {
        await canvas.start(); leaveOpenFor(16 * MINUTE_MS); await watch(HELD_S); await watch(5); expect(mockApi.getAsset).toHaveBeenCalledTimes(2);
        await act(async () => mockPlayer.dropLoaded()); expect(mockApi.getAsset).toHaveBeenCalledTimes(2);
    });

    test('plays on after a long pause', async () => {
        await canvas.start(); await watch(5); await canvas.pause(); leaveOpenFor(60 * MINUTE_MS);
        await canvas.play(); await watch(HELD_S); await watch(20);
        isPlayingAt(HELD_S + 20);
    });

    test('stays paused when the phone lets go of what it had loaded, and then plays from the same place', async () => {
        await canvas.start(); await watch(5); await canvas.pause(); await canvas.play(); await canvas.pause(); leaveOpenFor(60 * MINUTE_MS);
        await act(async () => mockPlayer.dropLoaded()); expect(mockPlayer.asked).toBe(false); expect(mockPlayer.playing).toBe(false);
        await canvas.play(); isPlayingAt(5);
    });

    test('stays paused when the phone loses its file while the app is away, and then plays from the same place', async () => {
        await canvas.start(); await watch(5); await canvas.pause(); leaveOpenFor(60 * MINUTE_MS);
        await act(async () => mockPlayer.loseFile()); expect(mockPlayer.asked).toBe(false); expect(offersRetry()).toBe(false);
        await canvas.play(); isPlayingAt(5);
    });

    test('starts from the beginning when it is played again after it has ended, also when its second link has run out', async () => {
        await canvas.start(); leaveOpenFor(16 * MINUTE_MS); await watch(HELD_S); await watch(20); await act(async () => mockPlayer.finish()); leaveOpenFor(60 * MINUTE_MS);
        if (kind === 'video') await act(async () => { mockPlayer.currentTime = 0; });
        await canvas.play(); isPlayingAt(0);
    });

    test.each([
        ['no new link can be had', () => { mockApi.getAsset.mockRejectedValueOnce(new ApiError(502, 'upstream_error')); }], ['the new file does not load', () => { fileFails = true; }],
    ])('offers to try again when %s', async (_why, breakIt) => {
        leaveOpenFor(60 * MINUTE_MS); breakIt(); await canvas.start(); await aMomentLater();
        expect(offersRetry()).toBe(true);
        fileFails = false; await retry(); await watch(5); isPlayingAt(5);
    });

    test('offers to try again when it is playing and no new link can be had', async () => {
        await canvas.start(); await watch(5); leaveOpenFor(60 * MINUTE_MS); mockApi.getAsset.mockRejectedValueOnce(new ApiError(502, 'upstream_error'));
        await watch(HELD_S); await watch(5); expect(offersRetry()).toBe(true);
    });

    test.each([
        ['comes', () => asset()], ['cannot be had', () => { throw new ApiError(502, 'upstream_error'); }],
    ])('plays on from an old link that still works when the new one %s', async (_what, answer) => {
        await canvas.start(); await watch(5); leaveOpenFor(13 * MINUTE_MS); const arrive = slowLink(answer), before = mockPlayer.url;
        await act(async () => mockPlayer.dropLoaded()); expect(mockApi.getAsset).toHaveBeenCalledTimes(2); await watch(5);
        await arrive(); isPlayingAt(10); expect(mockPlayer.url).toBe(before);
    });

    test('is left alone when the new link arrives after it was stopped', async () => {
        await canvas.start(); leaveOpenFor(60 * MINUTE_MS); const arrive = slowLink(), before = mockPlayer.url; await watch(HELD_S); expect(mockApi.getAsset).toHaveBeenCalledTimes(2);
        await canvas.stop(); await arrive();
        expect(mockPlayer.url).toBe(before);
    });
});

test('a Canvas video that is paused before its first picture stays paused', async () => {
    const canvas = onCanvas('video'); await canvas.open(); leaveOpenFor(60 * MINUTE_MS);
    const arrive = slowFile(); await canvas.start(); await canvas.pause(); await arrive();
    expect(mockPlayer.playing).toBe(false); await canvas.play(); await watch(5); isPlayingAt(5);
});

test('a Canvas video that was paused and moved with the phone\'s own controls plays from there', async () => {
    const canvas = onCanvas('video'); await canvas.open(); await canvas.start(); await watch(5); await canvas.pause(); leaveOpenFor(60 * MINUTE_MS);
    await act(async () => { mockPlayer.currentTime = LATER_S; }); await canvas.play(); isPlayingAt(LATER_S);
});

test('a Canvas song that has ended starts again from the beginning', async () => {
    const canvas = onCanvas('audio'); await canvas.open(); await canvas.start(); await act(async () => mockPlayer.finish()); expect(says('0:00')).toBe(false);
    await canvas.play(); isPlayingAt(0);
});

test('a Canvas song that stopped on a lost connection plays on from Play after its link has run out', async () => {
    const canvas = onCanvas('audio'); await canvas.open(); await canvas.start(); isOffline = true; await watch(HELD_S); expect(mockPlayer.status).toBe('loading');
    leaveOpenFor(60 * MINUTE_MS); isOffline = false; await canvas.play(); await watch(5); isPlayingAt(HELD_S + 5);
});

test('a Canvas song that the phone itself has paused stays paused when its file is lost', async () => {
    const canvas = onCanvas('audio'); await canvas.open(); await canvas.start(); await canvas.pause(); await canvas.play(); await watch(5);
    await act(async () => mockPlayer.pause()); leaveOpenFor(60 * MINUTE_MS); await act(async () => mockPlayer.loseFile()); expect(mockPlayer.asked).toBe(false);
    await canvas.play(); isPlayingAt(5);
});

test('a Canvas video taken back to the very start plays from there, also when its second link has run out', async () => {
    const canvas = onCanvas('video'); await canvas.open(); await canvas.start(); leaveOpenFor(16 * MINUTE_MS); await watch(HELD_S); await watch(20); await canvas.pause();
    leaveOpenFor(60 * MINUTE_MS); await act(async () => { mockPlayer.currentTime = 0; }); await canvas.play(); isPlayingAt(0);
});

test('a picture on Canvas is left as it is when it comes back on an old link', async () => {
    const canvas = onCanvas('image'); await canvas.open(); leaveOpenFor(60 * MINUTE_MS); await canvas.start();
    expect(says(t('canvas.loading'))).toBe(false); expect(mockApi.getAsset).toHaveBeenCalledTimes(1);
});

test('a Canvas file that comes with the app and does not load is offered again', async () => {
    fileFails = true; const canvas = onCanvas('video', { staticSrc: '/showcase/clip.mp4' }); await canvas.open(); await aMomentLater();
    expect(offersRetry()).toBe(true); expect(mockApi.getAsset).not.toHaveBeenCalled();
});
