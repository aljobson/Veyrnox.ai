// The simple editor must say in words that can be seen where an edit is kept.
import { act } from 'react';
import { StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { FullEditorScreen } from '../src/components/editor/FullEditorScreen';
import { readDraft, writeDraft } from '../src/lib/editorDrafts';
import { emptyTimeline } from '../src/lib/nativeEditorModel';
import { SHEET_CLOSE_MS } from '../src/components/editor/runAfterSheetCloses';
import { ACTIVE_LOCALES, chooseLocale, t } from '../src/lib/i18n';
import type { ProjectSync } from '../src/lib/projectSyncPreference';
import { barSays } from './helpers/editorBar';

const id = '11111111-1111-1111-1111-111111111111';
const doc = { schema_version: 2, project_id: id, brief: 'Opening scene', canvas: { aspect_ratio: '16:9', frame_rate: 30 },
    timeline: { schemaVersion: 2, fps: 30, seq: 0, aspect: 'source', media: {}, video: [], audio: [], text: [] } };
let mockSync: ProjectSync = 'on', mockRead: Promise<void> | null = null;
const mockRequest = jest.fn(), mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => true };
const mockApi = { request: (...args: unknown[]) => mockRequest(...args), getBalance: jest.fn().mockResolvedValue({ balance: 30 }) };
const mockTask = () => ({ current: () => true });
jest.mock('../src/lib/voiceoverRecorder', () => ({ VOICEOVER_AVAILABLE: false }));
jest.mock('../src/lib/editorFlag', () => ({ ...jest.requireActual('../src/lib/editorFlag'), editorManualCommitEnabled: () => false }));
jest.mock('../src/lib/projectSyncPreference', () => ({ projectSync: async () => { await mockRead; return mockSync; } }));
let mockConflict = false;
jest.mock('../src/components/editor/useFullEditorSession', () => {
    const real = jest.requireActual('../src/components/editor/useFullEditorSession');
    return { ...real, useFullEditorSession: (props: unknown) => { const session = real.useFullEditorSession(props); return mockConflict ? { ...session, saveStatus: require('../src/lib/i18n').t('editor.conflict') } : session; } };
});
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/editorDrafts', () => ({ readDraft: jest.fn().mockResolvedValue(null), writeDraft: jest.fn(), removeDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ editorDeviceMedia: { hydrate: jest.fn().mockResolvedValue({}), files: jest.fn().mockResolvedValue({}), copy: jest.fn(), backup: jest.fn() } }));
jest.mock('../src/lib/editorMediaDuration', () => ({ probeDuration: jest.fn().mockResolvedValue(4) }));
const mockShare = jest.fn(), mockOpen = jest.fn();
jest.mock('../src/lib/editorProjectFiles', () => ({ shareNativeProjectFile: () => mockShare(), pickNativeProjectFile: () => mockOpen() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'key' }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue('seen'), setItemAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn(), UIImagePickerPreferredAssetRepresentationMode: {}, VideoExportPreset: {} }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, usePreventRemove: () => {}, useRouter: () => mockRouter }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, beginSessionTask: mockTask }) }));
jest.mock('../src/components/LibraryChooser', () => ({ LibraryChooser: () => null }));

let root: Root;
type Node = ReturnType<Root['container']['queryAll']>[number];
const words = (node: Node): string => node.children.map(child => typeof child === 'string' ? child : words(child as Node)).join('');
const labelled = (label: string) => root.container.queryAll(node => node.props.accessibilityLabel === label && node.props.accessibilityRole === 'button');
const header = () => root.container.queryAll(node => node.props.testID === 'editor-save-state')[0];
const settle = async () => { await act(async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); }); };
const open = async () => { await act(async () => root.render(<FullEditorScreen projectId={id} />)); await settle(); };
const press = async (label: string) => { await act(async () => root.container.queryAll(node => node.props.accessibilityLabel === label && typeof node.props.onClick === 'function')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); await settle(); };
const button = () => { const row = header(); return row.props.accessibilityRole === 'button' ? row : row.queryAll(node => node.props.accessibilityRole === 'button')[0]; };
const tick = async (ms: number) => { await act(async () => jest.advanceTimersByTimeAsync(ms)); await settle(); };
const frame = () => root.container.queryAll(node => node.props.testID === 'editor-preview-frame')[0];
const hold = () => { let release!: () => void; mockRead = new Promise<void>(resolve => { release = resolve; }); return release; };
const addText = async () => { await press('Text'); await press(t('editorSimple.title')); };

