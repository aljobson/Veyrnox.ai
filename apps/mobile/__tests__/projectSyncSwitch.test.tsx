// The real choice, draft and account storage under the project page and the editor; only the network and the media files are stand-ins.
import { act } from 'react';
import { Alert, AppState, type AppStateStatus } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Screen from '../src/app/(app)/projects/[id]';
import { useFullEditorSession } from '../src/components/editor/useFullEditorSession';
import { ApiError } from '../src/lib/api';
import { bindCacheUser, resetCacheUser, userDocStorage, wipeCache } from '../src/lib/appCache';
import { readDraft, writeDraft } from '../src/lib/editorDrafts';
import { editorDeviceMedia } from '../src/lib/editorDeviceMedia';
import { resetNetworkState } from '../src/lib/networkState';
import { projectSync, setProjectSync } from '../src/lib/projectSyncPreference';
import { t } from '../src/lib/i18n';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const P = '33333333-3333-4333-8333-333333333333';
const own = (owner: string) => `editor.cloud-sync.v2:${owner}.${P}`, plain = `editor.cloud-sync.v1:${P}`;
const record = (owner: string, on: boolean) => JSON.stringify({ owner, projectId: P, mode: on ? 'sync' : 'local-only' });
const doc = { schema_version: 1 as const, project_id: P, brief: 'server' };
const mockFocus = new Set<() => void>(), mockRequest = jest.fn();
const mockRouter = { push: jest.fn(), back: jest.fn() };
let mockGen = 0, mockKey = 0;
const mockBegin = () => { const gen = mockGen; return { current: () => gen === mockGen }; };
const mockApi = { request: (...args: unknown[]) => mockRequest(...args) };
const mockProject = P;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mockKey}` }));
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn().mockResolvedValue('seen'), setItemAsync: jest.fn().mockResolvedValue(undefined) }));
jest.mock('expo-router', () => ({
    Stack: { Screen: () => null }, useLocalSearchParams: () => ({ id: mockProject }), useRouter: () => mockRouter,
    usePreventRemove: () => {}, useIsFocused: () => true,
    useFocusEffect: (callback: () => void) => { require('react').useEffect(() => { mockFocus.add(callback); callback(); return () => { mockFocus.delete(callback); }; }, [callback]); },
}));
jest.mock('../src/lib/editorFlag', () => ({ __esModule: true, EDITOR_ENABLED: true }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, beginSessionTask: mockBegin }) }));
jest.mock('../src/lib/editorDeviceMedia', () => ({ removeProjectMedia: jest.fn(), editorDeviceMedia: { hydrate: jest.fn(), files: jest.fn(), copy: jest.fn(), backup: jest.fn() } }));
jest.mock('../src/lib/editorMediaDuration', () => ({ probeDuration: jest.fn().mockResolvedValue(4) }));

let root: Root, editor: ReturnType<typeof useFullEditorSession>, head: { revision: number; document: typeof doc };
let listeners: ((state: AppStateStatus) => void)[];
function Editor() { editor = useFullEditorSession({ projectId: P, onOwnerChange: () => {}, onCopy: () => {} }); return null; }
const settle = () => act(async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); });
const tick = async (ms: number) => { await act(async () => jest.advanceTimersByTimeAsync(ms)); await settle(); };
const open = async (page = true, below = false) => { await act(async () => root.render(<>{below ? <Editor /> : null}{page ? <Screen /> : null}</>)); await settle(); };
const close = async () => { await act(async () => root.unmount()); root = createRoot(); };
const comeBack = async () => { await act(async () => mockFocus.forEach(run => run())); await settle(); };
const signIn = async (user: string) => { mockGen++; await bindCacheUser(user); };
const swap = async (user: string) => { resetCacheUser(); await signIn(user); };
const toggle = () => root.container.queryAll(n => n.props.accessibilityLabel === 'Cloud sync' && n.props.accessibilityRole === 'switch')[0];
const tapNow = (on: boolean) => { toggle().props.onChange({ nativeEvent: { value: on } }); };
const tap = async (on: boolean) => { await act(async () => tapNow(on)); await settle(); };
const has = (text: string) => root.container.queryAll(n => n.children.includes(text)).length > 0;
const TEXTS = { on: 'projectCloud.enabled', off: 'projectCloud.disabled', unknown: 'projectCloud.unknown' } as const;
const shownTexts = () => Object.entries(TEXTS).filter(([, key]) => has(t(key))).map(([name]) => name);
function shows(choice: keyof typeof TEXTS, usable = true) {
    expect({ value: toggle().props.value, usable: !toggle().props.disabled, texts: shownTexts() }).toEqual({ value: choice === 'on', usable, texts: [choice] });
}
const sends = () => mockRequest.mock.calls.filter(([, init]) => init?.method && init.method !== 'GET');
const media = () => [...jest.mocked(editorDeviceMedia.backup).mock.calls, ...jest.mocked(editorDeviceMedia.copy).mock.calls];
const draft = (brief: string) => writeDraft({ owner: A, projectId: P, baseRevision: 4, document: { ...doc, brief }, updatedAt: 1 });
const hold = () => { let release!: () => void; const gate = new Promise<void>(resolve => { release = resolve; }); return { gate, release }; };
const emptyStore = async () => { for (const key of await userDocStorage.keys()) await userDocStorage.remove(key); };
const realGet = userDocStorage.get, realSet = userDocStorage.set;

// The first render loads the whole page and the editor, which is slow on a busy machine.
jest.setTimeout(30000);
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers(); jest.clearAllMocks(); resetNetworkState(); mockFocus.clear(); listeners = [];
    head = { revision: 4, document: doc };
    resetCacheUser(); await emptyStore(); await signIn(A);
    Object.defineProperty(AppState, 'currentState', { value: 'active', writable: true, configurable: true });
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, listener) => { listeners.push(listener as never); return { remove: () => { listeners = listeners.filter(one => one !== listener); } } as never; });
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.mocked(editorDeviceMedia.hydrate).mockResolvedValue({}); jest.mocked(editorDeviceMedia.files).mockResolvedValue({});
    mockRequest.mockImplementation(async (path: string, init?: RequestInit) => {
        if (init?.method === 'PUT') return { revision: JSON.parse(init.body as string).expected_revision + 1 };
        if (path.includes('/history')) return { versions: [{ revision: 4, created_at: null }] };
        if (path.includes('manual_commit_status=1')) return { ok: true, committed: false, pending: false, canceled: false, revision: null };
        if (path.endsWith('/document')) return head;
        return { project: { id: P, workspace_id: null, name: 'Cut', version: 1 } };
    });
    root = createRoot();
});
afterEach(async () => {
    await act(async () => root.unmount()); jest.restoreAllMocks();
    userDocStorage.get = realGet; userDocStorage.set = realSet;
    await emptyStore(); resetCacheUser(); jest.useRealTimers();
});

describe('a choice that cannot be read', () => {
    test('opening, coming back, restarting and signing in again leave the record as it is and send nothing', async () => {
        await userDocStorage.set(own(A), ''); await draft('kept here');
        const untouched = async () => { shows('unknown'); expect(await userDocStorage.get(own(A))).toBe(''); expect((await readDraft(P))?.document.brief).toBe('kept here'); };
        await open(true, true); await untouched();
        await comeBack(); await act(async () => listeners.forEach(run => run('active'))); await tick(60000); await untouched();
        await act(async () => { await editor.save(); await editor.sync.savePaid(5); editor.sync.restore(2); await editor.sync.keepCopy(); }); await tick(30000);
        await close(); resetCacheUser(); await signIn(A); await open(true, true); await untouched();
        await close(); await wipeCache(undefined, undefined, 'expired'); await signIn(A); await open(true, true); await tick(60000);
        shows('unknown'); expect(await userDocStorage.get(own(A))).toBe('');
        expect(sends()).toHaveLength(0); expect(media()).toHaveLength(0);
    });
    test('a tap replaces the record of the signed-in person only', async () => {
        await userDocStorage.set(own(A), '{'); await userDocStorage.set(own(B), record(B, false)); await userDocStorage.set(plain, 'local-only');
        await open(); shows('unknown');
        await tap(true); shows('on');
        expect(await userDocStorage.get(own(A))).toBe(record(A, true)); expect(await userDocStorage.get(own(B))).toBe(record(B, false)); expect(await userDocStorage.get(plain)).toBe('local-only');
        await act(async () => swap(B)); await settle(); shows('off');
    });
});

describe('after a save the page shows what is stored', () => {
    test('from unreadable: a failed save stays unreadable with the error, and the next tap works', async () => {
        await userDocStorage.set(own(A), ''); await open();
        userDocStorage.set = async () => { throw new Error('full'); };
        await tap(true); shows('unknown'); expect(has(t('projectCloud.error'))).toBe(true);
        userDocStorage.set = realSet; await tap(true); shows('on'); expect(has(t('projectCloud.error'))).toBe(false);
    });
    test.each([[true, 'on'], [false, 'off']] as const)('a save that wrote %s and then reported an error', async (value, shown) => {
        await setProjectSync(P, !value); await open();
        userDocStorage.set = async (key, text) => { await realSet(key, text); throw new Error('late'); };
        await tap(value); shows(shown); expect(has(t('projectCloud.error'))).toBe(true);
    });
    test('on is kept, then a failed off leaves on', async () => {
        await userDocStorage.set(own(A), ''); await open(); await tap(true); shows('on');
        userDocStorage.set = async () => { throw new Error('full'); };
        await tap(false); shows('on'); expect(has(t('projectCloud.error'))).toBe(true);
    });
    test('a save that reported no error but cannot be read again', async () => {
        await open(); userDocStorage.set = async key => realSet(key, '');
        await tap(false); shows('unknown'); expect(has(t('projectCloud.paused'))).toBe(false); expect(has(t('projectCloud.error'))).toBe(true);
    });
});

describe('reading again', () => {
    test('when the page comes back, the choice is read again; a read that fails is not shown as on', async () => {
        await open(); shows('on');
        userDocStorage.get = async key => { if (key === own(A)) throw new Error('disk'); return realGet(key); };
        await comeBack(); shows('unknown');
        userDocStorage.get = realGet; await act(async () => listeners.forEach(run => run('active'))); await settle(); shows('on');
        await setProjectSync(P, false); await comeBack(); shows('off');
    });
    test('while the choice is read no choice text is shown and the switch waits', async () => {
        const { gate, release } = hold();
        userDocStorage.get = async key => { if (key === own(A)) await gate; return realGet(key); };
        await open(); expect(shownTexts()).toEqual([]); expect(toggle().props.disabled).toBe(true);
        await act(async () => release()); await settle(); shows('on');
    });
    test.each(['before', 'during'])('a read that started %s a save never replaces the newer tap', async when => {
        await open(); shows('on'); const read = hold(), write = hold(); let slow = false;
        userDocStorage.get = async key => { if (key === own(A) && slow) { slow = false; const old = await realGet(key); await read.gate; return old; } return realGet(key); };
        userDocStorage.set = async (key, text) => { await write.gate; await realSet(key, text); };
        // The tap and the return arrive together, before the page has drawn the switch as busy.
        await act(async () => { const back = () => { slow = true; mockFocus.forEach(run => run()); }; if (when === 'before') { const press = toggle().props.onChange; back(); press({ nativeEvent: { value: false } }); } else { tapNow(false); back(); } });
        await act(async () => write.release()); await settle(); slow = false;
        await act(async () => read.release()); await settle();
        shows('off'); expect(await projectSync(P)).toBe('off');
    });
});

describe('coming back with the page scrolled to the end', () => {
    // Everything the page shows, in order: while this stays the same, no line above the end can grow or go away.
    type Node = ReturnType<Root['container']['queryAll']>[number];
    const texts = (node: Node): string[] => node.children.flatMap(child => typeof child === 'string' ? [child] : texts(child as Node));
    const ways = { 'the Home Screen': () => listeners.forEach(run => run('active')), 'the editor': () => mockFocus.forEach(run => run()) };
    const store = { on: record(A, true), off: record(A, false), unknown: '' } as const;
    const slowRead = () => { const { gate, release } = hold(); userDocStorage.get = async key => { if (key === own(A)) await gate; return realGet(key); }; return release; };
    test.each(Object.keys(ways).flatMap(way => Object.keys(store).map(choice => [way, choice] as [keyof typeof ways, keyof typeof store])))('from %s with sync %s: nothing on the page moves and the switch waits', async (way, choice) => {
        await userDocStorage.set(own(A), store[choice]); await open(); shows(choice);
        const before = texts(root.container), set = jest.fn(realSet); userDocStorage.set = set;
        const release = slowRead(); await act(async () => ways[way]()); await settle();
        shows(choice, false); expect(texts(root.container)).toEqual(before);
        // The switch is held by the phone while it is dimmed; nothing may have been written by the return itself.
        expect(set).not.toHaveBeenCalled();
        await act(async () => release()); await settle(); shows(choice); expect(texts(root.container)).toEqual(before);
    });
    test('a choice that changed in between replaces the old text in one step', async () => {
        await open(); shows('on'); await setProjectSync(P, false);
        const release = slowRead(); await comeBack(); shows('on', false);
        await act(async () => release()); await settle(); shows('off');
    });
    test('while a tap is saved the last stored choice stays in words', async () => {
        await open(); const { gate, release } = hold(); userDocStorage.set = async (key, text) => { await gate; await realSet(key, text); };
        await tap(false); shows('on', false); await act(async () => release()); await settle(); shows('off');
    });
});

describe('what VoiceOver is told about the switch', () => {
    const told = () => { const { accessibilityRole: role, accessibilityLabel: name, accessibilityHint: hint, value, disabled } = toggle().props; return { role, name, hint, value, dimmed: disabled }; };
    const name = 'Cloud sync', role = 'switch';
    test('on, off and unreadable', async () => {
        await open(); expect(told()).toEqual({ role, name, value: true, dimmed: false, hint: undefined });
        await tap(false); expect(told()).toEqual({ role, name, value: false, dimmed: false, hint: undefined });
        await userDocStorage.set(own(A), ''); await comeBack();
        expect(told()).toEqual({ role, name, value: false, dimmed: false, hint: t('projectCloud.unknown') });
    });
    test('busy: at the first read, at a later read and while a tap is saved it is dimmed', async () => {
        const first = hold(); userDocStorage.get = async key => { if (key === own(A)) await first.gate; return realGet(key); };
        await open(); expect(told()).toMatchObject({ role, name, dimmed: true }); await act(async () => first.release()); await settle(); expect(told().dimmed).toBe(false);
        const again = hold(); userDocStorage.get = async key => { if (key === own(A)) await again.gate; return realGet(key); };
        await comeBack(); expect(told()).toMatchObject({ role, name, value: true, dimmed: true }); await act(async () => again.release()); await settle(); expect(told().dimmed).toBe(false);
        const write = hold(); userDocStorage.set = async (key, text) => { await write.gate; await realSet(key, text); };
        await tap(false); expect(told()).toMatchObject({ role, name, dimmed: true }); await act(async () => write.release()); await settle(); expect(told()).toMatchObject({ value: false, dimmed: false });
    });
    test('the switch can be used again after every kind of read and save, also when they fail', async () => {
        await open(); const usable = () => expect(told().dimmed).toBe(false); usable();
        userDocStorage.get = async () => { throw new Error('disk'); }; await comeBack(); usable();
        userDocStorage.set = async () => { throw new Error('full'); }; await tap(true); usable();
        userDocStorage.get = realGet; userDocStorage.set = realSet;
        await act(async () => { for (let i = 0; i < 5; i++) { mockFocus.forEach(run => run()); listeners.forEach(run => run('active')); } }); await settle(); usable();
        await act(async () => { tapNow(false); mockFocus.forEach(run => run()); listeners.forEach(run => run('active')); }); await settle(); usable(); shows('off');
    });
});

describe('another account signs in', () => {
    test('before the tap is handled: nothing is written for the new account', async () => {
        await open(); const press = toggle().props.onChange, set = jest.fn(realSet);
        await act(async () => { await swap(B); userDocStorage.set = set; press({ nativeEvent: { value: false } }); }); await settle();
        expect(set).not.toHaveBeenCalled(); expect(await userDocStorage.get(own(B))).toBeNull(); expect(await userDocStorage.get(own(A))).toBeNull(); shows('on');
    });
    test('during the save: the new page does not show the old result', async () => {
        await open(); const write = hold(); userDocStorage.set = async (key, text) => { if (key === own(A)) await write.gate; await realSet(key, text); };
        await act(async () => tapNow(false)); await act(async () => swap(B)); await settle(); shows('on');
        await act(async () => write.release()); await settle();
        shows('on'); expect(has(t('projectCloud.paused'))).toBe(false); expect(has(t('projectCloud.error'))).toBe(false);
        expect(await userDocStorage.get(own(B))).toBeNull(); expect(await userDocStorage.get(own(A))).toBe(record(A, false));
    });
    test.each([true, false])('during the first paid save (sync still on: %s): it is sent once', async on => {
        await open(false, true); await act(async () => { editor.markDocument({ ...doc, brief: 'mine' }); });
        mockRequest.mockImplementationOnce(async () => { if (!on) await setProjectSync(P, false); await swap(B); throw new ApiError(0, 'network'); });
        await act(async () => { await editor.sync.savePaid(5); }); await tick(60000);
        expect(sends()).toHaveLength(1); expect(sends()[0][1].method).toBe('PUT');
    });
});

describe('turning sync on sends nothing by itself', () => {
    beforeEach(async () => { await userDocStorage.set(own(A), ''); await draft('newer here'); jest.mocked(editorDeviceMedia.files).mockResolvedValue({ 'l-1': { file: 'file:///a.mp4', type: 'video/mp4', size: 1 } }); });
    const decidedFirst = async () => {
        expect(editor.sync.sheet).toBe('recovery'); await tick(60000); expect(sends()).toHaveLength(0); expect(media()).toHaveLength(0);
        await act(async () => editor.sync.recover()); await tick(1000); expect(sends()).toHaveLength(1);
        expect(JSON.parse(sends()[0][1].body)).toMatchObject({ expected_revision: 4, document: { brief: 'newer here' } });
    };
    test('on the project page alone, on and then off', async () => {
        await open(); shows('unknown'); await tap(true); shows('on'); await tick(60000); await tap(false); shows('off'); await tick(60000);
        expect(sends()).toHaveLength(0); expect(media()).toHaveLength(0); expect((await readDraft(P))?.document.brief).toBe('newer here');
    });
    test('then opening the editor: the draft is offered first', async () => {
        await open(); await tap(true); await close(); mockRequest.mockClear();
        await open(false, true); expect(mockRequest.mock.calls.some(([path]) => path.endsWith('/document'))).toBe(true); await decidedFirst();
    });
    test('with the editor already open below: a fresh copy, then the draft is offered first', async () => {
        await open(true, true); expect(editor.document?.brief).toBe('newer here'); await tap(true); mockRequest.mockClear();
        await tick(15000); expect(mockRequest.mock.calls.some(([path, init]) => path.endsWith('/document') && !init?.method)).toBe(true); await decidedFirst();
    });
    test('with the editor open below and a newer server copy: the conflict is shown first', async () => {
        await open(true, true); head = { revision: 7, document: { ...doc, brief: 'theirs' } }; await tap(true); await tick(60000);
        expect(editor.sync.sheet).toBe('conflict'); expect(editor.document?.brief).toBe('newer here'); expect(sends()).toHaveLength(0); expect(media()).toHaveLength(0);
    });
});
