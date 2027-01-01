import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Library from '../src/app/(app)/(tabs)/library';
import type { Job } from '../src/lib/media';
import { MAX_PLAYING, MAX_REMEMBERED } from '../src/lib/libraryPreviews';
import { resetDeletedCreations } from '../src/lib/deletedCreations';

const mockDrawn = jest.fn();
jest.mock('../src/components/LibraryItem', () => ({ LibraryItem: (props: any) => { mockDrawn(props); return null; } }));
const mockApi = { request: jest.fn() };
const mockMedia = { listJobs: jest.fn(), getJob: jest.fn(), getAsset: jest.fn() };
const mockListeners: Record<string, (event: any) => void> = {};
const mockPlayer = { duration: 90, currentTime: 0, addListener: (name: string, fn: any) => { mockListeners[name] = fn; return { remove: jest.fn() }; }, pause: jest.fn(), play: jest.fn(), replaceAsync: jest.fn(async () => undefined), muted: true };
let mockList: any;
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
const mockRouter = { push: jest.fn() };
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => mockRouter, useFocusEffect: (cb: any) => require('react').useEffect(cb, [cb]) }));
jest.mock('expo-video', () => ({ useVideoPlayer: () => mockPlayer }));
jest.mock('expo-image', () => ({ Image: () => null }));
const mockPosters = new Map<string, { id: string }>();
jest.mock('../src/lib/videoPoster', () => ({ clearPosters: jest.fn(), posterFor: jest.fn(async (id: string) => { if (!mockPosters.has(id)) mockPosters.set(id, { id }); return mockPosters.get(id); }) }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {}, appCache: { read: async () => null, swr: async ({ fetcher, onData }: any) => { onData(await fetcher()); return { meta: null }; } } }));
const mockModels = [{ id: 'v', name: 'Film', modality: 'text-to-video' }, { id: 'a', name: 'Song', modality: 'text-to-music' }];
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), mediaApi: () => mockMedia, fetchAllCatalog: async () => [], fetchCatalogCached: async (cb: any) => cb(mockModels) }));
jest.mock('react-native/Libraries/Lists/FlatList', () => ({ __esModule: true, default: (props: any) => {
    mockList = props; const React = require('react'); const { View } = require('react-native');
    return React.createElement(View, null, ...props.data.map((item: Job) => React.createElement(React.Fragment, { key: item.job_id }, props.renderItem({ item }))));
} }));

let root: Root;
const row = (id: string, model_id = 'v'): Job => ({ job_id: id, state: 'succeeded', credits: 3, model_id, created_at: '2026-10-28', has_asset: true });
const last = (id: string) => mockDrawn.mock.calls.map(call => call[0]).filter(props => props.job.job_id === id).pop();
const drawnIds = () => [...new Set(mockDrawn.mock.calls.map(call => call[0].job.job_id))];
const show = (items: Job[]) => act(async () => mockList.onViewableItemsChanged({ viewableItems: items.map(item => ({ item })) }));
async function open(rows: Job[]) { mockMedia.listJobs.mockResolvedValue({ jobs: rows, next: null }); await act(async () => root.render(<Library />)); }
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks(); resetDeletedCreations();
    Object.defineProperty(RN.AppState, 'currentState', { configurable: true, value: 'active' });
    mockApi.request.mockImplementation(async (path: string) => path.endsWith('/shapes') ? { shapes: [] } : Promise.reject(new Error('offline')));
    mockMedia.getAsset.mockImplementation(async (id: string) => ({ url: `https://assets.example/${id}`, mime_type: id.startsWith('s') ? 'audio/mpeg' : 'video/mp4', asset_expires_at: '2099-01-01' }));
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });

test('a screen full of videos plays three, and the rest keep their picture', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => row(`v${i}`));
    await open(rows); await show(rows);
    expect(rows.filter(job => last(job.job_id).media.moving)).toHaveLength(MAX_PLAYING);
    expect(last('v0').media.poster).toEqual({ id: 'v0' });
});
test('a video past its keep-until date takes no place from one that can play', async () => {
    const rows = Array.from({ length: 6 }, (_, i) => row(`v${i}`)).map((job, i) => i > 0 && i < 5 ? { ...job, asset_expires_at: '2020-01-01' } : job);
    await open(rows); await show(rows);
    expect(rows.filter(job => last(job.job_id).media.moving).map(job => job.job_id)).toEqual(['v0', 'v5']);
});
test('scrolling back up brings a dropped picture back without blanking the one beside it', async () => {
    const rows = Array.from({ length: MAX_REMEMBERED + 10 }, (_, i) => row(`v${i}`));
    await open(rows);
    for (let i = 0; i < rows.length; i += 10) await show(rows.slice(i, i + 10));
    expect(last('v9').media.link).toBeUndefined();
    expect(last('v10').media.link).toBeDefined();
    await show([rows[9], rows[10]]);
    expect(last('v9').media.poster).toEqual({ id: 'v9' });
    expect(last('v10').media.poster).toEqual({ id: 'v10' });
});
test('a picture that arrives for one creation redraws that row only', async () => {
    const rows = [row('v0'), row('v1'), row('v2')];
    await open(rows); await show([rows[0]]);
    mockDrawn.mockClear();
    await show([rows[0], rows[1]]);
    expect(drawnIds()).toEqual(['v1']);
});
test('a playing song redraws no other row as the seconds pass', async () => {
    const rows = [row('s0', 'a'), row('v1')];
    await open(rows); await show(rows);
    await act(async () => last('s0').media.audio.toggle());
    expect(last('s0').media.audio.playing).toBe(true);
    mockDrawn.mockClear();
    await act(async () => { mockListeners.timeUpdate({ currentTime: 1 }); mockListeners.timeUpdate({ currentTime: 1.5 }); });
    expect(drawnIds().filter(id => id !== 's0')).toEqual([]);
});
