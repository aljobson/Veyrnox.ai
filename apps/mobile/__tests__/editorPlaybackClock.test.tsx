import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { useFullEditorSession } from '../src/components/editor/useFullEditorSession';
import type { ProjectDocument } from '../src/lib/editorBridge';
import { emptyTimeline } from '../src/lib/nativeEditorModel';

const id = '11111111-1111-1111-1111-111111111111';
const mockRequest = jest.fn(), mockApi = { request: mockRequest }, mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue('seen'), setItemAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, beginSessionTask: () => ({ current: () => true }) }) }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'A', subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/editorDrafts', () => ({ readDraft: jest.fn().mockResolvedValue(null), writeDraft: jest.fn().mockResolvedValue(true), removeDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ editorDeviceMedia: { hydrate: jest.fn().mockResolvedValue({}), files: jest.fn().mockResolvedValue({}), copy: jest.fn(), backup: jest.fn() } }));
jest.mock('../src/lib/projectSyncPreference', () => ({ projectSync: async () => 'on' }));

const LENGTH = 600, FPS = 30;
const document: ProjectDocument = { schema_version: 3, project_id: id, brief: '', timeline: { ...emptyTimeline(), seq: 1,
    media: { m: { id: 'm', kind: 'video', frames: LENGTH, name: 'Clip', hasAudio: true, width: 720, height: 1280 } },
    video: [{ id: 'v1', mediaId: 'm', start: 0, in: 0, len: LENGTH, trackId: 'video-0', volume: 1, transition: 0 }] } } as unknown as ProjectDocument;
let root: Root, session: ReturnType<typeof useFullEditorSession>, clock = 0;
function Harness() { session = useFullEditorSession({ projectId: id }); return null; }
/** Lets the timer fire `ticks` times on a phone where each one really takes `ms`. */
async function run(ticks: number, ms: number) {
    for (let tick = 0; tick < ticks; tick++) { clock += ms; await act(async () => { jest.advanceTimersToNextTimer(); }); }
}
beforeEach(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers(); clock = 1000;
    jest.spyOn(performance, 'now').mockImplementation(() => clock);
    mockRequest.mockImplementation(async (path: string) => path.endsWith('/document') ? { revision: 4, document } : {});
    root = createRoot();
    await act(async () => root.render(<Harness />));
    // Only the playback clock may be waiting, so every tick below is a playback tick.
    jest.clearAllTimers();
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); jest.useRealTimers(); });

test.each([['on time', 1000 / FPS], ['a little late', 41], ['very late', 90]])('the playhead keeps to real time when each tick is %s', async (_name, ms) => {
    await act(async () => session.setPlaying(true));
    await run(60, ms);
    expect(Math.abs(session.frameStore.get() - 60 * ms / 1000 * FPS)).toBeLessThanOrEqual(1);
});

test('playing after a jump starts from the new place', async () => {
    await act(async () => session.setPlaying(true));
    await run(10, 41);
    clock += 500;
    await act(async () => session.setFrame(300));
    await run(30, 1000 / FPS);
    expect(Math.abs(session.frameStore.get() - 330)).toBeLessThanOrEqual(1);
});

test('a long freeze, such as leaving the app, does not skip ahead', async () => {
    await act(async () => session.setPlaying(true));
    await run(10, 1000 / FPS);
    const before = session.frameStore.get();
    await run(1, 60_000);
    expect(session.frameStore.get()).toBe(before + 1);
    await run(30, 1000 / FPS);
    expect(Math.abs(session.frameStore.get() - before - 31)).toBeLessThanOrEqual(1);
});

test('playback stops at the end and goes back to the start', async () => {
    await act(async () => session.setPlaying(true));
    await act(async () => session.setFrame(LENGTH - 3));
    await run(1, 200);
    expect(session.frameStore.get()).toBe(LENGTH - 1);
    await run(1, 200);
    expect(session.frameStore.get()).toBe(0);
    expect(session.playing).toBe(false);
});