jest.setTimeout(30000);
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers(); mockSync = 'on'; mockRead = null; mockConflict = false; chooseLocale('en'); mockRequest.mockClear(); jest.mocked(readDraft).mockReset().mockResolvedValue(null);
    jest.mocked(writeDraft).mockReset().mockResolvedValue(true);
    mockRequest.mockImplementation(async (path: string, init?: RequestInit) => {
        if (init?.method === 'PUT') return { revision: JSON.parse(init.body as string).expected_revision + 1 };
        if (path.endsWith('/document')) return { revision: 4, document: doc };
        return { project: { id, workspace_id: 'workspace', name: 'Native cut', version: 1 } };
    });
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); chooseLocale('en'); jest.useRealTimers(); });

test('a project backup that was shared or opened is a note, and one that was not is a problem', async () => {
    const more = async (row: 'Share' | 'Open') => { await press('Cut'); await press(t('editorSimple.more')); await press(t(`editorSimple.projectFile${row}`)); await tick(SHEET_CLOSE_MS); };
    await open();
    mockShare.mockResolvedValueOnce(undefined); await more('Share'); expect(barSays(root, t('editorSimple.projectFileShared'))).toBe('note');
    mockShare.mockResolvedValueOnce('unavailable'); await more('Share'); expect(barSays(root, t('editorSimple.projectFileShareUnavailable'))).toBe('problem');
    mockOpen.mockResolvedValueOnce({ timeline: emptyTimeline() }); await more('Open'); expect(barSays(root, t('editorSimple.projectFileOpened'))).toBe('note');
    mockOpen.mockResolvedValueOnce({ refused: 'invalid' }); await more('Open'); expect(barSays(root, t('editorSimple.projectFileOpenFailed'))).toBe('problem');
});
const kept = [['off'], ['unknown']] as [ProjectSync][];
test.each(kept)('sync %s: the words that can be seen say the edit is on this iPhone, and VoiceOver hears the same', async sync => {
    mockSync = sync; await open();
    await addText(); await act(async () => jest.advanceTimersByTimeAsync(5000)); await settle();
    expect(words(header())).toBe('Saved on this iPhone'); expect(labelled('Saved on this iPhone')).toHaveLength(1);
    expect(mockRequest.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(0);
});
test('sync on: the header says saved, with the version for VoiceOver', async () => {
    await open(); expect(words(header())).toBe('Saved'); expect(labelled('Saved · v4')).toHaveLength(1);
    await addText(); expect(words(header())).toBe('Save'); expect(labelled('Save')).toHaveLength(1);
    await act(async () => jest.advanceTimersByTimeAsync(2000)); await settle();
    expect(words(header())).toBe('Saved'); expect(labelled('Saved · v5')).toHaveLength(1);
});
test.each(kept)('sync %s: an edit that is not written yet never says saved', async sync => {
    mockSync = sync; await open(); jest.mocked(writeDraft).mockResolvedValue(false);
    await addText(); expect(words(header())).toBe('Save'); expect(labelled('Save')).toHaveLength(1);
    await act(async () => jest.advanceTimersByTimeAsync(2000)); await settle();
    expect(words(header())).not.toContain('Saved');
});
test.each(ACTIVE_LOCALES.flatMap(locale => kept.map(([sync]) => [locale, sync] as const)))('%s, sync %s: the whole text has its own full row and Export stays', async (locale, sync) => {
    mockSync = sync; await open(); await addText(); await tick(5000); await act(async () => { chooseLocale(locale); root.render(<FullEditorScreen projectId={id} startAdvanced={false} />); });
    const row = header(), text = row.queryAll(node => node.props.maxFontSizeMultiplier !== undefined)[0];
    expect(words(row)).toBe(t('editorSave.onPhone')); expect(text.props.numberOfLines ?? 0).toBe(0);
    // Nothing else shares the row, and neither the row nor the button has a fixed height or side, so the text wraps in both directions.
    expect(row.queryAll(node => node.props.accessibilityRole === 'button')).toHaveLength(1);
    const style = StyleSheet.flatten(button().props.style);
    expect(style.height).toBeUndefined(); expect(style.minHeight).toBeGreaterThanOrEqual(36); expect(style.flexShrink).toBe(1);
    const exports = labelled(t('editor.export')); expect(exports).toHaveLength(1);
    expect(StyleSheet.flatten(exports[0].props.style).flexShrink).toBe(0); expect(row.queryAll(node => node === exports[0])).toHaveLength(0);
});
test('the row keeps its place while an edit is saved, so the picture does not jump', async () => {
    mockSync = 'off'; await open(); const place = () => JSON.stringify(StyleSheet.flatten(header().props.style));
    const before = place(); await addText(); expect(words(header())).toBe('Save'); expect(place()).toBe(before);
    await act(async () => jest.advanceTimersByTimeAsync(5000)); await settle(); expect(place()).toBe(before);
});

describe('nothing says saved before it is known', () => {
    const quiet = () => { expect(words(header())).toBe('Save'); expect(button().props.accessibilityLabel).toBe('Save'); expect(button().props.accessibilityState).toEqual({ disabled: true }); };
    test.each(kept)('sync %s: an unedited project shows a quiet Save, and nothing was written', async sync => {
        mockSync = sync; await open(); quiet(); await tick(5000); quiet(); expect(writeDraft).not.toHaveBeenCalled();
    });
    test.each([['off'], ['unknown'], ['on']] as [ProjectSync][])('sync %s: an unreadable draft shows a quiet Save until an edit is really kept', async sync => {
        mockSync = sync; jest.mocked(readDraft).mockRejectedValue(new Error('disk')); await open(); await tick(5000); quiet();
        await addText(); expect(button().props.accessibilityState).toEqual({ disabled: false }); await tick(5000);
        expect(words(header())).toBe(sync === 'on' ? 'Saved' : 'Saved on this iPhone');
    });
    test.each([['off'], ['unknown'], ['on']] as [ProjectSync][])('sync %s: while the choice is read the editor waits, so nothing says saved and the picture does not jump', async sync => {
        mockSync = sync; const release = hold(); await open();
        expect(header()).toBeUndefined(); expect(frame()).toBeUndefined();
        release(); await settle(); const first = JSON.stringify(StyleSheet.flatten(frame().props.style));
        await tick(5000); expect(JSON.stringify(StyleSheet.flatten(frame().props.style))).toBe(first);
        expect(words(header())).toBe(sync === 'on' ? 'Saved' : 'Save');
    });
    test('a choice that takes very long does not keep the editor away, and still nothing says saved', async () => {
        mockSync = 'off'; const release = hold(); await open(); await tick(2500); expect(frame()).toBeDefined(); quiet();
        release(); await settle(); quiet();
    });
});

test('an undo just before a slow write ends: the words wait until the stored edit is the one on the screen', async () => {
    let stored: unknown, wrong = 0; mockSync = 'off';
    jest.mocked(writeDraft).mockImplementation(async value => { await new Promise(resolve => setTimeout(resolve, 1500)); stored = value.document; return true; });
    // The first edit is written twice (0.4 to 1.9 s, then to 3.4 s). The second edit waits behind it, and the undo lands at 3.3 s.
    await open(); await addText(); await tick(1500); await press('Increase Text size'); await tick(1800);
    const a = JSON.stringify(stored); await press('Undo');
    for (let i = 0; i < 100; i++) { await tick(100); if (words(header()) === 'Saved on this iPhone' && JSON.stringify(stored) !== a) wrong++; }
    expect(wrong).toBe(0); expect(words(header())).toBe('Saved on this iPhone'); expect(JSON.stringify(stored)).toBe(a);
});

describe('room for the player under the save row', () => {
    const least = () => StyleSheet.flatten(frame().props.style).minHeight;
    const side = () => StyleSheet.flatten(root.container.queryAll(node => node.props.testID === 'editor-preview-quick-actions')[0].props.style) as Record<string, any>;
    const reach = () => { const style = side(); const high = 3 * 40 + 2 * style.gap + 2 * style.paddingVertical + 2 * style.borderWidth; const up = -style.transform[0].translateY; return { up, down: high - up }; };
    test.each(kept)('sync %s: the picture may shrink by the 40 points of the row, and its side buttons still fit', async sync => {
        mockSync = sync; await open(); expect(least()).toBe(132);
        const { up, down } = reach(); expect(up).toBeLessThanOrEqual(66); expect(down).toBeLessThanOrEqual(66);
        await addText(); await tick(5000); expect(least()).toBeUndefined(); // A panel has its own height.
    });
    test('sync on: nothing changes', async () => { await open(); expect(least()).toBe(172); expect(reach()).toEqual({ up: 66, down: 70 }); });
});

test.each(kept)('sync %s and a conflict: the words on the screen are the words that VoiceOver hears', async sync => {
    mockSync = sync; mockConflict = true; await open();
    expect(words(header())).toBe(t('editor.conflict')); expect(button().props.accessibilityLabel).toBe(t('editor.conflict'));
});
