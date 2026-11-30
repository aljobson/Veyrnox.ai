import { act } from 'react';
import { Alert } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import EditorHome from '../src/app/(app)/(tabs)/editor';
import { notifyProjectsChanged } from '../src/lib/projectsChanged';

jest.setTimeout(30000);
const mockPush = jest.fn();
let mockEditorEnabled = true;
let mockParams: { batch?: string } = {};
const mockReact = jest.requireActual<typeof import('react')>('react');
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: mockPush }), useLocalSearchParams: () => mockParams, useFocusEffect: (callback: () => void | (() => void)) => mockReact.useEffect(() => callback(), [callback]) }));
jest.mock('../src/lib/editorFlag', () => ({ __esModule: true, get EDITOR_ENABLED() { return mockEditorEnabled; } }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ removeProjectMedia: async () => {} }));
jest.mock('../src/lib/editorFontFiles', () => ({ removeProjectFonts: async () => {} }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('../src/components/editor/BestCutEntry', () => {
    const React = jest.requireActual<typeof import('react')>('react');
    const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return { BestCutEntry: () => React.createElement(Text, { testID: 'editor-home-best-cut' }, 'Best Cut entry') };
});
jest.mock('../src/components/projects/SmartCutBatchSheet', () => ({ SmartCutBatchSheet: ({ visible }: { visible: boolean }) => visible ? require('react').createElement('batch-sheet', { testID: 'batch-ai-edit-sheet' }) : null }));
let projects: unknown[] = [];
const requests: string[] = [];
const deletes: { path: string; body: string }[] = [];
let mockDeleteFails = false;
const mockApi = { request: async (path: string, init?: { method?: string; body?: string }) => {
    requests.push(path);
    if (init?.method === 'DELETE') {
        if (mockDeleteFails) throw Object.assign(new Error('down'), { status: 503 });
        deletes.push({ path, body: init.body ?? '' });
        projects = (projects as { id: string }[]).filter(p => !path.endsWith(p.id));
        return {};
    }
    if (path === '/api/v1/workspaces') return { workspaces: [{ id: 'w1', name: 'Studio', is_default: true }] };
    return { projects };
} };
const row = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, workspace_id: 'w1', name, version: 1, created_at: '2026-11-15T17:38:00Z', updated_at: '2026-11-15T17:38:00Z', ...extra });
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); requests.length = 0; mockPush.mockClear(); mockEditorEnabled = true; mockParams = {}; deletes.length = 0; mockDeleteFails = false; });
afterEach(async () => { await act(async () => root.unmount()); });
const text = () => root.container.queryAll(n => Array.isArray(n.children) && n.children.some(c => typeof c === 'string')).map(n => n.children.filter(c => typeof c === 'string').join(''));
const listLoads = () => requests.filter(p => p.includes('?workspace_id=')).length;

test('rows show the latest saved version and sort by last saved', async () => {
    projects = [
        row('a', 'OLD ONE', { latest_revision: 2, saved_at: '2026-11-10T09:00:00Z' }),
        row('b', 'SMART CUT', { latest_revision: 19, saved_at: '2026-11-16T12:00:00Z' }),
        row('c', 'NO SAVES'),
    ];
    await act(async () => root.render(<EditorHome />));
    const lines = text();
    expect(lines.findIndex(l => l === 'SMART CUT')).toBeLessThan(lines.findIndex(l => l === 'OLD ONE'));
    expect(lines.find(l => l.startsWith('Version 19'))).toBeTruthy();
    expect(lines.find(l => /^Version 2 /.test(l))).toBeTruthy();
    expect(lines.filter(l => /^Version 1 /.test(l)).length).toBe(1);
    // The Best Cut card is back on the Editor home (2026-11-29 parity request; it had been removed with the music rebuild).
    expect(root.container.queryAll(node => node.props.testID === 'editor-home-best-cut').length).toBeGreaterThan(0);
});

test('Batch AI Edit route opens the clean batch sheet after projects load', async () => {
    mockParams = { batch: '1' };
    projects = [row('a', 'FIRST'), row('b', 'SECOND')];
    await act(async () => root.render(<EditorHome />));
    expect(root.container.queryAll(node => node.props.testID === 'batch-ai-edit-sheet')).toHaveLength(1);
});

