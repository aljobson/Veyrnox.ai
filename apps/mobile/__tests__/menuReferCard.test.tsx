import { act } from 'react';
import { createRoot, type Root } from 'test-renderer';
import { MenuDrawer } from '../src/components/MenuDrawer';
import { t } from '../src/lib/i18n';

const mockPush = jest.fn();
const mockApi = { request: jest.fn() };
jest.mock('../src/components/ui/useReducedMotion', () => ({ useReducedMotion: () => true, useReducedMotionResolved: () => true }));
jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: mockPush }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ getAccessToken: jest.fn(), api: mockApi }) }));
jest.mock('../src/lib/auth/accountCalls', () => ({ fetchProfile: jest.fn(async () => null) }));

let root: Root;
beforeEach(() => { mockApi.request.mockReset(); mockPush.mockClear(); (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });

const answer = (program: unknown) => ({ enabled: true, code: 'ABCDEFGH23', referred: 0, pending: 0, earned: 0, program });
const climb = (top: number) => ({ percent: 5, months: 12, paying: 0, steps: [{ friends: 1, percent: 5 }, { friends: 10, percent: top }] });
const cardName = (percent: number) => `${t('menu.refer')}. ${t('menu.referHint', { percent })}`;
const cards = () => root.container.queryAll(n => String(n.props.accessibilityLabel ?? '').startsWith(`${t('menu.refer')}. `) && typeof (n.props.onClick ?? n.props.onPress) === 'function');
const openMenu = (onClose = jest.fn()) => act(async () => root.render(<MenuDrawer open onClose={onClose} onDismiss={jest.fn()} />));

test('the side menu has one Refer & Earn card, and it closes the menu and opens the referral screen', async () => {
    mockApi.request.mockResolvedValue(answer(climb(15)));
    const onClose = jest.fn();
    await openMenu(onClose);
    expect(cardName(15)).toBe('Refer & Earn. Earn up to 15% in Credits');
    expect(cards().map(c => c.props.accessibilityLabel)).toEqual([cardName(15)]);
    await act(async () => (cards()[0].props.onClick ?? cards()[0].props.onPress)({ nativeEvent: {} }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith('/referrals');
});

test.each([['the top step', climb(12), 12], ['a flat share', { percent: 8, months: 12 }, 8]])('the card shows %s from the live terms', async (_, program, percent) => {
    mockApi.request.mockResolvedValue(answer(program));
    await openMenu();
    expect(cards().map(c => c.props.accessibilityLabel)).toEqual([cardName(percent)]);
});

test.each([
    ['the programme is off', () => Promise.resolve(answer(null))],
    ['referrals are off', () => Promise.resolve({ enabled: false })],
    ['the terms cannot be read', () => Promise.reject(new Error('offline'))],
])('there is no card while %s', async (_, reply) => {
    mockApi.request.mockImplementation(reply);
    await openMenu();
    expect(mockApi.request).toHaveBeenCalledWith('/api/v1/referrals');
    expect(cards()).toHaveLength(0);
});
