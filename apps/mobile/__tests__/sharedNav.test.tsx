// ADR-0380 phase 7: the shared menu. Off must be the menu in menu.test.ts and tabShell.test.ts, exactly.
import { act, isValidElement, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppTabBar } from '../src/components/AppTabBar';
import TabsLayout from '../src/app/(app)/(tabs)/_layout';
import en from '../src/lib/i18n/messages/en';
import { MENU_FOOTER, MENU_SECTIONS, activeItemKey } from '../src/lib/menu';
import { MENU_ICONS } from '../src/lib/menuIcons';
import { mapAppLink } from '../src/lib/appLinks';
import { SHARED_MENU_SECTIONS, sharedNavEnabled } from '../src/lib/sharedNav';
import { SHARED_NAVIGATION_MENU_LABELS } from '../e2e.contracts';

void View;
let mockScreens: ReactElement<any>[] = [];
jest.mock('expo-router', () => {
    const Tabs = ({ children }: { children: ReactNode }) => {
        mockScreens = (jest.requireActual('react') as any).Children.toArray(children);
        return null;
    };
    Tabs.Screen = () => null;
    return { Tabs, useRouter: () => ({}), useSegments: () => ['(app)', '(tabs)'] };
});
jest.mock('../src/components/HeaderChips', () => ({ HeaderRight: () => null }));
jest.mock('../src/components/Logo', () => ({ Logo: () => null }));
jest.mock('../src/components/MenuDrawer', () => ({ MenuButton: () => null }));
jest.mock('../src/app/(app)/audio', () => ({ __esModule: true, default: () => (jest.requireActual('react') as any).createElement('hub') }));

const catalog = en as Record<string, string>;
const KEY = 'EXPO_PUBLIC_SHARED_NAV_ENABLED';
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, right: 0, bottom: 0, left: 0 } };
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); mockScreens = []; delete process.env[KEY]; });
afterEach(async () => { await act(async () => root.unmount()); delete process.env[KEY]; delete process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED; });

async function tabs(): Promise<{ name: string; title: string; href: boolean }[]> {
    await act(async () => root.render(<SafeAreaProvider initialMetrics={metrics}><TabsLayout /></SafeAreaProvider>));
    expect(mockScreens.every((s) => isValidElement(s))).toBe(true);
    return mockScreens.map((s) => ({ name: s.props.name, title: s.props.options.title, href: 'href' in s.props.options }));
}
const shown = async () => {
    await act(async () => root.render(<SafeAreaProvider initialMetrics={metrics}><AppTabBar /></SafeAreaProvider>));
    return root.container.queryAll((n) => n.props.accessibilityRole === 'tab' && typeof n.type === 'string').map((n) => [String(n.props.testID).replace('app-tab-', ''), n.props.accessibilityLabel]);
};

test('off: the five tabs of today, in today’s order and words', async () => {
    const rows = await tabs();
    expect(await shown()).toEqual([['index', 'Explore'], ['create', 'Create'], ['editor', 'Editor'], ['library', 'Library'], ['publish', 'Publish']]);
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => !r.href)).toBe(true);
});

test('on: Home, Create, Editor, Library; Publish keeps its screen without a button', async () => {
    process.env[KEY] = 'true';
    const rows = await tabs();
    expect(await shown()).toEqual([['index', 'Home'], ['create', 'Create'], ['editor', 'Editor'], ['library', 'Library']]);
    expect(rows.map((r) => r.name)).toEqual(['index', 'create', 'editor', 'library', 'publish']);
    // `href: null` would make expo-router send /publish to Home (useVisibleTabsWithRedirect), so nothing may set it.
    expect(rows.every((r) => !r.href)).toBe(true);
    expect(rows[0]!.title).toBe('Home');
});

test('the switch is its own: first run neither turns it on nor needs it', () => {
    process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true';
    expect(sharedNavEnabled()).toBe(false);
    for (const value of [undefined, '', '1', 'TRUE', 'false']) expect(sharedNavEnabled(value)).toBe(false);
    expect(sharedNavEnabled('true')).toBe(true);
});

test('on: the drawer lists the main five, then More', () => {
    expect(SHARED_MENU_SECTIONS.map((s) => [s.id, s.items.map((i) => i.key)])).toEqual([
        ['main', ['create', 'audio', 'editor', 'library']],
        ['more', ['publish', 'features', 'beats', 'smartCut', 'cinema', 'templates', 'brandKit', 'credits', 'chat', 'tools']],
    ]);
    const labels = [...SHARED_MENU_SECTIONS.flatMap((s) => s.items), ...MENU_FOOTER].map((i) => catalog[i.label]);
    expect(labels).toEqual([...SHARED_NAVIGATION_MENU_LABELS]);
    for (const item of SHARED_MENU_SECTIONS.flatMap((s) => s.items)) {
        expect(MENU_ICONS[item.icon]).toBeDefined();
        if (item.hint) expect(catalog[item.hint]).toEqual(expect.any(String));
    }
    expect(catalog[SHARED_MENU_SECTIONS[1].label!]).toBe('More');
});

test('on: every screen the drawer and the tab bar open today is still opened by one of them', async () => {
    process.env[KEY] = 'true';
    const items = SHARED_MENU_SECTIONS.flatMap((s) => s.items);
    const reach = new Set([...items.map((i) => i.href), ...(await shown()).map(([name]) => `/${name}`)]);
    for (const item of MENU_SECTIONS.flatMap((s) => s.items)) expect(reach.has(item.href)).toBe(true);
    for (const tab of ['/index', '/create', '/editor', '/library', '/publish']) expect(reach.has(tab)).toBe(true);
    expect(new Set(items.map((i) => i.href)).size).toBe(items.length);
    expect(items).toHaveLength(MENU_SECTIONS.flatMap((s) => s.items).length);
});

test('on: both editors stay named, and Audio and Instruments light Audio', () => {
    const items = SHARED_MENU_SECTIONS.flatMap((s) => s.items);
    expect(items).toContainEqual(expect.objectContaining({ key: 'smartCut', href: '/smart-cut', hint: 'menu.smartCutHint' }));
    expect(items).toContainEqual(expect.objectContaining({ key: 'editor', href: '/editor' }));
    expect(activeItemKey('/audio')).toBe('audio');
    expect(activeItemKey('/instruments')).toBe('audio');
    expect(activeItemKey('/publish/calendar')).toBe('publish');
});

test('web links open the same screens, and none opens the Music tab', () => {
    expect(mapAppLink('https://veyrnox.ai/app/publish')).toBe('/publish');
    expect(mapAppLink('https://veyrnox.ai/music-tab')).toBe('/');
    expect(mapAppLink('https://veyrnox.ai/app/music-tab')).toBe('/');
});
