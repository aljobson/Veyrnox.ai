import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import Account from '../src/app/(app)/account';
import Publish from '../src/app/(app)/(tabs)/publish';
import { UnlockCard } from '../src/components/UnlockCard';
import { t } from '../src/lib/i18n';
import { planRetryAt } from '../src/billing/planRetry';
import { pendingPlanText } from '../src/components/paywall/pendingPlanText';
const mockFocus = new Set<() => void>();
const mockBilling = { status: 'ready', offerings: null, canPurchase: false, canRestore: true,
    publishActive: false, paidAccess: false, activeProductIds: [], managementURL: null,
    restore: jest.fn(async () => true), refreshSales: jest.fn(async () => false) };
const mockApi = { request: jest.fn(async (path: string) => path.endsWith('/accounts')
    ? { accounts: [], plansEnabled: true, connectedLimit: 5, tier: 'free', features: {} }
    : path.endsWith('/brands') ? { brands: [] } : { posts: [] }) };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, getAccessToken: jest.fn(), generation: 0 }) }));
jest.mock('../src/lib/usePublishApi', () => ({ usePublishApi: () => mockApi }));
jest.mock('../src/lib/auth/accountCalls', () => ({ fetchProfile: async () => null }));
jest.mock('../src/billing/BillingProvider', () => ({ useBilling: () => mockBilling }));
jest.mock('../src/push/pushContext', () => ({ usePush: () => ({ supported: false }) }));
jest.mock('../src/components/VeyCardPeek', () => ({ VeyCardPeek: () => null, peekRoom: () => 0 }));
jest.mock('../src/lib/creatorProfile', () => ({ ...jest.requireActual('../src/lib/creatorProfile'), CREATOR_PROFILE_ENABLED: false }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, Link: ({ children }: any) => children,
    useRouter: () => ({ push: jest.fn() }), useFocusEffect: (cb: () => void) => require('react').useEffect(() => {
        mockFocus.add(cb); cb(); return () => { mockFocus.delete(cb); };
    }, [cb]) }));
jest.mock('../src/components/ui', () => {
    const component = (name: string) => ({ children, ...props }: any) => require('react').createElement(name, props, children);
    return { Text: component('text'), Card: component('card'), ListRow: component('row'), VividCard: component('vivid-card'), Button: component('button'), PriceText: component('price'),
        themedStyles: (fn: any) => fn(require('../src/theme').tokensForScheme('dark'), {}), useThemedStyles: (s: any) => s };
});
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView];
let root: Root;
const text = (node: TestInstance): string => node.children.map(c => typeof c === 'string' ? c : text(c)).join('');
// Restore takes the shared store lock, which belongs to a signed-in account.
beforeEach(async () => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks();
    require('../src/billing/storePurchaseStore').resetNativeLeaseForTests(); await require('../src/lib/appCache').bindCacheUser('sales-user'); root = createRoot(); });
