import { act } from 'react';
import { AppState } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Purchases from 'react-native-purchases';
import { subscribeBalance } from '../src/lib/balanceEvents';

// The store says a plan is on a few seconds before our server hears about it. The app has to notice when the server does.
jest.mock('expo-router', () => ({ useFocusEffect: (cb: () => void) => require('react').useEffect(cb, [cb]) }));
jest.mock('react-native-purchases', () => ({ __esModule: true, default: {
    invalidateCustomerInfoCache: jest.fn(async () => undefined), configure: jest.fn(), checkTrialOrIntroductoryPriceEligibility: jest.fn(async () => ({})),
    addCustomerInfoUpdateListener: jest.fn(), getOfferings: jest.fn(async () => ({ all: {}, current: null })), getCustomerInfo: jest.fn(),
    logIn: jest.fn(), logOut: jest.fn(async () => undefined), purchasePackage: jest.fn(), restorePurchases: jest.fn(),
} }));
jest.mock('../src/billing/applePurchases', () => ({ applePurchases: async () => ({ ids: [], unfinished: [] }) }));
jest.mock('../src/lib/analytics/events', () => ({ captureEvent: jest.fn() }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'alice', subscribeCacheUser: () => () => undefined }));
const server = { generation: false, publish: false, balance: 500 };
const mockServer = server;
const mockApi = {
    getBalance: jest.fn(async () => ({ balance: mockServer.balance })),
    request: jest.fn(async (path: string): Promise<unknown> => {
        if (path.includes('/customer')) return { rc_customer_id: 'customer', sales_open: true };
        if (path === '/api/credit-subscription-plans') return { trial_days: 0, plans: [{ id: 'starter-monthly', credits: 500, billing_interval: 'month' }] };
        if (path === '/api/v1/subscriptions') return { subscription: mockServer.generation ? { status: 'active', current_period_end: null } : null };
        if (path === '/api/v1/social/plan') return { entitlement: { tier: mockServer.publish ? 'publish' : 'free' } };
        return {};
    }),
};
const mockTask = () => ({ gen: 0, user: 'alice', current: () => true, tokens: async () => null });
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ status: 'signedIn', api: mockApi, generation: 0, beginSessionTask: mockTask }) }));
process.env.EXPO_PUBLIC_STORE_BILLING_ENABLED = 'true';
process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY = 'platform';
process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = 'platform';
const { BillingProvider, useBilling } = require('../src/billing/BillingProvider') as typeof import('../src/billing/BillingProvider');
const { acceptOffer } = require('../src/billing/acceptedOffer') as typeof import('../src/billing/acceptedOffer');
const { resetPendingAttemptsForTests } = require('../src/billing/pendingAttempts') as typeof import('../src/billing/pendingAttempts');
const { resetNativeLeaseForTests } = require('../src/billing/storePurchaseStore') as typeof import('../src/billing/storePurchaseStore');

const kinds = {
    generation: { product: 'ai.veyrnox.generation.starter.monthly', grant: 500, path: '/api/v1/subscriptions', confirmed: () => billing.generationConfirmed },
    publish: { product: 'ai.veyrnox.publish.monthly', grant: null, path: '/api/v1/social/plan', confirmed: () => billing.publishConfirmed },
} as const;
type Kind = keyof typeof kinds;
const both = [['generation'], ['publish']] as const;
const pkgFor = (kind: Kind) => ({ identifier: kind, product: { identifier: kinds[kind].product, price: 9.99, priceString: '$9.99', currencyCode: 'USD', introPrice: null } }) as any;
const infoWith = (kind?: Kind) => ({ entitlements: { active: kind ? { [kind]: { isActive: true, productIdentifier: kinds[kind].product, expirationDate: null } } : {} },
    activeSubscriptions: kind ? [kinds[kind].product] : [], managementURL: null }) as any;
const asked = (kind: Kind) => mockApi.request.mock.calls.filter(([path]) => path === kinds[kind].path).length;
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

