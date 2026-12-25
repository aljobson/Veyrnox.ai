import { act } from 'react';
import { AccessibilityInfo, ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import * as SecureStore from 'expo-secure-store';
import { FullEditorScreen } from '../src/components/editor/FullEditorScreen';
import type { useFullEditorSession } from '../src/components/editor/useFullEditorSession';
import { emptyTimeline, type Timeline } from '../src/lib/nativeEditorModel';
import { t } from '../src/lib/i18n';
import { resetNetworkState } from '../src/lib/networkState';
import { textContrast } from './helpers/editorSheets';
void [AccessibilityInfo, ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View];
const projectId = '11111111-1111-4111-8111-111111111111', jobId = '33333333-3333-4333-8333-333333333333';
const mockEnsure = jest.fn();
jest.mock('../src/lib/aiConsentStore', () => ({ secureStorage: { get: async () => null, set: async () => {}, remove: async () => {} }, aiConsent: { ensure: (...args: unknown[]) => mockEnsure(...args) } }));
const mockRequest = jest.fn(), mockApi = { request: mockRequest, getBalance: async () => ({ balance: 40 }) }, mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn() };
let mockListeners: Set<() => void>;
let mockSession: ReturnType<typeof useFullEditorSession>, mockOwner = 'owner';
jest.mock('../src/lib/editorFlag', () => ({
    ...jest.requireActual('../src/lib/editorFlag'),
    EDITOR_AI_EDIT_ENABLED: true,
    EDITOR_SPEECH_CUT_ENABLED: true,
}));
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: () => mockScheme }));
jest.mock('../src/components/editor/useBestCutAvailability', () => ({ ...jest.requireActual('../src/components/editor/useBestCutAvailability'), useBestCutAvailability: () => ({ quote: { credits: 5, max_seconds: 600, source_types: ['job', 'upload'] }, status: 'ready', retry: () => {} }) }));
jest.mock('../src/lib/voiceoverRecorder', () => ({ VOICEOVER_AVAILABLE: false }));
jest.mock('../src/lib/appCache', () => {
    mockListeners = new Set<() => void>();
    return {
        appStorage: { get: async () => 'seen', set: async () => {}, remove: async () => {} },
        getCacheUser: () => mockOwner,
        subscribeCacheUser: (fn: () => void) => { mockListeners.add(fn); return () => mockListeners.delete(fn); },
    };
});
jest.mock('../src/lib/editorDrafts', () => ({ readDraft: jest.fn().mockResolvedValue(null), writeDraft: jest.fn().mockResolvedValue(true), removeDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ editorDeviceMedia: { files: jest.fn().mockResolvedValue({}), hydrate: jest.fn().mockResolvedValue({}), copy: jest.fn().mockResolvedValue(null), backup: jest.fn().mockResolvedValue(null) } }));
jest.mock('../src/lib/editorMediaDuration', () => ({ probeDuration: jest.fn().mockResolvedValue(12) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'request-key-123456' }));
// The first-run tour covers the export sheet; these tests read the sheet, so the tour counts as already seen.
jest.mock('../src/lib/editorTourStore', () => ({ hasSeenEditorTour: async () => true, markEditorTourSeen: async () => undefined }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue('seen'), setItemAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, usePreventRemove: () => () => {}, useRouter: () => mockRouter }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, beginSessionTask: () => ({ current: () => true }) }) }));
jest.mock('../src/components/editor/EditorMediaPreview', () => ({ EditorMediaPreview: () => null }));
jest.mock('../src/components/chat/MakePanel', () => ({ MakePanel: () => null }));
jest.mock('../src/components/editor/useFullEditorSession', () => ({ useFullEditorSession: (args: any) => {
    mockSession = jest.requireActual('../src/components/editor/useFullEditorSession').useFullEditorSession(args);
    return mockSession;
} }));
const seed = (): Timeline => ({ ...emptyTimeline(), seq: 1, media: { [`j-${jobId}`]: { id: `j-${jobId}`, kind: 'video', name: 'My private take', frames: 360, hasAudio: true } },
    video: [{ id: 'v1', mediaId: `j-${jobId}`, start: 0, in: 0, len: 360, trackId: 'video-0', rate: 1, volume: 1, transition: 0 }] });
