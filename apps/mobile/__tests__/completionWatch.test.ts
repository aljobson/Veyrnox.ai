const mockStore = new Map<string, string>();
let mockOwner: string | undefined = 'a';
jest.mock('expo-secure-store', () => ({ getItem: (key: string) => mockStore.get(key) ?? null, setItem: (key: string, value: string) => { mockStore.set(key, value); } }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => mockOwner, subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/haptics', () => ({ playSuccess: jest.fn() }));
jest.mock('../src/lib/milestoneHistory', () => ({ settleFirstMilestones: jest.fn(async () => {}) }));
import { ApiError, type ApiClient } from '../src/lib/api';
import { celebrateFinished, dropLocalSubmission, noteLocalSubmission, openSubmissions, resetCelebrations, settleMilestones } from '../src/lib/celebrate';
import { createCompletionWatch, WATCH_TICK_MS } from '../src/lib/completionWatch';
import { startCover, startGeneration, startStems } from '../src/lib/music/client';
import type { Job } from '../src/lib/media';
import { onCelebrate, type CelebrationEvent } from '../src/lib/veyMotion';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const GEN = uuid(1), TAKE_A = uuid(2), TAKE_B = uuid(3), SONG = uuid(4), VERSION = uuid(5);
const take = (ordinal: number, state: string, job_id: string) => ({ ordinal, label: ordinal === 1 ? 'A' : 'B', state, job_id,
    song_id: state === 'ready' ? SONG : null, version_id: state === 'ready' ? VERSION : null, error_code: null, audio_url: null });
const view = (state: string, a = 'ready', b = 'ready') => ({ id: GEN, state, model_id: 'suno', prompt: 'p', title: null, total_credits: 20,
    created_at: new Date().toISOString(), candidates: [take(1, a, TAKE_A), take(2, b, TAKE_B)] });
const accepted = { generation_id: GEN, state: 'queued', balance_after: 80, candidates: [
    { ordinal: 1, label: 'A', job_id: TAKE_A, state: 'queued' }, { ordinal: 2, label: 'B', job_id: TAKE_B, state: 'queued' }] };
let events: CelebrationEvent[], off: () => void, answers: Record<string, unknown>, clock: number;
const request = jest.fn(async (path: string) => {
    const key = Object.keys(answers).find(part => path.startsWith(part));
    if (!key) throw new ApiError(404, 'not_found');
    const value = answers[key];
    if (value instanceof Error) throw value;
    return value;
});
const api = { request } as unknown as ApiClient;
const watch = () => createCompletionWatch(api, () => clock);
const ready = () => events.map(event => ('ready' in event ? event.ready : undefined));
beforeEach(() => {
    mockOwner = 'a'; clock = 0; answers = {}; events = []; request.mockClear(); resetCelebrations();
    openSubmissions().forEach(entry => dropLocalSubmission(entry.jobId));
    settleMilestones({ creation: true, video: true });
    off = onCelebrate(event => { events.push(event); event.onShown(); });
});
afterEach(() => { events.forEach(event => event.onDone()); off(); });

test('a finished song is celebrated once, with both takes, and opens the song', async () => {
    answers['/api/v1/music/generations'] = accepted;
    await startGeneration(api, uuid(9), 'key-12345678');
    answers = { [`/api/v1/music/generations/${GEN}`]: view('running', 'running', 'running') };
    const w = watch();
    await w.tick();
    expect(events).toHaveLength(0);
    answers = { [`/api/v1/music/generations/${GEN}`]: view('succeeded') };
    clock += WATCH_TICK_MS; await w.tick();
    expect(ready()).toEqual([expect.objectContaining({ jobId: GEN, mime: 'audio/mpeg', count: 2, credits: 20, target: { pathname: '/music/[id]', params: { id: SONG } } })]);
    clock += 60_000; await w.tick();
    expect(events).toHaveLength(1);
    expect(openSubmissions()).toHaveLength(0);
});
test('Home never celebrates a take of a song a second time, before or after the song', async () => {
    const row = (job_id: string, state: Job['state']): Job => ({ job_id, state, credits: 10, model_id: 'suno', has_asset: true, created_at: new Date().toISOString() });
    const load = async () => ({ mime_type: 'audio/mpeg' });
    noteLocalSubmission(GEN, { source: 'song', members: [TAKE_A, TAKE_B] });
    celebrateFinished([row(TAKE_A, 'running')], load);
    celebrateFinished([row(TAKE_A, 'succeeded')], load);
    await new Promise(resolve => setImmediate(resolve));
    expect(events).toHaveLength(0);
    answers = { [`/api/v1/music/generations/${GEN}`]: view('succeeded') };
    await watch().tick();
    celebrateFinished([row(TAKE_B, 'running')], load);
    celebrateFinished([row(TAKE_B, 'succeeded')], load);
    await new Promise(resolve => setImmediate(resolve));
    expect(events).toHaveLength(1);
});
test('one take that arrived is a win without a price; none is not a win', async () => {
    noteLocalSubmission(GEN, { source: 'song', members: [TAKE_A, TAKE_B] });
    answers = { [`/api/v1/music/generations/${GEN}`]: view('partial', 'ready', 'refunded') };
    await watch().tick();
    expect(ready()).toEqual([expect.objectContaining({ count: 1, credits: null })]);
    resetCelebrations(); events.length = 0;
    noteLocalSubmission(GEN, { source: 'song', members: [TAKE_A, TAKE_B] });
    answers = { [`/api/v1/music/generations/${GEN}`]: view('refunded', 'refunded', 'refunded') };
    await watch().tick();
    expect(events).toHaveLength(0);
    expect(openSubmissions()).toHaveLength(0);
});
test('covers and stems are registered by the request layer, so every screen gets them', async () => {
    answers = { '/api/v1/music/songs/': accepted };
    await startCover(api, SONG, uuid(9), 'key-12345678');
    answers = { '/api/v1/music/songs/': { request_id: uuid(6), job_id: uuid(7), state: 'queued' } };
    await startStems(api, SONG, uuid(9), 'key-12345678');
    expect(openSubmissions().map(entry => [entry.jobId, entry.source])).toEqual([[GEN, 'song'], [uuid(6), 'stems']]);
});
test('a finished job is celebrated from any screen; a failed one is left alone', async () => {
    noteLocalSubmission('done'); noteLocalSubmission('bad');
    answers = { '/api/v1/jobs/done/asset': { url: 'https://x/y.png', mime_type: 'image/png' }, '/api/v1/jobs/done': { state: 'succeeded', credits: 5, model_id: 'm' },
        '/api/v1/jobs/bad': { state: 'failed', credits: 5, model_id: 'm', refunded: true } };
    await watch().tick();
    expect(ready()).toEqual([expect.objectContaining({ jobId: 'done', url: 'https://x/y.png', credits: 5 })]);
    expect(openSubmissions()).toHaveLength(0);
});
test('a lost connection keeps the submission and reads it again later, not at once', async () => {
    noteLocalSubmission('slow');
    answers = { '/api/v1/jobs/slow': new ApiError(0, 'network') };
    const w = watch();
    await w.tick(); await w.tick();
    expect(request).toHaveBeenCalledTimes(1);
    clock += WATCH_TICK_MS; await w.tick();
    expect(request).toHaveBeenCalledTimes(2);
    expect(openSubmissions()).toHaveLength(1);
});
test('nothing is read for nobody, and an answer that arrives for another account celebrates nothing', async () => {
    noteLocalSubmission('one');
    let release!: (value: unknown) => void;
    request.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const running = watch().tick();
    mockOwner = 'b';
    release({ state: 'succeeded', credits: 5, model_id: 'm' });
    await running;
    expect(events).toHaveLength(0);
    mockOwner = undefined; request.mockClear();
    await watch().tick();
    expect(request).not.toHaveBeenCalled();
});