let root: Root, billing: ReturnType<typeof useBilling>, balances: number[], stopBalances: () => void;
const appState = new Set<(state: string) => void>();
function Probe() { billing = useBilling(); return null; }
async function open(kindInStore?: Kind) {
    jest.mocked(Purchases.getCustomerInfo).mockResolvedValue(infoWith(kindInStore));
    jest.mocked(Purchases.logIn).mockResolvedValue({ customerInfo: infoWith(kindInStore), created: false });
    root = createRoot();
    await act(async () => root.render(<BillingProvider><Probe /></BillingProvider>));
}
async function buy(kind: Kind) {
    jest.mocked(Purchases.purchasePackage).mockResolvedValue({ customerInfo: infoWith(kind) } as any);
    jest.mocked(Purchases.getCustomerInfo).mockResolvedValue(infoWith(kind));
    await act(async () => { expect(await billing.purchase(pkgFor(kind), undefined, acceptOffer(pkgFor(kind), kind, kinds[kind].grant)!)).toBe('purchased'); });
}
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks();
    Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
    appState.clear();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_event: string, fn: (state: string) => void) => { appState.add(fn); return { remove: () => appState.delete(fn) }; }) as any);
    Object.assign(server, { generation: false, publish: false, balance: 500 });
    resetPendingAttemptsForTests(); resetNativeLeaseForTests();
    balances = []; stopBalances = subscribeBalance((_user, balance) => { balances.push(balance); });
});
afterEach(async () => { stopBalances(); await act(async () => root.unmount()); jest.useRealTimers(); });

test.each(both)('a bought %s plan counts as confirmed only once the server has it, without anyone asking again', async kind => {
    await open();
    await buy(kind);
    await wait(4_000);
    expect(kinds[kind].confirmed()).toBe(false);
    server[kind] = true;
    await wait(10_000);
    expect(kinds[kind].confirmed()).toBe(true);
    const settled = asked(kind);
    await wait(60_000);
    expect(asked(kind)).toBe(settled);
});
test('when a credit plan lands, every balance on screen gets the new credits', async () => {
    await open();
    await buy('generation');
    await wait(4_000);
    expect(balances).toEqual([]);
    Object.assign(server, { generation: true, balance: 550 });
    await wait(10_000);
    expect(balances).toEqual([550]);
});
test.each(both)('a failed read does not stop the wait for a %s plan', async kind => {
    await open();
    await buy(kind);
    mockApi.request.mockRejectedValueOnce(new Error('offline'));
    await wait(2_000);
    server[kind] = true;
    await wait(10_000);
    expect(kinds[kind].confirmed()).toBe(true);
});
test.each(both)('a %s plan the server never gets is asked about for two minutes, then left alone', async kind => {
    await open();
    await buy(kind);
    await wait(125_000);
    const settled = asked(kind);
    expect(settled).toBeGreaterThan(10);
    await wait(600_000);
    expect(asked(kind)).toBe(settled);
    expect(kinds[kind].confirmed()).toBe(false);
});
test.each(both)('coming back to the app finds a %s plan the server got after the two minutes', async kind => {
    await open();
    await buy(kind);
    await wait(125_000);
    server[kind] = true;
    await wait(60_000);
    expect(kinds[kind].confirmed()).toBe(false);
    await act(async () => { for (const fn of [...appState]) fn('background'); });
    await act(async () => { for (const fn of [...appState]) fn('active'); });
    await wait(0);
    expect(kinds[kind].confirmed()).toBe(true);
});
test.each(both)('opening the app with a %s plan both sides know about asks once and re-reads no balance', async kind => {
    server[kind] = true;
    await open(kind);
    await wait(30_000);
    expect(kinds[kind].confirmed()).toBe(true);
    expect(asked(kind)).toBe(1);
    expect(balances).toEqual([]);
});
test('a plan that has ended is still active in the saved store record until it is fetched again', async () => {
    await open('generation');
    expect(billing.generationActive).toBe(true);
    jest.mocked(Purchases.invalidateCustomerInfoCache).mockImplementationOnce(async () => { jest.mocked(Purchases.getCustomerInfo).mockResolvedValue(infoWith()); });
    await act(async () => { await billing.refreshStoreRecord(); });
    expect(billing.generationActive).toBe(true);
    await act(async () => { expect(await billing.refetchStoreRecord()).toBe(true); });
    expect(billing.generationActive).toBe(false);
});
test('a store record that cannot be fetched leaves the plan as it was', async () => {
    await open('generation');
    jest.mocked(Purchases.getCustomerInfo).mockRejectedValue(new Error('offline'));
    await act(async () => { expect(await billing.refetchStoreRecord()).toBe(false); });
    expect(billing.generationActive).toBe(true);
});
