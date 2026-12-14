// The simple editor must say in words that can be seen where an edit is kept.
import { act } from 'react';
import { StyleSheet } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { FullEditorScreen } from '../src/components/editor/FullEditorScreen';
import { writeDraft } from '../src/lib/editorDrafts';
import { ACTIVE_LOCALES, chooseLocale, t } from '../src/lib/i18n';
import type { ProjectSync } from '../src/lib/projectSyncPreference';

const id = '11111111-1111-1111-1111-111111111111';
const doc = { schema_version: 2, project_id: id, brief: 'Opening scene', canvas: { aspect_ratio: '16:9', frame_rate: 30 },
    timeline: { schemaVersion: 2, fps: 30, seq: 0, aspect: 'source', media: {}, video: [], audio: [], text: [] } };
let mockSync: ProjectSync = 'on';
const mockRequest = jest.fn(), mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => true };
const mockApi = { request: (...args: unknown[]) => mockRequest(...args), getBalance: jest.fn().mockResolvedValue({ balance: 30 }) };
const mockTask = () => ({ current: () => true });
jest.mock('../src/lib/voiceoverRecorder', () => ({ VOICEOVER_AVAILABLE: false }));
jest.mock('../src/lib/editorFlag', () => ({ ...jest.requireActual('../src/lib/editorFlag'), editorManualCommitEnabled: () => false }));
jest.mock('../src/lib/projectSyncPreference', () => ({ projectSync: async () => mockSync }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {} }));
jest.mock('../src/lib/editorDrafts', () => ({ readDraft: jest.fn().mockResolvedValue(null), writeDraft: jest.fn(), removeDraft: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ editorDeviceMedia: { hydrate: jest.fn().mockResolvedValue({}), files: jest.fn().mockResolvedValue({}), copy: jest.fn(), backup: jest.fn() } }));
jest.mock('../src/lib/editorMediaDuration', () => ({ probeDuration: jest.fn().mockResolvedValue(4) }));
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
const addText = async () => { await press('Text'); await press(t('editorSimple.title')); };

jest.setTimeout(30000);
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers(); mockSync = 'on'; chooseLocale('en'); mockRequest.mockClear();
    jest.mocked(writeDraft).mockReset().mockResolvedValue(true);
    mockRequest.mockImplementation(async (path: string, init?: RequestInit) => {
        if (init?.method === 'PUT') return { revision: JSON.parse(init.body as string).expected_revision + 1 };
        if (path.endsWith('/document')) return { revision: 4, document: doc };
        return { project: { id, workspace_id: 'workspace', name: 'Native cut', version: 1 } };
    });
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); chooseLocale('en'); jest.useRealTimers(); });

const kept = [['off'], ['unknown']] as [ProjectSync][];
test.each(kept)('sync %s: the words that can be seen say the edit is on this iPhone, and VoiceOver hears the same', async sync => {
    mockSync = sync; await open();
    expect(words(header())).toBe('Saved on this iPhone'); expect(labelled('Saved on this iPhone')).toHaveLength(1);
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
    chooseLocale(locale); mockSync = sync; await open();
    const row = header(), text = row.queryAll(node => node.props.maxFontSizeMultiplier !== undefined)[0];
    expect(words(row)).toBe(t('editorSave.onPhone')); expect(text.props.numberOfLines ?? 0).toBe(0);
    // Nothing else shares the row, and neither the row nor the button has a fixed height or side, so the text wraps in both directions.
    expect(row.queryAll(node => node.props.accessibilityRole === 'button')).toHaveLength(1);
    const button = row.queryAll(node => node.props.accessibilityRole === 'button')[0];
    const style = StyleSheet.flatten(button.props.style);
    expect(style.height).toBeUndefined(); expect(style.minHeight).toBeGreaterThanOrEqual(36); expect(style.flexShrink).toBe(1);
    const exports = labelled(t('editor.export')); expect(exports).toHaveLength(1);
    expect(StyleSheet.flatten(exports[0].props.style).flexShrink).toBe(0); expect(row.queryAll(node => node === exports[0])).toHaveLength(0);
});
test('the row keeps its place while an edit is saved, so the picture does not jump', async () => {
    mockSync = 'off'; await open(); const place = () => JSON.stringify(StyleSheet.flatten(header().props.style));
    const before = place(); await addText(); expect(words(header())).toBe('Save'); expect(place()).toBe(before);
    await act(async () => jest.advanceTimersByTimeAsync(5000)); await settle(); expect(place()).toBe(before);
});
