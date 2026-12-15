import { AccessibilityInfo } from 'react-native';
import { nearLimit } from './fixtures/editorNearLimit';
import { documentProblem } from '../src/lib/editorDocumentGate';
import { t } from '../src/lib/i18n';
import { act } from 'react';
import { createRoot } from 'test-renderer';
import { useBestCutEditor } from '../src/components/editor/useBestCutEditor';
import { useFullEditorSession } from '../src/components/editor/useFullEditorSession';
import { emptyTimeline } from '../src/lib/nativeEditorModel';
import { editorMedia } from '../src/lib/editorMedia';
import { webSequenceV3, envelope } from './fixtures/webSequenceV3';
let mockApply: (value: any) => import('../src/lib/editorDocumentGate').DocumentApplyResult;
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {} }));
jest.mock('../src/components/editor/useBestCutAvailability', () => ({ useBestCutAvailability: () => ({ quote: {} }) }));
jest.mock('../src/components/editor/BestCutResult', () => ({ BestCutResult: () => null }));
jest.mock('../src/components/editor/BestCutSheet', () => ({ BestCutSheet: (props: any) => { mockApply = props.onApply; return null; } }));
test.each(['accepted', 'invalid', 'tooLarge', 'not-live'] as const)('Best Cut is one transactional commit; result=%s', async status => {
    const refused = status !== 'accepted';
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const doc = envelope(emptyTimeline()), markDocument = jest.fn().mockReturnValue(status === 'invalid' || status === 'tooLarge' ? { status: 'refused', reason: status } : { status });
    const session = { api: {}, document: doc, currentDocument: () => doc, sync: { live: () => true, draftDecided: true },
        getEditRevision: () => 1, undoToken: () => Symbol(), markDocument, setPlaying: jest.fn(), setFrame: jest.fn(), setSelection: jest.fn(),
        setSelections: jest.fn(), setLocalMediaUris: jest.fn(), setProblem: jest.fn() } as unknown as ReturnType<typeof useFullEditorSession>;
    function Harness() { return useBestCutEditor(session, doc.project_id, true).sheet; }
    const root = createRoot(); await act(async () => root.render(<Harness />));
    const value = { before: webSequenceV3(), timeline: webSequenceV3(), uris: {}, plan: null };
    let result: unknown; await act(async () => { result = mockApply(value); });
    expect(result).toEqual(markDocument.mock.results[0].value); expect(markDocument).toHaveBeenCalledTimes(1);
    expect(session.setProblem).not.toHaveBeenCalled();
    if (refused) {
        expect(session.setFrame).not.toHaveBeenCalled(); expect(session.setSelection).not.toHaveBeenCalled();
        expect(session.setLocalMediaUris).not.toHaveBeenCalled();
    }
    await act(async () => root.unmount());
});

const mockRequest = jest.fn(), mockApi = { request: mockRequest }, mockRouter = { back: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'key' }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue('seen') }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, beginSessionTask: () => ({ current: () => true }) }) }));
jest.mock('../src/lib/editorDrafts', () => ({ readDraft: jest.fn().mockResolvedValue(null), writeDraft: jest.fn().mockResolvedValue(true), removeDraft: jest.fn() }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ editorDeviceMedia: { hydrate: jest.fn().mockResolvedValue({}) } }));

test('unmount fences every native media operation for the project generation', async () => {
    jest.useFakeTimers();
    const doc = envelope(emptyTimeline());
    mockRequest.mockImplementation(async (path: string) => path.endsWith('/document') ? { document: doc, revision: 1 } : { project: { name: 'Test' } });
    const bump = jest.spyOn(editorMedia, 'bumpProjectGeneration').mockResolvedValue(1);
    function Harness() { useFullEditorSession({ projectId: doc.project_id }); return null; }
    const root = createRoot();
    try {
        await act(async () => root.render(<Harness />));
        bump.mockClear();
        await act(async () => root.unmount());
        expect(bump).toHaveBeenCalledTimes(1);
        expect(bump).toHaveBeenCalledWith(doc.project_id);
    } finally {
        bump.mockRestore();
        jest.useRealTimers();
    }
});