afterEach(async () => { await act(async () => root.unmount()); });
test.each(['Account', 'Publish', 'UnlockCard'])('%s Restore stays enabled when sales are closed', async name => {
    await act(async () => root.render(name === 'Account' ? <Account /> : name === 'Publish' ? <Publish /> : <UnlockCard feature="calendar" onUnlocked={() => {}} />));
    const label = t(name === 'UnlockCard' ? 'unlock.restore' : 'account.restore');
    const control = root.container.queryAll(n => (n.props.label === label || n.props.title === label || text(n) === label)
        && (n.props.onPress || n.props.onClick))[0];
    expect(control).toBeDefined(); expect(control.props.disabled).not.toBe(true);
    expect(control.props.accessibilityState?.disabled).not.toBe(true);
    await act(async () => { (control.props.onPress ?? control.props.onClick)({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
    expect(mockBilling.restore).toHaveBeenCalledTimes(1);
});
test.each(['Account', 'Publish'])('%s refreshes on every focus while sales are closed', async name => {
    await act(async () => root.render(name === 'Account' ? <Account /> : <Publish />));
    expect(mockBilling.refreshSales).toHaveBeenCalledTimes(1);
    for (let i = 2; i <= 4; i++) {
        await act(async () => { for (const cb of mockFocus) cb(); });
        expect(mockBilling.refreshSales).toHaveBeenCalledTimes(i);
    }
});
test('Account uses restrained neutral rows for destinations and keeps destructive actions distinct', async () => {
    await act(async () => root.render(<Account />));
    const cards = root.container.queryAll(node => node.type === 'vivid-card');
    expect(cards).toHaveLength(0);
    const rows = root.container.queryAll(node => node.type === 'row');
    expect(rows.some(node => node.props.title === t('acct.securityRow'))).toBe(true);
    expect(rows.some(node => node.props.title === t('account.history'))).toBe(true);
    expect(rows.some(node => node.props.title === t('public.account.signOut') || node.props.title === t('account.deleteAccount'))).toBe(false);
});
const restoreLabel = (name: string) => t(name === 'UnlockCard' ? 'unlock.restore' : 'account.restore');
const restoredText = (name: string) => t(name === 'Account' ? 'account.restoreDone' : name === 'Publish' ? 'plan.restored' : 'unlock.restored');
test.each([
    ...(['Account', 'Publish', 'UnlockCard'] as const).flatMap(name => [
        [name, 'restored', restoredText(name)], [name, 'none', t('paywallOffer.none')],
        [name, 'unverified', t('paywallOffer.restorePending')], [name, true, restoredText(name)], [name, false, t('paywallOffer.none')],
    ] as const),
])('%s reports restore verdict %p truthfully', async (name, verdict, expected) => {
    mockBilling.restore.mockImplementationOnce(async () => verdict as never);
    const unlocked = jest.fn();
    // The server already has the plan here; publishPlanHub covers a restore the server hears about late.
    if (name === 'UnlockCard') Object.assign(mockBilling, { publishConfirmed: true });
    await act(async () => root.render(name === 'Account' ? <Account /> : name === 'Publish' ? <Publish /> : <UnlockCard feature="calendar" onUnlocked={unlocked} />));
    Object.assign(mockBilling, { publishConfirmed: undefined });
    const control = root.container.queryAll(n => (n.props.label === restoreLabel(name) || n.props.title === restoreLabel(name) || text(n) === restoreLabel(name))
        && (n.props.onPress || n.props.onClick))[0];
    await act(async () => { (control.props.onPress ?? control.props.onClick)({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
    const all = text(root.container);
    expect(all).toContain(expected);
    for (const other of [restoredText(name), t('paywallOffer.none'), t('paywallOffer.restorePending')].filter(s => s !== expected)) expect(all).not.toContain(other);
    if (name === 'UnlockCard') expect(unlocked).toHaveBeenCalledTimes(expected === restoredText(name) ? 1 : 0);
});
test.each(['Account', 'Publish', 'UnlockCard'] as const)('%s says when a held plan can be bought again', async name => {
    const ledger = require('../src/billing/pendingAttempts');
    const product = { identifier: 'ai.veyrnox.publish.monthly', price: 10, priceString: '$10.00', currencyCode: 'USD', introPrice: null,
        discounts: [{ identifier: 'stay15', price: 8.5, priceString: '$8.50', cycles: 1, period: 'P1M' }] };
    ledger.resetPendingAttemptsForTests();
    await ledger.recordPendingAttempt('sales-user', product.identifier, 'plan');
    const held = pendingPlanText(planRetryAt('sales-user', product.identifier));
    expect(held).not.toBe(t('paywallOffer.pending'));
    const publish = { identifier: 'publish', availablePackages: [{ identifier: '$rc_monthly', product }] };
    const plain = { ...mockBilling }, pending = jest.fn(async () => 'pending');
    Object.assign(mockBilling, { offerings: { all: { publish }, current: null }, canPurchase: true, purchase: pending, purchaseStayOffer: pending,
        ...(name === 'Account' ? { paidAccess: true, activeProductIds: [product.identifier] } : {}) });
    try {
        await act(async () => root.render(name === 'Account' ? <Account /> : name === 'Publish' ? <Publish /> : <UnlockCard feature="calendar" onUnlocked={() => {}} />));
        const label = name === 'Account' ? t('account.stay.one', { price: '$8.50' }) : t('unlock.subscribe');
        const control = root.container.queryAll(n => (n.props.label === label || n.props.title === label || n.props.title?.props?.text === label || text(n) === label)
            && (n.props.onPress || n.props.onClick))[0];
        await act(async () => { (control.props.onPress ?? control.props.onClick)({ nativeEvent: {}, currentTarget: 1, target: 1 }); });
        expect(pending).toHaveBeenCalledTimes(1); expect(text(root.container)).toContain(held);
    } finally { Object.assign(mockBilling, plain); ledger.resetPendingAttemptsForTests(); }
});
