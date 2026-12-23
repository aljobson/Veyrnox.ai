import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as DocumentPicker from 'expo-document-picker';
import { VideoOwnAudio } from '../../src/components/music/video/VideoOwnAudio';
import { ApiError } from '../../src/lib/api';
import { discardCacheCopy } from '../../src/lib/cacheFiles';
import { listMusicSources, removeMusicSource, uploadMusicSource } from '../../src/lib/music';
import { createMusicPlayer } from '../../src/lib/music/player';
import { readVideoSong } from '../../src/lib/music/video/client';
import { beforeDecodeProblem, getOwnAudio, probeOwnAudio } from '../../src/lib/music/video/ownAudio';
import { t } from '../../src/lib/i18n';

const mockDecode = jest.fn(), mockWrite = jest.fn(), mockReleased = jest.fn();
let mockHeaderSeconds = 60;
jest.mock('expo-audio', () => ({ createAudioPlayer: () => ({ isLoaded: true, get duration() { return mockHeaderSeconds; }, addListener: () => ({ remove() {} }), remove: mockReleased }) }));
jest.mock('react-native-audio-api', () => ({ decodeAudioData: (...args: unknown[]) => mockDecode(...args) }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '11111111-1111-4111-8111-111111111111' }));
jest.mock('expo-file-system', () => ({ Paths: { cache: { uri: 'file:///cache/' } },
    File: class { uri: string; constructor(_dir: unknown, name: string) { this.uri = `file:///cache/${name}`; } create() {} write(bytes: Uint8Array) { mockWrite(bytes); } } }));
jest.mock('../../src/lib/cacheFiles', () => ({ discardCacheCopy: jest.fn() }));
jest.mock('../../src/components/music/MusicPlayer', () => ({ MusicPlayer: () => null }));
jest.mock('../../src/lib/music', () => ({ ...jest.requireActual('../../src/lib/music'), listMusicSources: jest.fn(), removeMusicSource: jest.fn(), uploadMusicSource: jest.fn() }));

const pick = DocumentPicker.getDocumentAsync as jest.Mock, list = listMusicSources as jest.Mock, upload = uploadMusicSource as jest.Mock, remove = removeMusicSource as jest.Mock;
const S = '44444444-4444-4444-8444-444444444444';
const source = { id: S, filename: 'My song.wav', duration_seconds: 30, status: 'ready' };
const RATE = 44100;
const audio = (seconds: number) => ({ numberOfChannels: 1, length: seconds * RATE, sampleRate: RATE, duration: seconds, getChannelData: () => new Float32Array(seconds * RATE) });
const request = jest.fn(), onUse = jest.fn(async () => undefined), onRemoved = jest.fn();
let root: Root;
const control = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && typeof (n.props.onClick ?? n.props.onPress) === 'function')[0];
const flush = async () => { for (let i = 0; i < 10; i++) await act(async () => { await Promise.resolve(); }); };
const click = async (label: string) => { const target = control(label); expect(target).toBeDefined(); await act(async () => { (target.props.onClick ?? target.props.onPress)({ nativeEvent: {} }); }); await flush(); };
const shown = (value: string) => root.container.queryAll(n => n.children.includes(value)).length > 0;
const render = async (chosenId: string | null = null) => { await act(async () => root.render(<StrictMode><VideoOwnAudio api={{ request } as never} chosenId={chosenId} disabled={false} onUse={onUse} onRemoved={onRemoved} /></StrictMode>)); await flush(); };
const choose = async (file: object) => { pick.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///cache/picked', ...file }] }); await click(t('app.music.video.own.attach')); };

beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    mockHeaderSeconds = 60;
    jest.clearAllMocks(); list.mockResolvedValue([]); request.mockRejectedValue(new ApiError(400, 'source_id_required')); root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); });

test('nothing is shown unless the server says that uploads are open', async () => {
    for (const error of [new ApiError(400, 'feature_unavailable'), new ApiError(400, 'invalid_request'), new ApiError(0, 'network')]) {
        request.mockRejectedValue(error);
        expect(await probeOwnAudio({ request } as never)).toBe(false);
    }
    await render();
    expect(control(t('app.music.video.own.attach'))).toBeUndefined();
    expect(list).not.toHaveBeenCalled();
});

test('an M4A becomes a private WAV of the chosen part once the rights are confirmed, then it is used', async () => {
    await render();
    mockDecode.mockResolvedValue(audio(60)); upload.mockResolvedValue(source);
    await choose({ name: 'My song.m4a', size: 4096, mimeType: 'audio/x-m4a' });
    expect(mockDecode).toHaveBeenCalledWith('file:///cache/picked', RATE);
    await click(t('musicSources.rights'));
    await click(t('app.music.video.own.use'));
    expect(mockWrite.mock.calls[0][0].byteLength).toBe(44 + 30 * RATE * 2);
    expect(upload.mock.calls[0][1]).toMatchObject({ name: 'My song.wav', mimeType: 'audio/wav', size: 44 + 30 * RATE * 2 });
    expect(onUse).toHaveBeenCalledWith({ versionId: S, songId: '', jobId: '', title: 'My song', singer: null, own: true });
    expect(discardCacheCopy).toHaveBeenCalledWith('file:///cache/picked');
    expect(discardCacheCopy).toHaveBeenCalledWith(expect.stringContaining('veyrnox-own-audio-'));
});