test('Best Cut on an invalid empty legacy project keeps its derived history base undoable', async () => {
    jest.useFakeTimers();
    const doc = { schema_version: 1 as const, project_id: envelope(null).project_id, brief: 'legacy' };
    expect(documentProblem(doc)).toBe('invalid');
    mockRequest.mockImplementation(async (path: string) => path.endsWith('/document') ? { document: doc, revision: 1 } : { project: { name: 'Test' } });
    let session: ReturnType<typeof useFullEditorSession>;
    function Harness() { session = useFullEditorSession({ projectId: doc.project_id }); return useBestCutEditor(session, doc.project_id, true).sheet; }
    const root = createRoot();
    try {
        await act(async () => root.render(<Harness />));
        const before = webSequenceV3(), timeline = { ...before, markers: [] };
        await act(async () => { expect(mockApply({ before, timeline, uris: {}, plan: null })).toEqual({ status: 'accepted' }); });
        expect(session!.history).toEqual({ canUndo: true, canRedo: false });
        const historyBase = { ...doc, schema_version: 3 as const, timeline: before };
        expect(documentProblem(historyBase)).toBe('invalid');
        // Repair the legacy envelope without replacing Best Cut's undo entry.
        const repaired = { ...session!.currentDocument()!, canvas: { aspect_ratio: '16:9', frame_rate: 30 } };
        expect(documentProblem(repaired)).toBeNull();
        await act(async () => { expect(session!.markDocument(repaired, false)).toEqual({ status: 'accepted' }); });
        for (let cycle = 0; cycle < 2; cycle++) {
            expect(session!.history.canUndo).toBe(true);
            const revision = session!.getEditRevision();
            await act(async () => session!.travel('undo'));
            expect(session!.getEditRevision()).toBe(revision + 1);
            expect(session!.currentDocument()).toEqual(historyBase);
            expect(session!.problem).toBeNull();
            expect(session!.history).toEqual({ canUndo: false, canRedo: true });
            await act(async () => session!.travel('redo'));
            expect(session!.currentDocument()).toEqual(repaired);
            expect(session!.history).toEqual({ canUndo: true, canRedo: false });
        }
    } finally { await act(async () => root.unmount()); jest.useRealTimers(); }
});

test('Best Cut preserves a real tooLarge refusal and permits retry', async () => {
    jest.useFakeTimers();
    const doc = envelope(emptyTimeline());
    mockRequest.mockImplementation(async (path: string) => path.endsWith('/document') ? { document: doc, revision: 1 } : { project: { name: 'Test' } });
    let session: ReturnType<typeof useFullEditorSession>;
    function Harness() { session = useFullEditorSession({ projectId: doc.project_id }); return useBestCutEditor(session, doc.project_id, true).sheet; }
    const root = createRoot();
    try {
        await act(async () => root.render(<Harness />));
        const timeline = nearLimit(false).timeline as ReturnType<typeof emptyTimeline>;
        timeline.text.push({ ...timeline.text[0], id: 't29', start: 2800 }); timeline.seq = 29;
        const value = { before: emptyTimeline(), timeline, uris: { m: 'file://source' }, plan: null };
        await act(async () => { expect(mockApply(value)).toEqual({ status: 'refused', reason: 'tooLarge' }); });
        expect(session!.problem).toBe(t('editorEditGate.tooLarge'));
        expect(session!.currentDocument()).toEqual(doc); expect(session!.history.canUndo).toBe(false);
        expect(session!.localMediaUris).toEqual({});
        await act(async () => { expect(mockApply({ ...value, timeline: webSequenceV3() })).toEqual({ status: 'accepted' }); });
        expect(session!.problem).toBeNull(); expect(session!.localMediaUris).toEqual(value.uris);
    } finally { await act(async () => root.unmount()); jest.useRealTimers(); }
});

