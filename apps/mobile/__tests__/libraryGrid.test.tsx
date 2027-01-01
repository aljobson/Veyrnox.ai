import { tokensForScheme, VIVID_HUES, vividHue } from '../src/theme';
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Library from '../src/app/(app)/(tabs)/library';
import { ApiError } from '../src/lib/api';
import type { Job } from '../src/lib/media';
import { t } from '../src/lib/i18n';
import { markCreationDeleted, resetDeletedCreations } from '../src/lib/deletedCreations';
const mockApi = { request: jest.fn() };
let mockModality = 'text-to-image';
const mockMedia = { listJobs: jest.fn(), getJob: jest.fn(), getAsset: jest.fn() };
const mockPlayer = { addListener: () => ({ remove: jest.fn() }), pause: jest.fn(), play: jest.fn(), replaceAsync: jest.fn().mockResolvedValue(undefined), muted: true };
let mockAccountChanged: () => void;
let mockList: any;
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: jest.fn() }), useFocusEffect: (cb: any) => require('react').useEffect(cb, [cb]) }));
jest.mock('expo-video', () => ({ useVideoPlayer: () => mockPlayer }));
jest.mock('expo-image', () => ({ Image: (props: any) => require('react').createElement(require('react-native').View, { ...props, testID: 'media-image' }) }));
jest.mock('../src/lib/videoPoster', () => ({ clearPosters: jest.fn(), posterFor: jest.fn().mockResolvedValue(null) }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: (cb: any) => { mockAccountChanged = cb; return () => {}; }, appCache: { read: async () => null, swr: async ({ fetcher, onData }: any) => { const page = await fetcher(); onData(page); return { meta: null }; } } }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), mediaApi: () => mockMedia, fetchAllCatalog: async () => [], fetchCatalogCached: async (cb: any) => cb([{ id: 'm', name: 'Model', modality: mockModality }]) }));
jest.mock('react-native/Libraries/Lists/FlatList', () => ({ __esModule: true, default: (props: any) => {
    mockList = props; const React = require('react'); const { View } = require('react-native');
    return React.createElement(View, null, props.ListHeaderComponent, ...props.data.map((item: Job) => React.createElement(View, { key: item.job_id }, props.renderItem({ item }))), props.ListFooterComponent);
} }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.StyleSheet, RN.ActivityIndicator];
let root: Root;
const row = (id: string, state: Job['state'] = 'queued'): Job => ({ job_id: id, state, credits: 3, model_id: 'm', created_at: '2026-10-28', has_asset: state === 'succeeded' });
const file = { url: 'https://file', mime_type: 'image/png', asset_expires_at: '2099-01-01' };
const text = (value: string) => root.container.queryAll(n => n.children.includes(value));
async function tick(ms = 3000) { await act(async () => { await jest.advanceTimersByTimeAsync(ms); }); }
const OLDER = { before: 'date', before_id: 'a' };
// A first page shorter than a block reads the next one by itself: `older` answers that read.
async function render(rows: Job[] = [row('a')], older?: () => Promise<unknown>) {
    mockMedia.listJobs.mockResolvedValueOnce({ jobs: rows, next: older ? OLDER : null });
    if (older) mockMedia.listJobs.mockImplementationOnce(older);
    await act(async () => root.render(<Library />));
}
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks(); resetDeletedCreations();
    mockModality = 'text-to-image'; mockApi.request.mockReset().mockImplementation(async (path: string) => {
        if (path.endsWith('/shapes')) return { shapes: [] };
        throw new Error('offline');
    });
    Object.defineProperty(RN.AppState, 'currentState', { configurable: true, value: 'active' });
    mockMedia.getJob.mockResolvedValue({ state: 'succeeded', credits: 3, model_id: 'm' }); mockMedia.getAsset.mockResolvedValue(file); root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });
