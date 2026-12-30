import { act } from 'react';
import { OpeningComparison } from '../src/components/editor/OpeningComparison';
import { webSequenceV3 } from './fixtures/webSequenceV3';
import { AccessibilityInfo, ActivityIndicator, Keyboard, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import * as SecureStore from 'expo-secure-store';
import { ApiError, type ApiClient } from '../src/lib/api';
import { BestCutSheet } from '../src/components/editor/BestCutSheet';
import { probeDuration } from '../src/lib/editorMediaDuration';
import { t } from '../src/lib/i18n';
void [ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View];
const mockRun = jest.fn(), mockApply = jest.fn(), mockClose = jest.fn(), mockBuildPlanResult = jest.fn(), mockCopy = jest.fn();
const mockNotify = jest.fn().mockResolvedValue('scheduled');
jest.mock('expo-notifications', () => ({
    requestPermissionsAsync: async () => ({ granted: true }),
    scheduleNotificationAsync: (...args: unknown[]) => mockNotify(...args),
}));
const mockOpenBatch = jest.fn();
const mockCreateProject = jest.fn(), mockGetDocument = jest.fn(), mockPutDocument = jest.fn(), mockFetchProject = jest.fn();
let mockPick: (value: any) => void, mockTail = false;
const mockMedia = { id: 'j-33333333-3333-4333-8333-333333333333', kind: 'video', name: 'Take', frames: 300, hasAudio: true, width: 640, height: 360 };
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'test-key' }));
jest.mock('expo-clipboard', () => ({ getStringAsync: jest.fn(), setStringAsync: jest.fn() }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn(), VideoExportPreset: { Passthrough: 0 } }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue(null), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ editorDeviceMedia: { copy: (...args: unknown[]) => mockCopy(...args) } }));
jest.mock('../src/lib/editorMediaDuration', () => ({ probeDuration: jest.fn() }));
jest.mock('../src/lib/editorProjects', () => ({
    createProject: (...args: unknown[]) => mockCreateProject(...args),
    getDocument: (...args: unknown[]) => mockGetDocument(...args),
    putDocument: (...args: unknown[]) => mockPutDocument(...args),
}));
jest.mock('../src/lib/projects', () => ({ fetchProject: (...args: unknown[]) => mockFetchProject(...args) }));
jest.mock('../src/lib/editorLibraryLength', () => ({ libraryMedia: async () => mockMedia }));
jest.mock('../src/lib/aiConsent', () => ({ createConsentGate: () => ({ setUser: jest.fn(), hasAgreed: async () => true, setPrompter: jest.fn(), ensure: async () => {} }) }));
jest.mock('../src/lib/bestCutFlow', () => ({ ...jest.requireActual('../src/lib/bestCutFlow'), createBestCutFlow: () => ({ run: mockRun }) }));
jest.mock('../src/lib/bestCutPlan', () => ({
    ...jest.requireActual('../src/lib/bestCutPlan'),
    buildBestCutPlanResult: (...args: any[]) => mockBuildPlanResult(...args),
}));
jest.mock('../src/lib/applyBestCut', () => ({ ...jest.requireActual('../src/lib/applyBestCut'), applyBestCut: () => ({ timeline: { ...jest.requireActual('../src/lib/nativeEditorModel').emptyTimeline(), video:[{id:'first', start:0, len:60}] }, captionsOmitted: false }) }));
jest.mock('../src/components/JobThumb', () => ({ JobThumb: () => null, useAssetLinks: () => ({}) }));
jest.mock('../src/components/LibraryChooser', () => ({ LibraryChooser: (props: any) => { mockPick = props.onPick; return null; } }));
jest.mock('../src/components/editor/BestCutSettings', () => ({
    BestCutSettings: ({ onChange }: any) => require('react').createElement('button', {
        accessibilityLabel: 'Use Spanish',
        onClick: () => onChange({ captions: true, language: 'es' }),
    }),
}));
let mockMounted = 0;
let mockStore: ReturnType<typeof import('../src/components/editor/editorFrameStore').createFrameStore>;
let mockReady: (value: boolean, clip?:string) => void, mockFailure: () => void;
jest.mock('../src/components/editor/BestCutCanvas', () => ({
    BestCutCanvas: ({children}: any) => children, PreviewPosition: () => null,
}));
jest.mock('../src/components/editor/EditorPlayback', () => ({
    PlaybackPreview: (props: any) => {
        jest.requireActual('react').useEffect(() => {
            mockMounted++;
            return () => { mockMounted--; };
        }, []);
        mockStore = props.frameStore;
        mockReady = (value, clip = props.timeline.video[0]?.id) => props.onPreviewReady(value, clip);
        mockFailure = props.onPreviewError;
        return null;
    },
}));
let root: Root;
const nodes = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && typeof n.props.onClick === 'function');
const visible = (value: string) => root.container.queryAll(n => n.children.includes(value)).length > 0;
async function press(label: string) { const matches = nodes(label); expect(matches).toHaveLength(1); await act(async () => matches[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); }
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks(); root = createRoot();
    jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValue({ canceled: true, assets: null });
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: true, assets: null });
    mockCopy.mockResolvedValue({ file: 'file:///project/clip.mp4', type: 'video/mp4', size: 1000, seconds: 8, verified: true });
    mockFetchProject.mockResolvedValue({ id: 'project', workspaceId: 'workspace' });
    mockCreateProject.mockResolvedValue({ id: 'reel-2' });
    mockGetDocument.mockResolvedValue({ revision: 0, document: { schema_version: 3, project_id: 'reel-2' } });
    mockPutDocument.mockResolvedValue({ revision: 1 });
    mockRun.mockResolvedValue({ inputs: [{ mediaId: mockMedia.id, analysis: { language: 'en' } }], silent: [], refunded: 0 });
    mockBuildPlanResult.mockImplementation(() => ({ ok: true, plan: {
        fps: 30, ranges: [], removedPauses: 1, removedRetakes: 0, removedRepeats: 0,
        matchedLines: 0, missingLines: [], droppedClips: 0,
        warnings: mockTail ? ['output_limit_reached'] : [], warningDetails: [],
    } }));
    mockApply.mockReturnValue({ status: 'refused', reason: 'tooLarge' });
});
afterEach(async () => { await act(async () => root.unmount()); });
test('Best Cut requests camera-roll video passthrough instead of a quality-losing transcode', async () => {
    const api = { getBalance: jest.fn().mockResolvedValue({ balance: 100 }) } as unknown as ApiClient;
    await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={{ credits: 1, max_seconds: 60, languages: ['en'] }} onClose={mockClose} onApply={mockApply} />));
    await press(t('bestCut.camera'));
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith(expect.objectContaining({
        mediaTypes: ['videos'], allowsMultipleSelection: true, selectionLimit: 10,
        videoExportPreset: ImagePicker.VideoExportPreset.Passthrough,
    }));
});
test('Best Cut exposes the reference Batch AI Edit action in its header', async () => {
    const api = { getBalance: jest.fn().mockResolvedValue({ balance: 100 }) } as unknown as ApiClient;
    await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={{ credits: 1, max_seconds: 60, languages: ['en'] }} onClose={mockClose} onOpenBatch={mockOpenBatch} onApply={mockApply} />));
    await press('Batch AI Edit');
    expect(mockOpenBatch).toHaveBeenCalledTimes(1);
});
test('advanced settings expose Music Video, Multiple Reels, output count and Original shape', async () => {
    const api = { getBalance: jest.fn().mockResolvedValue({ balance: 100 }) } as unknown as ApiClient;
    await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={{ credits: 1, max_seconds: 60, languages: ['en'] }} onClose={mockClose} onApply={mockApply} />));
    await press('More AI Edit settings');
    const music = root.container.queryAll(node => node.props.accessibilityLabel === 'Music Video');
    const reels = root.container.queryAll(node => node.props.accessibilityLabel === 'Multiple Reels');
    expect(music).toHaveLength(1);
    expect(reels).toHaveLength(1);
    const count = () => root.container.queryAll(node => node.props.accessibilityLabel === 'Videos from this recording' && !!node.props.accessibilityValue)[0];
    expect(count().props.accessibilityValue).toMatchObject({ min: 1, max: 5, now: 1 });
    // The switch and the slider are one choice: each moves the other.
    await act(async () => reels[0].props.onChange({ nativeEvent: { value: true } }));
    expect(count().props.accessibilityValue).toMatchObject({ now: 2 });
    await act(async () => count().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(count().props.accessibilityValue).toMatchObject({ now: 3 });
    await act(async () => reels[0].props.onChange({ nativeEvent: { value: false } }));
    expect(count().props.accessibilityValue).toMatchObject({ now: 1 });
    expect(nodes('Original')).toHaveLength(1);
});
test('Add script opens the settings page on an empty script box, and Back keeps the words', async () => {
    const api = { getBalance: jest.fn().mockResolvedValue({ balance: 100 }) } as unknown as ApiClient;
    await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={{ credits: 1, max_seconds: 60, languages: ['en'] }} onClose={mockClose} onApply={mockApply} />));
    const box = () => root.container.queryAll(node => node.props.accessibilityLabel === t('bestCut.script') && node.props.maxLength === 20000);
    expect(box()).toHaveLength(0);
    await press(t('bestCut.addScript'));
    expect(box()).toHaveLength(1);
    expect(nodes(t('bestCut.library'))).toHaveLength(0);
    jest.mocked(Clipboard.getStringAsync).mockResolvedValueOnce('').mockResolvedValueOnce('Hello there.');
    await press(t('bestCut.paste'));
    expect(visible(t('bestCut.pasteEmpty'))).toBe(true);
    await press(t('bestCut.paste'));
    expect(visible(t('bestCut.pasteEmpty'))).toBe(false);
    expect(box()[0].props.value).toBe('Hello there.');
    await press(t('common.back'));
    expect(nodes(t('bestCut.library'))).toHaveLength(1);
    // A written script is ticked, not offered again as "Add script".
    expect(nodes(t('bestCut.addScript'))).toHaveLength(0);
    await press(t('bestCut.script'));
    expect(box()[0].props.value).toBe('Hello there.');
    expect(mockClose).not.toHaveBeenCalled();
});
test('the fixed buttons step aside while a box is being typed in', async () => {
    const heard: [string, () => void][] = [];
    const say = (name: string) => act(async () => { for (const [event, call] of [...heard]) if (event === name) call(); });
    const listen = jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, call: () => void) => { heard.push([name, call]); return { remove() {} }; }) as never);
    try {
        const api = { getBalance: jest.fn().mockResolvedValue({ balance: 100 }) } as unknown as ApiClient;
        await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={{ credits: 1, max_seconds: 60, languages: ['en'] }} onClose={mockClose} onApply={mockApply} />));
        const footer = () => root.container.queryAll(node => node.props.testID === 'best-cut-footer');
        await press(t('bestCut.addScript'));
        expect(footer()).toHaveLength(1);
        await say('keyboardDidShow');
        expect(footer()).toHaveLength(0);
        await say('keyboardDidHide');
        expect(footer()).toHaveLength(1);
    } finally { listen.mockRestore(); }
});
test('a failed run explains itself beside the button, and Create fills its row', async () => {
    mockRun.mockRejectedValueOnce(new ApiError(503, 'provider_unavailable'));
    await run(false);
    const footer = root.container.queryAll(node => node.props.testID === 'best-cut-footer')[0];
    expect(footer.queryAll(node => node.props.accessibilityLiveRegion === 'polite' && node.children.length > 0).length).toBeGreaterThan(0);
    let row = nodes(t('bestCut.title'))[0].parent;
    while (row && StyleSheet.flatten(row.props.style)?.flex !== 1) row = row.parent;
    expect(row?.parent?.props.style).toMatchObject({ flexDirection: 'row' });
});
test('a cancelled run asks for agreement again before Restart can spend', async () => {
    mockRun.mockImplementationOnce((_clips, _quote, signal: AbortSignal) => new Promise((_done, fail) => signal.addEventListener('abort', () => fail(new ApiError(499, 'cancelled')))));
    await run(false);
    await press(t('bestCut.cancel'));
    const restart = () => root.container.queryAll(node => node.props.accessibilityLabel === t('editorParity.restartAiEdit') && !!node.props.accessibilityState)[0];
    expect(restart().props.accessibilityState.disabled).toBe(false);
    const agree = root.container.queryAll(node => node.props.accessibilityLabel === t('bestCut.agree') && typeof node.props.onChange === 'function')[0];
    await act(async () => agree.props.onChange({ nativeEvent: { value: false } }));
    expect(restart().props.accessibilityState.disabled).toBe(true);
});
test('a saved language is used even when the settings page was never opened', async () => {
    jest.mocked(SecureStore.getItemAsync).mockImplementation(async key => key === 'veyrnox.bestCut.settings.v1' ? JSON.stringify({ captions: true, language: 'fr' }) : null);
    try { await run(false); } finally { jest.mocked(SecureStore.getItemAsync).mockResolvedValue(null); }
    expect(mockRun.mock.calls[0][4]).toBe('fr');
});
test('only the progress shows while a cut is running, and Pause and add notes opens the notes box', async () => {
    mockRun.mockImplementationOnce((_clips, _quote, signal: AbortSignal) => new Promise((_done, fail) => signal.addEventListener('abort', () => fail(new ApiError(499, 'cancelled')))));
    await run(false);
    expect(nodes(t('bestCut.library'))).toHaveLength(0);
    expect(nodes(t('bestCut.title'))).toHaveLength(0);
    await press(t('editorParity.pauseAddNotes'));
    expect(root.container.queryAll(node => node.props.accessibilityLabel === t('bestCut.notes') && node.props.maxLength === 2000)).toHaveLength(1);
    expect(nodes(t('bestCut.title'))).toHaveLength(1);
});
test('Multiple Reels saves each additional validated output as a separate project', async () => {
    const analysis = { version: 1 as const, assetId: mockMedia.id, duration: 130, provider: 'fal-scribe-v2' as const, transcript: 'first second', language: 'en', chunks: [
        { start: 0, end: 59, text: 'first' }, { start: 60, end: 120, text: 'second' },
    ] };
    mockRun.mockResolvedValueOnce({ inputs: [{ mediaId: mockMedia.id, analysis }], silent: [], refunded: 0 });
    mockBuildPlanResult.mockReturnValueOnce({ ok: true, plan: {
        fps: 30, ranges: [{ mediaId: mockMedia.id, from: 0, to: 1800, start: 0, label: 'first' }],
        removedPauses: 0, removedRetakes: 0, removedRepeats: 0, matchedLines: 0, missingLines: [], droppedClips: 0,
        warnings: ['output_limit_reached'], warningDetails: [{ code: 'output_limit_reached', parameters: { count: 1, omitted: [{ mediaId: mockMedia.id, from: 1800, to: 3600, start: 0, label: 'second' }] } }],
    } });
    const api = { getBalance: jest.fn().mockResolvedValue({ balance: 100 }) } as unknown as ApiClient;
    await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={{ credits: 1, max_seconds: 60, languages: ['en'] }} onClose={mockClose} onApply={mockApply} />));
    await press(t('bestCut.library'));
    await act(async () => mockPick({ jobId: mockMedia.id.slice(2), name: 'Take' }));
    await press('More AI Edit settings');
    const reels = root.container.queryAll(node => node.props.accessibilityLabel === 'Multiple Reels');
    await act(async () => reels[0].props.onChange({ nativeEvent: { value: true } }));
    await press(t('bestCut.title'));
    expect(mockCreateProject).toHaveBeenCalledWith(api, 'workspace', 'Best Cut Reel 2', 'test-key');
    expect(mockPutDocument).toHaveBeenCalledWith(api, 'reel-2', 0, expect.objectContaining({ project_id: 'reel-2', schema_version: 3 }), 'test-key');
});
test('Best Cut imports multiple video files through the bounded copy-only path', async () => {
    jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///provider/take.mp4', name: 'take.mp4', size: 1000, mimeType: 'video/mp4' }] } as never);
    jest.mocked(probeDuration).mockResolvedValue(8);
    const api = { getBalance: jest.fn().mockResolvedValue({ balance: 100 }) } as unknown as ApiClient;
    await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={{ credits: 1, max_seconds: 60, languages: ['en'] }} onClose={mockClose} onApply={mockApply} />));
    await press(t('bestCut.files'));
    expect(DocumentPicker.getDocumentAsync).toHaveBeenCalledWith({ type: ['video/mp4', 'video/quicktime'], multiple: true, copyToCacheDirectory: true });
    expect(mockCopy).toHaveBeenCalledWith('project', 'l-test-key', 'file:///provider/take.mp4', 'video/mp4', 8);
    expect(visible('take.mp4')).toBe(true);
});
async function run(tail: boolean) {
    mockTail = tail;
    const api = { getBalance: jest.fn().mockResolvedValue({ balance: 100 }) } as unknown as ApiClient;
    await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={{ credits: 1, max_seconds: 60, languages: ['en'] }} onClose={mockClose} onApply={mockApply} />));
    await press(t('bestCut.library'));
    await act(async () => mockPick({ jobId: mockMedia.id.slice(2), name: 'Take' }));
    await press(t('bestCut.title'));
    if (tail) await press(t('bestCut.apply'));
}
test.each([false, true])('Best Cut gate refusal retains preview and offers no paid retry (tail=%s)', async tail => {
    await run(tail);
    expect(mockApply).toHaveBeenCalledTimes(1); expect(mockClose).not.toHaveBeenCalled();
    expect(visible(t('editorEditGate.tooLarge'))).toBe(true); expect(visible(t('bestCut.stale'))).toBe(false);
    expect(nodes(t('bestCut.apply'))).toHaveLength(1); expect(nodes(t('bestCut.title'))).toHaveLength(0);
    expect(nodes(t('bestCut.library'))[0].props.accessibilityState.disabled).toBe(true);
    expect(mockRun).toHaveBeenCalledTimes(1);
    await press(t('bestCut.close')); expect(mockClose).toHaveBeenCalledTimes(1);
});
test.each(['stale', 'not-live'])('Best Cut only uses stale wording for a changed revision (%s)', async status => {
    mockApply.mockReturnValue({ status }); await run(false);
    expect(visible(t('bestCut.stale'))).toBe(status === 'stale'); expect(mockClose).not.toHaveBeenCalled();
    expect(nodes(t('bestCut.title'))).toHaveLength(0); expect(mockRun).toHaveBeenCalledTimes(1);
});
test('Best Cut keeps a refused no-speech preview without restarting analysis', async () => {
    mockRun.mockImplementationOnce(async (_clips, _quote, _signal, progress) => {
        progress({ phase: 'no-speech', index: 0, fraction: 1, refunded: 0 });
        return { inputs: [], silent: [mockMedia.id], refunded: 0 };
    });
    await run(false); await press(t('bestCut.tryAnyway'));
    expect(visible(t('editorEditGate.tooLarge'))).toBe(true);
    expect(nodes(t('bestCut.apply'))).toHaveLength(1); expect(nodes(t('bestCut.title'))).toHaveLength(0);
    expect(nodes(t('bestCut.chooseAnother'))).toHaveLength(0); expect(mockRun).toHaveBeenCalledTimes(1);
    await press(t('bestCut.close')); expect(mockClose).toHaveBeenCalledTimes(1);
});
test('a no-speech result can be discarded to choose different clips without another paid request', async () => {
    mockRun.mockImplementationOnce(async (_clips, _quote, _signal, progress) => {
        progress({ phase: 'no-speech', index: 0, fraction: 1, refunded: 1 });
        return { inputs: [], silent: [mockMedia.id], refunded: 1 };
    });
    await run(false);
    expect(nodes(t('bestCut.chooseAnother'))).toHaveLength(1);
    await press(t('bestCut.chooseAnother'));
    expect(nodes(t('bestCut.chooseAnother'))).toHaveLength(0);
    expect(nodes(t('bestCut.title'))).toHaveLength(1);
    expect(nodes(t('bestCut.title'))[0].props.accessibilityState.disabled).toBe(true);
    expect(mockRun).toHaveBeenCalledTimes(1);
    expect(mockApply).not.toHaveBeenCalled();
});
test('Best Cut sends the selected language to paid analysis without relabelling provider output locally', async () => {
    const providerAnalysis = { language: 'en' };
    mockRun.mockResolvedValueOnce({ inputs: [{ mediaId: mockMedia.id, analysis: providerAnalysis }], silent: [], refunded: 0 });
    const api = { getBalance: jest.fn().mockResolvedValue({ balance: 100 }) } as unknown as ApiClient;
    await act(async () => root.render(<BestCutSheet api={api} projectId="project" quote={{ credits: 1, max_seconds: 60, languages: ['en'] }} onClose={mockClose} onApply={mockApply} />));
    await press(t('bestCut.library'));
    await act(async () => mockPick({ jobId: mockMedia.id.slice(2), name: 'Take' }));
    await press('More AI Edit settings');
    await press('Use Spanish');
    await press(t('bestCut.title'));
    expect(mockBuildPlanResult).toHaveBeenCalledTimes(1);
    expect(mockRun.mock.calls[0][4]).toBe('es');
    expect(mockBuildPlanResult.mock.calls[0][0][0].analysis.language).toBe('en');
    expect(providerAnalysis.language).toBe('en');
    expect(mockRun).toHaveBeenCalledTimes(1);
});

