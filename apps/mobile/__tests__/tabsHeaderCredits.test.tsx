import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import * as RN from 'react-native';
import TabsLayout from '../src/app/(app)/(tabs)/_layout';
import { APP_TABS } from '../src/lib/appTabs';
import { plural } from '../src/lib/i18n';

let mockBalance: number | null = 10;
let mockScreenOptions: any;
const mockPush = jest.fn();

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/components/ui/AppearanceContext', () => ({
    ...jest.requireActual('../src/components/ui/AppearanceContext'),
    useAppearance: () => ({ settings: jest.requireActual('../src/theme').DEFAULT_APPEARANCE, scheme: 'dark' }),
}));
jest.mock('../src/lib/menuOpen', () => ({ useMenuOpen: () => false }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => mockBalance }));
jest.mock('../src/components/MenuDrawer', () => ({ MenuButton: () => null }));
jest.mock('expo-router', () => {
    const React = require('react');
    const Tabs = (props: any) => { mockScreenOptions = props.screenOptions; return React.createElement('tabs', null, props.children); };
    Tabs.Screen = function Screen() { return null; };
    return { Tabs, useRouter: () => ({ push: mockPush }), usePathname: () => '/' };
});

void [RN.Image, RN.Text, RN.View];
let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); mockBalance = 10; mockPush.mockClear(); });
afterEach(async () => { await act(async () => root.unmount()); });

// The navigator takes its options as an object or as a function of the route, so a per-tab exception is caught either way.
const optionsFor = (name: string) => typeof mockScreenOptions === 'function' ? mockScreenOptions({ route: { name } }) : mockScreenOptions;
const chips = (balance: number) => root.container.queryAll(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === plural('home.credits', balance));

async function renderHeaderRight(name: string) {
    await act(async () => root.render(<TabsLayout />));
    await act(async () => root.render(optionsFor(name).headerRight()));
}

test.each(APP_TABS.map(tab => tab.name))('the %s tab header shows the credit balance and opens Buy credits', async name => {
    await renderHeaderRight(name);
    expect(chips(10)).toHaveLength(1);
    await act(async () => chips(10)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(mockPush).toHaveBeenCalledWith('/credits');
});

test('a new account with nothing left still sees its balance on Home', async () => {
    mockBalance = 0;
    await renderHeaderRight('index');
    expect(chips(0)).toHaveLength(1);
});
