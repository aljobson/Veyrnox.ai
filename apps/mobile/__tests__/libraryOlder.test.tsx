import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Library from '../src/app/(app)/(tabs)/library';
import type { Job } from '../src/lib/media';
import { OLDER_PAGES_PER_BLOCK, OLDER_PAGE_SIZE } from '../src/lib/useOlderBlocks';
import { resetDeletedCreations } from '../src/lib/deletedCreations';
import { t } from '../src/lib/i18n';

const mockApi = { request: jest.fn() };
const mockMedia = { listJobs: jest.fn(), getJob: jest.fn(), getAsset: jest.fn() };
const mockPlayer = { addListener: () => ({ remove: jest.fn() }), pause: jest.fn(), play: jest.fn(), replaceAsync: jest.fn(async () => undefined), muted: true };
const mockRouter = { push: jest.fn() };
let mockList: any;
let mockAccountChanged: () => void;
jest.mock('../src/components/LibraryItem', () => ({ LibraryItem: () => null }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => mockRouter, useFocusEffect: (cb: any) => require('react').useEffect(cb, [cb]) }));
jest.mock('expo-video', () => ({ useVideoPlayer: () => mockPlayer }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('../src/lib/videoPoster', () => ({ clearPosters: jest.fn(), posterFor: jest.fn(async () => null) }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: (cb: any) => { mockAccountChanged = cb; return () => {}; }, appCache: { read: async () => null, swr: async ({ fetcher, onData }: any) => { onData(await fetcher()); return { meta: null }; } } }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), mediaApi: () => mockMedia, fetchAllCatalog: async () => [], fetchCatalogCached: async (cb: any) => cb([]) }));
jest.mock('react-native/Libraries/Lists/FlatList', () => ({ __esModule: true, default: (props: any) => {
    mockList = props; const React = require('react'); const { View } = require('react-native');
    return React.createElement(View, null, ...props.data.map((item: Job) => React.createElement(React.Fragment, { key: item.job_id }, props.renderItem({ item }))), props.data.length ? null : props.ListEmptyComponent, props.ListFooterComponent);
} }));

let root: Root;
// The account's whole history, newest first, served the way GET /api/v1/jobs pages it.
let history: Job[];
const creation = (n: number, kind: 'image' | 'audio' | 'video' = 'image'): Job => ({
    job_id: `${kind}-${n}`, state: 'succeeded', credits: 3, model_id: kind === 'audio' ? 'ace-step' : 'm', output_kind: kind, created_at: '2026-12-01', has_asset: true,
});
const account = (size: number, songEvery = 0) => Array.from({ length: size }, (_, n) => creation(n, songEvery && n % songEvery === songEvery - 1 ? 'audio' : 'image'));
function serve(cursor?: { before_id: string } | null, limit = 24) {
    const from = cursor ? history.findIndex(job => job.job_id === cursor.before_id) + 1 : 0;
    const jobs = history.slice(from, from + limit);
    return { jobs, next: jobs.length === limit ? { before: 'date', before_id: jobs[limit - 1].job_id } : null };
}
const button = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && n.props.accessibilityRole === 'button')[0];
const says = (value: string) => root.container.queryAll(n => n.children.includes(value)).length > 0;
const press = (label: string) => act(async () => root.container.queryAll(n => n.props.accessibilityLabel === label && n.props.onClick)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const scrollToEnd = () => act(async () => { mockList.onEndReached(); });
const ids = () => mockList.data.map((job: Job) => job.job_id);
const olderReads = () => mockMedia.listJobs.mock.calls.filter(([cursor]) => cursor).length;
async function open(rows: Job[]) { history = rows; await act(async () => root.render(<Library />)); }

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks(); resetDeletedCreations();
    Object.defineProperty(RN.AppState, 'currentState', { configurable: true, value: 'active' });
    mockApi.request.mockImplementation(async (path: string) => path.endsWith('/shapes') ? { shapes: [] } : Promise.reject(new Error('offline')));
    mockMedia.listJobs.mockReset().mockImplementation(async (cursor, limit) => serve(cursor, limit));
    mockMedia.getAsset.mockRejectedValue(new Error('offline'));
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });

