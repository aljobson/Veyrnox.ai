import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as RN from 'react-native';
import { MusicSecondTake } from '../src/components/music/MusicSecondTake';
import { secondTakePlayback } from '../src/lib/music/player';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { t } from '../src/lib/i18n';
import { song } from './fixtures/music';

const mockApi = { request: jest.fn() };
const mockPort = { isLoaded: true, play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(async () => {}), remove: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })) };
const mockFactory = jest.fn((..._args: unknown[]) => mockPort);
jest.mock('expo-audio', () => ({ createAudioPlayer: (...args: unknown[]) => mockFactory(...args), setAudioModeAsync: async () => {} }), { virtual: true });
jest.mock('../src/components/VeyLoader', () => ({ VeyLoader: () => null }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => void | (() => void)) => require('react').useEffect(effect, [effect]) }));
void [RN.View, RN.Text, RN.Pressable];

const path = `/api/v1/music/songs/${song.id}/takes/second`;
const withTake = { ...song, second_take: { audio_url: path, duration_seconds: 61 } };
const audio = { url: 'https://signed.test/take.mp3', mime_type: 'audio/mpeg', size_bytes: 12, expires_in: 900 };
let root: Root;
const listenButton = () => buttons(t('music.secondTake.listen'));
const labelled = (key: 'music.play' | 'music.pause') => buttons(`${t('music.secondTake.title')}: ${t(key)}`);
const buttons = (label: string) => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label);
const render = async (value: typeof song) => act(async () => root.render(<MusicSecondTake song={value} />));

beforeEach(async () => {
    RN.AppState.currentState = 'active'; resetCacheUser(); await bindCacheUser('second-take-user'); jest.clearAllMocks();
    mockApi.request.mockResolvedValue(audio);
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot();
});
afterEach(async () => { await act(async () => { root.unmount(); resetCacheUser(); }); });

test('only the exact route of this song, on a song that is not trashed, can play', () => {
    expect(secondTakePlayback(withTake)).toEqual({ songId: song.id, jobId: '', take: 'second', start: 0 });
    expect(secondTakePlayback({ ...withTake, job_id: 'a-later-version' })).toEqual(secondTakePlayback(withTake));
    expect(secondTakePlayback(song)).toBeNull();
    expect(secondTakePlayback({ ...withTake, lifecycle_status: 'trashed' })).toBeNull();
    for (const audio_url of ['https://other.test/a.mp3', '/api/v1/music/songs/other/takes/second', `${path}?download=1`]) {
        expect(secondTakePlayback({ ...song, second_take: { audio_url, duration_seconds: 1 } })).toBeNull();
    }
});

test('a song without a second take shows nothing', async () => {
    await render(song);
    expect(buttons(t('music.secondTake.listen'))).toHaveLength(0);
    expect(mockApi.request).not.toHaveBeenCalled();
});

test('nothing is fetched until the person asks, then the take plays', async () => {
    await render(withTake);
    expect(mockApi.request).not.toHaveBeenCalled();
    await act(async () => { buttons(t('music.secondTake.listen'))[0].props.onClick({ nativeEvent: {} }); });
    expect(mockApi.request.mock.calls[0][0]).toBe(path);
    expect(mockFactory).toHaveBeenCalledWith({ uri: audio.url }, { updateInterval: 100 });
    expect(mockPort.play).toHaveBeenCalledTimes(1);
});

test('an unsafe link never reaches the native player', async () => {
    mockApi.request.mockResolvedValue({ ...audio, url: 'http://signed.test/take.mp3' });
    await render(withTake);
    await act(async () => { buttons(t('music.secondTake.listen'))[0].props.onClick({ nativeEvent: {} }); });
    expect(mockFactory).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.children.includes(t('music.player.error')))).toHaveLength(1);
});

test('a song refresh never restarts a take the person paused, and a play is not a listen', async () => {
    await render(withTake);
    await act(async () => { listenButton()[0].props.onClick({ nativeEvent: {} }); });
    await act(async () => { labelled('music.pause')[0]?.props.onClick({ nativeEvent: {} }); });
    const played = mockPort.play.mock.calls.length;
    await render({ ...withTake, job_id: 'a-later-version', second_take: { audio_url: path, duration_seconds: 61 } });
    expect(mockPort.play).toHaveBeenCalledTimes(played);
    expect(mockApi.request.mock.calls.map(c => c[0])).toEqual([path]);
});

test('its controls are named apart from the first take', async () => {
    await render(withTake);
    await act(async () => { listenButton()[0].props.onClick({ nativeEvent: {} }); });
    expect(buttons(t('music.play'))).toHaveLength(0);
    expect(labelled('music.play').length + labelled('music.pause').length).toBe(1);
});