test.each(['both','shorter','close','error'])('opening preview waits for an explicit decision (%s)', async which => {
    const plan = { fps:30, ranges:[{start:0},{start:60}], warnings:[], warningDetails:[], removedRetakes:0 };
    mockRun.mockResolvedValueOnce({ inputs:[{mediaId:mockMedia.id,analysis:{language:'en'}}], silent:[], refunded:1 });
    mockBuildPlanResult.mockReturnValueOnce({ ok:true, plan, opening:{
        first:'First opening.', second:'Second opening.', plan:{ ...plan, removedRetakes:1 },
    } });
    mockApply.mockReturnValue({ status:'accepted' });
    await run(false);
    expect(mockApply).not.toHaveBeenCalled();
    expect(nodes(t('bestCut.applyBoth'))).toHaveLength(1);
    expect(visible(t('bestCut.oneRefund'))).toBe(true);
    expect(nodes(t('bestCut.second'))[0].props.accessibilityState.disabled).toBe(true);
    const old = mockReady;
    await act(async () => old(true));
    await press(t('bestCut.second'));
    await act(async () => old(true));
    expect(nodes(t('bestCut.applySecond'))[0].props.accessibilityState.disabled).toBe(true);
    expect(visible(t('editor.loadingmediapreview'))).toBe(true);
    expect(mockApply).not.toHaveBeenCalled();
    if (which === 'error') {
        const late = mockReady;
        await act(async () => mockFailure());
        await act(async () => late(true));
        expect(visible(t('bestCut.secondUnavailable'))).toBe(true);
        expect(visible(t('editor.loadingmediapreview'))).toBe(true);
        expect(nodes(t('bestCut.retryPreview'))[0].props.accessibilityState.disabled).toBe(false);
        await act(async () => mockReady(true));
        expect(visible(t('editor.loadingmediapreview'))).toBe(false);
        expect(nodes(t('bestCut.applyBoth'))).toHaveLength(1);
        expect(mockApply).not.toHaveBeenCalled();
        return;
    }
    expect(visible(t('bestCut.skipped'))).toBe(true);
    await act(async () => mockReady(true));
    expect(visible(t('editor.loadingmediapreview'))).toBe(false);
    const previous = mockReady;
    await press(t('bestCut.replay'));
    await act(async () => previous(true));
    expect(nodes(t('editor.pause'))).toHaveLength(0);
    await act(async () => mockReady(true));
    expect(nodes(t('editor.pause'))).toHaveLength(1);
    await press(t('bestCut.both'));
    expect(nodes(t('editor.play'))).toHaveLength(1);
    expect(mockApply).not.toHaveBeenCalled();
    if (which === 'close') {
        await press(t('bestCut.close'));
        expect(mockApply).not.toHaveBeenCalled();
    } else {
        if (which === 'shorter') {
            await act(async () => mockReady(true));
            await press(t('bestCut.second'));
            await act(async () => mockReady(true));
        }
        await press(which === 'shorter' ? t('bestCut.applySecond') : t('bestCut.applyBoth'));
        expect(mockApply).toHaveBeenCalledTimes(1);
        expect(mockApply.mock.calls[0][0].plan.removedRetakes).toBe(which === 'shorter' ? 1 : 0);
    }
    expect(mockRun).toHaveBeenCalledTimes(1);
    expect(mockClose).toHaveBeenCalledTimes(1);
});

