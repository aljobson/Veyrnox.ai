import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Library from '../src/app/(app)/(tabs)/library';
import { editsUsing } from '../src/lib/editsUsing';

const mockMedia = { listJobs: jest.fn(), getJob: jest.fn(), getAsset: jest.fn() };
const mockPush = jest.fn();
const mockBlur: (() => void)[] = [];
const mockApi = { request: jest.fn(async () => { throw new Error('offline'); }) };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
// Keeps each focus cleanup, so a test can leave the tab while the screen stays mounted.
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: mockPush }),
    useFocusEffect: (cb: any) => require('react').useEffect(() => { const leave = cb(); if (leave) mockBlur.push(leave); return leave; }, [cb]) }));
const mockPlayer = { addListener: () => ({ remove: jest.fn() }), pause: jest.fn(), play: jest.fn(), replaceAsync: jest.fn().mockResolvedValue(undefined), muted: true };
jest.mock('expo-video', () => ({ useVideoPlayer: () => mockPlayer }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('../src/lib/videoPoster', () => ({ clearPosters: jest.fn(), posterFor: jest.fn().mockResolvedValue(null) }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {},
    appCache: { read: async () => null, swr: async ({ fetcher, onData }: any) => { onData(await fetcher()); return { meta: null }; } } }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), mediaApi: () => mockMedia, fetchAllCatalog: async () => [], fetchCatalogCached: async () => {} }));
jest.mock('../src/components/LibraryItem', () => ({ LibraryItem: (props: any) => jest.requireActual('react').createElement('mock-item', props) }));
jest.mock('../src/components/SwipeToDelete', () => ({ SwipeToDelete: (props: any) => props.children }));
jest.mock('react-native/Libraries/Lists/FlatList', () => ({ __esModule: true, default: (props: any) => {
    const React = require('react'); const { View } = require('react-native');
    return React.createElement(View, null, ...props.data.map((item: any) => React.createElement(View, { key: item.job_id }, props.renderItem({ item }))));
} }));
jest.mock('../src/lib/editsUsing', () => ({ editsUsing: jest.fn(), deleteConfirmMessage: () => '' }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.StyleSheet, RN.ActivityIndicator];

let root: Root, alert: jest.SpyInstance, finish: (count: number) => void;
const item = () => root.container.queryAll(n => n.type === 'mock-item')[0];
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks(); mockBlur.length = 0;
    alert = jest.spyOn(RN.Alert, 'alert').mockImplementation(() => {});
    mockMedia.listJobs.mockResolvedValue({ jobs: [{ job_id: 'a', state: 'succeeded', has_asset: true, credits: 3, model_id: 'm', created_at: '2026-10-28' }], next: null });
    jest.mocked(editsUsing).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    root = createRoot();
    await act(async () => root.render(<Library />));
});
afterEach(async () => { await act(async () => root.unmount()); alert.mockRestore(); jest.useRealTimers(); });

test('asks once the edits are checked', async () => {
    await act(async () => item().props.onDelete());
    await act(async () => finish(0));
    expect(alert).toHaveBeenCalledTimes(1);
});
test('does not ask after the person has left the tab', async () => {
    await act(async () => item().props.onDelete());
    await act(async () => mockBlur.forEach(leave => leave()));
    await act(async () => finish(0));
    expect(alert).not.toHaveBeenCalled();
});
test('a saved song is opened in Songs and not deleted here', async () => {
    mockMedia.listJobs.mockResolvedValue({ jobs: [{ job_id: 'b', state: 'succeeded', has_asset: true, credits: 3, model_id: 'm', created_at: '2026-10-28', output_kind: 'audio', music_song: { id: 's1', trashed: false } }], next: null });
    await act(async () => root.unmount()); root = createRoot();
    await act(async () => root.render(<Library />));
    expect(item().props.job.job_id).toBe('b');
    expect(item().props.onDelete).toBeUndefined();
    await act(async () => item().props.onOpenSong());
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/music/[id]', params: { id: 's1' } });
});
