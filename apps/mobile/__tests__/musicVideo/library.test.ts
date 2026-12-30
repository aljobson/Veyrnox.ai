import { filterJobs } from '../../src/lib/libraryView';
import { inFlightIds, mergePage, appendPage } from '../../src/lib/libraryPoll';
import type { Job } from '../../src/lib/media';
import { collapseMusicVideos, jobHref, libraryItems, withoutShots } from '../../src/lib/music/video/library';
import { findJoinedVideo } from '../../src/lib/music/video/jobLookup';
import { describeVideo } from '../../src/lib/music/video/shared';
import { outcomeLines, shotNames, timeText } from '../../src/lib/music/video/text';
import { buildStoryboard, LOOKS } from '../../src/lib/music/video/shared';
import { createTranslator, rawText, LOCALE_CODES, CATALOGS, t } from '../../src/lib/i18n';
import { libraryFacts } from '../../src/components/music/video/VideoStatus';
import { probeVideos } from '../../src/lib/music/video/useVideosAvailable';
import { pickUp, recentCreations } from '../../src/lib/explore';
import { ApiError } from '../../src/lib/api';
import { ID, joinRefunded, shot, video } from '../fixtures/musicVideo';
import type { VideoGateway } from '../../src/lib/music/video/types';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
jest.mock('../../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: {} }) }));
const row = (part: 'join' | 'shot', ordinal: number | null, state: Job['state'], over: Partial<Job> = {}): Job => ({ job_id: `${part}${ordinal ?? ''}`, state, credits: 7, model_id: part === 'join' ? 'editor-server-render' : 'veo-3.1-lite-kie', created_at: '2026-12-01', has_asset: state === 'succeeded', music_video: { id: ID(9), part, ordinal, song_title: 'Salt' }, ...over });
const plain: Job = { job_id: 'p', state: 'succeeded', credits: 1, model_id: 'm', created_at: '2026-11-30', has_asset: true };
const all = { state: 'all', kind: 'all', favourites: null } as const;

test('a press is one card in the place of its first row, with the jobs it stands for', () => {
    const cards = collapseMusicVideos([row('shot', 2, 'running'), row('shot', 1, 'succeeded'), row('join', null, 'queued'), plain]);
    expect(cards.map(c => c.job_id)).toEqual(['join', 'p']);
    expect(cards[0]).toMatchObject({ state: 'running', member_ids: ['shot2', 'shot1', 'join'] });
    expect(collapseMusicVideos([plain])).toEqual([plain]);
});
test('a press split over two pages of the list is still one card', () => {
    const first = [row('shot', 2, 'succeeded')], older = [row('shot', 1, 'succeeded'), row('join', null, 'failed', { refunded: true })];
    expect(collapseMusicVideos(first)).toHaveLength(1);
    const rows = appendPage(mergePage([], first), older);
    expect(collapseMusicVideos(rows).map(c => c.job_id)).toEqual(['join']);
});
test('its card is a video for the filter, running and not queued, and never the refunded state of its join', () => {
    const [card] = collapseMusicVideos([row('join', null, 'queued'), row('shot', 1, 'running')]);
    expect(filterJobs([card], { ...all, kind: 'video' }, new Map())).toHaveLength(1);
    expect(filterJobs([card], { ...all, kind: 'image' }, new Map())).toHaveLength(0);
    expect(filterJobs([card], { ...all, state: 'running' }, new Map())).toHaveLength(1);
    expect(filterJobs([card], { ...all, state: 'queued' }, new Map())).toHaveLength(0);
    expect(collapseMusicVideos([row('join', null, 'failed', { refunded: true })])[0].refunded).toBe(false);
    expect(filterJobs([card], { ...all, favourites: ['shot1'] }, new Map())).toHaveLength(1);
});
test('Library reads one job for a video, not one for each shot', () => {
    expect(inFlightIds(collapseMusicVideos([row('join', null, 'queued'), row('shot', 1, 'running'), row('shot', 2, 'queued')]))).toEqual(['join']);
});
test('Home opens a video on its own screen and counts shots as no creations', () => {
    const rows = [row('shot', 1, 'succeeded'), row('join', null, 'queued'), plain], cards = collapseMusicVideos(rows);
    expect(jobHref(pickUp(cards)!.job)).toEqual({ pathname: '/music/videos/[id]', params: { id: ID(9) } });
    expect(recentCreations(cards, 5).map(j => j.job_id)).toEqual(['p']);
    expect(withoutShots(rows).map(j => j.job_id)).toEqual(['join', 'p']);
    expect(jobHref(plain)).toEqual({ pathname: '/job/[id]', params: { id: 'p' } });
});

test('a card that only a shot stands for claims no file of the video, on Home or in Library', () => {
    const [card] = collapseMusicVideos([row('shot', 1, 'succeeded'), row('shot', 2, 'running')]);
    expect(card).toMatchObject({ has_asset: false, refunded: false });
    expect(recentCreations([card], 5)).toEqual([]);
    expect(filterJobs([card], { ...all, state: 'succeeded' }, new Map())).toEqual([]);
    expect(filterJobs([card], all, new Map())).toHaveLength(1);
    expect(pickUp([card])).toBeNull();
    expect(jobHref(card).pathname).toBe('/music/videos/[id]');
});
test('the first-creation check counts a joined video as a clip, and a shot as nothing', async () => {
    const settle = jest.fn();
    jest.resetModules();
    jest.doMock('../../src/lib/celebrate', () => ({ captureCelebrationAccount: () => 1, isCelebrationAccountCurrent: () => true, milestonesOpen: () => true, isLocalSubmission: () => false, settleMilestones: settle }));
    for (const [jobs, expected] of [[[row('shot', 1, 'succeeded')], { creation: false, video: false }], [[row('join', null, 'succeeded')], { creation: true, video: true }]] as const) {
        jest.resetModules();
        const { settleFirstMilestones } = require('../../src/lib/milestoneHistory');
        await settleFirstMilestones({ request: async () => ({ jobs, next: null }) }, []);
        expect(settle).toHaveBeenLastCalledWith(expected);
    }
});

const pages = (...answers: unknown[]): VideoGateway => (async () => { const next = answers.shift(); if (next instanceof Error) throw next; return next; }) as VideoGateway;
describe('which video a job joins', () => {
    test('found on the first page, or on an older one', async () => {
        expect(await findJoinedVideo(pages({ videos: [joinRefunded()], next_before: null }), ID(8))).toEqual({ kind: 'video', id: ID(9) });
        const other = video({ id: ID(5), join: { job_id: ID(6), state: 'succeeded', refunded: false } });
        expect(await findJoinedVideo(pages({ videos: [other], next_before: ID(5) }, { videos: [joinRefunded()], next_before: null }), ID(8))).toEqual({ kind: 'video', id: ID(9) });
    });
    test('none only when the whole list was read', async () => {
        expect(await findJoinedVideo(pages({ videos: [], next_before: null }), ID(8))).toEqual({ kind: 'none' });
        expect(await findJoinedVideo(pages({ videos: [], next_before: ID(5) }, new ApiError(502, 'x')), ID(8))).toEqual({ kind: 'unknown' });
        expect(await findJoinedVideo(pages({ nonsense: true }), ID(8))).toEqual({ kind: 'unknown' });
        expect(await findJoinedVideo((async () => ({ videos: [], next_before: String(Math.random()) })) as VideoGateway, ID(8))).toEqual({ kind: 'unknown' });
    });
    test('unknown when it takes too long', async () => {
        expect(await findJoinedVideo((() => new Promise(() => undefined)) as VideoGateway, ID(8), 5)).toEqual({ kind: 'unknown' });
    });
});
test('the switch is read from a route that costs nothing, and only its own two answers count', async () => {
    const probe = (error: unknown) => probeVideos({ request: () => Promise.reject(error) });
    expect(await probe(new ApiError(400, 'invalid_request'))).toBe('on');
    expect(await probe(new ApiError(404, 'music_video_unavailable'))).toBe('off');
    for (const error of [new ApiError(0, 'network'), new ApiError(401, 'x'), new ApiError(429, 'rate_limited'), new ApiError(503, 'x'), new ApiError(404, 'not_found'), new ApiError(400, 'consent_declined')]) expect(await probe(error)).toBe('unknown');
    const { getMusicVideoSong } = require('../../../../lib/musicVideoApi.js');
    const call = jest.fn();
    const ask = async (flags: string) => { const r: Response = await getMusicVideoSong(new Request('https://veyrnox.test/api/v1/music/videos/song', { headers: { 'x-veyrnox-auth-id': ID(1) } }), { env: { APP_RUNTIME_FLAGS: flags }, call }); return new ApiError(r.status, (await r.json()).error); };
    expect(await probe(await ask('{"musicVideo":true}'))).toBe('on');
    expect(await probe(await ask('{}'))).toBe('off');
    expect(call).not.toHaveBeenCalled();
});
describe('words', () => {
    test('a refunded join says exactly what was refunded and what stays charged', () => {
        const d = describeVideo(joinRefunded());
        expect(outcomeLines(d)).toEqual([t('app.music.video.out.joinFailed'), t('app.music.video.out.kept', { shots: 'Shot 1, Shot 2' })]);
        expect(libraryFacts(joinRefunded(), d)).toMatch(/Charged in total: 41 Credits · Refunded in total: 27 Credits/);
    });
    test('names, times and lists', () => {
        expect(shotNames([1, 3])).toBe('Shot 1, Shot 3');
        expect([0, 5_000, 65_400, 600_000].map(timeText)).toEqual(['0:00.0', '0:05.0', '1:05.4', '10:00.0']);
        expect(outcomeLines(describeVideo(video({ shots: [shot(1, { state: 'failed', refunded: false }), shot(2)] })))).toEqual([t('app.music.video.out.shotsPending', { shots: 'Shot 1' })]);
    });
    test('no look is put into shot text, and no display mark reaches it, in any language', () => {
        for (const code of LOCALE_CODES) {
            const tr = createTranslator(code, CATALOGS), words = (k: string, v?: Record<string, string | number>) => rawText(tr.t(k, v));
            const shots = buildStoryboard(words, { lyrics: 'a line\nanother line', part: { startMs: 0, lengthSeconds: 30, aspect: '9:16', resolution: '720p', durationMs: 60_000 } });
            expect(shots).toHaveLength(4);
            for (const text of shots) { expect(text).not.toMatch(/[⁨⁩]/); expect(text).not.toContain('app.music'); for (const look of LOOKS) expect(text).not.toContain(tr.t(`app.music.video.look.${look}.text`)); }
        }
    });
});
test('no screen of music video holds a price or a credit amount', () => {
    const fs = require('fs'), path = require('path');
    const src = path.join(__dirname, '../../src');
    const files = ['lib/music/video', 'components/music/video', 'app/(app)/music/videos'].flatMap(dir => fs.readdirSync(path.join(src, dir)).map((f: string) => path.join(src, dir, f)));
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) {
        const text: string = fs.readFileSync(file, 'utf8');
        expect([file, /credits\(\s*\d/.test(text), /_credits\s*[-+*/](?!\/)/.test(text), /(credits|price|total)\w*\s*[:=]\s*\d{2,}/i.test(text)]).toEqual([file, false, false, false]);
    }
});
test('the Library list still groups a music video into one card, and leaves out a song in Trash', () => {
    const song = (job_id: string, trashed: boolean) => ({ ...plain, job_id, music_song: { id: `song-${job_id}`, trashed } });
    const rows = [row('shot', 1, 'succeeded'), row('join', null, 'queued'), song('kept', false), song('binned', true)];
    expect(libraryItems(rows).map(c => c.job_id)).toEqual([...collapseMusicVideos(rows.slice(0, 2)).map(c => c.job_id), 'kept']);
});
