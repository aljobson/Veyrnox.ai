import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { Text } from 'react-native';
import { AppTabBar, AppTabFrame } from '../src/components/AppTabBar';
import { useDockInset } from '../src/lib/bottomBar';
import { studioColors } from '../src/theme';

declare const require: (id: string) => any;
declare const __dirname: string;
const { readFileSync } = require('fs');
const { join } = require('path');
const read = (file: string): string => readFileSync(join(__dirname, '..', 'src', file), 'utf8');

let mockSegments: string[] = [];
const mockRouter = { navigate: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useSegments: () => mockSegments }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }) }));

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks(); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });
const show = async (...segments: string[]) => { mockSegments = segments; await act(async () => root.render(<AppTabBar />)); };
const buttons = () => root.container.queryAll(node => node.props.accessibilityRole === 'tab' && typeof node.type === 'string');
const selected = () => buttons().filter(node => node.props.accessibilityState?.selected).map(node => node.props.testID);
const press = async (name: string) => act(async () => buttons().find(node => node.props.testID === `app-tab-${name}`)!.props.onClick?.({ stopPropagation() {} }));

test.each([['(app)', '(tabs)'], ['(app)', 'credits'], ['(app)', 'publish', 'accounts'], ['(app)', 'editor', '[projectId]'], ['(app)', 'paywall'], ['(app)', 'music', 'create']])('five tabs show on %s/%s', async (...segments) => {
    await show(...segments);
    expect(buttons()).toHaveLength(5);
});

test.each(['welcome', 'first-run', 'analytics-consent', 'notification-primer'])('the setup step %s must be answered first, so it has no tabs', async name => {
    await show('(app)', name);
    expect(buttons()).toHaveLength(0);
});

test('a page opened from a tab keeps that tab lit, and a tab press closes the page', async () => {
    await show('(app)', '(tabs)', 'create');
    await show('(app)', 'credits');
    expect(selected()).toEqual(['app-tab-create']);
    await press('library');
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/library');
});

test('a page reached from a link lights the tab it belongs to', async () => {
    await show('(app)', 'publish', 'accounts');
    expect(selected()).toEqual(['app-tab-publish']);
});

test('between tabs a press only switches', async () => {
    await show('(app)', '(tabs)');
    expect(selected()).toEqual(['app-tab-index']);
    await press('create');
    expect(mockRouter.navigate).toHaveBeenCalledWith('/create');
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
});

test('no page is a sheet: pages opened above a sheet lose the back button and cover the tabs', () => {
    for (const file of ['app/(app)/_layout.tsx', 'app/(app)/paywall.tsx', 'app/(app)/rate.tsx']) expect(read(file)).not.toContain("presentation: 'modal'");
    expect(read('app/(app)/_layout.tsx')).toContain('<AppTabFrame>');
});

test.each([['editor', '[projectId]'], ['beats', '[id]']])('the bar is dark under the always-dark page %s/%s', async (...page) => {
    await show('(app)', ...page);
    const bar = root.container.queryAll(node => node.props.testID === 'app-tab-bar' && typeof node.type === 'string')[0]!;
    expect(Object.assign({}, ...[bar.props.style].flat(3)).backgroundColor).toBe(studioColors.background);
});

test('a control docked above the bar leaves the home indicator to the bar, and keeps its own room where there is no bar', async () => {
    const Dock = () => <Text testID="dock">{String(useDockInset(34))}</Text>;
    const inset = async (...segments: string[]) => {
        mockSegments = segments;
        await act(async () => root.render(<AppTabFrame key={segments.join('/')}><Dock /></AppTabFrame>));
        return root.container.queryAll(node => node.props.testID === 'dock' && typeof node.type === 'string')[0]!.children.join('');
    };
    expect(await inset('(app)', 'editor', '[projectId]')).toBe('0');
    expect(await inset('(app)', 'first-run')).toBe('34');
});
