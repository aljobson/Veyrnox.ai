import { act } from 'react';
import { AppState } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import * as SecureStore from 'expo-secure-store';
import { FullEditorScreen } from '../src/components/editor/FullEditorScreen';
import { SHEET_CLOSE_MS } from '../src/components/editor/runAfterSheetCloses';
import { readDraft } from '../src/lib/editorDrafts';
import { hasSeenEditorTour, markEditorTourSeen } from '../src/lib/editorTourStore';
import { emptyTimeline } from '../src/lib/nativeEditorModel';
import { t } from '../src/lib/i18n';
import { resetNetworkState } from '../src/lib/networkState';

const projectId = '11111111-1111-4111-8111-111111111111';
const mockRequest = jest.fn(), mockApi = { request: mockRequest, getBalance: async () => ({ balance: 40 }) }, mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn() };
jest.mock('../src/lib/aiConsentStore', () => ({ secureStorage: { get: async () => null, set: async () => {}, remove: async () => {} }, aiConsent: { ensure: async () => undefined } }));
jest.mock('../src/components/editor/useBestCutAvailability', () => ({ ...jest.requireActual('../src/components/editor/useBestCutAvailability'), useBestCutAvailability: () => ({ quote: { credits: 5, max_seconds: 600, source_types: ['job', 'upload'] }, status: 'ready', retry: () => {} }) }));
// Saved to the account, so a draft can be restored and another device's save can arrive.
jest.mock('../src/lib/projectSyncPreference', () => ({ ...jest.requireActual('../src/lib/projectSyncPreference'), projectSync: async () => 'on' }));
jest.mock('../src/lib/voiceoverRecorder', () => ({ VOICEOVER_AVAILABLE: false }));
jest.mock('../src/lib/appCache', () => ({ appStorage: { get: async () => 'seen', set: async () => {}, remove: async () => {} }, getCacheUser: () => 'owner', subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/editorDrafts', () => ({ readDraft: jest.fn(), writeDraft: jest.fn().mockResolvedValue(true), removeDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ editorDeviceMedia: { files: jest.fn().mockResolvedValue({}), hydrate: jest.fn().mockResolvedValue({}), copy: jest.fn().mockResolvedValue(null), backup: jest.fn().mockResolvedValue(null) } }));
jest.mock('../src/lib/editorMediaDuration', () => ({ probeDuration: jest.fn().mockResolvedValue(12) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'request-key-123456' }));
jest.mock('../src/lib/editorTourStore', () => ({ hasSeenEditorTour: jest.fn(), markEditorTourSeen: jest.fn() }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, usePreventRemove: () => () => {}, useRouter: () => mockRouter }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, beginSessionTask: () => ({ current: () => true }) }) }));
jest.mock('../src/components/editor/EditorMediaPreview', () => ({ EditorMediaPreview: () => null }));
jest.mock('../src/components/chat/MakePanel', () => ({ MakePanel: () => null }));

jest.setTimeout(30_000);
/** How often the editor looks for a newer save from another device. */
const SAVE_WATCH_MS = 15_000;
let root: Root, revision = 4;
const words = (node: any): string => typeof node === 'string' ? node : (node.children ?? []).map(words).join(' ');
/** Every sheet iOS is being asked to show right now. Two at once is the freeze. */
const showing = () => root.container.queryAll(node => node.type === 'RCTModalHostView' || node.type === 'Modal').map(node => {
    const text = words(node);
    if (text.includes(t('editor.privacyTitle'))) return 'privacy';
    if (text.includes(t('editorTour.title'))) return 'tour';
    if (text.includes(t('editor.restore'))) return 'recovery';
    if (text.includes(t('editor.conflict'))) return 'conflict';
    return text.includes(t('editorParity.heroBestCut')) ? 'best cut' : `unknown: ${text}`;
});
const tap = (label: string) => act(async () => {
    const found = root.container.queryAll(node => typeof node.props.onClick === 'function' && (node.props.accessibilityLabel === label || words(node).trim() === label));
    expect(found.length).toBeGreaterThan(0);
    found.at(-1)!.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 });
});
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const open = (props: Partial<Parameters<typeof FullEditorScreen>[0]> = {}) => act(async () => root.render(<FullEditorScreen projectId={projectId} {...props} />));
const finishTour = async () => { await tap(t('editorTour.next')); await tap(t('editorTour.next')); await tap(t('editorTour.done')); };

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks(); resetNetworkState(); revision = 4;
    Object.defineProperty(AppState, 'currentState', { value: 'active', writable: true, configurable: true });
    jest.mocked(SecureStore.getItemAsync).mockResolvedValue(null);
    jest.mocked(hasSeenEditorTour).mockResolvedValue(false);
    jest.mocked(markEditorTourSeen).mockResolvedValue(undefined);
    jest.mocked(readDraft).mockResolvedValue(null as never);
    mockRequest.mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
        if (init?.method === 'PUT') return { revision: JSON.parse(init.body as string).expected_revision + 1 };
        if (path.endsWith('/document')) return { revision, document: { schema_version: 3, project_id: projectId, timeline: emptyTimeline() } };
        return { project: { id: projectId, workspace_id: 'workspace', name: 'Cut' } };
    });
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.useRealTimers(); });

