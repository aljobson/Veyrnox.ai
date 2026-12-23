import { act } from 'react';
import { Animated } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { MenuButton } from '../src/components/MenuDrawer';
import { t } from '../src/lib/i18n';

let mockReduced = true;
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => mockReduced, useReducedMotionResolved: () => mockReduced }));
jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ getAccessToken: jest.fn() }) }));
jest.mock('../src/lib/auth/accountCalls', () => ({ fetchProfile: jest.fn(async () => null) }));

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

test('with Reduce Motion on, opening the side menu does not animate', async () => {
    mockReduced = true;
    const timing = jest.spyOn(Animated, 'timing');
    await act(async () => root.render(<MenuButton />));
    const launcher = root.container.queryAll(n => n.props.accessibilityLabel === t('menu.open') && typeof (n.props.onClick ?? n.props.onPress) === 'function')[0];
    await act(async () => (launcher.props.onClick ?? launcher.props.onPress)({ nativeEvent: {} }));
    const opening = timing.mock.calls.filter(([, config]) => config.toValue === 1);
    expect(opening.length).toBeGreaterThan(0);
    expect(opening.every(([, config]) => config.duration === 0)).toBe(true);
});
