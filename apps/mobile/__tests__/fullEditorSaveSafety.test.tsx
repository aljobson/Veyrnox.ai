import { BestCutResult } from '../src/components/editor/BestCutResult';
import { useBestCutEditor } from '../src/components/editor/useBestCutEditor';
jest.mock('../src/components/editor/EditorPlayback', () => ({ PlaybackPreview: () => null, PlaybackTransport: () => null }));
jest.mock('../src/components/editor/useBestCutAvailability', () => ({ useBestCutAvailability: () => ({ quote: { credits: 1, max_seconds: 60, languages: ['en'] } }) }));
let mockBestCutApply: ((value: any) => any) | undefined;
jest.mock('../src/components/editor/BestCutSheet', () => ({ BestCutSheet: ({ onApply, onClose }: any) => { mockBestCutApply = (value: any) => { const res = onApply(value); if (res?.status === 'accepted') onClose(); return res; }; return null; } }));
import type { ProjectDocument } from '../src/lib/editorBridge';
import { nearLimit } from './fixtures/editorNearLimit';
import { envelope, webSequenceV3 } from './fixtures/webSequenceV3';
import { documentProblem } from '../src/lib/editorDocumentGate';
import { act } from 'react';
import { AccessibilityInfo, Alert, AppState, type AppStateStatus } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { useFullEditorSession } from '../src/components/editor/useFullEditorSession';
import { ApiError } from '../src/lib/api';
import { readDraft, writeDraft, removeDraft, type EditorDraft } from '../src/lib/editorDrafts';
import { editorDeviceMedia } from '../src/lib/editorDeviceMedia';
import { markOffline, resetNetworkState } from '../src/lib/networkState';
import { libraryMedia, LIBRARY_STOPPED } from '../src/lib/editorLibraryLength';
import { t } from '../src/lib/i18n';
import { timelineOf } from '../src/lib/nativeEditorModel';