test('a first visit shows the privacy notice, then the tour, never both', async () => {
    await open();
    expect(showing()).toEqual(['privacy']);
    await tap(t('editor.privacyConfirm'));
    expect(showing()).toEqual([]);
    await wait(SHEET_CLOSE_MS - 1);
    expect(showing()).toEqual([]);
    await wait(1);
    expect(showing()).toEqual(['tour']);
    await finishTour();
    expect(showing()).toEqual([]);
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('veyrnox.editorPrivacyNotice.v1', 'seen');
    expect(markEditorTourSeen).toHaveBeenCalledTimes(1);
});

test('the tour waits until the phone has said whether the privacy notice was read', async () => {
    let answer!: (value: string | null) => void;
    jest.mocked(SecureStore.getItemAsync).mockReturnValue(new Promise(resolve => { answer = resolve; }));
    await open();
    expect(showing()).toEqual([]);
    await act(async () => answer(null));
    expect(showing()).toEqual(['privacy']);
});

test('a phone that already read the privacy notice goes straight to the tour', async () => {
    jest.mocked(SecureStore.getItemAsync).mockResolvedValue('seen');
    await open();
    expect(showing()).toEqual(['tour']);
});

test('opening straight into Best Cut waits for both notices', async () => {
    await open({ startBestCut: true });
    expect(showing()).toEqual(['privacy']);
    await tap(t('editor.privacyConfirm')); await wait(SHEET_CLOSE_MS);
    expect(showing()).toEqual(['tour']);
    await finishTour();
    expect(showing()).toEqual([]);
    await wait(SHEET_CLOSE_MS);
    expect(showing()).toEqual(['best cut']);
});

test('Best Cut still opens at once for someone who has seen both', async () => {
    jest.mocked(SecureStore.getItemAsync).mockResolvedValue('seen');
    jest.mocked(hasSeenEditorTour).mockResolvedValue(true);
    await open({ startBestCut: true });
    expect(showing()).toEqual(['best cut']);
});

test('restoring an unsaved draft comes first, and each notice waits for the sheet before it to close', async () => {
    jest.mocked(readDraft).mockResolvedValue({ owner: 'owner', projectId, baseRevision: 4, updatedAt: 1,
        document: { schema_version: 3, project_id: projectId, timeline: emptyTimeline(), brief: 'draft' } } as never);
    await open();
    expect(showing()).toEqual(['recovery']);
    await tap(t('editor.restore'));
    expect(showing()).toEqual([]);
    await wait(SHEET_CLOSE_MS);
    expect(showing()).toEqual(['privacy']);
    await tap(t('editor.privacyConfirm')); await wait(SHEET_CLOSE_MS);
    expect(showing()).toEqual(['tour']);
});

test.each(['privacy', 'tour'] as const)('a save from another device waits until the %s sheet is answered', async first => {
    if (first === 'tour') jest.mocked(SecureStore.getItemAsync).mockResolvedValue('seen');
    await open();
    expect(showing()).toEqual([first]);
    revision = 9;
    await wait(SAVE_WATCH_MS);
    expect(showing()).toEqual([first]);
    if (first === 'privacy') await tap(t('editor.privacyConfirm')); else await finishTour();
    expect(showing()).toEqual([]);
    await wait(SHEET_CLOSE_MS);
    expect(showing()).toEqual(['conflict']);
});

test('taps wait while one sheet closes, then the editor answers again', async () => {
    const touch = () => root.container.queryAll(node => node.props.pointerEvents === 'none' && words(node).includes(t('editorSimple.cut'))).length === 0;
    jest.mocked(SecureStore.getItemAsync).mockResolvedValue('seen');
    await open(); await finishTour();
    expect(touch()).toBe(false);
    await wait(SHEET_CLOSE_MS);
    expect(touch()).toBe(true);
});

test('an Add link opens its tray behind the notices without a second sheet', async () => {
    await open({ startAdd: true });
    expect(showing()).toEqual(['privacy']);
});

test('the full editor shows the privacy notice and never the tour', async () => {
    await open({ startAdvanced: true });
    expect(showing()).toEqual(['privacy']);
    await tap(t('editor.privacyConfirm')); await wait(SHEET_CLOSE_MS);
    expect(showing()).toEqual([]);
});