test('a save that finishes after the focus fetch refreshes the list without clearing rows', async () => {
    projects = [row('a', 'FIRST', { latest_revision: 1, saved_at: '2026-11-16T10:00:00Z' })];
    await act(async () => root.render(<EditorHome />));
    expect(listLoads()).toBe(1);
    projects = [row('b', 'NEW EDIT', { latest_revision: 3, saved_at: '2026-11-16T13:49:00Z' }), ...projects];
    await act(async () => { notifyProjectsChanged(); });
    expect(listLoads()).toBe(2);
    const lines = text();
    expect(lines).toContain('NEW EDIT');
    expect(lines).toContain('FIRST');
    expect(lines.find(l => /^Version 3 /.test(l))).toBeTruthy();
});

test('a quiet refresh that fails keeps the rows and shows the retry', async () => {
    projects = [row('a', 'KEEP ME', { latest_revision: 4, saved_at: '2026-11-16T10:00:00Z' })];
    await act(async () => root.render(<EditorHome />));
    const failing = jest.spyOn(mockApi, 'request').mockRejectedValue(Object.assign(new Error('down'), { status: 503 }));
    await act(async () => { notifyProjectsChanged(); });
    failing.mockRestore();
    const lines = text();
    expect(lines).toContain('KEEP ME');
    expect(lines.some(l => /busy|try again/i.test(l))).toBe(true);
});

test('Editor does not fall back to a duplicate tool directory when editing is off', async () => {
    mockEditorEnabled = false;
    await act(async () => root.render(<EditorHome />));
    const lines = text();
    expect(requests).toHaveLength(0);
    expect(lines).toContain('Editor');
    expect(lines).not.toContain('Projects');
    expect(lines).not.toContain('Music editor');
    expect(lines).not.toContain('Smart Cut');
    expect(lines).not.toContain('New edit');
    expect(lines).not.toContain('Editor is not available in this build.');
    const refreshables = root.container.queryAll(node => Object.hasOwn(node.props, 'refreshing'));
    expect(refreshables).toHaveLength(1);
    expect(refreshables[0]?.props.refreshing).toBe(false);
    expect(refreshables[0]?.props.onRefresh).toBeUndefined();

});

const pressDelete = async (name: string) => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const button = root.container.queryAll(n => n.props.accessibilityLabel === `Delete ${name}` && typeof n.props.onClick === 'function')[0];
    await act(async () => { button.props.onClick({ stopPropagation() {} }); });
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    alert.mockRestore();
    return buttons;
};

test('deleting an edit asks first, then removes the row', async () => {
    projects = [row('a', 'GOING', { version: 3 }), row('b', 'STAYING')];
    await act(async () => root.render(<EditorHome />));
    const buttons = await pressDelete('GOING');
    expect(deletes).toHaveLength(0);
    await act(async () => { buttons.find(b => b.style === 'destructive')?.onPress?.(); });
    expect(deletes).toEqual([{ path: '/api/v1/projects/a', body: JSON.stringify({ version: 3 }) }]);
    expect(text()).not.toContain('GOING');
    expect(text()).toContain('STAYING');
});

test('a delete that fails keeps the row and says so', async () => {
    projects = [row('a', 'KEPT')];
    mockDeleteFails = true;
    await act(async () => root.render(<EditorHome />));
    const buttons = await pressDelete('KEPT');
    await act(async () => { buttons.find(b => b.style === 'destructive')?.onPress?.(); });
    const lines = text();
    expect(lines).toContain('KEPT');
    expect(lines.some(l => /busy|try again/i.test(l))).toBe(true);
});

test('each edit swipes to Delete and offers the same action to VoiceOver', async () => {
    projects = [row('a', 'SWIPE ME')];
    await act(async () => root.render(<EditorHome />));
    const swipe = root.container.queryAll(n => n.props.testID === 'swipe-row')[0];
    expect(swipe?.props.snapToOffsets).toEqual([0, 88]);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const card = root.container.queryAll(n => typeof n.props.onAccessibilityAction === 'function')[0];
    await act(async () => { card.props.onAccessibilityAction({ nativeEvent: { actionName: 'delete' } }); });
    expect(alert).toHaveBeenCalledTimes(1);
    alert.mockRestore();
});