test.each(['invalid', 'tooLarge'] as const)('Best Cut refuses a %s history base before any transactional side effects', async reason => {
    jest.useFakeTimers();
    const doc = envelope(emptyTimeline());
    mockRequest.mockImplementation(async (path: string) => path.endsWith('/document') ? { document: doc, revision: 1 } : { project: { name: 'Test' } });
    let session: ReturnType<typeof useFullEditorSession>;
    function Harness() { session = useFullEditorSession({ projectId: doc.project_id }); return useBestCutEditor(session, doc.project_id, true).sheet; }
    const root = createRoot();
    try {
        await act(async () => root.render(<Harness />));
        const revision = session!.getEditRevision();
        const before = reason === 'invalid' ? { ...webSequenceV3(), fps: 29 } : nearLimit(false).timeline as ReturnType<typeof emptyTimeline>;
        if (reason === 'tooLarge') before.text.push({ ...before.text[0], id: 't29', start: 2800 });
        const value = { before, timeline: webSequenceV3(), uris: { m: 'file://source' }, plan: null };
        await act(async () => { expect(mockApply(value)).toEqual({ status: 'refused', reason }); });
        expect(session!.problem).toBe(t(`editorEditGate.${reason}`));
        expect(session!.currentDocument()).toEqual(doc); expect(session!.getEditRevision()).toBe(revision);
        expect(session!.history).toEqual({ canUndo: false, canRedo: false });
        expect(session!.dirty).toBe(false); expect(session!.localMediaUris).toEqual({});
        await act(async () => { expect(mockApply({ ...value, before: webSequenceV3() })).toEqual({ status: 'accepted' }); });
        expect(session!.problem).toBeNull(); expect(session!.localMediaUris).toEqual(value.uris);
        await act(async () => session!.travel('undo'));
        expect(session!.currentDocument()).toEqual(envelope(webSequenceV3()));
    } finally { await act(async () => root.unmount()); jest.useRealTimers(); }
});

test.each(['fresh','populated','later','backup','whileOpen'])('dedicated Undo consumes only its own history entry (%s)', async mode => {
    jest.useFakeTimers();
    const spoken = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    spoken.mockClear();
    const original = webSequenceV3();
    const expected = webSequenceV3();
    const doc = envelope(mode === 'fresh' ? emptyTimeline() : original);
    mockRequest.mockImplementation(async (path: string) => path.endsWith('/document') ? { document: doc, revision: 1 } : { project: { name: 'Test' } });
    let session: ReturnType<typeof useFullEditorSession>, cut: ReturnType<typeof useBestCutEditor>;
    function Harness() {
        session = useFullEditorSession({ projectId: doc.project_id });
        cut = useBestCutEditor(session, doc.project_id, true);
        return cut.sheet;
    }
    const root = createRoot();
    try {
        await act(async () => root.render(<Harness />));
        const value = { before: original, timeline: { ...original, markers: [] }, uris: {}, plan: null, refunded: 5 };
        const submit = mockApply;
        if (mode === 'whileOpen') {
            const assetSource = { projectId: doc.project_id, assetId:'22222222-2222-4222-8222-222222222222' };
            await act(async () => { session.applyBackup('m',assetSource); });
            expected.media.m = { ...expected.media.m, assetSource };
        }
        await act(async () => {
            expect(submit(value)).toEqual({ status: 'accepted' });
            expect(submit(value)).toEqual({ status: 'stale' });
        });
        const undo = cut!.result!.props.onUndo;
        await act(async () => cut.result!.props.onBack());
        await act(async () => cut.review());
        expect(spoken.mock.calls.filter(([line]) => line.includes(t('editorParity.aiEditApplied')))).toEqual([
            [t('editorParity.aiEditApplied') + '. ' + t('bestCut.refunded', { n: 5 })],
        ]);
        if (mode === 'backup') {
            const token = session!.undoToken();
            const source = { projectId: doc.project_id, assetId:'22222222-2222-4222-8222-222222222222' };
            await act(async () => { session.applyBackup('m',source); });
            expect(session!.undoToken()).toBe(token);
            expect(cut!.result).not.toBeNull();
            expect((session!.currentDocument()!.timeline as typeof original).media.m.assetSource).toEqual(source);
            expected.media.m = { ...expected.media.m, assetSource:source };
        }
        if (mode === 'later') {
            await act(async () => { session.markDocument({ ...session.currentDocument()!, brief: 'Later' }); });
            expect(cut!.result).toBeNull();
        }
        const revision = session!.getEditRevision();
        await act(async () => { undo(); undo(); });
        expect(cut!.result).toBeNull();
        if (mode === 'later') {
            expect(session!.getEditRevision()).toBe(revision);
            expect(session!.history.canUndo).toBe(true);
        } else {
            expect(session!.getEditRevision()).toBe(revision + 1);
            expect(session!.currentDocument()).toEqual(envelope(expected));
            expect(cut!.focusPlay()).toBe(true);
            expect(cut!.focusPlay()).toBe(false);
            expect(cut!.refund).toBe(5);
        }
    } finally { spoken.mockRestore(); await act(async () => root.unmount()); jest.useRealTimers(); }
});
