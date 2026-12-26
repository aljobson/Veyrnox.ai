import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import YourWinsScreen from '../src/app/(app)/wins';
import { t } from '../src/lib/i18n';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import type { Job } from '../src/lib/media';
import type { YourWins } from '../src/lib/yourWins';

const mockPush = jest.fn();
const mockListJobs = jest.fn();
const mockApi = {};
let mockData: YourWins | null = null;
jest.mock('../src/lib/useYourWins', () => ({ useYourWins: () => ({ data: mockData, loading: false }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), mediaApi: () => ({ listJobs: () => mockListJobs() }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: mockPush }) }));
jest.mock('../src/components/JobThumb', () => ({
    useAssetLinks: () => ({}),
    JobThumb: ({ jobId }: { jobId: string }) => require('react').createElement(require('react-native').View, { testID: `thumb-${jobId}` }),
}));

const period = (total: number) => ({ creations: { total, by_type: { image: total, video: 0, audio: 0, other: 0 } }, video_seconds: 65, credits_used: 1234, posts: 2, views: null });
const job = (id: string, extra: Partial<Job> = {}): Job => ({ job_id: id, state: 'succeeded', credits: 3, model_id: 'm', created_at: '2026-12-20', has_asset: true, ...extra });
let root: Root;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    root = createRoot();
    mockData = { ok: true, week_start: '2026-12-21T00:00:00Z', week: period(3), all: period(42), milestones: [] };
    mockListJobs.mockResolvedValue({ jobs: [], next: null });
});
afterEach(async () => { await act(async () => root.unmount()); resetCacheUser(); });
const draw = async () => { await act(async () => root.render(<YourWinsScreen />)); };
const byId = (id: string) => root.container.queryAll((n) => n.props.testID === id);
const thumbs = () => root.container.queryAll((n) => String(n.props.testID).startsWith('thumb-')).map((n) => n.props.testID);
const says = (words: string) => root.container.queryAll((n) => n.children.includes(words)).length > 0;
const button = (label: string) => root.container.queryAll((n) => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label)[0];
const press = (label: string) => act(async () => { button(label).props.onClick({ nativeEvent: {} }); });

test('the totals and the credits stand together at the top', async () => {
    await draw();
    const hero = byId('wins-hero')[0];
    for (const words of ['3', '1,234', t('wins.creations'), t('wins.credits'), t('wins.video'), t('wins.posts')]) {
        expect(hero.queryAll((n) => n.children.includes(words)).length).toBeGreaterThan(0);
    }
});

test('the newest finished creations show as pictures, eight at most, and open', async () => {
    const many = Array.from({ length: 10 }, (_, i) => job(`j${i}`));
    mockListJobs.mockResolvedValue({ jobs: [job('held', { held: true }), job('running', { state: 'running' }), job('gone', { has_asset: false }), { ...many[0], label: 'Red fox' }, ...many.slice(1)], next: null });
    await draw();
    expect(thumbs()).toEqual(many.slice(0, 8).map((j) => `thumb-${j.job_id}`));
    await press('Red fox');
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/job/[id]', params: { id: 'j0' } });
    await press(t('wins.openLibrary'));
    expect(mockPush).toHaveBeenLastCalledWith('/library');
});

test.each([['there are none', () => mockListJobs.mockResolvedValue({ jobs: [], next: null })], ['the list fails', () => mockListJobs.mockRejectedValue(new Error('offline'))]])('no picture row when %s, and the figures stay', async (_name, arrange) => {
    arrange();
    await draw();
    expect(says(t('wins.latest'))).toBe(false);
    expect(byId('wins-hero')).toHaveLength(1);
});

test('a picture without a name says its model and its place in the row', async () => {
    mockListJobs.mockResolvedValue({ jobs: [job('a', { model_name: 'Nano Banana' }), job('b', { model_name: 'Nano Banana' }), job('c')], next: null });
    await draw();
    for (const [i, words] of ['Nano Banana 1', 'Nano Banana 2', `${t('wins.latest')} 3`].entries()) {
        await press(words);
        expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/job/[id]', params: { id: ['a', 'b', 'c'][i] } });
    }
});

test('one account never sees the pictures of the account before it', async () => {
    await bindCacheUser('first');
    mockListJobs.mockResolvedValue({ jobs: [job('mine')], next: null });
    await draw();
    expect(thumbs()).toEqual(['thumb-mine']);
    mockListJobs.mockRejectedValue(new Error('offline'));
    await act(async () => { await bindCacheUser('second'); });
    expect(mockListJobs).toHaveBeenCalledTimes(2);
    expect(thumbs()).toEqual([]);
});