const id = '11111111-1111-1111-1111-111111111111', copyId = '33333333-3333-3333-3333-333333333333';
const doc = { schema_version: 1 as const, project_id: id, brief: 'head' };
let mockOwner = 'A', mockGen = 0, mockKey = 0;
const mockListeners = new Set<() => void>(), mockRequest = jest.fn(), mockOwnerChange = jest.fn(), mockCopy = jest.fn();
const mockApi = { request: mockRequest };
const mockRouter = { back: jest.fn() };
const mockBegin = () => { const gen = mockGen; return { current: () => gen === mockGen }; };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mockKey}` }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue('seen'), setItemAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, beginSessionTask: mockBegin }) }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => mockOwner, subscribeCacheUser: (fn: () => void) => { mockListeners?.add(fn); return () => mockListeners?.delete(fn); } }));
jest.mock('../src/lib/editorDrafts', () => ({ readDraft: jest.fn(), writeDraft: jest.fn(), removeDraft: jest.fn() }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ editorDeviceMedia: { hydrate: jest.fn(), files: jest.fn(), copy: jest.fn(), backup: jest.fn() } }));
let mockSync: 'on' | 'off' | 'unknown' = 'on';
jest.mock('../src/lib/projectSyncPreference', () => ({ projectSync: async () => mockSync }));
jest.mock('../src/lib/editorMediaDuration', () => ({ probeDuration: jest.fn().mockResolvedValue(4) }));
let root: Root, session: ReturnType<typeof useFullEditorSession>, stored: EditorDraft | null;
let background: (state: AppStateStatus) => void, head: { revision: number; document: ProjectDocument };
function Harness({ jobId, result }: { jobId?: string; result?: boolean }) { session = useFullEditorSession({ projectId: id, jobId, onOwnerChange: mockOwnerChange, onCopy: mockCopy });
    if (!result || !session.document) return null;
    const timeline = webSequenceV3();
    return <BestCutResult problem={session.problem} saveError={session.sync.saveError}
        onBack={jest.fn()} onUndo={jest.fn()} onOpen={jest.fn()} onCreateAnother={jest.fn()}
        before={timeline} after={timeline} plan={null} api={session.api} uris={{}} />;
}
function deferred<T>() { let resolve!: (value: T) => void, reject!: (error: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const tick = async (ms: number) => { await act(async () => jest.advanceTimersByTimeAsync(ms)); };
const edit = async (brief = 'edit') => { await act(async () => session.markDocument({ ...session.currentDocument()!, brief })); };
const puts = () => mockRequest.mock.calls.filter(([, init]) => init?.method === 'PUT');
const posts = () => mockRequest.mock.calls.filter(([, init]) => init?.method === 'POST');
async function open(jobId?: string) { await act(async () => root.render(<Harness jobId={jobId} />)); }
async function confirm() { const buttons = jest.mocked(Alert.alert).mock.calls.at(-1)![2]!; await act(async () => buttons.find(b => b.style === 'destructive' || b.text === t('projects.restore'))!.onPress!()); }
async function useSaved() { await act(async () => session.sync.useSaved()); await confirm(); }
async function conflict() { mockRequest.mockImplementationOnce(async () => { throw new ApiError(409, 'conflict'); }); await act(async () => session.save()); }
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers(); jest.clearAllMocks(); resetNetworkState();
    mockSync = 'on'; mockOwner = 'A'; mockGen = 0; mockKey = 0; stored = null; head = { revision: 4, document: doc };
    Object.defineProperty(AppState, 'currentState', { value: 'active', writable: true, configurable: true });
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => { background = listener; return { remove: jest.fn() }; });
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.mocked(readDraft).mockImplementation(async () => stored);
    jest.mocked(writeDraft).mockImplementation(async value => { stored = value; return true; });
    jest.mocked(removeDraft).mockImplementation(async () => { stored = null; });
    jest.mocked(editorDeviceMedia.hydrate).mockResolvedValue({});
    jest.mocked(editorDeviceMedia.files).mockResolvedValue({});
    jest.mocked(editorDeviceMedia.copy).mockResolvedValue(null);
    mockRequest.mockImplementation(async (path: string, init?: RequestInit) => {
        if (init?.method === 'PUT') {
            const body = JSON.parse(init.body as string);
            return { revision: body.expected_revision + 1, ...(body.manual_commit ? { credits: body.manual_commit.expected_credits } : {}) };
        }
        if (init?.method === 'POST') return { project: { id: copyId } };
        if (path.includes('manual_commit_status=1')) return { ok: true, committed: false, pending: false, canceled: false, revision: null };
        if (path.endsWith('/document')) return head;
        if (path.endsWith('/media-info')) return { seconds: 4 };
        return { project: { id, workspace_id: 'workspace', name: 'Cut' } };
    });
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); jest.useRealTimers(); });

test('409 opens the sheet; Use saved confirms dirty discard, clears undo and sends no further PUT', async () => {
    await open(); await edit(); await conflict();
    expect(session.sync.sheet).toBe('conflict'); expect(session.dirty).toBe(true);
    await tick(30000); expect(puts()).toHaveLength(1);
    head = { revision: 8, document: { ...doc, brief: 'remote' } }; await useSaved();
    expect(session.document).toEqual(head.document); expect(session.revision).toBe(8);
    expect(session.history.canUndo).toBe(false); expect(session.dirty).toBe(false);
    await tick(1000); expect(puts()).toHaveLength(1); expect(stored).toBeNull();
});
test('Use saved inside the 400 ms window leaves no draft behind', async () => {
    await open(); head = { ...head, revision: 5 }; await tick(15000); await edit();
    await tick(100); await useSaved(); await tick(500);
    expect(stored).toBeNull(); expect(writeDraft).not.toHaveBeenCalled();
});
test('Use saved does not discard an edit that arrived after the confirmation', async () => {
    await open(); await edit(); await conflict();
    const response = deferred<typeof head>(); mockRequest.mockImplementationOnce(() => response.promise);
    await act(async () => session.sync.useSaved()); await confirm(); await edit('newer');
    head = { revision: 8, document: { ...doc, brief: 'remote' } };
    await act(async () => response.resolve(head));
    expect(session.document?.brief).toBe('newer'); expect(session.revision).toBe(4); expect(session.sync.sheet).toBe('conflict');
    await act(async () => session.sync.flushDraft()); expect(stored?.baseRevision).toBe(4);
});
test('Use saved completes while it holds its own replacement lock, and an owner change during its GET stops it', async () => {
    await open(); await edit(); await conflict();
    const response = deferred<typeof head>(); mockRequest.mockImplementationOnce(() => response.promise);
    await act(async () => session.sync.useSaved()); await confirm();
    expect(session.replacing).toBe(true);
    await act(async () => { mockGen++; mockOwner = 'B'; mockListeners.forEach(fn => fn()); response.resolve({ ...head, revision: 7 }); });
    expect(session.document).toBeNull(); expect(mockOwnerChange).toHaveBeenCalledTimes(1);
    expect(removeDraft).not.toHaveBeenCalled();
});
test('a PUT that times out is retried with the same key, expected revision and body; a newer edit gets a new key after it', async () => {
    await open(); await edit('first');
    mockRequest.mockImplementationOnce(async () => { throw new ApiError(0, 'network'); });
    await act(async () => session.save()); const first = puts()[0];
    await edit('second'); await tick(1);
    expect(puts()).toHaveLength(3); expect(puts()[1]).toEqual(first);
    const next = puts()[2][1]; expect(next.headers['Idempotency-Key']).not.toBe(first[1].headers['Idempotency-Key']);
    expect(JSON.parse(next.body)).toMatchObject({ expected_revision: 5, document: { brief: 'second' } });
});
test('status 0 retries after 5 s then 10 s; 403 pauses autosave even after an edit', async () => {
    await open(); await edit();
    const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    spoken.mockClear();
    mockRequest.mockImplementation(async () => { throw new ApiError(0, 'network'); });
    await act(async () => session.save()); await tick(4999); expect(puts()).toHaveLength(1);
    await tick(1); expect(puts()).toHaveLength(2); await tick(9999); expect(puts()).toHaveLength(2);
    expect(spoken.mock.calls.filter(([line]) => line === session.sync.saveError)).toHaveLength(1);
    spoken.mockRestore();
    mockRequest.mockImplementation(async () => { throw new ApiError(403, 'forbidden'); });
    await tick(1); expect(puts()).toHaveLength(3); await edit('later'); await tick(60000);
    expect(puts()).toHaveLength(3); expect(session.saveStatus).toBe(t('editor.unavailable'));
});
test('a refused paid Save never blocks the free background autosave', async () => {
    await open(); await edit('paid edit');
    mockRequest.mockImplementationOnce(async () => { throw new ApiError(402, 'insufficient_balance'); });
    let paid!: Awaited<ReturnType<typeof session.sync.savePaid>>; await act(async () => { paid = await session.sync.savePaid(5); });
    expect(paid.committed).toBe(false); expect(session.sync.failureCode).toBe('insufficient_balance');
    await tick(1);
    expect(puts()).toHaveLength(2);
    expect(JSON.parse(puts()[0][1].body)).toMatchObject({ manual_commit: { mode: 'commit', expected_credits: 5 } });
    expect(JSON.parse(puts()[1][1].body).manual_commit).toBeUndefined();
    expect(session.dirty).toBe(false);
});
test('an ambiguous paid Save replays the same key once inside the explicit action', async () => {
    await open(); await edit('ambiguous paid edit');
    mockRequest.mockImplementationOnce(async () => { throw new ApiError(0, 'network'); });
    await act(async () => { expect((await session.sync.savePaid(5)).committed).toBe(true); });
    expect(puts()).toHaveLength(2);
    expect(puts()[1][1].headers['Idempotency-Key']).toBe(puts()[0][1].headers['Idempotency-Key']);
    expect(session.dirty).toBe(false);
});
test('two ambiguous paid responses use exact-key status, never charge in the background, then resume free autosave', async () => {
    await open(); await edit('unknown paid edit');
    mockRequest.mockImplementationOnce(async () => { throw new ApiError(0, 'network'); });
    mockRequest.mockImplementationOnce(async () => { throw new ApiError(0, 'network'); });
    let paid!: Awaited<ReturnType<typeof session.sync.savePaid>>;
    await act(async () => { paid = await session.sync.savePaid(5); });
    expect(paid.committed).toBe(false);
    await tick(1);
    const bodies = puts().map(([, init]) => JSON.parse(init.body as string));
    expect(bodies.filter(body => body.manual_commit?.mode === 'commit')).toHaveLength(2);
    expect(bodies.filter(body => body.manual_commit === undefined)).toHaveLength(1);
    expect(puts()[1][1].headers['Idempotency-Key']).toBe(puts()[0][1].headers['Idempotency-Key']);
    expect(session.dirty).toBe(false);
});
test('a missing read-only status keeps the paid key and the next explicit retry replays that exact key', async () => {
    await open(); await edit('unknown paid edit');
    mockRequest.mockImplementationOnce(async () => { throw new ApiError(0, 'network'); });
    mockRequest.mockImplementationOnce(async () => { throw new ApiError(0, 'network'); });
    let first!: Awaited<ReturnType<typeof session.sync.savePaid>>;
    await act(async () => { first = await session.sync.savePaid(5); });
    expect(first.committed).toBe(false);
    expect(puts()).toHaveLength(2);
    const key = puts()[0][1].headers['Idempotency-Key'];
    let retried!: Awaited<ReturnType<typeof session.sync.savePaid>>;
    await act(async () => { retried = await session.sync.savePaid(5); });
    expect(retried).toMatchObject({ committed: true, credits: 5 });
    expect(puts()).toHaveLength(3);
    expect(puts()[2][1].headers['Idempotency-Key']).toBe(key);
});
test('a covered clean document accepts a zero-credit Save without creating another revision', async () => {
    await open();
    await act(async () => { expect((await session.sync.savePaid(0)).committed).toBe(true); });
    expect(puts()).toHaveLength(0);
});
test('a lost paid response reconciles the committed head without replaying a charge or opening conflict', async () => {
    await open(); await edit('landed paid edit');
    mockRequest.mockImplementationOnce(async () => { throw new ApiError(0, 'network'); });
    mockRequest.mockImplementationOnce(async () => { throw new ApiError(0, 'network'); });
    mockRequest.mockImplementationOnce(async (path: string) => {
        expect(path).toContain('manual_commit_status=1');
        return { ok: true, committed: false, pending: true, canceled: false, revision: 5 };
    });
    let result!: Awaited<ReturnType<typeof session.sync.savePaid>>;
    await act(async () => { result = await session.sync.savePaid(5); });
    expect(result).toMatchObject({ committed: true, revision: 5, credits: 5 });
    expect(puts()).toHaveLength(2); expect(session.revision).toBe(5); expect(session.dirty).toBe(false); expect(session.sync.sheet).toBeNull();
    expect(puts()[1][1].headers['Idempotency-Key']).toBe(puts()[0][1].headers['Idempotency-Key']);
    await tick(15000); expect(puts()).toHaveLength(2); expect(session.sync.sheet).toBeNull();
});
test('a paid commit remains successful when a newer edit arrives during the request', async () => {
    await open(); await edit('paid snapshot');
    const response = deferred<{ revision: number; credits: number }>(); mockRequest.mockImplementationOnce(() => response.promise);
    let result!: Awaited<ReturnType<typeof session.sync.savePaid>>;
    await act(async () => { void session.sync.savePaid(5).then(value => { result = value; }); });
    await edit('newer edit');
    await act(async () => response.resolve({ revision: 5, credits: 5 }));
    expect(result).toMatchObject({ committed: true, revision: 5, credits: 5 });
    expect(session.dirty).toBe(true);
    await tick(1); expect(JSON.parse(puts().at(-1)![1].body).document.brief).toBe('newer edit');
});
test('15 s watch ignores same head, opens for newer head, and does not run while a save is unknown', async () => {
    await open(); await tick(15000); expect(session.sync.sheet).toBeNull();
    head = { ...head, revision: 6 }; await tick(15000); expect(session.sync.sheet).toBe('conflict');
    await act(async () => session.sync.useSaved());
    await edit(); mockRequest.mockImplementationOnce(async () => { throw new ApiError(429, 'limited', { retryAfterSeconds: 60 }); });
    await act(async () => session.save()); const calls = mockRequest.mock.calls.length;
    await tick(15000); expect(mockRequest).toHaveBeenCalledTimes(calls);
});
test('a watch GET started before a PUT and returning its revision before the PUT reply does not open conflict', async () => {
    await open(); const watch = deferred<typeof head>(), put = deferred<{ revision: number }>();
    mockRequest.mockImplementationOnce(() => watch.promise); await tick(15000);
    await edit(); mockRequest.mockImplementationOnce(() => put.promise);
    await act(async () => { void session.save(); });
    await act(async () => watch.resolve({ ...head, revision: 5 })); expect(session.sync.sheet).toBeNull();
    await act(async () => put.resolve({ revision: 5 })); expect(session.sync.sheet).toBeNull();
});
test('same-base draft offers Recover; Restore makes it dirty and saves it', async () => {
    stored = { owner: 'A', projectId: id, baseRevision: 4, document: { ...doc, brief: 'recovered' }, updatedAt: 1 };
    await open(); expect(session.document).toEqual(doc); expect(session.sync.sheet).toBe('recovery');
    await act(async () => session.sync.recover()); expect(session.saveStatus).toBe(t('editorSave.recovered'));
    await tick(900); expect(JSON.parse(puts()[0][1].body).document.brief).toBe('recovered');
});
test('older-base draft opens conflict and keeps its local base', async () => {
    stored = { owner: 'A', projectId: id, baseRevision: 2, document: { ...doc, brief: 'recovered' }, updatedAt: 1 };
    await open(); expect(session.sync.sheet).toBe('conflict'); expect(session.revision).toBe(2);
    await act(async () => session.sync.flushDraft()); expect(stored?.baseRevision).toBe(2);
});
test.each([4, 2])('invalid draft at base %s remains undoable after a valid edit', async baseRevision => {
    const draft = { ...envelope({ ...webSequenceV3(), fps: 29 }), project_id: id };
    expect(documentProblem(draft)).toBe('invalid');
    stored = { owner: 'A', projectId: id, baseRevision, document: draft, updatedAt: 1 };
    await open();
    expect(session.sync.sheet).toBe(baseRevision === 4 ? 'recovery' : 'conflict');
    if (baseRevision === 4) await act(async () => session.sync.recover());
    const recovered = session.currentDocument()!;
    expect(recovered).toEqual(draft);
    // Recovery commits the merged object, which is distinct from its loaded baseline.
    expect(recovered).not.toBe(draft);
    const valid = { ...recovered, timeline: webSequenceV3() };
    expect(documentProblem(valid)).toBeNull();
    await act(async () => { expect(session.markDocument(valid)).toEqual({ status: 'accepted' }); });
    expect(session.history).toEqual({ canUndo: true, canRedo: false });
    await act(async () => session.travel('undo'));
    expect(session.currentDocument()).toBe(recovered);
    expect(session.problem).toBeNull();
    expect(session.history).toEqual({ canUndo: false, canRedo: true });
    await act(async () => session.travel('redo'));
    expect(session.currentDocument()).toEqual(valid);
    expect(session.history).toEqual({ canUndo: true, canRedo: false });
    await act(async () => session.travel('undo'));
    expect(session.currentDocument()).toBe(recovered);
    expect(session.history.canUndo).toBe(false);
    expect(puts()).toHaveLength(0);
});
test('backgrounding while Recovery is unanswered writes no draft and sends no PUT; reopening offers the original draft', async () => {
    stored = { owner: 'A', projectId: id, baseRevision: 4, document: { ...doc, brief: 'precious' }, updatedAt: 1 };
    const original = stored; await open(); await act(async () => background('background')); await tick(30000);
    expect(writeDraft).not.toHaveBeenCalled(); expect(puts()).toHaveLength(0); expect(stored).toEqual(original);
    await act(async () => root.unmount()); root = createRoot(); await open();
    expect(session.sync.sheet).toBe('recovery'); expect(stored).toEqual(original);
});
test('leaving while Recovery is unanswered keeps the draft without an Alert', async () => {
    stored = { owner: 'A', projectId: id, baseRevision: 4, document: { ...doc, brief: 'precious' }, updatedAt: 1 };
    await open(); let leave = false; await act(async () => { leave = await session.leaveEditor(); });
    expect(leave).toBe(true); expect(Alert.alert).not.toHaveBeenCalled(); expect(removeDraft).not.toHaveBeenCalled(); expect(writeDraft).not.toHaveBeenCalled();
});
test('leaving 100 ms after an edit offline waits for the draft and says leaveKept', async () => {
    await open(); await edit(); await tick(100); markOffline();
    const storage = deferred<boolean>(); jest.mocked(writeDraft).mockReturnValueOnce(storage.promise);
    await act(async () => { void session.leaveEditor(); }); expect(Alert.alert).not.toHaveBeenCalled();
    await act(async () => storage.resolve(true));
    expect(Alert.alert).toHaveBeenLastCalledWith(t('editor.leaveKept'), undefined, expect.any(Array), expect.any(Object)); expect(puts()).toHaveLength(0);
});
test('leaving when writeDraft fails says leaveLost', async () => {
    await open(); await edit(); markOffline(); jest.mocked(writeDraft).mockResolvedValue(false);
    await act(async () => { void session.leaveEditor(); });
    expect(Alert.alert).toHaveBeenLastCalledWith(t('editor.leaveLost'), undefined, expect.any(Array), expect.any(Object));
});
test('leaving while a save is in flight waits for it', async () => {
    await open(); await edit(); const response = deferred<{ revision: number }>(); mockRequest.mockImplementationOnce(() => response.promise);
    await act(async () => { void session.save(); }); let left: boolean | undefined;
    await act(async () => { void session.leaveEditor().then(value => { left = value; }); }); expect(left).toBeUndefined();
    await act(async () => response.resolve({ revision: 5 })); expect(left).toBe(true); expect(Alert.alert).not.toHaveBeenCalled();
});
test('account switch during a pending retry sends no PUT, writes no draft and tears down', async () => {
    await open(); await edit(); mockRequest.mockImplementationOnce(async () => { throw new ApiError(0, 'network'); });
    await act(async () => session.save()); jest.mocked(writeDraft).mockClear();
    await act(async () => { mockGen++; mockOwner = 'B'; mockListeners.forEach(fn => fn()); }); await tick(60000);
    expect(puts()).toHaveLength(1); expect(writeDraft).not.toHaveBeenCalled(); expect(mockOwnerChange).toHaveBeenCalledTimes(1); expect(session.document).toBeNull();
});
test('a save failing with account_changed is quiet, schedules no retry and keeps the draft', async () => {
    await open(); await edit(); await act(async () => session.sync.flushDraft()); const draft = stored;
    mockRequest.mockImplementationOnce(async () => { throw new ApiError(401, 'account_changed'); }); await act(async () => session.save());
    await tick(60000); expect(puts()).toHaveLength(1); expect(stored).toEqual(draft); expect(removeDraft).not.toHaveBeenCalled(); expect(session.problem).toBeNull();
    expect(session.saveStatus).toBe(t('editor.unsavedchanges'));
});
test('Keep copy POST and PUT use frozen keys and body, copy device files, and navigate; a backup during a failed copy cannot change its retry', async () => {
    await open(); const mediaId = 'l-22222222-2222-2222-2222-222222222222';
    const timeline = timelineOf(undefined); timeline.media[mediaId] = { id: mediaId, kind: 'video', name: 'Local', frames: 60 };
    await act(async () => session.markDocument({ ...doc, schema_version: 3, timeline })); await conflict();
    jest.mocked(editorDeviceMedia.files).mockResolvedValue({ [mediaId]: { file: 'file://local', type: 'video/mp4', size: 1, seconds: 2 } });
    mockRequest.mockImplementationOnce(async () => ({ project: { id: copyId } })).mockImplementationOnce(async () => { throw new ApiError(0, 'network'); });
    await act(async () => session.sync.keepCopy()); const first = puts().at(-1);
    await act(async () => session.applyBackup(mediaId, { projectId: id, assetId: 'asset' }));
    await act(async () => session.sync.keepCopy());
    expect(puts().at(-1)).toEqual(first); expect(posts()).toHaveLength(1);
    expect(posts()[0][1].headers['Idempotency-Key']).toBeTruthy();
    expect(JSON.parse(first![1].body)).toMatchObject({ expected_revision: 0, document: { project_id: copyId } });
    expect(editorDeviceMedia.copy).toHaveBeenCalledWith(copyId, mediaId, 'file://local', 'video/mp4', 2);
    expect(mockCopy).toHaveBeenCalledWith(copyId); expect(stored).not.toBeNull();
});
test('a pending import blocks Keep copy until it lands, and the copied body contains its clip', async () => {
    await open(); await edit(); let token!: NonNullable<ReturnType<typeof session.beginImport>>;
    await act(async () => { token = session.beginImport()!; });
    head = { ...head, revision: 7 }; await tick(15000); expect(session.sync.sheet).toBe('conflict');
    await act(async () => session.sync.keepCopy()); expect(posts()).toHaveLength(0);
    await act(async () => { session.markDocument({ ...doc, brief: 'imported clip' }); token.end(); });
    await act(async () => session.sync.keepCopy()); expect(JSON.parse(puts()[0][1].body).document.brief).toBe('imported clip');
});
test('no import can start while a copy is in flight; a failed PUT resumes the frozen copy with the same keys', async () => {
    await open(); await edit(); await conflict(); const response = deferred<{ revision: number }>();
    mockRequest.mockImplementationOnce(async () => ({ project: { id: copyId } })).mockImplementationOnce(() => response.promise);
    await act(async () => { void session.sync.keepCopy(); }); expect(session.beginImport()).toBeNull();
    await act(async () => response.reject(new ApiError(503, 'unavailable'))); const first = puts().at(-1);
    await act(async () => session.sync.keepCopy()); expect(puts().at(-1)).toEqual(first); expect(posts()).toHaveLength(1); expect(mockCopy).toHaveBeenCalledWith(copyId);
});
test('Keep copy account_changed leaves the draft and schedules no retry or error', async () => {
    await open(); await edit(); await conflict(); await act(async () => session.sync.flushDraft()); const draft = stored;
    mockRequest.mockImplementationOnce(async () => ({ project: { id: copyId } })).mockImplementationOnce(async () => { throw new ApiError(401, 'account_changed'); });
    await act(async () => session.sync.keepCopy()); const count = puts().length; await tick(60000);
    expect(puts()).toHaveLength(count); expect(stored).toEqual(draft); expect(removeDraft).not.toHaveBeenCalled(); expect(session.problem).toBeNull(); expect(mockCopy).not.toHaveBeenCalled();
});
test('deferred backup after Use saved is drafted then PUT against the adopted head; no matching backup leaves it clean', async () => {
    await open(); const mediaId = 'l-22222222-2222-2222-2222-222222222222', timeline = timelineOf(undefined);
    timeline.media[mediaId] = { id: mediaId, kind: 'video', frames: 60, name: 'Source', hasAudio: true, width: 640, height: 360 };
    await act(async () => session.markDocument({ ...doc, canvas: { aspect_ratio: '16:9', frame_rate: 30 }, schema_version: 3, timeline })); await conflict();
    await act(async () => session.applyBackup(mediaId, { projectId: id, assetId: '22222222-2222-4222-8222-222222222222' }));
    head = { revision: 9, document: { ...doc, canvas: { aspect_ratio: '16:9', frame_rate: 30 }, schema_version: 3, timeline } as any }; await useSaved();
    expect(session.dirty).toBe(true); expect(stored?.baseRevision).toBe(9); expect((stored?.document.timeline as any).media[mediaId].assetSource).toBeTruthy();
    const response = deferred<{ revision: number }>(); mockRequest.mockImplementationOnce(() => response.promise); await tick(900);
    expect(JSON.parse(puts().at(-1)![1].body)).toMatchObject({ expected_revision: 9, document: { timeline: { media: { [mediaId]: { assetSource: { assetId: '22222222-2222-4222-8222-222222222222' } } } } } });
    expect(stored).not.toBeNull(); await act(async () => response.resolve({ revision: 10 })); expect(stored).toBeNull();
});
test.each([false, true])('Library media-info account switch sends no asset request and shows no error (entry=%s)', async entry => {
    const response = deferred<unknown>();
    const base = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, init) => path.endsWith('/media-info') ? response.promise : base(path, init));
    await open(entry ? 'job' : undefined);
    let result: unknown;
    if (!entry) {
        let token!: NonNullable<ReturnType<typeof session.beginImport>>;
        await act(async () => { token = session.beginImport()!; });
        void libraryMedia(session.api, { jobId: 'job', name: 'Job' }, 'video', () => token.valid()).then(value => { result = value; }).finally(token.end);
    }
    await act(async () => { mockGen++; mockOwner = 'B'; mockListeners.forEach(fn => fn()); response.reject(new ApiError(401, 'account_changed')); });
    if (!entry) expect(result).toBe(LIBRARY_STOPPED);
    expect(mockRequest.mock.calls.filter(([path]) => /\/asset(?:\?|$)/.test(path))).toHaveLength(0);
    expect(session.problem).toBeNull(); expect(puts()).toHaveLength(0);
});

test('copyChanged flushes a newer edit and leaves the frozen copy available without navigating', async () => {
    await open(); await edit(); await conflict(); const response = deferred<{ revision: number }>();
    mockRequest.mockImplementationOnce(async () => ({ project: { id: copyId } })).mockImplementationOnce(() => response.promise);
    await act(async () => { void session.sync.keepCopy(); }); await edit('unexpected edit');
    await act(async () => response.resolve({ revision: 1 }));
    expect(mockCopy).not.toHaveBeenCalled(); expect(session.sync.sheet).toBe('conflict');
    expect(session.problem).toBe(t('editorSave.copyChanged')); expect(stored?.document.brief).toBe('unexpected edit');
    const first = puts().at(-1); await act(async () => session.sync.keepCopy());
    expect(puts().at(-1)).toEqual(first); expect(mockCopy).not.toHaveBeenCalled();
});
test('failed copy creation retries its original name and create key', async () => {
    await open(); await edit(); await conflict();
    mockRequest.mockImplementationOnce(async () => { throw new ApiError(0, 'network'); }); await act(async () => session.sync.keepCopy());
    const first = posts()[0]; await act(async () => session.sync.keepCopy()); expect(posts()[1]).toEqual(first);
    expect(mockCopy).toHaveBeenCalledWith(copyId);
});
test('Recovery Discard confirms before removal and runs the deferred entry import on the head', async () => {
    stored = { owner: 'A', projectId: id, baseRevision: 4, document: { ...doc, brief: 'draft' }, updatedAt: 1 };
    await open('job'); expect(mockRequest.mock.calls.some(([path]) => path.endsWith('/media-info'))).toBe(false);
    await act(async () => session.sync.discard()); expect(removeDraft).not.toHaveBeenCalled(); await confirm();
    expect(removeDraft).toHaveBeenCalled(); expect(mockRequest.mock.calls.some(([path]) => path.endsWith('/media-info'))).toBe(true);
    expect(session.document?.brief).toBe('head'); expect(session.dirty).toBe(true);
});
test('a clean adopted head without matching deferred backup stays clean and sends no PUT', async () => {
    await open(); head = { ...head, revision: 8 }; await tick(15000);
    await act(async () => session.applyBackup('missing-media', { projectId: id, assetId: 'asset' }));
    await act(async () => session.sync.useSaved()); await tick(900);
    expect(session.dirty).toBe(false); expect(session.revision).toBe(8); expect(puts()).toHaveLength(0);
});

test('invalid local documents are refused before a save or copy PUT', async () => {
    await open(); await edit('x'.repeat(6001)); await act(async () => session.save());
    expect(puts()).toHaveLength(0); expect(session.saveStatus).toBe(t('editor.rejected'));
    head = { ...head, revision: 8 }; await tick(15000); await act(async () => session.sync.keepCopy());
    expect(puts()).toHaveLength(0); expect(posts()).toHaveLength(0);
});

test('fix-1 HIGH-1: Recovery Restore never removes the stored draft; the rewrite replaces it', async () => {
    stored = { owner: 'A', projectId: id, baseRevision: 4, document: { ...doc, brief: 'recovered' }, updatedAt: 1 }; const original = stored;
    const write = deferred<void>(); jest.mocked(writeDraft).mockImplementationOnce(async value => { await write.promise; stored = value; return true; });
    await open(); await act(async () => session.sync.recover());
    expect(removeDraft).not.toHaveBeenCalled(); expect(stored).toEqual(original); expect(writeDraft).toHaveBeenCalledTimes(1);
    await act(async () => write.resolve()); expect(stored?.document.brief).toBe('recovered'); expect(removeDraft).not.toHaveBeenCalled();
});
test('fix-1 HIGH-2: a failed draft read keeps drafting and saving, warns, and leaving offline still asks', async () => {
    jest.mocked(readDraft).mockRejectedValueOnce(new Error('io')); await open();
    expect(session.problem).toBe(t('editorSave.draftUnreadable'));
    await edit(); await tick(900); expect(writeDraft).toHaveBeenCalled(); expect(puts()).toHaveLength(1); expect(session.dirty).toBe(false);
    markOffline(); await edit('offline'); await act(async () => { void session.leaveEditor(); });
    expect(Alert.alert).toHaveBeenLastCalledWith(t('editor.leaveKept'), undefined, expect.any(Array), expect.any(Object));
});
test('fix-1 HIGH-3: a backup that finishes while Versions is open is applied, drafted and saved after Close', async () => {
    await open(); const mediaId = 'l-22222222-2222-2222-2222-222222222222', timeline = timelineOf(undefined);
    timeline.media[mediaId] = { id: mediaId, kind: 'video', frames: 60, name: 'Source', hasAudio: true, width: 640, height: 360 };
    await act(async () => session.markDocument({ ...doc, canvas: { aspect_ratio: '16:9', frame_rate: 30 }, schema_version: 3, timeline })); await tick(900); expect(session.dirty).toBe(false);
    await act(async () => session.sync.openVersions()); await act(async () => session.applyBackup(mediaId, { projectId: id, assetId: '22222222-2222-4222-8222-222222222222' }));
    expect(session.dirty).toBe(false);
    await act(async () => session.sync.closeVersions()); expect(session.dirty).toBe(true);
    await tick(400); expect((stored?.document.timeline as any).media[mediaId].assetSource).toEqual({ projectId: id, assetId: '22222222-2222-4222-8222-222222222222' }); await tick(500);
    expect(JSON.parse(puts().at(-1)![1].body)).toMatchObject({ expected_revision: 5, document: { timeline: { media: { [mediaId]: { assetSource: { assetId: '22222222-2222-4222-8222-222222222222' } } } } } });
});
test.each([401, 408, 413])('fix-1 MEDIUM-1: save status %s is shown and retried instead of sticking', async status => {
    await open(); await edit(); mockRequest.mockImplementationOnce(async () => { throw new ApiError(status, 'x'); });
    await act(async () => session.save()); expect(session.saveStatus).toBe(t('editor.retry')); expect(session.sync.retryVisible).toBe(true);
    await tick(5000); expect(puts()).toHaveLength(2); expect(session.dirty).toBe(false); expect(session.sync.canStart).toBe(true);
});
test('fix-1 MEDIUM-2: a session generation change before the cache owner changes stops drafts and saves', async () => {
    await open(); await edit(); await act(async () => { mockGen++; }); await tick(60000);
    expect(puts()).toHaveLength(0); expect(writeDraft).not.toHaveBeenCalled(); expect(session.sync.live()).toBe(false);
});

test.each([false, true])('Keep a copy removes the draft after copying without an unmergeable backup (%s)', async envelopeLimit => {
    const near = { ...nearLimit(envelopeLimit), project_id: id };
    head = { revision: 4, document: near };
    await open(); await edit(near.brief + 'a');
    await act(async () => session.applyBackup('m', { projectId: id, assetId: '22222222-2222-4222-8222-222222222222' }));
    await act(async () => session.sync.flushDraft()); expect(stored).not.toBeNull();
    const copied = session.currentDocument(); jest.mocked(removeDraft).mockClear();
    await act(async () => session.sync.keepCopy());
    expect(JSON.parse(puts().at(-1)![1].body).document).toEqual({ ...copied, project_id: copyId });
    expect(removeDraft).toHaveBeenCalledTimes(1); expect(stored).toBeNull();
    expect(mockCopy).toHaveBeenCalledWith(copyId);
});

describe('a paid export the server has already settled', () => {
    const answers = (reply: Partial<Record<'PATCH' | 'POST' | 'DELETE', () => unknown>>) => {
        const base = mockRequest.getMockImplementation()!;
        mockRequest.mockImplementation(async (path: string, init?: RequestInit) => {
            const own = reply[init?.method as 'PATCH' | 'POST' | 'DELETE'];
            return own ? own() : base(path, init);
        });
    };
    const refuse = (status: number, code: string) => () => { throw new ApiError(status, code); };
    const done = () => ({ ok: true, revision: 5 });
    const reserve = async () => { await open(); await edit('paid edit'); await act(async () => { expect((await session.sync.savePaid(5)).committed).toBe(true); }); };
    const count = (method: string) => mockRequest.mock.calls.filter(([, init]) => init?.method === method).length;

    test.each(['ALREADY_COMMITTED', 'DELIVERY_ALREADY_ACKNOWLEDGED'])('a cancel answered with %s is settled, not a refund, and the next export is free to start', async code => {
        answers({ PATCH: refuse(0, 'network'), DELETE: refuse(409, code) });
        await reserve();
        await act(async () => { await expect(session.sync.beginPaidDelivery()).rejects.toThrow(); });
        await act(async () => { expect(await session.sync.cancelPaid()).toBe(false); });
        await act(async () => { expect(await session.sync.savePaid(0)).toMatchObject({ committed: true, credits: 0 }); });
        expect(count('DELETE')).toBe(1);
    });
    test('an export left open by a lost cancel is closed before the next one, at the new price', async () => {
        let offline = true;
        answers({ DELETE: () => offline ? refuse(0, 'network')() : refuse(409, 'ALREADY_COMMITTED')() });
        await reserve();
        await act(async () => { await expect(session.sync.cancelPaid()).rejects.toThrow(); });
        await act(async () => { expect((await session.sync.savePaid(0)).committed).toBe(false); });
        expect(session.sync.failureCode).toBe('network');
        offline = false;
        await act(async () => { expect(await session.sync.savePaid(0)).toMatchObject({ committed: true, credits: 0 }); });
    });
    test('an export started while the last cancel is on its way gets a reservation of its own', async () => {
        const gone = deferred<unknown>(); answers({ DELETE: () => gone.promise, PATCH: done });
        await reserve();
        let canceled!: Promise<boolean>, next!: ReturnType<typeof session.sync.savePaid>;
        await act(async () => { canceled = session.sync.cancelPaid(); next = session.sync.savePaid(5); });
        await act(async () => { gone.resolve(done()); await canceled; });
        await act(async () => { expect((await next).committed).toBe(true); });
        const keys = puts().filter(([, init]) => JSON.parse(init.body).manual_commit).map(([, init]) => init.headers['Idempotency-Key']);
        expect(new Set(keys).size).toBe(2);
    });
    test.each(['COMMIT_CANCELED', 'COMMIT_NOT_FOUND'])('after %s the same export is not treated as settled on a retry', async code => {
        answers({ PATCH: refuse(409, code), POST: refuse(409, code) });
        await reserve();
        await act(async () => { await expect(session.sync.beginPaidDelivery()).rejects.toThrow(); });
        await act(async () => { expect(await session.sync.beginPaidDelivery()).toBeNull(); expect(await session.sync.finalizePaid()).toBeNull(); });
    });
    test.each([
        ['was refused', () => refuse(409, 'PRICE_CHANGED')()], ['met a newer version', () => refuse(409, 'VERSION_CONFLICT')()],
        ['has no connection', () => refuse(0, 'network')()], ['has no answer yet', () => new Promise(() => undefined)],
    ])('an earlier export is not settled when the next reservation %s', async (_name, reply) => {
        answers({ DELETE: done, PATCH: done, POST: done });
        await reserve(); await edit('later edit');
        const base = mockRequest.getMockImplementation()!;
        mockRequest.mockImplementation(async (path: string, init?: RequestInit) =>
            init?.method === 'PUT' && JSON.parse(init.body as string).manual_commit ? reply() : base(path, init));
        await act(async () => { void session.sync.savePaid(5); });
        await act(async () => { expect(await session.sync.beginPaidDelivery()).toBeNull(); expect(await session.sync.finalizePaid()).toBeNull(); });
        expect(count('PATCH')).toBe(0);
    });
    test('a cancelled reservation cannot be settled afterwards', async () => {
        answers({ DELETE: done, PATCH: done });
        await reserve();
        await act(async () => { expect(await session.sync.cancelPaid()).toBe(true); });
        await act(async () => { expect(await session.sync.beginPaidDelivery()).toBeNull(); });
        expect(count('PATCH')).toBe(0);
    });
});

describe('the project choice', () => {
    const sends = () => mockRequest.mock.calls.filter(([, init]) => init?.method && init.method !== 'GET');
    const kept = 'Saved on this iPhone';
    test.each(['off', 'unknown'] as const)('%s keeps an edit on this device and sends nothing', async sync => {
        mockSync = sync; await open(); await edit(); await tick(60000);
        expect(sends()).toHaveLength(0); expect(stored?.document.brief).toBe('edit'); expect(session.dirty).toBe(false); expect(session.saveStatus).toBe(kept);
    });
    test.each(['off', 'unknown'] as const)('%s: an edit that could not be written stays unsaved and is tried again', async sync => {
        mockSync = sync; jest.mocked(writeDraft).mockResolvedValue(false); await open(); await edit(); await tick(1000);
        expect(session.dirty).toBe(true); expect(session.saveStatus).toBe(t('editor.retry'));
        let clean!: boolean; await act(async () => { clean = await session.save(); }); expect(clean).toBe(false);
        jest.mocked(writeDraft).mockImplementation(async value => { stored = value; return true; }); await tick(60000);
        expect(session.dirty).toBe(false); expect(session.saveStatus).toBe(kept); expect(stored?.document.brief).toBe('edit'); expect(sends()).toHaveLength(0);
    });
    test('an edit made while the last one is written is saved too', async () => {
        mockSync = 'off'; await open(); await edit('first'); const write = deferred<boolean>();
        jest.mocked(writeDraft).mockImplementationOnce(async value => { stored = value; return write.promise; });
        let saving!: Promise<boolean>; await act(async () => { saving = session.save(); });
        await edit('second'); await act(async () => { write.resolve(true); await saving; }); expect(session.dirty).toBe(true);
        await tick(2000); expect(session.dirty).toBe(false); expect(stored?.document.brief).toBe('second');
    });
    test.each(['off', 'unknown'] as const)('a change to %s while the editor is open applies to the next send', async sync => {
        await open(); await edit('one'); await tick(1000); expect(puts()).toHaveLength(1);
        mockSync = sync; const before = sends().length; await edit('two'); await tick(60000);
        expect(sends()).toHaveLength(before); expect(session.saveStatus).toBe(kept);
        await edit('three'); await act(async () => { await expect(session.sync.quotePaid()).rejects.toThrow(); expect((await session.sync.savePaid(5)).committed).toBe(false); });
        await act(async () => session.sync.restore(2)); await tick(2000); expect(sends()).toHaveLength(before);
    });
    test('a paid save is not sent a second time after a change', async () => {
        await open(); await edit('paid'); mockRequest.mockImplementationOnce(async () => { mockSync = 'off'; throw new ApiError(0, 'network'); });
        await act(async () => { expect((await session.sync.savePaid(5)).committed).toBe(false); }); await act(async () => { await session.sync.savePaid(5); });
        expect(puts()).toHaveLength(1);
    });
    test('copy, replacement and restore stop when the choice changed after the sheet opened', async () => {
        await open(); await edit(); await conflict(); const before = sends().length, calls = mockRequest.mock.calls.length; mockSync = 'off';
        await act(async () => session.sync.keepCopy()); await useSaved();
        expect(sends()).toHaveLength(before); expect(mockRequest.mock.calls).toHaveLength(calls); expect(session.document?.brief).toBe('edit'); expect(mockCopy).not.toHaveBeenCalled();
    });
    test('a confirmed restore is not sent after a change', async () => {
        await open(); await act(async () => session.sync.restore(2)); mockSync = 'unknown'; await confirm(); await tick(60000);
        expect(sends()).toHaveLength(0); expect(session.replacing).toBe(false);
    });
    test('when the choice can be read again, a newer draft is offered before anything is sent', async () => {
        mockSync = 'unknown'; stored = { owner: 'A', projectId: id, baseRevision: 4, document: { ...doc, brief: 'draft' }, updatedAt: 1 };
        await open(); expect(session.document?.brief).toBe('draft'); await tick(1000);
        mockSync = 'on'; await tick(15000);
        expect(session.sync.sheet).toBe('recovery'); expect(sends()).toHaveLength(0); await tick(30000); expect(sends()).toHaveLength(0);
        await act(async () => session.sync.recover()); await tick(1000);
        expect(puts()).toHaveLength(1); expect(JSON.parse(puts()[0][1].body)).toMatchObject({ expected_revision: 4, document: { brief: 'draft' } });
    });
    test('an edit after sync is back goes through the same decision, also when the server moved on', async () => {
        mockSync = 'off'; await open(); await edit('mine'); await tick(1000);
        head = { revision: 7, document: { ...doc, brief: 'theirs' } }; mockSync = 'on'; await edit('mine too'); await tick(1500);
        expect(session.sync.sheet).toBe('conflict'); expect(session.document?.brief).toBe('mine too'); expect(sends()).toHaveLength(0);
    });
    test('without local edits sync carries on by itself', async () => {
        mockSync = 'unknown'; await open(); mockSync = 'on'; await tick(15000); expect(session.sync.sheet).toBeNull();
        await edit(); await tick(1000); expect(puts()).toHaveLength(1); expect(session.dirty).toBe(false);
    });
    test('an edit that cannot be written is never replaced by the server copy', async () => {
        mockSync = 'off'; jest.mocked(writeDraft).mockResolvedValue(false); await open(); await edit('only here'); mockSync = 'on'; await tick(60000);
        expect(session.document?.brief).toBe('only here'); expect(session.dirty).toBe(true); expect(sends()).toHaveLength(0);
    });
});

test('result and Review have one save announcement owner, manual retry reports a new failure', async () => {
    const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    await act(async () => root.render(<Harness result />));
    await edit();
    mockRequest.mockImplementation(async () => { throw new ApiError(0, 'network'); });
    const errors = () => spoken.mock.calls.filter(([line]) => line === session.sync.saveError).length;
    await act(async () => session.save());
    expect(errors()).toBe(1);
    await tick(5000);
    const button = root.container.queryAll(n => n.props.accessibilityLabel === t('editorParity.reviewAiEdit') && typeof n.props.onClick === 'function')[0];
    await act(async () => button.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(errors()).toBe(1);
    await act(async () => session.save());
    expect(errors()).toBe(2);
});

test('a deliberate Save joining the background retry announces saving and its outcome once',async()=>{
    const spoken=jest.spyOn(AccessibilityInfo,'announceForAccessibility').mockImplementation(()=>{});
    await act(async()=>root.render(<Harness result/>));
    await edit();
    mockRequest.mockImplementationOnce(async()=>{throw new ApiError(0,'network');});
    await act(async()=>session.save());
    const retry=deferred<{revision:number}>();
    mockRequest.mockImplementationOnce(()=>retry.promise);
    await tick(5000);
    expect(session.sync.saving).toBe(true);
    spoken.mockClear();
    await act(async()=>{void session.save();});
    expect(spoken).toHaveBeenCalledWith(t('editor.saving'));
    await act(async()=>retry.reject(new ApiError(0,'network')));
    expect(spoken.mock.calls.filter(([text])=>text===session.sync.saveError)).toHaveLength(1);
});

test('BestCutResult Undo AI edit restores pre-edit timeline once and blocks with changedUndo after a later edit', async () => {
    let bestCut!: ReturnType<typeof useBestCutEditor>;
    function BestCutHarness() {
        session = useFullEditorSession({ projectId: id, onOwnerChange: mockOwnerChange, onCopy: mockCopy });
        bestCut = useBestCutEditor(session, id, false);
        return <>{bestCut.sheet}{bestCut.result}</>;
    }
    const beforeTl = webSequenceV3();
    const afterTl = { ...beforeTl, video: [beforeTl.video[0]] };
    head = { revision: 4, document: { schema_version: 3, project_id: id, timeline: beforeTl } };
    await act(async () => root.render(<BestCutHarness />));
    await act(async () => bestCut.launch());
    await act(async () => {
        const res = mockBestCutApply!({ before: beforeTl, timeline: afterTl, uris: {}, plan: null });
        expect(res.status).toBe('accepted');
    });
    expect(timelineOf(session.document?.timeline).video).toHaveLength(1);
    const undoBtn = () => root.container.queryAll(n => n.props.accessibilityLabel === t('bestCut.undoEdit') && typeof n.props.onClick === 'function');
    expect(undoBtn()).toHaveLength(1);
    // Tap Undo AI edit -> restores pre-edit timeline and clears result card.
    await act(async () => undoBtn()[0].props.onClick({ nativeEvent: {} }));
    expect(timelineOf(session.document?.timeline).video).toEqual(beforeTl.video);
    expect(undoBtn()).toHaveLength(0);
    // Re-apply then make a later edit -> captured undo is invalidated and reports bestCut.changedUndo.
    await act(async () => bestCut.launch());
    await act(async () => { expect(mockBestCutApply!({ before: beforeTl, timeline: afterTl, uris: {}, plan: null }).status).toBe('accepted'); });
    const capturedUndo = bestCut.result!.props.onUndo;
    await edit('later manual edit');
    expect(undoBtn()).toHaveLength(0);
    await act(async () => capturedUndo());
    expect(session.problem).toBe(t('bestCut.changedUndo'));
    expect(session.document?.brief).toBe('later manual edit');
});