test('each scroll to the end adds 20 older creations, newest first, until there are none', async () => {
    await open(account(70));
    expect(ids()).toHaveLength(20);
    await scrollToEnd(); expect(ids()).toHaveLength(40);
    await scrollToEnd(); expect(ids()).toHaveLength(60);
    await scrollToEnd(); expect(ids()).toEqual(history.map(job => job.job_id));
    expect(button(t('library.older'))).toBeUndefined();
});
test('choosing Songs fills the first 20 by itself, and scrolling brings 20 more songs', async () => {
    await open(account(600, 12));
    await press(t('library.type.music'));
    expect(ids()).toHaveLength(20);
    expect(ids().every((id: string) => id.startsWith('audio-'))).toBe(true);
    await scrollToEnd(); expect(ids()).toHaveLength(40);
    await scrollToEnd(); expect(ids()).toHaveLength(50);
    expect(button(t('library.older'))).toBeUndefined();
});
test('while it is still looking it does not say that nothing matches', async () => {
    await open(account(60));
    let answer!: () => void;
    mockMedia.listJobs.mockImplementationOnce((cursor, limit) => new Promise(resolve => { answer = () => resolve(serve(cursor, limit)); }));
    await press(t('library.type.music'));
    expect(says(t('library.noMatchOlder'))).toBe(false); expect(says(t('library.noMatch'))).toBe(false);
    await act(async () => answer());
    expect(says(t('library.noMatch'))).toBe(true);
});
test('leaving between two reads stops them, and does not say that nothing matches', async () => {
    await open(account(200));
    let answer!: () => void;
    mockMedia.listJobs.mockImplementationOnce((cursor, limit) => new Promise(resolve => { answer = () => resolve(serve(cursor, limit)); }));
    await press(t('library.type.music'));
    const turn = (state: RN.AppStateStatus) => act(async () => jest.mocked(RN.AppState.addEventListener).mock.calls.forEach(([event, listener]) => { if (event === 'change') listener(state); }));
    await turn('background'); await act(async () => answer());
    expect(olderReads()).toBe(1); expect(says(t('library.noMatchOlder'))).toBe(false);
    await turn('active');
    expect(olderReads()).toBe(4); expect(says(t('library.noMatch'))).toBe(true);
});
test('a filter that matches nothing stops reading a very long account, and the button reads on', async () => {
    await open(account(24 + OLDER_PAGE_SIZE * (OLDER_PAGES_PER_BLOCK + 2)).concat(creation(9999, 'audio')));
    await press(t('library.type.music'));
    expect(olderReads()).toBe(OLDER_PAGES_PER_BLOCK);
    expect(says(t('library.noMatchOlder'))).toBe(true);
    await scrollToEnd(); expect(olderReads()).toBe(OLDER_PAGES_PER_BLOCK);
    await press(t('library.older'));
    expect(ids()).toEqual(['audio-9999']);
});
test('a failed read stops and waits for Try again, however often the end is reached', async () => {
    await open(account(100));
    mockMedia.listJobs.mockRejectedValueOnce(new Error('offline'));
    await scrollToEnd();
    expect(ids()).toHaveLength(24); expect(says(t('libraryCreate.olderFailed'))).toBe(true);
    await scrollToEnd(); await scrollToEnd(); expect(olderReads()).toBe(1);
    await press(t('recovery.retry'));
    expect(says(t('libraryCreate.olderFailed'))).toBe(false); expect(ids()).toHaveLength(44);
});
test('one read at a time: reaching the end again or changing filter while a page is loading asks for nothing twice', async () => {
    await open(account(300, 12));
    let answer!: () => void;
    mockMedia.listJobs.mockImplementationOnce((cursor, limit) => new Promise(resolve => { answer = () => resolve(serve(cursor, limit)); }));
    await scrollToEnd(); await scrollToEnd();
    await press(t('library.type.music')); await scrollToEnd();
    expect(olderReads()).toBe(1);
    await act(async () => answer());
    expect(ids()).toHaveLength(20);
    const cursors = mockMedia.listJobs.mock.calls.map(([cursor]) => cursor?.before_id);
    expect(new Set(cursors).size).toBe(cursors.length);
});
test('coming back to the Library does not read the older pages again', async () => {
    await open(account(200, 12));
    await press(t('library.type.music'));
    expect(ids()).toHaveLength(16);
    const reads = olderReads();
    history = [creation(1000, 'audio'), ...history];
    await act(async () => mockList.onRefresh());
    expect(ids()).toHaveLength(17); expect(ids()[0]).toBe('audio-1000');
    expect(olderReads()).toBe(reads); expect(button(t('library.older'))).toBeUndefined();
});
test('so much new that the loaded creations no longer meet the first page: reading starts again below it', async () => {
    await open(account(60)); await scrollToEnd(); await scrollToEnd();
    expect(ids()).toHaveLength(60);
    history = [...Array.from({ length: 30 }, (_, n) => creation(2000 + n)), ...history];
    await act(async () => mockList.onRefresh());
    await scrollToEnd(); await scrollToEnd();
    expect(new Set(ids()).size).toBe(90);
});
test('the last creation coming into view also asks, for a block that filled without making the list taller', async () => {
    await open(account(100));
    await act(async () => mockList.onViewableItemsChanged({ viewableItems: [{ item: mockList.data[19] }] }));
    expect(ids()).toHaveLength(40);
});
test('a shape filter measures what it has loaded before it reads another page', async () => {
    await open(Array.from({ length: 120 }, (_, n) => creation(n, 'video')));
    let finish!: (value: unknown) => void;
    mockApi.request.mockImplementation(async (path: string) => path.endsWith('/shapes') ? new Promise(resolve => { finish = resolve; }) : Promise.reject(new Error('offline')));
    await press(t('library.type.video')); await press(t('videoShape.portrait'));
    expect(olderReads()).toBe(0);
    const batch = () => JSON.parse(mockApi.request.mock.calls.filter(([path]) => path.endsWith('/shapes')).pop()![1].body).job_ids as string[];
    for (let i = 0; i < 2; i++) await act(async () => finish({ shapes: batch().map(job_id => ({ job_id, width: 1080, height: 1920 })) }));
    expect(ids()).toHaveLength(20); expect(olderReads()).toBe(0);
});
test('a shape filter that cannot measure stops at once, and Try again measures before it reads', async () => {
    await open(Array.from({ length: 120 }, (_, n) => creation(n, 'video')));
    mockApi.request.mockRejectedValue(new Error('offline'));
    await press(t('library.type.video')); await press(t('videoShape.portrait'));
    await scrollToEnd();
    expect(olderReads()).toBe(0); expect(says(t('libraryCreate.olderFailed'))).toBe(true);
    mockApi.request.mockImplementation(async (path: string, options: { body: string }) => path.endsWith('/shapes')
        ? { shapes: JSON.parse(options.body).job_ids.map((job_id: string) => ({ job_id, width: 1080, height: 1920 })) } : Promise.reject(new Error('offline')));
    await press(t('recovery.retry'));
    expect(ids()).toHaveLength(20); expect(olderReads()).toBe(0);
});
test('going back to a filter starts again at its first block', async () => {
    await open(account(200)); await scrollToEnd(); await scrollToEnd(); expect(ids()).toHaveLength(60);
    await press(t('library.type.image')); await press(t('library.type.all'));
    expect(ids()).toHaveLength(20);
});
test('another account starts from its own first block', async () => {
    await open(account(100)); await scrollToEnd(); expect(ids()).toHaveLength(40);
    const refresh = mockList.onRefresh;
    await act(async () => mockAccountChanged());
    history = Array.from({ length: 50 }, (_, n) => creation(5000 + n));
    await act(async () => refresh());
    expect(ids()).toHaveLength(20); expect(ids()[0]).toBe('image-5000');
});