jest.setTimeout(30_000);
let root: Root, head: any, mockScheme: 'light' | 'dark' = 'light';
const nodes = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && typeof n.props.onClick === 'function');
async function press(label: string) { const matches = nodes(label); expect(matches).toHaveLength(1); await act(async () => matches[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); }
async function render() { await act(async () => root.render(<FullEditorScreen projectId={projectId} />)); }
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks(); resetNetworkState();
    mockEnsure.mockReset().mockResolvedValue(undefined);
    mockOwner = 'owner'; head = { revision: 4, document: { schema_version: 3, project_id: projectId, timeline: seed() } };
    mockRequest.mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
        if (path.endsWith('/quote')) { return { credits: 7, max_seconds: 60, languages: ['en'], max_commands: 20, max_instruction_chars: 500 }; }
        if (init?.method === 'PUT') return { revision: JSON.parse(init.body as string).expected_revision + 1 };
        if (path.endsWith('/document')) return head;
        return { project: { id: projectId, workspace_id: 'workspace', name: 'Cut' } };
    }); root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); jest.useRealTimers(); });

// Only what the open sheet shows: the editor behind it is measured by its own pictures.
const sheetText = () => { const sheet = root.container.queryAll(node => node.type === 'RCTModalHostView' || node.type === 'Modal').at(-1)!; expect(sheet).toBeDefined(); return textContrast(sheet, mockScheme); };
const hard = () => sheetText().filter(item => item.ratio < 4.5).map(item => `${item.text} ${item.ratio.toFixed(2)}`);
const aiTools = async () => { await act(async () => mockSession.setSelection({ track: 'video', id: 'v1' })); await act(async () => nodes(t('editorSimple.aiEdit')).at(-1)!.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); };
const places: Record<string, () => Promise<void>> = {
    export: () => press(t('editor.export')),
    'AI Edit': async () => { await aiTools(); await press(t('editorAi.describe')); },
    'cut silences': async () => { await aiTools(); await press(t('editorSpeech.silences')); },
    filters: async () => { await press(t('editorSimple.cut')); await press(t('editor.filters')); },
    polish: async () => { await press(t('editorSimple.cut')); await press(t('editorSimple.polish')); },
    canvas: async () => { await act(async () => root.container.queryAll(n => String(n.props.accessibilityLabel).startsWith(t('editor.shape') + ' ·') && typeof n.props.onClick === 'function').at(-1)!.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); await press(t('editorParity.canvasSettings')); },
    volume: async () => { await act(async () => mockSession.setSelection({ track: 'video', id: 'v1' })); await press(t('editor.volume')); },
    'Best Cut': () => act(async () => nodes(t('editorSimple.aiEdit'))[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })),
};
describe.each(['light', 'dark'] as const)('with the phone in %s appearance', scheme => {
    test.each(Object.keys(places))('every word on the %s sheet can be read', async place => {
        mockScheme = scheme;
        await render(); await places[place]();
        expect(sheetText().length).toBeGreaterThan(3);
        expect(hard()).toEqual([]);
    });
    test('every word of the rename box and the privacy notice can be read', async () => {
        mockScheme = scheme;
        jest.mocked(SecureStore.getItemAsync).mockResolvedValueOnce(null);
        await render(); expect(sheetText().map(item => item.text)).toContain(t('editor.privacyTitle')); expect(hard()).toEqual([]);
        await press(t('editor.privacyConfirm')); await press(`${t('projects.rename')} Cut`);
        expect(sheetText().map(item => item.text)).toContain(t('projects.rename')); expect(hard()).toEqual([]);
    });
    test('the chosen export options can be read', async () => {
        mockScheme = scheme;
        await render(); await places.export();
        const chosen = sheetText().filter(item => item.chosen);
        expect(chosen.map(item => item.text)).toEqual(expect.arrayContaining(['720P', '30', t('editorLocalExport.quality.standard'), 'H.264']));
        for (const item of chosen) expect(item.ratio).toBeGreaterThanOrEqual(4.5);
    });
});
