import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { MenuDrawer } from '../src/components/MenuDrawer';
import { t } from '../src/lib/i18n';

const mockPush = jest.fn();
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => true, useReducedMotionResolved: () => true }));
jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: mockPush }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ getAccessToken: jest.fn() }) }));
jest.mock('../src/lib/auth/accountCalls', () => ({ fetchProfile: jest.fn(async () => null) }));

let root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

test('the side menu has one Refer & Earn card, and it closes the menu and opens the referral screen', async () => {
    const onClose = jest.fn();
    await act(async () => root.render(<MenuDrawer open onClose={onClose} onDismiss={jest.fn()} />));
    const name = `${t('menu.refer')}. ${t('menu.referHint', { percent: 15 })}`;
    expect(name).toBe('Refer & Earn. Earn up to 15% in Credits');
    const cards = root.container.queryAll(n => n.props.accessibilityLabel === name && typeof (n.props.onClick ?? n.props.onPress) === 'function');
    expect(cards).toHaveLength(1);
    await act(async () => (cards[0].props.onClick ?? cards[0].props.onPress)({ nativeEvent: {} }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/referrals');
});
