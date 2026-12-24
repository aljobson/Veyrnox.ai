import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { startingSong } from '../../../../app/veyrnox/_lib/music/video/startingSong.mjs';
import { useVideoForm } from '../../src/lib/music/video/useVideoForm';
import { loadVideoDraft, readVideoDraft, readVideoIdea, type DraftSong, type VideoDraft } from '../../src/lib/music/video/drafts';
import { ApiError } from '../../src/lib/api';
import type { MusicSongRow } from '../../src/lib/music/types';
import type { VideoAccount } from '../../src/lib/music/video/useVideoAccount';
import { ID } from '../fixtures/musicVideo';

const mockFiles = new Map<string, string>();
let mockReset: (() => void)[];
const mockList = jest.fn(), mockGet = jest.fn(), mockRead = jest.fn();
jest.mock('../../src/lib/appCache', () => { mockReset = []; return { getCacheUser: () => 'owner', subscribeCacheUser: (fn: () => void) => { mockReset.push(fn); return () => {}; },
    userDocStorage: { get: async (key: string) => mockFiles.get(key) ?? null, set: async (key: string, value: string) => { mockFiles.set(key, value); }, remove: async (key: string) => { mockFiles.delete(key); } } }; });
jest.mock('../../src/lib/music/client', () => ({ listSongs: (...args: unknown[]) => mockList(...args), getSong: (...args: unknown[]) => mockGet(...args) }));
jest.mock('../../src/lib/music/video/client', () => ({ ...jest.requireActual('../../src/lib/music/video/client'), readVideoSong: (...args: unknown[]) => mockRead(...args) }));
jest.mock('../../src/lib/music/video/pressStorage', () => ({ videoPressStore: () => ({ bought: () => false }) }));
const old = { id: ID(1), version_id: ID(2), title: 'Paper Lanterns', audio_url: `/api/v1/jobs/${ID(3)}/asset`, created_at: '2026-12-07T09:00:00.000Z' } as MusicSongRow;
const newest = { ...old, id: ID(4), version_id: ID(5), title: 'Neon Rain', created_at: '2026-12-07T10:00:00.000Z' };
const songOf = (song: MusicSongRow): DraftSong => ({ songId: song.id, versionId: song.version_id!, jobId: ID(3), title: song.title });
const draft: VideoDraft = { song: songOf(old), part: { startMs: 0, lengthSeconds: 15, aspect: '9:16', resolution: '720p' }, lookId: null, look: 'Edited look', mvMode: 'story', character: 'My character', lyricGuide: true, board: { shots: ['My shot', 'My next shot'], edited: [true, true] } };
const who = { account: 'owner', gateway: jest.fn(), api: {} } as unknown as VideoAccount;
let root: Root, form: ReturnType<typeof useVideoForm>;
function Harness({ initialSong = null }: { initialSong?: string | null }) { form = useVideoForm(who, initialSong, songOf); return null; }
async function mount(saved: VideoDraft | null = draft, initialSong: string | null = null) {
    if (saved) mockFiles.set('music-video-draft.owner', JSON.stringify({ owner: 'owner', draft: saved }));
    await act(async () => root.render(<Harness initialSong={initialSong} />));
}
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockReset.forEach(fn => fn()); mockFiles.clear(); jest.clearAllMocks(); root = createRoot();
    mockList.mockReset().mockResolvedValue([old, newest]); mockGet.mockResolvedValue(old);
    mockRead.mockReset().mockResolvedValue({ durationMs: 60000, lyrics: null });
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

