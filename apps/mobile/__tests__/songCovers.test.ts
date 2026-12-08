import type { ApiClient } from '../src/lib/api';
import { COVER_LINKS_PER_LOAD, coverJobs, forgetCoverLinks, loadSongCovers, parseCoverLink } from '../src/lib/music/songCovers';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOW = 1_000_000;
let request: jest.Mock;
let api: ApiClient;
const link = (job: string) => ({ url: `https://r2.example/${job}.png`, mime_type: 'image/png', expires_in: 900 });
const routes = (covers: readonly Record<string, unknown>[], asset: (job: string) => unknown = link) => request.mockImplementation(async (path: string) => {
    if (path.includes('library-tabs')) return { ok: true, images: [], covers };
    const job = /jobs\/([^/]+)\/asset/.exec(path)?.[1];
    if (!job) throw new Error(`unexpected ${path}`);
    const body = asset(job);
    if (body instanceof Error) throw body;
    return body;
});
beforeEach(() => { forgetCoverLinks(); request = jest.fn(); api = { request } as unknown as ApiClient; });
const assetCalls = () => request.mock.calls.filter(([path]) => String(path).includes('/asset')).length;

test('maps each song with a cover to its signed image link', async () => {
    routes([{ song_id: id(1), job_id: id(11) }, { song_id: id(2), job_id: id(12) }]);
    const covers = await loadSongCovers(api, [id(1), id(3)], NOW);
    expect([...covers]).toEqual([[id(1), `https://r2.example/${id(11)}.png`]]);
    expect(assetCalls()).toBe(1);
});

test('signs at most the per-load cap, in screen order', async () => {
    const songs = Array.from({ length: COVER_LINKS_PER_LOAD + 5 }, (_, n) => id(n + 1));
    routes(songs.map((song, n) => ({ song_id: song, job_id: id(100 + n) })));
    const covers = await loadSongCovers(api, songs, NOW);
    expect(covers.size).toBe(COVER_LINKS_PER_LOAD);
    expect(covers.has(songs[0]!)).toBe(true);
    expect(covers.has(songs[COVER_LINKS_PER_LOAD]!)).toBe(false);
});

test('reuses a link that is still fresh instead of signing again', async () => {
    routes([{ song_id: id(1), job_id: id(11) }]);
    await loadSongCovers(api, [id(1)], NOW);
    await loadSongCovers(api, [id(1)], NOW + 5 * 60_000);
    expect(assetCalls()).toBe(1);
    await loadSongCovers(api, [id(1)], NOW + 14.5 * 60_000);
    expect(assetCalls()).toBe(2);
});

test('a link that fails or is not an image leaves that song on the waveform tile', async () => {
    routes([{ song_id: id(1), job_id: id(11) }, { song_id: id(2), job_id: id(12) }, { song_id: id(3), job_id: id(13) }],
        job => job === id(11) ? new Error('rate_limited') : job === id(12) ? { ...link(job), mime_type: 'audio/mpeg' } : link(job));
    const covers = await loadSongCovers(api, [id(1), id(2), id(3)], NOW);
    expect([...covers.keys()]).toEqual([id(3)]);
});

test('ignores malformed cover rows', () => {
    expect([...coverJobs([{ song_id: id(1), job_id: 'nope' }, { song_id: 5, job_id: id(2) }, { song_id: id(3), job_id: id(4) }])]).toEqual([[id(3), id(4)]]);
});

test('parseCoverLink refuses non-https and expired links', () => {
    expect(parseCoverLink({ ...link('a'), url: 'http://x/a.png' }, NOW)).toBeNull();
    expect(parseCoverLink({ ...link('a'), expires_in: 0 }, NOW)).toBeNull();
    expect(parseCoverLink(link('a'), NOW)).toEqual({ url: 'https://r2.example/a.png', expiresAt: NOW + 900_000 });
});