test('Library destinations use vivid navigation cards while media remains untouched', async () => {
    await render();
    const fills = new Set(VIVID_HUES.map(hue => vividHue(hue, 'dark').fill));
    expect(root.container.queryAll(node => fills.has(RN.StyleSheet.flatten(node.props.style)?.backgroundColor)).length).toBeGreaterThanOrEqual(2);
});
test('grid is default; visible completed image requests one link with generated attribution', async () => {
    const image = row('a', 'succeeded'); await render([image]); expect(mockList.numColumns).toBe(2);
    await act(async () => { mockList.onViewableItemsChanged({ viewableItems: [{ item: image }] }); mockList.onViewableItemsChanged({ viewableItems: [{ item: image }] }); });
    expect(mockMedia.getAsset).toHaveBeenCalledTimes(1); expect(text(t('libraryCreate.generated')).length).toBeGreaterThan(0);
    expect(root.container.queryAll(n => n.props.testID === 'media-image').length).toBeGreaterThan(0);
});
test('held lookup displays Under review', async () => {
    const image = row('a', 'succeeded'); mockMedia.getAsset.mockRejectedValue(new ApiError(404, 'held')); await render([image]);
    await act(async () => mockList.onViewableItemsChanged({ viewableItems: [{ item: image }] }));
    expect(text(t('library.status.held')).length).toBeGreaterThan(0);
});
test('a queued job on page two resolves through its asset endpoint without refreshing the list', async () => {
    await render([row('a', 'succeeded')], async () => ({ jobs: [row('b')], next: null }));
    await tick(); expect(mockMedia.getAsset).toHaveBeenCalledWith('b'); expect(mockMedia.listJobs).toHaveBeenCalledTimes(2);
    expect(mockList.data.find((j: Job) => j.job_id === 'b')).toMatchObject({ state: 'succeeded', has_asset: true, asset_expires_at: '2099-01-01' });
});
test('none is retried next tick and resolves automatically', async () => {
    mockMedia.getAsset.mockRejectedValueOnce(new Error('not yet')); await render(); await tick(); await tick();
    expect(mockMedia.getAsset).toHaveBeenCalledTimes(2); expect(mockList.data[0].has_asset).toBe(true);
});
test('a 60 second cooldown sends no lookup and does not trigger the twenty-failure banner', async () => {
    mockMedia.getAsset.mockRejectedValueOnce(new ApiError(429, 'rate_limited', { retryAfterSeconds: 60 })); await render(); await tick();
    await tick(57000); expect(mockMedia.getAsset).toHaveBeenCalledTimes(1); expect(text(t('libraryCreate.unreachable'))).toHaveLength(0);
    await tick(); expect(mockMedia.getAsset).toHaveBeenCalledTimes(2); expect(mockList.data[0].has_asset).toBe(true);
});
test('twenty failing ticks stop requests; Retry resumes; account change stops and clears', async () => {
    mockMedia.getJob.mockRejectedValue(new Error('offline')); await render(); await tick(60000);
    expect(text(t('libraryCreate.unreachable'))).toHaveLength(1); expect(mockMedia.getJob).toHaveBeenCalledTimes(20);
    await tick(6000); expect(mockMedia.getJob).toHaveBeenCalledTimes(20);
    const retry = root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === t('recovery.retry'))[0];
    await act(async () => retry.props.onClick({ nativeEvent: {} })); await tick(); expect(mockMedia.getJob).toHaveBeenCalledTimes(21);
    await act(async () => mockAccountChanged()); await tick(6000); expect(mockMedia.getJob).toHaveBeenCalledTimes(21);
    expect(text(t('libraryCreate.generated'))).toHaveLength(0);
});
test('failed Show older is visible with Retry', async () => {
    await render([], () => Promise.reject(new Error('offline'))); expect(text(t('libraryCreate.olderFailed'))).toHaveLength(1);
});
test('a listed succeeded row with no file says unavailable immediately', async () => {
    await render([{ ...row('a', 'succeeded'), has_asset: false }]);
    expect(text(t('library.fileUnavailable'))).toHaveLength(1); expect(mockMedia.getAsset).not.toHaveBeenCalled();
});
const noRetention = () => {
    expect(text(t('library.fileUnavailable'))).toHaveLength(0);
    expect(text(t('library.keptDefault'))).toHaveLength(0);
    expect(root.container.queryAll(n => n.children.some(c => typeof c === 'string' && /File expires|Retention ended/.test(c)))).toHaveLength(0);
};
test.each([undefined, '2099-01-01'])('a promoted row hides retention until its pending lookup returns a file (%s)', async asset_expires_at => {
    let resolve!: (value: { url: string; mime_type: string; asset_expires_at?: string }) => void;
    mockMedia.getAsset.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    await render(); await tick();
    expect(mockList.data[0].state).toBe('succeeded'); noRetention();
    await act(async () => resolve({ ...file, asset_expires_at }));
    if (!asset_expires_at) expect(text(t('library.keptDefault'))).toHaveLength(1);
    else expect(root.container.queryAll(n => n.children.some(c => typeof c === 'string' && c.startsWith('File expires')))).toHaveLength(1);
    expect(text(t('library.fileUnavailable'))).toHaveLength(0);
});
test('a promoted row has no retention line during cooldown or after a failed lookup, then shows the file notice', async () => {
    mockMedia.getAsset.mockRejectedValueOnce(new ApiError(429, 'rate_limited', { retryAfterSeconds: 60 }))
        .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ url: file.url, mime_type: file.mime_type });
    await render(); await tick(); noRetention();
    await tick(57_000); noRetention(); expect(mockMedia.getAsset).toHaveBeenCalledTimes(1);
    await tick(); noRetention(); expect(mockMedia.getAsset).toHaveBeenCalledTimes(2);
    await tick(); expect(text(t('library.keptDefault'))).toHaveLength(1);
});
test.each(['refresh', 'older'] as const)('a replacement list row establishes retention after %s', async source => {
    mockMedia.getAsset.mockRejectedValue(new Error('offline'));
    await render([row('a')], () => Promise.reject(new Error('offline'))); await tick(); noRetention();
    mockMedia.listJobs.mockResolvedValueOnce({ jobs: [{ ...row('a', 'succeeded'), has_asset: false }], next: null });
    const retry = root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === t('recovery.retry'))[0];
    await act(async () => source === 'refresh' ? mockList.onRefresh() : retry.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(text(t('library.fileUnavailable'))).toHaveLength(1);
});
test('account change clears retention uncertainty for the same id', async () => {
    mockMedia.getAsset.mockRejectedValue(new Error('offline')); await render(); await tick(); noRetention();
    const refresh = mockList.onRefresh; await act(async () => mockAccountChanged());
    mockMedia.listJobs.mockResolvedValueOnce({ jobs: [{ ...row('a', 'succeeded'), has_asset: false }], next: null });
    await act(async () => refresh()); expect(text(t('library.fileUnavailable'))).toHaveLength(1);
});
test('one Library timer updates the mounted notice to urgent and is cleared on unmount', async () => {
    const intervals = jest.spyOn(globalThis, 'setInterval');
    const clear = jest.spyOn(globalThis, 'clearInterval');
    const date = new Date(Date.now() + 7 * 86_400_000 + 30_000);
    await render([{ ...row('a', 'succeeded'), asset_expires_at: date.toISOString() }]);
    const notice = () => root.container.queryAll(n => n.children.some(c => typeof c === 'string' && c.startsWith('File expires')))[0];
    const before = RN.StyleSheet.flatten(notice().props.style).color;
    await tick(60_000); expect(before).toBe(tokensForScheme('light').textTertiary);
    expect(RN.StyleSheet.flatten(notice().props.style).color).toBe(tokensForScheme('light').danger);
    const timerIndex = intervals.mock.calls.findIndex(([, ms]) => ms === 60_000);
    expect(timerIndex).toBeGreaterThanOrEqual(0);
    const timer = intervals.mock.results[timerIndex].value;
    await act(async () => root.unmount()); expect(clear).toHaveBeenCalledWith(timer);
    intervals.mockRestore(); clear.mockRestore();
});

