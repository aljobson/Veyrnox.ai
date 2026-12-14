import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as RN from 'react-native';
import MusicCreate from '../src/app/(app)/music/create';
import { SegmentedControl } from '../src/components/ui';
import type { ApiClient } from '../src/lib/api';
import { bindCacheUser, resetCacheUser } from '../src/lib/appCache';
import { getMusicCreateSession } from '../src/lib/music/createSession';
import { t } from '../src/lib/i18n';
import { entitlements, draft, quote, generation, view, custom } from './fixtures/musicCreate';

// The Describe | Lyrics switch above the Song box: one tap changes the mode, and no typed word is lost on the way.
const mockApi = { request: jest.fn() };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: jest.fn(), setParams: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() }),
    useLocalSearchParams: () => ({}), useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]) }));
jest.mock('../src/components/music/MusicPlayer', () => ({ MusicPlayer: () => null }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView];

let root: Root;
const DESCRIBE = 'music.create.describe', LYRICS = 'music.create.lyrics';
const all = (match: (props: Record<string, any>) => boolean) => root.container.queryAll(n => match(n.props));
// The type tabs above are tabs too; this is only the Describe and Lyrics switch.
const tabs = () => all(p => p.testID === 'music-mode')[0].queryAll(n => n.props.accessibilityRole === 'tab' && typeof n.props.onClick === 'function');
const tab = (key: typeof DESCRIBE | typeof LYRICS) => tabs().find(n => n.props.accessibilityLabel === t(key))!;
const tap = async (key: typeof DESCRIBE | typeof LYRICS) => { await act(async () => tab(key).props.onClick({ nativeEvent: {} })); };
const selected = () => tabs().filter(n => n.props.accessibilityState.selected).map(n => n.props.accessibilityLabel);
const field = (label: string) => all(p => p.accessibilityLabel === label && typeof p.onChangeText === 'function')[0];
const type = async (key: 'music.create.prompt' | typeof LYRICS, value: string) => { await act(async () => field(t(key)).props.onChangeText(value)); };
const press = async (label: string) => { await act(async () => all(p => p.accessibilityRole === 'button' && p.accessibilityLabel === label)[0].props.onClick({ nativeEvent: {} })); };
const flow = () => getMusicCreateSession(mockApi as unknown as ApiClient);
const puts = () => mockApi.request.mock.calls.filter(([path, init]) => String(path).endsWith('/drafts/custom') && init?.method === 'PUT');
const respond = async (path: string, init?: RequestInit): Promise<unknown> => {
    if (path.endsWith('/entitlements')) return entitlements;
    if (path.endsWith('/drafts/custom')) return { draft: init ? { ...draft, ...JSON.parse(init.body as string), revision: 1 } : draft };
    if (path.endsWith('/generation-quotes')) return JSON.parse(init!.body as string).mode === 'custom' ? { ...quote, mode: 'custom', model_id: custom.model_id } : quote;
    if (path.endsWith('/generations')) return generation;
    return view;
};
beforeEach(async () => {
    RN.AppState.currentState = 'active';
    resetCacheUser(); await bindCacheUser('mode-switch-user'); jest.clearAllMocks(); mockApi.request.mockImplementation(respond);
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot();
    await act(async () => root.render(<MusicCreate />));
});
afterEach(async () => { await act(async () => { root.unmount(); resetCacheUser(); }); jest.useRealTimers(); });

// Yoga on the phone: `flex` above 0 wins over an automatic basis, and each side shrank to its icon. A browser draws it right, so the final style is checked.
test('each side is as wide as its words on the phone, and can still shrink so that long words wrap', () => {
    for (const key of [DESCRIBE, LYRICS] as const) {
        const style = RN.StyleSheet.flatten(tab(key).props.style) as Record<string, unknown>;
        expect(style.flex).toBeUndefined();
        expect(style).toMatchObject({ flexGrow: 0, flexShrink: 1, flexBasis: 'auto', minHeight: 44 });
        const label = RN.StyleSheet.flatten(tab(key).queryAll(n => n.children.some(child => typeof child === 'object' && (child as any).children?.includes(t(key)))).at(-1)!.props.style) as Record<string, unknown>;
        expect(label).toMatchObject({ maxWidth: '100%', flexShrink: 1 }); expect(label.flex).toBeUndefined();
    }
});
test('the switch with the normal look keeps its equal sides', async () => {
    await act(async () => root.render(<SegmentedControl options={[{ value: 'a', label: 'One' }, { value: 'b', label: 'Two' }]} value="a" onChange={() => {}} />));
    for (const side of all(p => p.accessibilityRole === 'tab' && typeof p.onClick === 'function')) {
        expect(RN.StyleSheet.flatten(side.props.style)).toMatchObject({ flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center' });
    }
});

test('both sides are always in view with the right one selected, and the old mode chip is gone', async () => {
    const oldChip = () => all(p => p.accessibilityRole === 'button' && String(p.accessibilityLabel ?? '').startsWith(`${t('modelPage.fact.mode')}:`));
    expect(tabs().map(n => n.props.accessibilityLabel)).toEqual([t(DESCRIBE), t(LYRICS)]);
    expect(selected()).toEqual([t(DESCRIBE)]); expect(oldChip()).toHaveLength(0);
    await tap(LYRICS);
    expect(tabs()).toHaveLength(2); expect(selected()).toEqual([t(LYRICS)]); expect(oldChip()).toHaveLength(0);
    expect(field(t(LYRICS))).toBeDefined();
    await tap(DESCRIBE);
    expect(selected()).toEqual([t(DESCRIBE)]); expect(field(t('music.create.prompt'))).toBeDefined();
});

test('words typed on each side are still there after going back and forth', async () => {
    await type('music.create.prompt', 'Quiet piano at night');
    await tap(LYRICS); await type(LYRICS, '[Verse]\nMy first line');
    await tap(DESCRIBE); expect(field(t('music.create.prompt')).props.value).toBe('Quiet piano at night');
    await tap(LYRICS); expect(field(t(LYRICS)).props.value).toBe('[Verse]\nMy first line');
});

test('words typed while the saved lyrics still load survive a switch away and back', async () => {
    let finish!: (value: unknown) => void;
    mockApi.request.mockImplementation((path, init) => path.endsWith('/drafts/custom') && !init ? new Promise(resolve => { finish = resolve; }) : respond(path, init));
    await type('music.create.prompt', 'Quiet piano at night');
    await tap(LYRICS); await type(LYRICS, 'Typed before the load');
    await tap(DESCRIBE); expect(field(t('music.create.prompt')).props.value).toBe('Quiet piano at night');
    await act(async () => finish({ draft }));
    await tap(LYRICS); expect(field(t(LYRICS)).props.value).toBe('Typed before the load');
});

test('a tap on the side that is already on changes nothing: same form, same price, no request', async () => {
    await type('music.create.prompt', 'Quiet piano'); await press(t('create.oneScreen.getPrice'));
    const confirm = () => all(p => p.accessibilityRole === 'button' && p.accessibilityLabel === t('music.create.confirm', { credits: 10 }));
    expect(confirm().length).toBeGreaterThan(0);
    const input = flow().snapshot().input, requests = mockApi.request.mock.calls.length;
    await tap(DESCRIBE);
    expect(flow().snapshot().input).toBe(input); expect(confirm().length).toBeGreaterThan(0);
    expect(mockApi.request.mock.calls).toHaveLength(requests);
    await tap(LYRICS); await act(async () => flow().edit({ instrumental: true }));
    const lyrics = flow().snapshot().input;
    await tap(LYRICS);
    expect(flow().snapshot().input).toBe(lyrics);
});

test('leaving Lyrics right after typing still saves the words, once', async () => {
    await tap(LYRICS);
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
    await type(LYRICS, 'Typed and gone');
    await tap(DESCRIBE);
    await act(async () => { await jest.advanceTimersByTimeAsync(3000); });
    expect(puts()).toHaveLength(1);
    expect(JSON.parse(puts()[0][1].body as string)).toMatchObject({ lyrics: 'Typed and gone' });
});