test('a ready request made during analysis notifies once at comparison without applying', async () => {
    let resolve!: (result: unknown) => void;
    const pending = new Promise(done => { resolve = done; });
    mockRun.mockReturnValueOnce(pending);
    const plan = { fps:30, ranges:[{start:0},{start:60}], warnings:[], warningDetails:[], removedRetakes:0 };
    mockBuildPlanResult.mockReturnValueOnce({ok:true, plan, opening:{first:'First.',second:'Second.',plan}});
    await run(false);
    await press(t('editorParity.knowWhenReady'));
    await act(async () => resolve({inputs:[{mediaId:mockMedia.id,analysis:{language:'en'}}],silent:[],refunded:0}));
    expect(nodes(t('bestCut.applyBoth'))).toHaveLength(1);
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockApply).not.toHaveBeenCalled();
});

test.each([1,2,3,4])('protect a later %i-frame successor and reject the outgoing tick',async len=>{
    jest.useFakeTimers();
    try {
        const both=webSequenceV3(), clip=both.video[0], apply=jest.fn();
        both.video=[{...clip,id:'first',start:0,len:8}];
        const shorter={...both,video:[...both.video,{...clip,id:'next',start:8,len}]};
        await act(async()=>root.render(<OpeningComparison api={{request:jest.fn(),stream:jest.fn(),getBalance:jest.fn()}} uris={{}} both={both} shorter={shorter}
            first="A" second="B" onClose={jest.fn()} onApply={apply}/>));
        await act(async()=>mockReady(true,'first'));
        expect(nodes(t('bestCut.second'))[0].props.accessibilityState.disabled).toBe(len<=3);
        if(len<=3) {
            expect(visible(t('bestCut.listen'))).toBe(false);
            expect(visible(t('bestCut.tiny'))).toBe(true);
            expect(nodes(t('bestCut.second'))[0].props.accessibilityHint).toBe(t('bestCut.tiny'));
            return;
        }
        await press(t('bestCut.second'));
        await act(async()=>mockReady(true,'first'));
        await press(t('editor.play'));
        const click=nodes(t('bestCut.applySecond'))[0].props.onClick;
        await act(async()=>{
            jest.advanceTimersByTime(Math.ceil(8000/both.fps));
            mockReady(true,'first');
            click({nativeEvent:{}});
        });
        expect(apply).not.toHaveBeenCalled();
        await act(async()=>mockReady(true,'next'));
        await press(t('bestCut.applySecond'));
        expect(apply).toHaveBeenCalledTimes(1);
    } finally {jest.useRealTimers();}
});