test('QA-E2: a 429 on the first page keeps Try again visible, disabled for Retry-After, then loads again', async () => {
    mockMedia.listJobs.mockRejectedValueOnce(new ApiError(429, 'rate_limited', { retryAfterSeconds: 5 }));
    await act(async () => root.render(<Library />));
    const retry = () => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === t('recovery.retry'))[0];
    expect(text(t('library.loadError')).length).toBeGreaterThan(0);
    expect(retry().props.accessibilityState.disabled).toBe(true);
    await tick(4000); expect(retry().props.accessibilityState.disabled).toBe(true);
    await tick(1500); expect(retry().props.accessibilityState.disabled).toBe(false);
    mockMedia.listJobs.mockResolvedValueOnce({ jobs: [row('a')], next: null });
    await act(async () => retry().props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(mockMedia.listJobs).toHaveBeenCalledTimes(2); expect(text(t('library.loadError'))).toHaveLength(0);
});
test('a plain server error leaves Try again enabled at once', async () => {
    mockMedia.listJobs.mockRejectedValueOnce(new ApiError(500, 'server_error'));
    await act(async () => root.render(<Library />));
    const retry = root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === t('recovery.retry'))[0];
    expect(retry.props.accessibilityState.disabled).toBe(false);
});
test('songs and sounds filter apart, and a song in the Music Trash is not listed', async () => {
    mockModality = 'text-to-audio';
    const audio = (id: string, over: Partial<Job>): Job => ({ ...row(id, 'succeeded'), output_kind: 'audio', ...over });
    await render([audio('song', { model_id: 'ace-step', music_song: { id: 's1', trashed: false } }), audio('effect', { model_id: 'elevenlabs-sfx-v2' }),
        audio('gone', { model_id: 'ace-step', music_song: { id: 's2', trashed: true } })]);
    const press = (label: string) => act(async () => root.container.queryAll(n => n.props.accessibilityLabel === label && n.props.onClick)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    const listed = () => mockList.data.map((j: Job) => j.job_id);
    expect(listed()).toEqual(['song', 'effect']);
    await press(t('library.type.music')); expect(listed()).toEqual(['song']);
    await press(t('library.type.sound')); expect(listed()).toEqual(['effect']);
});
test('only trashed songs reads as an empty Library, not as filters that hide things', async () => {
    await render([{ ...row('gone', 'succeeded'), output_kind: 'audio', music_song: { id: 's', trashed: true } }]);
    expect(mockList.data).toHaveLength(0);
    expect(mockList.ListEmptyComponent.type.name).toBe('LibraryEmpty');
});
test('switching to an empty type filter and back keeps today first after older pages load', async () => {
    const today = [row('today-running', 'running'), row('today-done', 'succeeded')];
    let deliver!: (page: unknown) => void;
    await render(today, () => new Promise(resolve => { deliver = resolve; }));
    const press = (label: string) => act(async () => root.container.queryAll(n => n.props.accessibilityLabel === label && n.props.onClick)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    await press(t('library.type.music'));
    expect(mockList.data).toHaveLength(0);
    // Older pages load while an empty filtered list is shown.
    await act(async () => deliver({ jobs: [{ ...row('nov-10', 'succeeded'), created_at: '2026-11-10' }], next: null }));
    await press(t('library.type.all'));
    expect(mockList.data.map((j: Job) => j.job_id)).toEqual(['today-running', 'today-done', 'nov-10']);
});

test('Portrait measures a loaded older video that has no viewable id, then shows it', async () => {
    mockModality = 'text-to-video';
    const today = { ...row('today', 'succeeded'), video_width: 1920, video_height: 1080 };
    let deliver!: (page: unknown) => void;
    await render([today], () => new Promise(resolve => { deliver = resolve; }));
    const press = (label: string) => act(async () => root.container.queryAll(n => n.props.accessibilityLabel === label && n.props.onClick)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    await press(t('library.type.video')); await press(t('videoShape.portrait'));
    expect(mockList.data).toHaveLength(0);
    let finish!: (value: unknown) => void;
    mockApi.request.mockImplementation(async (path: string) => {
        if (path.endsWith('/shapes')) return new Promise(resolve => { finish = resolve; });
        throw new Error('offline');
    });
    const shapeCalls = () => mockApi.request.mock.calls.filter(([path]) => path.endsWith('/shapes'));
    await act(async () => deliver({ jobs: [{ ...row('older', 'succeeded'), created_at: '2026-11-10' }], next: null }));
    expect(mockList.data).toHaveLength(0);
    expect(shapeCalls()).toHaveLength(1);
    expect(JSON.parse(shapeCalls()[0][1].body).job_ids).toEqual(['older']);
    await act(async () => finish({ shapes: [{ job_id: 'older', width: 1080, height: 1920 }] }));
    expect(mockList.data.map((j: Job) => j.job_id)).toEqual(['older']);
    await press(t('videoShape.all')); await press(t('videoShape.portrait'));
    expect(shapeCalls()).toHaveLength(1);
});

test('Library retries a failed shape batch only after pull-to-refresh completes', async () => {
    mockModality = 'text-to-video';
    const video = row('video', 'succeeded');
    mockApi.request.mockRejectedValue(new Error('offline'));
    await render([video]);
    await act(async () => mockList.onViewableItemsChanged({ viewableItems: [{ item: video }] }));
    const shapeCalls = () => mockApi.request.mock.calls.filter(([path]) => path.endsWith('/shapes'));
    expect(shapeCalls()).toHaveLength(1);
    let finish!: (page: { jobs: Job[]; next: null }) => void, refreshed!: Promise<void>;
    mockMedia.listJobs.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await act(async () => { refreshed = mockList.onRefresh(); });
    expect(shapeCalls()).toHaveLength(1);
    await act(async () => { finish({ jobs: [video], next: null }); await refreshed; });
    expect(shapeCalls()).toHaveLength(2);
    await tick(60_000);
    expect(shapeCalls()).toHaveLength(2);
});

const askToDelete = async () => {
    const alert = jest.spyOn(RN.Alert, 'alert').mockImplementation(() => {});
    const card = root.container.queryAll(n => typeof n.props.onAccessibilityAction === 'function')[0];
    await act(async () => card.props.onAccessibilityAction({ nativeEvent: { actionName: 'delete' } }));
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    alert.mockRestore();
    return buttons;
};
test('deleting a creation asks first, then removes it from the Library', async () => {
    await render([row('a', 'succeeded')]);
    const buttons = await askToDelete();
    expect(mockApi.request).not.toHaveBeenCalledWith('/api/v1/jobs/a', expect.anything());
    mockApi.request.mockResolvedValueOnce({ deleted: true });
    await act(async () => buttons.find(b => b.style === 'destructive')?.onPress?.());
    expect(mockApi.request).toHaveBeenCalledWith('/api/v1/jobs/a', { method: 'DELETE' });
    expect(mockList.data).toHaveLength(0);
});
test('a refused delete keeps the creation and says why', async () => {
    await render([row('a', 'succeeded')]);
    const buttons = await askToDelete();
    mockApi.request.mockRejectedValueOnce(new ApiError(409, 'used_by_post'));
    await act(async () => buttons.find(b => b.style === 'destructive')?.onPress?.());
    expect(mockList.data).toHaveLength(1);
    expect(text(t('deleteCreation.aPublishpostusesthisfileRemove')).length).toBeGreaterThan(0);
});
test('a creation still being made, or failed with no file, offers no delete', async () => {
    await render([row('a', 'running'), row('b', 'failed')]);
    expect(root.container.queryAll(n => typeof n.props.onAccessibilityAction === 'function')).toHaveLength(0);
});
test('a creation deleted on its own screen leaves the mounted Library', async () => {
    await render([row('a', 'succeeded'), row('b', 'succeeded')]);
    await act(async () => { await markCreationDeleted('a'); });
    expect(mockList.data.map((job: Job) => job.job_id)).toEqual(['b']);
});
test('deleting a song that is playing stops it', async () => {
    mockModality = 'text-to-audio';
    mockMedia.getAsset.mockResolvedValue({ url: 'https://file', mime_type: 'audio/mpeg', asset_expires_at: '2099-01-01' });
    const song = row('a', 'succeeded');
    await render([song]);
    await act(async () => mockList.onViewableItemsChanged({ viewableItems: [{ item: song }] }));
    const play = root.container.queryAll(n => n.props.accessibilityLabel === t('cinemaBrowse.play') && typeof n.props.onClick === 'function')[0];
    await act(async () => play.props.onClick({ stopPropagation() {} }));
    expect(mockPlayer.play).toHaveBeenCalled();
    const buttons = await askToDelete();
    mockApi.request.mockResolvedValueOnce({ deleted: true });
    mockPlayer.pause.mockClear();
    await act(async () => buttons.find(b => b.style === 'destructive')?.onPress?.());
    expect(mockPlayer.pause).toHaveBeenCalled();
});
const button = (label: string) => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label && typeof n.props.onClick === 'function')[0];
const inFilterRow = (node: any): boolean => !!node && (node.props?.accessibilityLabel === t('library.filter.type') || inFilterRow(node.parent));
test('the layout and preview controls sit beside the title, not at the end of the filter row', async () => {
    await render();
    for (const label of [t('library.view.list'), t('cinemaUpload.pause')]) {
        expect(button(label)).toBeTruthy();
        expect(inFilterRow(button(label))).toBe(false);
        // Drawn as an icon: the word is spoken, not shown.
        expect(text(label)).toHaveLength(0);
    }
    expect(inFilterRow(button(t('library.type.favourites')) ?? text(t('library.type.favourites'))[0])).toBe(true);
});
test('the two icon buttons keep a full tap target and do not touch', async () => {
    await render();
    const [pause, layout] = [t('cinemaUpload.pause'), t('library.view.list')].map(button);
    for (const control of [pause, layout]) expect(RN.StyleSheet.flatten(control.props.style)).toMatchObject({ minWidth: 44, minHeight: 44 });
    let row = layout.parent;
    while (row && RN.StyleSheet.flatten(row.props.style)?.flexDirection !== 'row') row = row.parent;
    expect(RN.StyleSheet.flatten(row!.props.style).gap).toBeGreaterThan(0);
});
test('the layout button switches to rows and then offers the grid', async () => {
    await render();
    await act(async () => button(t('library.view.list')).props.onClick({ nativeEvent: {} }));
    expect(mockList.numColumns).toBe(1);
    await act(async () => button(t('library.view.grid')).props.onClick({ nativeEvent: {} }));
    expect(mockList.numColumns).toBe(2);
});