test('without the rights nothing is uploaded', async () => {
    await render();
    mockDecode.mockResolvedValue(audio(10));
    await choose({ name: 'a.mp3', size: 9, mimeType: 'audio/mpeg' });
    const button = control(t('app.music.video.own.use'));
    if (button) await click(t('app.music.video.own.use'));
    expect(upload).not.toHaveBeenCalled();
});

test('a file that cannot be used says why, and its copy is removed', async () => {
    await render();
    mockDecode.mockRejectedValueOnce(new Error('decode'));
    await choose({ name: 'a.ogg', size: 9, mimeType: 'audio/ogg' });
    expect(shown(t('app.music.video.own.err.unreadable'))).toBe(true);
    mockDecode.mockResolvedValueOnce(audio(3));
    await choose({ name: 'a.wav', size: 9, mimeType: 'audio/wav' });
    expect(shown(t('app.music.video.err.song_too_short'))).toBe(true);
    expect(discardCacheCopy).toHaveBeenCalledWith('file:///cache/picked');
});

test('a file the phone gives no size for is used when its length is known, and an empty one is refused', async () => {
    await render();
    mockDecode.mockResolvedValue(audio(60));
    await choose({ name: 'a.mp3', mimeType: 'audio/mpeg' });
    expect(mockDecode).toHaveBeenCalledTimes(1);
    expect(control(t('app.music.video.own.use'))).toBeDefined();
    await choose({ name: 'a.mp3', size: 0, mimeType: 'audio/mpeg' });
    expect(shown(t('app.music.video.own.err.unreadable'))).toBe(true);
    expect(mockDecode).toHaveBeenCalledTimes(1);
});

test('a file longer than the limit is refused before it is decoded', async () => {
    await render();
    mockHeaderSeconds = 55 * 60;
    await choose({ name: 'long.mp3', size: 50 * 1024 * 1024, mimeType: 'audio/mpeg' });
    expect(mockDecode).not.toHaveBeenCalled();
    expect(mockReleased).toHaveBeenCalledTimes(1);
    expect(shown(t('app.music.video.own.err.tooLarge'))).toBe(true);
});

test('a file whose length the phone cannot read is decoded only when it is small', async () => {
    jest.useFakeTimers();
    try {
        mockHeaderSeconds = 0;
        const large = beforeDecodeProblem('file:///cache/picked', 11 * 1024 * 1024), unsized = beforeDecodeProblem('file:///cache/picked', undefined), small = beforeDecodeProblem('file:///cache/picked', 1024);
        await jest.advanceTimersByTimeAsync(5000);
        expect([await large, await unsized, await small]).toEqual(['tooLarge', 'tooLarge', null]);
    } finally { jest.useRealTimers(); }
});

test('a failed upload is retried with the same key', async () => {
    await render();
    mockDecode.mockResolvedValue(audio(10));
    upload.mockRejectedValueOnce(new ApiError(409, 'upload_budget_exceeded')).mockResolvedValueOnce(source);
    await choose({ name: 'a.flac', size: 9, mimeType: 'audio/flac' });
    await click(t('musicSources.rights')); await click(t('app.music.video.own.use'));
    expect(shown(t('app.music.video.own.err.full'))).toBe(true);
    await click(t('app.music.video.own.use'));
    expect(upload.mock.calls[1][2]).toBe(upload.mock.calls[0][2]);
});

test('an earlier upload can be used again or removed, and one in use is kept', async () => {
    list.mockResolvedValue([source]);
    await render(S);
    await click(`${t('app.music.video.song.use')}: My song`);
    expect(onUse).toHaveBeenCalledWith(expect.objectContaining({ versionId: S, own: true }));
    remove.mockRejectedValueOnce(new ApiError(409, 'source_in_use')).mockResolvedValueOnce(undefined);
    await click(t('musicSources.removeNamed', { name: 'My song' }));
    expect(shown(t('app.music.video.own.err.inUse'))).toBe(true);
    expect(onRemoved).not.toHaveBeenCalled();
    await click(t('musicSources.removeNamed', { name: 'My song' }));
    expect(onRemoved).toHaveBeenCalledTimes(1);
});

test('the length and the listening link are read by source id, and no listen is recorded', async () => {
    const gateway = jest.fn(async () => ({ duration_ms: 30000, lyrics: null }));
    await readVideoSong(gateway as never, S, true);
    expect(gateway).toHaveBeenCalledWith(`/music/videos/song?source_id=${S}`);
    request.mockResolvedValue({ url: 'https://r2.test/x' });
    expect(await getOwnAudio({ request } as never, S)).toEqual({ url: 'https://r2.test/x' });
    const recordListen = jest.fn(async () => undefined), getAsset = jest.fn(), urls: string[] = [];
    const player = createMusicPlayer({ getAsset, getOwnAudio: id => getOwnAudio({ request } as never, id), recordListen, setAudioMode: async () => undefined, subscribeAppState: () => () => undefined, onState: () => undefined,
        factory: url => { urls.push(url); return { isLoaded: true, duration: 30, play() {}, pause() {}, seekTo: async () => undefined, remove() {}, addListener: () => ({ remove() {} }) }; } });
    for (const input of [{ ownSourceId: S }, { fileUri: 'file:///cache/picked' }]) { await player.load({ songId: '', jobId: '', start: 0, end: 5, ...input }); await player.play(); player.pause(); }
    player.dispose();
    expect(urls).toEqual(['https://r2.test/x', 'file:///cache/picked']);
    expect([getAsset.mock.calls.length, recordListen.mock.calls.length]).toEqual([0, 0]);
});