test('failed Both removes the player until deliberate replay',async()=>{
    const both=webSequenceV3();
    await act(async()=>root.render(<OpeningComparison api={{request:jest.fn(),stream:jest.fn(),getBalance:jest.fn()}} uris={{}} both={both} shorter={both}
        first="A" second="B" onClose={jest.fn()} onApply={jest.fn()}/>));
    const old=mockReady;
    expect(mockMounted).toBe(1);
    await act(async()=>mockFailure());
    await act(async()=>old(true));
    expect(mockMounted).toBe(0);
    expect(nodes(t('editor.play'))[0].props.accessibilityState.disabled).toBe(true);
    expect(visible(t('editor.previewunavailable'))).toBe(true);
    await press(t('bestCut.retryPreview'));
    expect(mockMounted).toBe(1);
    expect(mockReady).not.toBe(old);
});

test('Close retires both decks before the modal owner unmounts',async()=>{
    const both=webSequenceV3(), close=jest.fn(), apply=jest.fn();
    await act(async()=>root.render(<OpeningComparison api={{request:jest.fn(),stream:jest.fn(),getBalance:jest.fn()}} uris={{}} both={both} shorter={both}
        first="A" second="B" onClose={close} onApply={apply}/>));
    const deferredClose=nodes(t('bestCut.close'))[0].props.onClick;
    await act(async()=>mockReady(true));
    await press(t('bestCut.second'));
    const stop=jest.fn(()=>expect(mockStore.comparison.live).toBe(false));
    for(let i=0;i<2;i++) mockStore.comparison.players.add({stop,pause:jest.fn(),valid:()=>true});
    close.mockImplementation(()=>expect(stop).toHaveBeenCalledTimes(2));
    await act(async()=>deferredClose({nativeEvent:{}}));
    expect(close).toHaveBeenCalledTimes(1);
    await act(async()=>mockReady(true));
    await press(t('bestCut.applySecond'));
    expect(apply).not.toHaveBeenCalled();
});