test.each([
    ['legacy draft', [old, newest], draft, false],
    ['recent draft', [newest], { ...draft, savedAt: newest.created_at! }, true],
    ['no songs', [], draft, true],
    ['unplayable songs', [{ ...newest, audio_url: null }, { ...newest, version_id: null }], draft, true],
    ['undated newest', [{ ...newest, created_at: undefined }], { ...draft, savedAt: old.created_at! }, true],
] as const)('startingSong: %s', (_name, songs, saved, resumeDraft) => {
    expect(startingSong<{ version_id?: string | null; audio_url?: string | null; created_at?: string | null }, DraftSong>({ songs, draft: saved })?.resumeDraft).toBe(resumeDraft);
});
test('newest beats legacy draft without overwriting it; a person edit then persists', async () => {
    await mount();
    expect(form.song?.title).toBe('Neon Rain');
    expect(mockList).toHaveBeenCalledTimes(1); expect(mockList).toHaveBeenCalledWith(who.api, { limit: 50 });
    expect(JSON.parse(mockFiles.get('music-video-draft.owner')!).draft).toEqual(draft);
    await act(async () => form.setLook('Person edit'));
    expect(readVideoDraft('owner')).toMatchObject({ song: { title: 'Neon Rain' }, look: 'Person edit' });
});
test('an untouched resumed draft keeps savedAt and a subsequently ready newer song wins', async () => {
    mockList.mockResolvedValueOnce([old]);
    await mount({ ...draft, savedAt: old.created_at! });
    expect(form.song?.title).toBe('Paper Lanterns');
    expect(readVideoDraft('owner')?.savedAt).toBe(old.created_at);
    await act(async () => root.unmount()); root = createRoot();
    await act(async () => root.render(<Harness />));
    expect(form.song?.title).toBe('Neon Rain');
    expect((await loadVideoDraft('owner'))?.song.title).toBe('Paper Lanterns');
});
test('list failure resumes the draft and retains the picker error', async () => {
    mockList.mockRejectedValue(new ApiError(503, 'unavailable'));
    await mount();
    expect(form.song?.title).toBe('Paper Lanterns');
    expect(form.initialSongList?.error?.status).toBe(503);
});
test('Change song clears the initial list; an explicit pick saves the chosen form', async () => {
    await mount(); await act(async () => form.changeSong());
    expect(form.initialSongList).toBeUndefined();
    await act(async () => form.choose(songOf(newest)));
    expect(readVideoDraft('owner')?.song.title).toBe('Neon Rain');
});
test('explicit initialSong wins without a list call or draft write', async () => {
    await mount(draft, old.id);
    expect(form.song?.title).toBe('Paper Lanterns'); expect(mockList).not.toHaveBeenCalled();
    expect(JSON.parse(mockFiles.get('music-video-draft.owner')!).draft).toEqual(draft);
});
test.each([404, 422])('automatic song refusal %s leaves the picker without an error', async status => {
    mockRead.mockRejectedValue(new ApiError(status, 'song_not_eligible'));
    await mount(); expect(form.song).toBeNull(); expect(form.songError).toBeNull();
});

test('a prompt entered before choosing a song survives selection and autosave', async () => {
    mockList.mockResolvedValue([]);
    await mount(null);
    await act(async () => form.setLook('Rain at dawn'));
    await act(async () => form.choose(songOf(old)));
    expect(form.look).toBe('Rain at dawn');
    expect(readVideoDraft('owner')?.look).toBe('Rain at dawn');
});

test('words with no song yet are kept for the next visit, until a song holds them', async () => {
    mockList.mockResolvedValue([]);
    await mount(null);
    await act(async () => form.setLook('Rain at dawn'));
    await act(async () => root.unmount()); root = createRoot();
    await mount(null);
    expect(readVideoIdea('owner')).toBe('Rain at dawn');
    await act(async () => form.setLook(readVideoIdea('owner')!));
    await act(async () => form.choose(songOf(old)));
    expect(readVideoDraft('owner')?.look).toBe('Rain at dawn');
    expect(readVideoIdea('owner')).toBeNull();
});

test.each([[false, 'Neon Rain'], [true, 'My take']])('a newer draft on the person\'s own audio resumes only while uploads are open: %s', async (open, title) => {
    const request = jest.fn().mockRejectedValue(new ApiError(400, open ? 'source_id_required' : 'feature_unavailable'));
    (who.api as unknown as { request: unknown }).request = request;
    await mount({ ...draft, song: { versionId: ID(9), songId: '', jobId: '', title: 'My take', own: true }, savedAt: '2026-12-08T10:00:00.000Z' });
    expect(form.song?.title).toBe(title);
    expect(form.songError).toBeNull();
    expect(readVideoDraft('owner')?.song.title).toBe('My take');
});
