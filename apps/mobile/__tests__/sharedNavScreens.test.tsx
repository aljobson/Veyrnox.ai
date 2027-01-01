// The drawer and the Audio hub as rendered, with the shared menu on and off (ADR-0380 phase 7).
import { act } from 'react';
import { View } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AudioHub from '../src/app/(app)/audio';
import { MenuButton } from '../src/components/MenuDrawer';
import { screenEntries } from '../src/lib/siteSearch';
import en from '../src/lib/i18n/messages/en';

void View;
jest.setTimeout(30_000);
const mockPush = jest.fn();
let mockFocus: (() => unknown)[] = [];
const mockCatalog = jest.fn();
jest.mock('expo-router', () => ({
    Stack: { Screen: () => null },
    usePathname: () => '/',
    useRouter: () => ({ push: mockPush, replace: jest.fn() }),
    useLocalSearchParams: () => ({}),
    useFocusEffect: (fn: () => unknown) => { mockFocus.push(fn); (jest.requireActual('react') as any).useEffect(fn, [fn]); },
}));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ getAccessToken: async () => null, api: {} }) }));
jest.mock('../src/lib/auth/accountCalls', () => ({ fetchProfile: async () => null }));
jest.mock('../src/components/HeaderChips', () => ({ ThemeButton: () => null }));
jest.mock('../src/components/Logo', () => ({ Logo: () => null }));
jest.mock('../src/lib/music/useMusicAvailable', () => ({ useMusicAvailable: () => true }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalogCached: (...args: unknown[]) => mockCatalog(...args) }));

const KEY = 'EXPO_PUBLIC_SHARED_NAV_ENABLED';
const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, right: 0, bottom: 0, left: 0 } };
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); mockFocus = []; mockPush.mockClear(); mockCatalog.mockReset().mockRejectedValue(new Error('offline')); delete process.env[KEY]; });
afterEach(async () => { await act(async () => root.unmount()); delete process.env[KEY]; });
const render = (node: React.ReactElement) => act(async () => root.render(<SafeAreaProvider initialMetrics={metrics}>{node}</SafeAreaProvider>));
const labels = (role: string) => [...new Set(root.container.queryAll((n) => n.props.accessibilityRole === role && typeof n.props.accessibilityLabel === 'string').map((n) => n.props.accessibilityLabel as string))];
// Tool destinations in both drawer layouts are buttons. Non-tools remain links.
const toolNames = ['Create', 'Tools', 'Creative tools', 'Audio', 'Music', 'Music Studio', 'Smart Cut', 'Editor', 'Publish', 'AI Social Streaming'];
const destinations = () => root.container.queryAll(n => n.props.accessibilityRole === 'link' ||
    (n.props.accessibilityRole === 'button' && toolNames.includes(n.props.accessibilityLabel)))
    .map(n => n.props.accessibilityLabel);
async function openDrawer() {
    await render(<MenuButton />);
    await act(async () => root.container.queryAll((n) => n.props.accessibilityLabel === 'Open menu')[0].props.onClick({ nativeEvent: {}, persist() {}, stopPropagation() {} }));
}

test('the drawer with the switch off is today’s', async () => {
    await openDrawer();
    expect(labels('button')).toEqual(expect.arrayContaining(toolNames.filter((name) => name !== 'Music')));
    expect(destinations()).toEqual(['Home', 'Create', 'Tools', 'Creative tools', 'Audio', 'Music Studio', 'Smart Cut', 'Editor', 'Publish', 'AI Social Streaming', 'Library', 'Brand kit', 'Credits', 'LLM Chat', 'Templates', 'Help', 'Rate the app', 'Request a feature']);
    expect(labels('button').filter((l) => l.includes('expanded'))).toEqual(['Tools, expanded', 'Assets, expanded']);
});

test('the drawer with the switch on has the main five without a heading, then More', async () => {
    process.env[KEY] = 'true';
    await openDrawer();
    // The shared menu calls the Audio hub Music, as its own page title and search do.
    expect(labels('button')).toEqual(expect.arrayContaining(toolNames.filter((name) => name !== 'Audio')));
    expect(destinations()).toEqual(['Home', 'Create', 'Music', 'Editor', 'Library', 'Publish', 'Creative tools', 'Music Studio', 'Smart Cut', 'AI Social Streaming', 'Templates', 'Brand kit', 'Credits', 'LLM Chat', 'Tools', 'Help', 'Rate the app', 'Request a feature']);
    expect(labels('button').filter((l) => l.includes('expanded'))).toEqual(['More, expanded']);
});

test('/audio reads the catalog once', async () => {
    await render(<AudioHub />);
    await act(async () => { mockFocus.at(-1)?.(); });
    expect(mockCatalog).toHaveBeenCalledTimes(1);
});

test.each([[false, 'Audio', 'Music'], [true, 'Music', 'Song']])('switch %s: the hub is %s and its song row %s; search agrees', async (on, hub, song) => {
    if (on) process.env[KEY] = 'true';
    await render(<AudioHub />);
    expect(labels('button')).toContain(song);
    if (on) expect(labels('button')).not.toContain('Music');
    const title = (key: string) => (en as Record<string, string>)[key] ?? key;
    expect(screenEntries(title, { musicAvailable: true }).find((e) => e.id === 'screen:audio')?.title).toBe(hub);
});