test.each([2,3,4])('a delayed tick protects %i still frames and excludes loading',async total=>{
    jest.useFakeTimers();
    try {
        const both=webSequenceV3(), base=both.video[0];
        both.video=[{...base,id:'a',start:0,len:6},{...base,id:'b',start:6,len:2},{...base,id:'c',start:8,len:30}];
        if(total>2) both.video.splice(2,1,{...base,id:'extra',start:8,len:total-2},{...base,id:'c',start:6+total,len:30});
        await act(async()=>root.render(<OpeningComparison api={{request:jest.fn(),stream:jest.fn(),getBalance:jest.fn()}} uris={{}} both={both} shorter={both}
            first="A" second="B" onClose={jest.fn()} onApply={jest.fn()}/>));
        if(total>2){
            expect(visible(t('bestCut.holdLimit'))).toBe(total===4);
            expect(mockMounted).toBe(total===4?0:1);
            expect(nodes(t('bestCut.applyBoth'))).toHaveLength(1);
            return;
        }
        await act(async()=>mockReady(true,'a'));
        let now=0;
        const clock=jest.spyOn(performance,'now').mockImplementation(()=>now);
        await press(t('editor.play'));
        const stop=jest.fn(()=>expect(mockStore.get()).toBe(0));
        mockStore.comparison.players.add({stop,pause:jest.fn(),valid:()=>true});
        now=400;
        await act(async()=>jest.advanceTimersByTimeAsync(40));
        expect(stop).toHaveBeenCalledTimes(1);
        expect(mockStore.get()).toBe(6);
        mockStore.comparison.players.clear();
        now=1100;
        await act(async()=>mockReady(true,'b'));
        now+=40;
        await act(async()=>jest.advanceTimersByTimeAsync(40));
        expect(mockStore.get()).toBe(7);
        now+=40;
        await act(async()=>jest.advanceTimersByTimeAsync(40));
        expect(mockStore.get()).toBe(8);
        clock.mockRestore();
    } finally {jest.useRealTimers();}
});

