import { act, useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
const mockFocus = new Set<() => void>();
jest.mock('expo-router', () => ({ useFocusEffect: (cb: () => void) => require('react').useEffect(() => {
    mockFocus.add(cb); cb(); return () => { mockFocus.delete(cb); };
}, [cb]) }));
import { AppState, type AppStateStatus } from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Purchases from 'react-native-purchases';
import { captureEvent } from '../src/lib/analytics/events';

jest.mock('react-native-purchases', () => ({ __esModule: true, default: {
    configure: jest.fn(), addCustomerInfoUpdateListener: jest.fn(), getOfferings: jest.fn(async () => ({ all: {} })),
    getPromotionalOffer: jest.fn(), purchaseDiscountedPackage: jest.fn(), logIn: jest.fn(), logOut: jest.fn(), purchasePackage: jest.fn(), restorePurchases: jest.fn(),
} }));
const mockApi = { request: jest.fn(async (path: string) => path.includes('/customer') ? { rc_customer_id: 'customer', sales_open: true } : {}) };
let mockGeneration = 0;
const mockBeginSessionTask = () => { const gen = mockGeneration; return { gen, user: 'alice', current: () => gen === mockGeneration, tokens: async () => null }; };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ status: 'signedIn', api: mockApi, generation: mockGeneration, beginSessionTask: mockBeginSessionTask }) }));
let mockUser: string | undefined = 'alice';
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => mockUser, subscribeCacheUser: () => () => undefined }));
jest.mock('../src/lib/analytics/events', () => ({ captureEvent: jest.fn() }));
process.env.EXPO_PUBLIC_STORE_BILLING_ENABLED = 'true';
process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY = 'platform';
process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY = 'platform';
const { BillingProvider, useBilling } = require('../src/billing/BillingProvider') as typeof import('../src/billing/BillingProvider');
const store = require('../src/billing/storePurchaseStore') as typeof import('../src/billing/storePurchaseStore');
const ledger = require('../src/billing/pendingAttempts') as typeof import('../src/billing/pendingAttempts');
// Every store product in these tests is an immediate, full-price charge unless a case says otherwise.
const paid = (identifier: string, extra: Record<string, unknown> = {}) => ({ product: { identifier, price: 9.99, priceString: '$9.99', currencyCode: 'USD', introPrice: null, ...extra } }) as any;
const origin = (over: Partial<import('../src/billing/storePurchaseStore').PurchaseOrigin> = {}) => ({ owner: 'alice', opId: 1, gen: mockGeneration, epoch: store.currentEpoch(), ...over });
const info = (active = {}, subscriptions: string[] = []) => ({ entitlements: { active }, activeSubscriptions: subscriptions, managementURL: null }) as any;
let root: Root, billing: ReturnType<typeof useBilling>;
function Probe() { billing = useBilling(); return null; }
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(() => ({ remove: jest.fn() }));
    mockGeneration = 0; mockUser = 'alice';
    ledger.resetPendingAttemptsForTests(); store.resetNativeLeaseForTests();
    mockApi.request.mockReset().mockImplementation(async path => path.includes('/customer') ? { rc_customer_id: 'customer', sales_open: true } : {});
    jest.mocked(Purchases.getOfferings).mockReset().mockResolvedValue({ all: {}, current: null } as any);
    jest.mocked(captureEvent).mockImplementation(() => {});
    jest.mocked(Purchases.logIn).mockResolvedValue({ customerInfo: info(), created: false });
    root = createRoot(); await act(async () => root.render(<BillingProvider><Probe /></BillingProvider>));
    expect(billing.canPurchase).toBe(true);
});
afterEach(async () => { await act(async () => root.unmount()); });
test.each([
    [{}, [], 'none'], [{ other: { isActive: true } }, [], 'unverified'], [{}, ['subscription'], 'unverified'],
    [{ generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.lite.monthly' } }, ['ai.veyrnox.generation.lite.monthly'], 'restored'],
    [{ publish: { isActive: true, productIdentifier: 'ai.veyrnox.publish.weekly' } }, [], 'restored'],
] as const)('restore verifies returned access %p %p as %s', async (active, subscriptions, expected) => {
    jest.mocked(Purchases.restorePurchases).mockResolvedValue(info(active, [...subscriptions]));
    await act(async () => { expect(await billing.restore()).toBe(expected); });
});
test('restore after an account switch is unverified, never "nothing to restore"', async () => {
    let finish!: (value: unknown) => void;
    jest.mocked(Purchases.restorePurchases).mockReturnValue(new Promise(resolve => { finish = resolve; }) as any);
    let pending!: Promise<unknown>; await act(async () => { pending = billing.restore(); });
    mockGeneration++; finish(info());
    await expect(pending).resolves.toBe('unverified');
});
test.each([
    ['matching entitlement', { generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.starter.monthly' } }, 'purchased'],
    ['other tier still active', { generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.lite.monthly' } }, 'pending'],
    ['no entitlement yet', {}, 'pending'],
] as const)('a subscription purchase with %s resolves %s', async (_name, active, expected) => {
    mockApi.request.mockImplementation(async path => path.includes('/customer') ? { rc_customer_id: 'customer', sales_open: true }
        : path === '/api/v1/subscriptions' ? { subscription: null } : {});
    const plan = paid('ai.veyrnox.generation.starter.monthly', { subscriptionPeriod: 'P1M' });
    jest.mocked(Purchases.purchasePackage).mockResolvedValue({ customerInfo: info(active, ['ai.veyrnox.generation.starter.monthly']) } as any);
    await act(async () => { await expect(billing.purchase(plan)).resolves.toBe(expected); });
});
test('a Generation plan without a store subscription period is still verified by entitlement', async () => {
    mockApi.request.mockImplementation(async path => path.includes('/customer') ? { rc_customer_id: 'customer', sales_open: true }
        : path === '/api/v1/subscriptions' ? { subscription: null } : {});
    const plan = paid('ai.veyrnox.generation.starter.monthly');
    jest.mocked(Purchases.purchasePackage).mockResolvedValue({ customerInfo: info({}, []) } as any);
    await act(async () => { await expect(billing.purchase(plan)).resolves.toBe('pending'); });
});
test('a plan purchase that finishes after an account switch is pending, never purchased', async () => {
    mockApi.request.mockImplementation(async path => path.includes('/customer') ? { rc_customer_id: 'customer', sales_open: true }
        : path === '/api/v1/subscriptions' ? { subscription: null } : {});
    const plan = paid('ai.veyrnox.generation.starter.monthly', { subscriptionPeriod: 'P1M' });
    let finish!: (value: unknown) => void;
    jest.mocked(Purchases.purchasePackage).mockReturnValue(new Promise(resolve => { finish = resolve; }) as any);
    let pending!: Promise<unknown>; await act(async () => { pending = billing.purchase(plan); });
    mockGeneration++; finish({ customerInfo: info({ generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.starter.monthly' } }, []) });
    await expect(pending).resolves.toBe('pending');
});
test('dashboard CustomerInfo is applied only to the currently bound account', async () => {
    const dashboardInfo = { ...info({ generation: { expirationDate: '2026-12-01T00:00:00Z' } }, ['ai.veyrnox.generation.starter.monthly']), managementURL: 'https://apps.apple.com/account/subscriptions' };
    await act(async () => { expect(billing.applyCustomerInfo(dashboardInfo, origin())).toBe(true); });
    expect(billing.generationActive).toBe(true);
    expect(billing.generationSource).toBe('store');
    expect(billing.generationPeriodEnd).toBe('2026-12-01T00:00:00Z');
    expect(billing.activeProductIds).toEqual(['ai.veyrnox.generation.starter.monthly']);
    expect(billing.managementURL).toBe(dashboardInfo.managementURL);
    mockGeneration++;
    await act(async () => { expect(billing.applyCustomerInfo(info({ publish: {} }, ['ai.veyrnox.publish.monthly']), origin({ gen: 0 }))).toBe(false); });
    expect(billing.publishActive).toBe(false);
});
test('Publish access resolves independently when the Generation subscription read fails', async () => {
    await act(async () => root.unmount());
    mockApi.request.mockImplementation(async path => {
        if (path.includes('/customer')) return { rc_customer_id: 'customer', sales_open: true };
        if (path === '/api/v1/subscriptions') throw new Error('generation offline');
        if (path === '/api/v1/social/plan') return { entitlement: { tier: 'publish', subscription: { source: 'stripe', current_period_end: '2026-12-02T00:00:00Z' } } };
        return {};
    });
    root = createRoot(); await act(async () => root.render(<BillingProvider><Probe /></BillingProvider>));
    expect(billing.publishAccessResolved).toBe(true);
    expect(billing.publishActive).toBe(true);
    expect(billing.publishSource).toBe('web');
    expect(billing.publishPeriodEnd).toBe('2026-12-02T00:00:00Z');
});
test('restore errors propagate', async () => {
    jest.mocked(Purchases.restorePurchases).mockRejectedValue(new Error('store unavailable'));
    await expect(billing.restore()).rejects.toThrow('store unavailable');
});
test.each(['cancelled', 'failed', 'bookkeeping', 'malformedInfo', 'success'])('purchase %s is classified by whether the store returned', async outcome => {
    const pkg = paid('ai.veyrnox.credits.100');
    if (outcome === 'cancelled' || outcome === 'failed') {
        jest.mocked(Purchases.purchasePackage).mockRejectedValue(Object.assign(new Error('store error'), { userCancelled: outcome === 'cancelled' }));
    } else {
        jest.mocked(Purchases.purchasePackage).mockResolvedValue({ customerInfo: outcome === 'malformedInfo' ? null : info(),
            transaction: { productIdentifier: 'ai.veyrnox.credits.100', transactionIdentifier: 'tx-1', purchaseDate: new Date().toISOString() } } as any);
        if (outcome === 'bookkeeping') jest.mocked(captureEvent).mockImplementation(event => { if (event === 'purchase_finished') throw new Error('analytics failed'); });
    }
    await act(async () => {
        if (outcome === 'failed') await expect(billing.purchase(pkg)).rejects.toThrow('store error');
        else await expect(billing.purchase(pkg)).resolves.toBe(outcome === 'cancelled' ? 'cancelled' : outcome === 'success' ? 'purchased' : 'pending');
    });
});

const pack = paid('ai.veyrnox.credits.100');
const stay = { product: { identifier: 'ai.veyrnox.publish.monthly', price: 10, discounts: [{ identifier: 'stay15', price: 8.5 }] } } as any;
const packTx = (productIdentifier = 'ai.veyrnox.credits.100', transactionIdentifier: unknown = 'tx-1') => ({ customerInfo: info(),
    transaction: { productIdentifier, transactionIdentifier, purchaseDate: new Date().toISOString() } }) as any;
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }

test.each(['restore first', 'purchase first'] as const)('Restore racing a direct purchase starts exactly one provider call (%s)', async order => {
    const buy = deferred<any>(), back = deferred<any>();
    jest.mocked(Purchases.purchasePackage).mockReturnValue(buy.promise);
    jest.mocked(Purchases.restorePurchases).mockReturnValue(back.promise);
    let first!: Promise<unknown>, second!: Promise<unknown>;
    await act(async () => {
        first = order === 'restore first' ? billing.restore() : billing.purchase(pack);
        second = order === 'restore first' ? billing.purchase(pack) : billing.restore();
        await expect(second).rejects.toThrow('purchase_busy');
    });
    expect(jest.mocked(Purchases.purchasePackage).mock.calls.length + jest.mocked(Purchases.restorePurchases).mock.calls.length).toBe(1);
    await act(async () => { buy.resolve(packTx()); back.resolve(info()); await first; });
    expect(store.nativeHeld()).toBe(false);
});

test('a screen-level reservation from another entry point blocks every provider start until it is released', async () => {
    const lease = store.reserveNative('sheet')!;
    await expect(billing.purchase(pack)).rejects.toThrow('purchase_busy');
    await expect(billing.restore()).rejects.toThrow('purchase_busy');
    await expect(billing.purchaseStayOffer(stay)).rejects.toThrow('purchase_busy');
    expect(Purchases.purchasePackage).not.toHaveBeenCalled(); expect(Purchases.restorePurchases).not.toHaveBeenCalled();
    expect(Purchases.getPromotionalOffer).not.toHaveBeenCalled();
    store.releaseNative(lease);
    jest.mocked(Purchases.restorePurchases).mockResolvedValue(info());
    await act(async () => { expect(await billing.restore()).toBe('none'); });
});

test('a lease handed in must still be the live reservation for this account', async () => {
    const lease = store.reserveNative('purchase')!;
    mockUser = 'bob';
    await expect(billing.purchase(pack, lease)).rejects.toThrow();
    mockUser = 'alice'; store.releaseNative(lease);
    await expect(billing.purchase(pack, lease)).rejects.toThrow('purchase_busy');
    expect(Purchases.purchasePackage).not.toHaveBeenCalled();
});

test.each([
    ['a free trial', { introPrice: { price: 0, periodUnit: 'WEEK', periodNumberOfUnits: 1 } }],
    ['a paid intro price', { introPrice: { price: 0.99, periodUnit: 'MONTH', periodNumberOfUnits: 1 } }],
    ['no price', { price: 0 }],
    ['no currency', { currencyCode: '' }],
    ['a Google Play free phase', { defaultOption: { id: 'trial', storeProductId: 'ai.veyrnox.credits.100', isBasePlan: false, isPrepaid: false,
        freePhase: { billingPeriod: { iso8601: 'P1W' } }, introPhase: null, pricingPhases: [] }, subscriptionOptions: [{}] }],
])('the provider refuses %s at the final handoff with zero store starts', async (_name, extra) => {
    await act(async () => { await expect(billing.purchase(paid('ai.veyrnox.credits.100', extra))).rejects.toThrow('offer_unavailable'); });
    expect(Purchases.purchasePackage).not.toHaveBeenCalled(); expect(store.nativeHeld()).toBe(false);
});

test.each([
    ['no tier', {}, false], ['an unknown tier', { entitlement: { tier: 'trial' } }, false], ['the free tier', { entitlement: { tier: 'free' } }, true],
] as const)('Publish purchase with %s starts the store only on positive free-tier evidence', async (_name, plan, starts) => {
    mockApi.request.mockImplementation(async (path: string) => path.includes('/customer') ? { rc_customer_id: 'customer', sales_open: true }
        : path === '/api/v1/social/plan' ? plan : {});
    jest.mocked(Purchases.purchasePackage).mockResolvedValue({ customerInfo: info() } as any);
    await act(async () => {
        const result = billing.purchase(paid('ai.veyrnox.publish.monthly'));
        if (starts) await expect(result).resolves.toBe('pending'); else await expect(result).rejects.toThrow();
    });
    expect(Purchases.purchasePackage).toHaveBeenCalledTimes(starts ? 1 : 0);
});

test.each([
    ['another product', packTx('ai.veyrnox.credits.392')], ['no transaction id', packTx(undefined, '')], ['no transaction', { customerInfo: info() }],
] as const)('a pack whose store transaction names %s stays pending and keeps its attempt', async (_name, result) => {
    jest.mocked(Purchases.purchasePackage).mockResolvedValue(result as any);
    await act(async () => { await expect(billing.purchase(pack)).resolves.toBe('pending'); });
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).not.toBeNull();
});

test('a deferred payment is durable: it survives relaunch and blocks a duplicate charge until reconciled', async () => {
    let saved: string | null = null;
    ledger.resetPendingAttemptsForTests({ get: async () => saved, set: async value => { saved = value; } });
    jest.mocked(Purchases.purchasePackage).mockRejectedValueOnce(Object.assign(new Error('deferred'), { code: '20' }));
    await act(async () => { await expect(billing.purchase(pack)).resolves.toBe('pending'); });
    await act(async () => { await Promise.resolve(); });
    expect(saved).toContain('ai.veyrnox.credits.100');
    ledger.resetPendingAttemptsForTests({ get: async () => saved, set: async value => { saved = value; } }); // a fresh launch
    await act(async () => { await expect(billing.purchase(pack)).resolves.toBe('pending'); });
    expect(Purchases.purchasePackage).toHaveBeenCalledTimes(1);
    // The store's own transaction for exactly this pack settles it; then a new purchase may start.
    ledger.reconcilePendingAttempts('alice', { nonSubscriptionTransactions: [{ productIdentifier: 'ai.veyrnox.credits.100', transactionIdentifier: 'tx-9', purchaseDate: new Date().toISOString() }] });
    jest.mocked(Purchases.purchasePackage).mockResolvedValue(packTx());
    await act(async () => { await expect(billing.purchase(pack)).resolves.toBe('purchased'); });
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).toBeNull();
});

test('a cancelled store sheet settles its attempt immediately', async () => {
    jest.mocked(Purchases.purchasePackage).mockRejectedValueOnce(Object.assign(new Error('cancel'), { userCancelled: true }));
    await act(async () => { await expect(billing.purchase(pack)).resolves.toBe('cancelled'); });
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).toBeNull();
});

test('dashboard CustomerInfo from a stale, foreign or missing origin writes nothing', async () => {
    const generationInfo = info({ generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.starter.monthly' } }, ['ai.veyrnox.generation.starter.monthly']);
    for (const bad of [null, origin({ owner: 'bob' }), origin({ gen: 7 }), origin({ epoch: store.currentEpoch() - 1 })]) {
        await act(async () => { expect(billing.applyCustomerInfo(generationInfo, bad)).toBe(false); });
    }
    expect(billing.generationActive).toBe(false);
});

test('a Publish-only restore is not reported as restored when only Generation came back', async () => {
    jest.mocked(Purchases.restorePurchases).mockResolvedValue(info({ generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.lite.monthly' } }, ['ai.veyrnox.generation.lite.monthly']));
    await act(async () => { expect(await billing.restore(undefined, 'publish')).toBe('none'); });
    await act(async () => { expect(await billing.restore(undefined, 'generation')).toBe('restored'); });
});
test('closed sales preserve Restore and disable purchases', async () => {
    mockApi.request.mockResolvedValue({ rc_customer_id: 'customer', sales_open: false });
    await act(async () => { await billing.refreshSales(); });
    expect(billing.canPurchase).toBe(false); expect(billing.canRestore).toBe(true);
    jest.mocked(Purchases.restorePurchases).mockResolvedValue(info());
    await act(async () => { await billing.restore(); });
    expect(Purchases.restorePurchases).toHaveBeenCalledTimes(1);
    expect(billing.canPurchase).toBe(false);
});
test.each(['purchase', 'purchaseStayOffer'] as const)('%s rechecks closed/failed sales even with a cached open state', async method => {
    jest.mocked(Purchases.getPromotionalOffer).mockResolvedValue({} as any);
    for (const fails of [false, true]) {
        mockApi.request.mockResolvedValue({ rc_customer_id: 'customer', sales_open: true });
        await act(async () => { await billing.refreshSales(); });
        expect(billing.canPurchase).toBe(true);
        if (fails) mockApi.request.mockRejectedValue(new Error('offline'));
        else mockApi.request.mockResolvedValue({ rc_customer_id: 'customer', sales_open: false });
        await act(async () => { await expect(billing[method](method === 'purchase' ? pack : stay)).rejects.toThrow('sales_closed'); });
        expect(billing.canPurchase).toBe(false);
        expect(Purchases.purchasePackage).not.toHaveBeenCalled();
        expect(Purchases.purchaseDiscountedPackage).not.toHaveBeenCalled();
        expect(mockApi.request).toHaveBeenLastCalledWith('/api/v1/store-purchases/customer', { cache: 'no-store' }, { task: expect.objectContaining({ gen: 0 }) });
    }
});
test('discounted purchase checks after obtaining the promotional offer', async () => {
    const order: string[] = [];
    jest.mocked(Purchases.getPromotionalOffer).mockImplementation(async () => { order.push('offer'); return {} as any; });
    mockApi.request.mockImplementation(async () => { order.push('sales'); return { rc_customer_id: 'customer', sales_open: true }; });
    jest.mocked(Purchases.purchaseDiscountedPackage).mockImplementation(async () => { order.push('purchase'); return { customerInfo: info({ publish: { isActive: true, productIdentifier: 'ai.veyrnox.publish.monthly' } }) } as any; });
    await act(async () => { expect(await billing.purchaseStayOffer(stay)).toBe('purchased'); });
    expect(order).toEqual(['offer', 'sales', 'purchase']);
});
test('a discounted purchase whose entitlement does not name the product waits instead of reporting success', async () => {
    jest.mocked(Purchases.getPromotionalOffer).mockResolvedValue({ identifier: 'stay15' } as any);
    mockApi.request.mockImplementation(async () => ({ rc_customer_id: 'customer', sales_open: true }));
    jest.mocked(Purchases.purchaseDiscountedPackage).mockResolvedValue({ customerInfo: info() } as any);
    await act(async () => { expect(await billing.purchaseStayOffer(stay)).toBe('pending'); });
});
test('foreground closed-open-closed-open refreshes without sign-out or rebinding', async () => {
    const listeners: ((state: AppStateStatus) => void)[] = [];
    const remove = jest.fn();
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => { listeners.push(listener); return { remove }; });
    await act(async () => { root.unmount(); });
    root = createRoot(); await act(async () => root.render(<BillingProvider><Probe /></BillingProvider>));
    const logins = jest.mocked(Purchases.logIn).mock.calls.length;
    for (const sales_open of [false, true, false, true]) {
        mockApi.request.mockResolvedValue({ rc_customer_id: 'customer', sales_open });
        await act(async () => { listeners.at(-1)!('active'); });
        expect(billing.salesOpen).toBe(sales_open); expect(billing.canPurchase).toBe(sales_open);
        expect(billing.canRestore).toBe(true);
    }
    expect(Purchases.logIn).toHaveBeenCalledTimes(logins);
    await act(async () => root.unmount()); expect(remove).toHaveBeenCalled(); spy.mockRestore();
});
test('late sales reads cannot update another session or purchase under it', async () => {
    let resolve!: (v: any) => void;
    mockApi.request.mockImplementation(() => new Promise(done => { resolve = done; }));
    let purchase!: Promise<unknown>;
    await act(async () => { purchase = billing.purchase(pack); });
    mockGeneration++;
    await act(async () => { resolve({ rc_customer_id: 'customer', sales_open: true }); await expect(purchase).rejects.toThrow('sales_closed'); });
    expect(Purchases.purchasePackage).not.toHaveBeenCalled();
});
test.each(['missing', 'null-products', 'error'])('catalog %s is empty or unavailable', async kind => {
    await act(async () => root.unmount());
    if (kind === 'error') jest.mocked(Purchases.getOfferings).mockRejectedValue(new Error('unavailable'));
    else jest.mocked(Purchases.getOfferings).mockResolvedValue({ current: null, all: kind === 'missing' ? {} : {
        credits: { availablePackages: [{ identifier: 'empty', product: null }] },
    } } as any);
    root = createRoot(); await act(async () => root.render(<BillingProvider><Probe /></BillingProvider>));
    expect(billing.offerings?.all.credits?.availablePackages ?? []).toEqual([]);
    expect(billing.status).toBe(kind === 'error' ? 'unavailable' : 'ready');
});

test('focus refresh reopens and recloses sales without rebinding or sign-out', async () => {
    function FocusProbe() {
        const { refreshSales } = useBilling();
        useFocusEffect(useCallback(() => { void refreshSales(); }, [refreshSales]));
        return null;
    }
    await act(async () => root.render(<BillingProvider><Probe /><FocusProbe /></BillingProvider>));
    const logins = jest.mocked(Purchases.logIn).mock.calls.length;
    for (const sales_open of [false, true, false, true]) {
        mockApi.request.mockResolvedValue({ rc_customer_id: 'customer', sales_open });
        await act(async () => { for (const focus of mockFocus) focus(); });
        expect(billing.canPurchase).toBe(sales_open); expect(billing.canRestore).toBe(true);
    }
    expect(Purchases.logIn).toHaveBeenCalledTimes(logins); expect(Purchases.logOut).not.toHaveBeenCalled();
});

test('retired generation products are rejected by both purchase entry points before store calls', async () => {
    const legacy = { product: { identifier: 'ai.veyrnox.generation.ultra.monthly' } } as any;
    for (const method of ['purchase', 'purchaseStayOffer'] as const) {
        await expect(billing[method](legacy)).rejects.toThrow('billing_not_ready');
    }
    expect(Purchases.purchasePackage).not.toHaveBeenCalled();
    expect(Purchases.purchaseDiscountedPackage).not.toHaveBeenCalled();
    expect(Purchases.getPromotionalOffer).not.toHaveBeenCalled();
});

test('an existing Ultra entitlement is still paid access', async () => {
    jest.mocked(Purchases.restorePurchases).mockResolvedValue(info({ generation: { productIdentifier: 'ai.veyrnox.generation.ultra.monthly' } }, ['ai.veyrnox.generation.ultra.monthly']));
    await act(async () => { await billing.restore(); });
    expect(billing.generationActive).toBe(true);
    expect(billing.paidAccess).toBe(true);
    expect(billing.generationPurchaseReady).toBe(false);
});
