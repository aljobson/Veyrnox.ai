import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import JobScreen from '../../src/app/(app)/job/[id]';
import { ApiError } from '../../src/lib/api';
import { bindCacheUser, resetCacheUser } from '../../src/lib/appCache';
import { mapAppLink } from '../../src/lib/appLinks';
import { jobRouteFromPush } from '../../src/lib/push';
import { waitForJob } from '../../src/lib/media';
import { t } from '../../src/lib/i18n';
import { ID, joinRefunded, video } from '../fixtures/musicVideo';

const mockRequest = jest.fn(), mockReplace = jest.fn(), mockPush = jest.fn();
const mockApi = { request: mockRequest };
const mockJob = ID(8);
jest.mock('../../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, Link: () => null, useLocalSearchParams: () => ({ id: mockJob }), useRouter: () => ({ replace: mockReplace, push: mockPush }),
    useFocusEffect: (cb: () => void) => require('react').useEffect(() => { mockEffects.set(cb, cb() as never); return () => { mockEffects.get(cb)?.(); mockEffects.delete(cb); }; }, [cb]) }));
const mockEffects = new Map<() => void, (() => void) | undefined>();
const leave = () => mockEffects.forEach((stop, cb) => { stop?.(); mockEffects.set(cb, undefined); });
const comeBack = () => mockEffects.forEach((_stop, cb) => mockEffects.set(cb, cb() as never));
jest.mock('expo-image', () => ({ Image: jest.requireActual('react-native').Image }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
jest.mock('../../src/components/JobProvenance', () => ({ JobProvenance: () => null }));
jest.mock('../../src/components/StemList', () => ({ StemList: () => null }));
jest.mock('../../src/components/InlineMedia', () => ({ InlineMedia: () => null }));
jest.mock('../../src/components/FacelessSoundCard', () => ({ FacelessSoundCard: () => null }));
jest.mock('../../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
jest.mock('../../src/lib/output', () => ({ saveOutput: jest.fn(), shareOutput: jest.fn() }));
jest.mock('../../src/lib/media', () => ({ ...jest.requireActual('../../src/lib/media'), waitForJob: jest.fn() }));
jest.mock('../../src/lib/celebrate', () => ({ ...jest.requireActual('../../src/lib/celebrate'), celebrateOutput: jest.fn(), afterCelebration: jest.fn() }));
jest.mock('../../src/lib/storeReview', () => ({ loadReviewAsk: async () => null }));
void [RN.View, RN.Text, RN.ScrollView, RN.Pressable];

let root: Root, n = 0;
const flush = async () => { for (let i = 0; i < 12; i++) await act(async () => { await Promise.resolve(); }); };
const words = () => root.container.queryAll(node => node.children.some(c => typeof c === 'string')).flatMap(node => node.children.filter((c): c is string => typeof c === 'string')).join('\n');
const claims = () => words().replace(t('musicVideo.joinUnsure'), '');
// Nothing on the page may say that credits came back.
const REFUND = /refunded\.|were refunded|returned|credits back|Refunded/i;
let refundSeen = false;
type Extra = { error_code?: string };
async function open(list: () => Promise<unknown>, job: Extra = { error_code: 'provider_timeout' }) {
    jest.mocked(waitForJob).mockImplementation(async (_media, _id, onState) => { onState('failed'); return 'failed'; });
    mockRequest.mockImplementation(async (path: string) => {
        if (path.startsWith('/api/v1/music/videos')) return list();
        if (path === `/api/v1/jobs/${mockJob}`) return { state: 'failed', model_id: 'editor-server-render', credits: 27, refunded: true, ...job };
        throw new ApiError(404, 'not_found');
    });
    await act(async () => root.render(<JobScreen />));
    await flush();
    if (REFUND.test(claims())) refundSeen = true;
}
beforeEach(async () => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; refundSeen = false; jest.clearAllMocks(); resetCacheUser(); await bindCacheUser(`job-${++n}`); root = createRoot(); });
afterEach(async () => { await act(async () => { root.unmount(); resetCacheUser(); }); jest.useRealTimers(); });

describe('every way to the job page of a refunded join leads to the same screen', () => {
    test('a notification and a link carry only the job id', () => {
        expect(jobRouteFromPush({ type: 'job', job_id: mockJob, state: 'failed' })).toBe(`/job/${mockJob}`);
        expect(mapAppLink(`https://veyrnox.ai/app/library/${mockJob}`)).toBe(`/job/${mockJob}`);
    });
    test.each(['provider_timeout', 'internal', 'user_cancelled', undefined])('found: the video opens instead, error %s', async error_code => {
        await open(async () => ({ videos: [joinRefunded()], next_before: null }), { error_code });
        expect(mockReplace).toHaveBeenCalledWith({ pathname: '/music/videos/[id]', params: { id: ID(9) } });
        expect(refundSeen).toBe(false);
    });
    test('found behind another screen: that screen is not replaced, and the video opens on return', async () => {
        let found: (v: unknown) => void = () => undefined;
        await open(() => new Promise(resolve => { found = resolve; }));
        await act(async () => leave());
        await act(async () => found({ videos: [joinRefunded()], next_before: null })); await flush();
        expect(mockReplace).not.toHaveBeenCalled();
        expect(claims()).not.toMatch(REFUND);
        await act(async () => comeBack()); await flush();
        expect(mockReplace).toHaveBeenCalledTimes(1);
    });
    test('found on an older page of the list', async () => {
        let page = 0;
        await open(async () => (page++ ? { videos: [joinRefunded()], next_before: null } : { videos: [video({ id: ID(5), join: { job_id: ID(6), state: 'succeeded', refunded: false } })], next_before: ID(5) }));
        expect(mockReplace).toHaveBeenCalledTimes(1);
        expect(refundSeen).toBe(false);
    });
    test.each(['provider_timeout', 'user_cancelled'])('the list cannot be read (%s): nothing is said of a refund, and it can be checked again', async error_code => {
        await open(async () => { throw new ApiError(502, 'temporarily_unavailable'); }, { error_code });
        expect(words()).toContain(t('musicVideo.joinUnsure'));
        expect(mockReplace).not.toHaveBeenCalled();
        expect(refundSeen).toBe(false);
        mockRequest.mockImplementation(async (path: string) => (path.startsWith('/api/v1/music/videos') ? { videos: [joinRefunded()], next_before: null } : { state: 'failed', model_id: 'editor-server-render', credits: 27, refunded: true, error_code }));
        const again = root.container.queryAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === t('job.checkAgain'))[0];
        await act(async () => again.props.onClick({ nativeEvent: {} }));
        await flush();
        expect(mockReplace).toHaveBeenCalledTimes(1);
    });
    test.each(['provider_timeout', 'user_cancelled'])('the list is slow (%s): nothing is said of a refund while it is read, nor after it gave up', async error_code => {
        jest.useFakeTimers();
        await open(() => new Promise(() => undefined), { error_code });
        expect(refundSeen).toBe(false);
        await act(async () => { jest.advanceTimersByTime(13_000); });
        await flush();
        expect(words()).toContain(t('musicVideo.joinUnsure'));
        expect(claims()).not.toMatch(REFUND);
    });
    test('the job record cannot be read after the job failed: nothing is said of a refund', async () => {
        await open(async () => ({ videos: [joinRefunded()], next_before: null }));
        jest.mocked(waitForJob).mockImplementation(async (_m, _i, on) => { on('failed'); return 'failed'; });
        mockRequest.mockImplementation(async () => { throw new ApiError(502, 'x'); });
        await act(async () => root.unmount()); root = createRoot();
        await act(async () => root.render(<JobScreen />));
        await flush();
        expect(claims()).not.toMatch(REFUND);
    });
    const openDone = async (list: () => Promise<unknown>) => {
        jest.mocked(waitForJob).mockImplementation(async (_media, _id, onState) => { onState('succeeded'); return 'succeeded'; });
        mockRequest.mockImplementation(async (path: string) => {
            if (path.startsWith('/api/v1/music/videos')) return list();
            if (path === `/api/v1/jobs/${mockJob}`) return { state: 'succeeded', model_id: 'editor-server-render', credits: 27 };
            if (path.endsWith('/asset')) return { url: 'https://file', mime_type: 'video/mp4' };
            throw new ApiError(404, 'not_found');
        });
        await act(async () => root.render(<JobScreen />)); await flush();
    };
    const shown = () => root.container.queryAll(node => node.props.testID === 'job-output').length > 0;
    const way = () => root.container.queryAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === t('app.music.video.library.open'));
    test('a finished export shows its file at once, even when the list never answers', async () => {
        await openDone(() => new Promise(() => undefined));
        expect(shown()).toBe(true);
        expect(mockReplace).not.toHaveBeenCalled();
    });
    test('a finished export that the list does not know has no way to a video', async () => {
        await openDone(async () => ({ videos: [], next_before: null }));
        expect([shown(), way().length]).toEqual([true, 0]);
    });
    test('a finished music video shows its file at once and then the way to its shots and receipt, without leaving the page', async () => {
        let found: (v: unknown) => void = () => undefined;
        await openDone(() => new Promise(resolve => { found = resolve; }));
        expect([shown(), way().length]).toEqual([true, 0]);
        await act(async () => found({ videos: [joinRefunded()], next_before: null })); await flush();
        expect([shown(), way().length]).toEqual([true, 1]);
        expect(mockReplace).not.toHaveBeenCalled();
        await act(async () => way()[0].props.onClick({ nativeEvent: {} }));
        expect(mockPush).toHaveBeenCalledWith({ pathname: '/music/videos/[id]', params: { id: ID(9) } });
    });
    test('an ordinary export that failed keeps its own words', async () => {
        await open(async () => ({ videos: [], next_before: null }));
        expect(mockReplace).not.toHaveBeenCalled();
        expect(words()).toContain(t('app.create.error.provider_timeout'));
    });
});