test('missing first picture reaches retry without hiding Both or Close',async()=>{
    jest.useFakeTimers();
    try {
        const both=webSequenceV3();
        await act(async()=>root.render(<OpeningComparison api={{request:jest.fn(),stream:jest.fn(),getBalance:jest.fn()}} uris={{}} both={both} shorter={both}
            first="A" second="B" onClose={jest.fn()} onApply={jest.fn()}/>));
        await act(async()=>jest.advanceTimersByTimeAsync(3001));
        expect(nodes(t('bestCut.retryPreview'))[0].props.accessibilityState.disabled).toBe(false);
        expect(nodes(t('bestCut.applyBoth'))).toHaveLength(1);
        expect(nodes(t('bestCut.close'))).toHaveLength(1);
    } finally {jest.useRealTimers();}
});

test('five percent delayed callbacks follow elapsed time and never count paused time',async()=>{
    jest.useFakeTimers();
    try {
        const both=webSequenceV3();
        both.video=[{...both.video[0],id:'a',start:0,len:120}];
        await act(async()=>root.render(<OpeningComparison api={{request:jest.fn(),stream:jest.fn(),getBalance:jest.fn()}} uris={{}} both={both} shorter={both}
            first="A" second="B" onClose={jest.fn()} onApply={jest.fn()}/>));
        await act(async()=>mockReady(true,'a'));
        let now=0;
        const clock=jest.spyOn(performance,'now').mockImplementation(()=>now);
        await press(t('editor.play'));
        for(let i=1;i<=30;i++) {
            now=i*35;
            await act(async()=>jest.advanceTimersByTimeAsync(35));
        }
        expect(mockStore.get()).toBe(31);
        await press(t('editor.pause'));
        expect(visible(t('bestCut.checkPosition'))).toBe(true);
        now+=1000;
        await act(async()=>mockReady(true,'a'));
        await press(t('editor.play'));
        now+=35;
        await act(async()=>jest.advanceTimersByTimeAsync(35));
        expect(mockStore.get()).toBe(32);
        await act(async()=>{ mockReady(false); mockReady(true,'a'); });
        now+=35;
        await act(async()=>jest.advanceTimersByTimeAsync(35));
        expect(mockStore.get()).toBe(33);
        clock.mockRestore();
    } finally {jest.useRealTimers();}
});

