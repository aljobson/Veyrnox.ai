import { act } from 'react';
import { PanResponder } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import { MenuButton } from '../src/components/MenuDrawer';
import { t } from '../src/lib/i18n';

jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => true, useReducedMotionResolved: () => true }));
jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ getAccessToken: jest.fn() }) }));
jest.mock('../src/lib/auth/accountCalls', () => ({ fetchProfile: jest.fn(async () => null) }));

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); jest.restoreAllMocks(); });

test('a re-render while the drawer is open keeps the same pan responder', async () => {
    const create = jest.spyOn(PanResponder, 'create');
    await act(async () => root.render(<MenuButton />));
    const launcher = root.container.queryAll(n => n.props.accessibilityLabel === t('menu.open') && typeof (n.props.onClick ?? n.props.onPress) === 'function')[0];
    await act(async () => (launcher.props.onClick ?? launcher.props.onPress)({ nativeEvent: {} }));
    const built = create.mock.calls.length;
    await act(async () => root.render(<MenuButton />));
    expect(create.mock.calls.length).toBe(built);
});