test('a player that did not stop prevents promotion',async()=>{
    jest.useFakeTimers();
    try {
        const both=webSequenceV3(), base=both.video[0];
        both.video=[{...base,id:'a',start:0,len:6},{...base,id:'b',start:6,len:10}];
        await act(async()=>root.render(<OpeningComparison api={{request:jest.fn(),stream:jest.fn(),getBalance:jest.fn()}} uris={{}} both={both} shorter={both}
            first="A" second="B" onClose={jest.fn()} onApply={jest.fn()}/>));
        await act(async()=>mockReady(true,'a'));
        mockStore.comparison.players.add({stop:()=>false,pause:jest.fn(),valid:()=>true});
        await press(t('editor.play'));
        await act(async()=>jest.advanceTimersByTimeAsync(250));
        expect(mockStore.get()).toBeLessThan(6);
        expect(mockStore.comparison.live).toBe(false);
        expect(nodes(t('bestCut.retryPreview'))).toHaveLength(1);
    } finally {jest.useRealTimers();}
});

test.each(['pause','loading','media stall'])('four 130 ms bursts preserve fractions across %s',async mode=>{
    jest.useFakeTimers();
    const spoken=jest.spyOn(AccessibilityInfo,'announceForAccessibility').mockImplementation(()=>{});
    try {
        const both=webSequenceV3();
        both.video=[{...both.video[0],id:'a',start:0,len:120}];
        await act(async()=>root.render(<OpeningComparison api={{request:jest.fn(),stream:jest.fn(),getBalance:jest.fn()}} uris={{}} both={both} shorter={both}
            first="A" second="B" onClose={jest.fn()} onApply={jest.fn()}/>));
        await act(async()=>jest.advanceTimersByTimeAsync(1600));
        expect(visible(t('bestCut.stillLoading'))).toBe(true);
        await act(async()=>mockReady(true,'a'));
        expect(spoken.mock.calls.filter(([text])=>text===t('bestCut.stillLoading'))).toHaveLength(1);
        await press(t('editor.play'));
        for(let i=1;i<=4;i++){
            await act(async()=>jest.advanceTimersByTimeAsync(130));
            expect(mockStore.get()).toBe(Math.floor(3.9*i));
            if(mode==='media stall'){
                await press(t('editor.pause'));
                mockStore.comparison.anchor={id:'a',frame:1,fractionMs:10};
                await act(async()=>mockReady(true,'a'));
                expect(mockStore.get()).toBe(1);
                await press(t('editor.play'));
                await act(async()=>jest.advanceTimersByTimeAsync(25));
                expect(mockStore.get()).toBe(2);
                return;
            }
            if(mode==='pause'){
                await press(t('editor.pause'));
                expect(nodes(t('bestCut.second'))[0].props.accessibilityHint).toBe(t('bestCut.checkPosition'));
            } else await act(async()=>mockReady(false));
            await act(async()=>jest.advanceTimersByTimeAsync(500));
            await act(async()=>mockReady(true,'a'));
            if(mode==='pause') await press(t('editor.play'));
        }
    } finally {spoken.mockRestore();jest.useRealTimers();}
});

test.each([false,true])('late join completion stops before the next clip and cannot advance it twice, Second %s',async second=>{
    jest.useFakeTimers();
    try {
        const both=webSequenceV3(), base=both.video[0];
        both.video=[{...base,id:'a',start:0,len:8},{...base,id:'b',start:8,len:4},{...base,id:'c',start:12,len:20}];
        await act(async()=>root.render(<OpeningComparison api={{request:jest.fn(),stream:jest.fn(),getBalance:jest.fn()}} uris={{}} both={both} shorter={both}
            first="A" second="B" onClose={jest.fn()} onApply={jest.fn()}/>));
        await act(async()=>mockReady(true,'a'));
        if(second){ await press(t('bestCut.second')); await act(async()=>mockReady(true,'a')); }
        await press(t('editor.play'));
        await act(async()=>jest.advanceTimersByTimeAsync(270));
        const finish=mockStore.comparison.finishedJoin!;
        expect(finish('a')).toBe(false);
        const stop=jest.fn(()=>{expect(mockStore.get()).toBe(8);return true;});
        mockStore.comparison.players.add({stop,pause:jest.fn(),valid:()=>true});
        await act(async()=>{expect(finish('b')).toBe(true);});
        expect(stop).toHaveBeenCalledTimes(1);
        mockStore.comparison.players.clear();
        expect(finish('b')).toBe(false);
        expect(mockStore.get()).toBe(12);
        expect(nodes(t('bestCut.second'))[0].props.accessibilityState.disabled).toBe(true);
        await act(async()=>mockReady(true,'c'));
        await press(t('editor.pause'));
        await act(async()=>mockFailure());
        expect(visible(second ? t('bestCut.secondPauseFailed') : t('bestCut.pauseFailed'))).toBe(true);
        expect(nodes(t('bestCut.retryPreview'))[0].props.accessibilityState.disabled).toBe(false);
    } finally {jest.useRealTimers();}
});
