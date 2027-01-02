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
import { publishBalance } from '../src/lib/balanceEvents';

jest.mock('react-native-purchases', () => ({ __esModule: true, default: {
    invalidateCustomerInfoCache: jest.fn(async () => undefined), configure: jest.fn(), checkTrialOrIntroductoryPriceEligibility: jest.fn(), addCustomerInfoUpdateListener: jest.fn(), getOfferings: jest.fn(async () => ({ all: {} })),
    getPromotionalOffer: jest.fn(), purchaseDiscountedPackage: jest.fn(), getCustomerInfo: jest.fn(), logIn: jest.fn(), logOut: jest.fn(), purchasePackage: jest.fn(), restorePurchases: jest.fn(),
} }));
const mockReminder = jest.fn(async (..._args: unknown[]) => undefined);
jest.mock('../src/billing/trialReminder', () => ({ syncTrialReminder: (...args: unknown[]) => mockReminder(...args) }));
const mockListed = jest.fn(async (_productId: string): Promise<{ ids: string[]; unfinished: string[] }> => ({ ids: [], unfinished: [] }));
jest.mock('../src/billing/applePurchases', () => ({ applePurchases: (productId: string) => mockListed(productId) }));
// Server answers every purchase needs at the final handoff: open sales, the fresh pack and plan catalogs (no trial),
// the free Publish tier and no Generation subscription. A test overrides one path through `routes`.
let routes: Record<string, unknown> = {};
const mockServe = async (path: string): Promise<any> => {
    if (path in routes) { const value = routes[path]; if (value instanceof Error) throw value; return value; }
    if (path.includes('/customer')) return { rc_customer_id: 'customer', sales_open: true };
    if (path.startsWith('/api/credit-packs')) return { packs: [{ store_product_id: 'ai.veyrnox.credits.100', credits: 100 }] };
    if (path === '/api/credit-subscription-plans') return { trial_days: 0, plans: [
        { id: 'starter-monthly', credits: 500, billing_interval: 'month' }, { id: 'lite-monthly', credits: 200, billing_interval: 'month' }] };
    if (path === '/api/v1/subscriptions') return { subscription: null };
    if (path === '/api/v1/social/plan') return { entitlement: { tier: 'free' } };
    return {};
};
const mockApi = { request: jest.fn(mockServe), getBalance: jest.fn(async () => ({ balance: 0 })) };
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
const { acceptOffer } = require('../src/billing/acceptedOffer') as typeof import('../src/billing/acceptedOffer');
// Every store product in these tests is an immediate, full-price charge unless a case says otherwise.
const paid = (identifier: string, extra: Record<string, unknown> = {}) => ({ product: { identifier, price: 9.99, priceString: '$9.99', currencyCode: 'USD', introPrice: null, ...extra } }) as any;
const info = (active = {}, subscriptions: string[] = []) => ({ entitlements: { active }, activeSubscriptions: subscriptions, managementURL: null }) as any;
let root: Root, billing: ReturnType<typeof useBilling>;
// The offer the card showed, accepted exactly as the screens do; null when no card could have offered it.
const accept = (pkg: any) => {
    const id: string = pkg?.product?.identifier ?? '';
    return id.startsWith('ai.veyrnox.credits.') ? acceptOffer(pkg, 'pack', 100)
        : id.startsWith('ai.veyrnox.generation.') ? acceptOffer(pkg, 'generation', id.includes('.lite.') ? 200 : 500)
            : acceptOffer(pkg, 'publish', null);
};
const buy = (pkg: any, lease?: import('../src/billing/storePurchaseStore').NativeLease) => billing.purchase(pkg, lease, accept(pkg)!);
const stayBuy = (pkg: any, lease?: import('../src/billing/storePurchaseStore').NativeLease) => billing.purchaseStayOffer(pkg, lease, acceptOffer(pkg, 'stay', null)!);
function Probe() { billing = useBilling(); return null; }
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.clearAllMocks();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(() => ({ remove: jest.fn() }));
    mockGeneration = 0; mockUser = 'alice'; routes = {};
    ledger.resetPendingAttemptsForTests(); store.resetNativeLeaseForTests();
    mockApi.request.mockReset().mockImplementation(mockServe);
    mockApi.getBalance.mockReset().mockResolvedValue({ balance: 0 });
    jest.mocked(Purchases.getCustomerInfo).mockReset().mockResolvedValue(info());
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
    const plan = paid('ai.veyrnox.generation.starter.monthly', { subscriptionPeriod: 'P1M' });
    jest.mocked(Purchases.purchasePackage).mockResolvedValue({ customerInfo: info(active, ['ai.veyrnox.generation.starter.monthly']) } as any);
    await act(async () => { await expect(buy(plan)).resolves.toBe(expected); });
});
// The phone may ask to send the trial reminder only for a trial bought on it, and a late answer from the store is still that trial.
test.each([
    ['the purchase result did not show it yet', () => Promise.resolve({ customerInfo: info() })],
    ['the store deferred the purchase', () => Promise.reject(Object.assign(new Error('pending'), { code: '20' }))],
] as const)('a plan confirmed later counts as just started, once, when %s', async (_why, outcome) => {
    const entitled = info({ generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.starter.monthly' } });
    jest.mocked(Purchases.purchasePackage).mockImplementation(outcome as never);
    await act(async () => { await expect(buy(paid('ai.veyrnox.generation.starter.monthly', { subscriptionPeriod: 'P1M' }))).resolves.toBe('pending'); });
    mockReminder.mockClear();
    jest.mocked(Purchases.getCustomerInfo).mockResolvedValue(entitled);
    const [listener] = jest.mocked(Purchases.addCustomerInfoUpdateListener).mock.calls[0];
    await act(async () => { listener(entitled); });
    await act(async () => { listener(entitled); });
    expect(mockReminder.mock.calls).toEqual([[entitled, true], [entitled, false]]);
});
test('a Generation plan without a store subscription period is still verified by entitlement', async () => {
    const plan = paid('ai.veyrnox.generation.starter.monthly');
    jest.mocked(Purchases.purchasePackage).mockResolvedValue({ customerInfo: info({}, []) } as any);
    await act(async () => { await expect(buy(plan)).resolves.toBe('pending'); });
});
test('a plan purchase that finishes after an account switch is pending, never purchased', async () => {
    const plan = paid('ai.veyrnox.generation.starter.monthly', { subscriptionPeriod: 'P1M' });
    let finish!: (value: unknown) => void;
    jest.mocked(Purchases.purchasePackage).mockReturnValue(new Promise(resolve => { finish = resolve; }) as any);
    let pending!: Promise<unknown>; await act(async () => { pending = buy(plan); });
    await act(async () => { for (let i = 0; i < 20 && !jest.mocked(Purchases.purchasePackage).mock.calls.length; i++) await Promise.resolve(); });
    mockGeneration++; finish({ customerInfo: info({ generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.starter.monthly' } }, []) });
    await expect(pending).resolves.toBe('pending');
});
const externalDeps = () => ({ api: mockApi as any, beginSessionTask: mockBeginSessionTask as any, billing: {
    canPurchase: billing.canPurchase, canRestore: billing.canRestore, generationPurchaseReady: true, prepareStoreHandoff: billing.prepareStoreHandoff } });
// A live dashboard operation in the store phase, as paywall.tsx drives it, and the claim its matching callback earns.
async function dashboardClaim(pkg: any, callbackInfo: any) {
    const operation = store.startExternalPurchase({ kind: 'plan', pkg, accepted: accept(pkg)! },
        externalDeps());
    if (typeof operation === 'string') throw new Error(operation);
    let claim!: Awaited<ReturnType<typeof operation.claim>>;
    await act(async () => {
        expect(await operation.ready).toBe(true);
        expect(await operation.markStore()).toBe(true);
        claim = await operation.claim({ productId: pkg.product.identifier, info: callbackInfo });
    });
    return { operation, claim };
}
test('dashboard CustomerInfo is applied once, only with the claim of the matching live operation', async () => {
    const dashboardInfo = { ...info({ generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.starter.monthly', expirationDate: '2026-12-01T00:00:00Z' } },
        ['ai.veyrnox.generation.starter.monthly']), managementURL: 'https://apps.apple.com/account/subscriptions' };
    const { claim } = await dashboardClaim(paid('ai.veyrnox.generation.starter.monthly'), dashboardInfo);
    expect(typeof claim).toBe('object');
    await act(async () => { expect(billing.applyCustomerInfo(dashboardInfo, claim as any)).toBe(true); });
    expect(billing.generationActive).toBe(true);
    expect(billing.generationSource).toBe('store');
    expect(billing.generationPeriodEnd).toBe('2026-12-01T00:00:00Z');
    expect(billing.activeProductIds).toEqual(['ai.veyrnox.generation.starter.monthly']);
    expect(billing.managementURL).toBe(dashboardInfo.managementURL);
    // Single use: replaying the same claim writes nothing.
    await act(async () => { expect(billing.applyCustomerInfo(info({ publish: { isActive: true } }, ['ai.veyrnox.publish.monthly']), claim as any)).toBe(false); });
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
test('a claim earned before an account switch writes nothing', async () => {
    const granted = info({ generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.starter.monthly' } }, ['ai.veyrnox.generation.starter.monthly']);
    const { claim } = await dashboardClaim(paid('ai.veyrnox.generation.starter.monthly'), granted);
    mockGeneration++;
    await act(async () => { expect(billing.applyCustomerInfo(granted, claim as any)).toBe(false); });
    expect(billing.generationActive).toBe(false);
});
test.each([
    ['another product', { productId: 'ai.veyrnox.generation.lite.monthly' }, 'ignored'],
    ['a different base plan', { productId: 'ai.veyrnox.generation.starter.annual' }, 'ignored'],
    ['no entitlement for this product', { productId: 'ai.veyrnox.generation.starter.monthly', info: {} }, 'unproven'],
] as const)('a dashboard callback naming %s earns no claim and writes nothing', async (_name, evidence, expected) => {
    const pkg = paid('ai.veyrnox.generation.starter.monthly');
    const operation = store.startExternalPurchase({ kind: 'plan', pkg, accepted: accept(pkg)! },
        externalDeps());
    if (typeof operation === 'string') throw new Error(operation);
    await act(async () => { await operation.ready; await operation.markStore(); });
    const granted = info({ generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.lite.monthly' } });
    expect(await operation.claim({ ...evidence, info: 'info' in evidence ? info() : granted })).toBe(expected);
    expect(billing.generationActive).toBe(false);
    // An ignored callback leaves the live operation alone; it can still be claimed by its own callback.
    if (expected === 'ignored') expect(operation.live()).toBe(true);
    operation.finish({ kind: 'cancelled' });
});
test('restore errors propagate', async () => {
    jest.mocked(Purchases.restorePurchases).mockRejectedValue(new Error('store unavailable'));
    await expect(billing.restore()).rejects.toThrow('store unavailable');
});
test.each(['cancelled', 'notAllowed', 'ambiguous', 'bookkeeping', 'malformedInfo', 'success'])('purchase %s is classified by whether the store returned', async outcome => {
    const pkg = paid('ai.veyrnox.credits.100');
    if (outcome === 'cancelled' || outcome === 'notAllowed' || outcome === 'ambiguous') {
        jest.mocked(Purchases.purchasePackage).mockRejectedValue(Object.assign(new Error('store error'),
            outcome === 'cancelled' ? { userCancelled: true } : outcome === 'notAllowed' ? { code: '3' } : { code: '10' }));
    } else {
        jest.mocked(Purchases.purchasePackage).mockResolvedValue({ customerInfo: outcome === 'malformedInfo' ? null : info(),
            transaction: { productIdentifier: 'ai.veyrnox.credits.100', transactionIdentifier: 'tx-1', purchaseDate: new Date().toISOString() } } as any);
        if (outcome === 'bookkeeping') jest.mocked(captureEvent).mockImplementation(event => { if (event === 'purchase_finished') throw new Error('analytics failed'); });
    }
    await act(async () => {
        if (outcome === 'notAllowed') await expect(buy(pkg)).rejects.toThrow('store error');
        else await expect(buy(pkg)).resolves.toBe(outcome === 'cancelled' ? 'cancelled' : outcome === 'success' ? 'purchased' : 'pending');
    });
    // Only a definitive "nothing charged" settles the attempt; a possible charge keeps protecting against a repeat.
    const kept = outcome !== 'cancelled' && outcome !== 'notAllowed';
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100') !== null).toBe(kept);
});

const pack = paid('ai.veyrnox.credits.100');
const stay = paid('ai.veyrnox.publish.monthly', { price: 10, priceString: '$10.00',
    discounts: [{ identifier: 'stay15', price: 8.5, priceString: '$8.50', cycles: 1, period: 'P1M' }] });
const packTx = (productIdentifier = 'ai.veyrnox.credits.100', transactionIdentifier: unknown = 'tx-1') => ({ customerInfo: info(),
    transaction: { productIdentifier, transactionIdentifier, purchaseDate: new Date().toISOString() } }) as any;
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }

test.each(['restore first', 'purchase first'] as const)('Restore racing a direct purchase starts exactly one provider call (%s)', async order => {
    const charge = deferred<any>(), back = deferred<any>();
    jest.mocked(Purchases.purchasePackage).mockReturnValue(charge.promise);
    jest.mocked(Purchases.restorePurchases).mockReturnValue(back.promise);
    let first!: Promise<unknown>, second!: Promise<unknown>;
    await act(async () => {
        first = order === 'restore first' ? billing.restore() : buy(pack);
        second = order === 'restore first' ? buy(pack) : billing.restore();
        await expect(second).rejects.toThrow('purchase_busy');
    });
    expect(jest.mocked(Purchases.purchasePackage).mock.calls.length + jest.mocked(Purchases.restorePurchases).mock.calls.length).toBe(1);
    await act(async () => { charge.resolve(packTx()); back.resolve(info()); await first; });
    expect(store.nativeHeld()).toBe(false);
});

test('a screen-level reservation from another entry point blocks every provider start until it is released', async () => {
    const lease = store.reserveNative('sheet')!;
    await expect(buy(pack)).rejects.toThrow('purchase_busy');
    await expect(billing.restore()).rejects.toThrow('purchase_busy');
    await expect(stayBuy(stay)).rejects.toThrow('purchase_busy');
    expect(Purchases.purchasePackage).not.toHaveBeenCalled(); expect(Purchases.restorePurchases).not.toHaveBeenCalled();
    expect(Purchases.getPromotionalOffer).not.toHaveBeenCalled();
    store.releaseNative(lease);
    jest.mocked(Purchases.restorePurchases).mockResolvedValue(info());
    await act(async () => { expect(await billing.restore()).toBe('none'); });
});

test('a lease handed in must still be the live reservation for this account', async () => {
    const lease = store.reserveNative('purchase')!;
    mockUser = 'bob';
    await expect(buy(pack, lease)).rejects.toThrow();
    mockUser = 'alice'; store.releaseNative(lease);
    await expect(buy(pack, lease)).rejects.toThrow('purchase_busy');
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
    // The card could not have accepted it; a forged acceptance of the clean product is refused at the handoff as well.
    expect(accept(paid('ai.veyrnox.credits.100', extra))).toBeNull();
    const forged = accept(paid('ai.veyrnox.credits.100'))!;
    await act(async () => { await expect(billing.purchase(paid('ai.veyrnox.credits.100', extra), undefined, forged)).rejects.toThrow('offer_unavailable'); });
    expect(Purchases.purchasePackage).not.toHaveBeenCalled(); expect(store.nativeHeld()).toBe(false);
});

test.each([
    ['no tier', {}, 'publish_access_unresolved'], ['an unknown tier', { entitlement: { tier: 'trial' } }, 'publish_access_unresolved'],
    ['a failed read', new Error('offline'), 'offline'], ['a tier that turned paid after display', { entitlement: { tier: 'publish' } }, 'publish_already_active'],
    ['the free tier', { entitlement: { tier: 'free' } }, null],
] as const)('Publish purchase with %s starts the store only on fresh, positive free-tier evidence', async (_name, plan, refusal) => {
    const starts = refusal === null;
    routes['/api/v1/social/plan'] = plan;
    jest.mocked(Purchases.purchasePackage).mockResolvedValue({ customerInfo: info() } as any);
    await act(async () => {
        const result = buy(paid('ai.veyrnox.publish.monthly'));
        if (starts) await expect(result).resolves.toBe('pending'); else await expect(result).rejects.toThrow(refusal!);
    });
    if (refusal === 'publish_already_active') expect(billing.publishActive).toBe(true);
    expect(Purchases.purchasePackage).toHaveBeenCalledTimes(starts ? 1 : 0);
});

test.each([
    ['another product', packTx('ai.veyrnox.credits.392')], ['no transaction id', packTx(undefined, '')], ['no transaction', { customerInfo: info() }],
] as const)('a pack whose store transaction names %s stays pending and keeps its attempt', async (_name, result) => {
    jest.mocked(Purchases.purchasePackage).mockResolvedValue(result as any);
    await act(async () => { await expect(buy(pack)).resolves.toBe('pending'); });
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).not.toBeNull();
});

test('a deferred payment is durable: it survives relaunch and blocks a duplicate charge until reconciled', async () => {
    let saved: string | null = null;
    ledger.resetPendingAttemptsForTests({ get: async () => saved, set: async value => { saved = value; } });
    jest.mocked(Purchases.purchasePackage).mockRejectedValueOnce(Object.assign(new Error('deferred'), { code: '20' }));
    await act(async () => { await expect(buy(pack)).resolves.toBe('pending'); });
    expect(saved).toContain('ai.veyrnox.credits.100');
    ledger.resetPendingAttemptsForTests({ get: async () => saved, set: async value => { saved = value; } }); // a fresh launch
    await act(async () => { await expect(buy(pack)).resolves.toBe('pending'); });
    expect(Purchases.purchasePackage).toHaveBeenCalledTimes(1);
    // The store's own new transaction for exactly this pack ties the charge; it blocks until server proof names that transaction.
    await ledger.reconcilePendingAttempts('alice', { nonSubscriptionTransactions: [{ productIdentifier: 'ai.veyrnox.credits.100', transactionIdentifier: 'tx-9', purchaseDate: new Date().toISOString() }] });
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).not.toBeNull();
    ledger.settleFulfilledPack('alice', 'tx-9');
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).toBeNull();
    jest.mocked(Purchases.purchasePackage).mockResolvedValue(packTx('ai.veyrnox.credits.100', 'tx-10'));
    await act(async () => { await expect(buy(pack)).resolves.toBe('purchased'); });
    // A charged pack keeps blocking a repeat until its own fulfilment is proven.
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).not.toBeNull();
});

test('a lost charge save, a restart, stale store history and 24 hours never allow a repeat of the same pack', async () => {
    let saved: string | null = null;
    let failWrites = false;
    let clock = Date.now();
    const disk = { get: async () => saved, set: async (value: string) => { if (failWrites) throw new Error('keychain'); saved = value; } };
    ledger.resetPendingAttemptsForTests(disk, () => clock);
    routes['/api/credit-packs?channel=ios'] = { packs: [{ store_product_id: 'ai.veyrnox.credits.100', credits: 100 }, { store_product_id: 'ai.veyrnox.credits.392', credits: 100 }] };
    // The reservation is saved before the sheet; the store charges; every save of that charge then fails.
    jest.mocked(Purchases.purchasePackage).mockImplementationOnce(async () => { failWrites = true; return packTx('ai.veyrnox.credits.100', 'tx-new'); });
    await act(async () => { await expect(buy(pack)).resolves.toBe('pending'); });
    expect(JSON.parse(saved!).attempts).toEqual([expect.objectContaining({ productId: 'ai.veyrnox.credits.100', transactionId: null })]);
    // Relaunch more than a day later; the store's history is stale and does not show tx-new yet.
    failWrites = false; clock += ledger.PENDING_ATTEMPT_TTL_MS + 60_000;
    ledger.resetPendingAttemptsForTests(disk, () => clock);
    jest.mocked(Purchases.getCustomerInfo).mockResolvedValue({ ...info(), nonSubscriptionTransactions: [] });
    await act(async () => { await expect(buy(pack)).resolves.toBe('pending'); });
    expect(jest.mocked(Purchases.purchasePackage).mock.calls.filter(([item]) => (item as any).product.identifier === 'ai.veyrnox.credits.100')).toHaveLength(1);
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).not.toBeNull();
    // A different pack is still sold.
    jest.mocked(Purchases.purchasePackage).mockResolvedValueOnce(packTx('ai.veyrnox.credits.392', 'tx-20'));
    await act(async () => { await buy(paid('ai.veyrnox.credits.392')); });
    expect(jest.mocked(Purchases.purchasePackage).mock.calls.map(([item]) => (item as any).product.identifier)).toEqual(['ai.veyrnox.credits.100', 'ai.veyrnox.credits.392']);
});

test('store history is reconciled before a pack baseline is taken, so a charge it shows is never folded into the baseline', async () => {
    let saved: string | null = JSON.stringify({ v: 2, attempts: [{ attemptId: 'a1', owner: 'alice', productId: 'ai.veyrnox.credits.100', kind: 'pack',
        startedAt: Date.now() - 1000, baseline: [], transactionId: null, credits: 100, balanceBefore: 0 }], consumed: [] });
    ledger.resetPendingAttemptsForTests({ get: async () => saved, set: async value => { saved = value; } });
    jest.mocked(Purchases.getCustomerInfo).mockResolvedValue({ ...info(), nonSubscriptionTransactions: [
        { productIdentifier: 'ai.veyrnox.credits.100', transactionIdentifier: 'tx-late', purchaseDate: new Date().toISOString() }] });
    await act(async () => { await expect(buy(pack)).resolves.toBe('pending'); });
    expect(Purchases.purchasePackage).not.toHaveBeenCalled();
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).toMatchObject({ attemptId: 'a1', transactionId: 'tx-late' });
});

test('the pending record is durably written before the store sheet opens', async () => {
    const order: string[] = [];
    ledger.resetPendingAttemptsForTests({ get: async () => null, set: async () => { await Promise.resolve(); order.push('write'); } });
    jest.mocked(Purchases.purchasePackage).mockImplementation(async () => { order.push('store'); return packTx(); });
    await act(async () => { await buy(pack); });
    expect(order[0]).toBe('write');
    expect(order).toContain('store');
});

type LedgerStorage = { get(): Promise<string | null>; set(value: string): Promise<void> };
test.each<[string, LedgerStorage]>([
    ['a failed write', { get: async () => null, set: async () => { throw new Error('keychain locked'); } }],
    ['unreadable storage', { get: async () => '{not json', set: async () => undefined }],
    ['a failed read', { get: async () => { throw new Error('keychain locked'); }, set: async () => undefined }],
])('%s is unresolved: no store sheet opens', async (_name, storage) => {
    ledger.resetPendingAttemptsForTests(storage);
    await act(async () => { await expect(buy(pack)).rejects.toThrow('pending_unresolved'); });
    expect(Purchases.purchasePackage).not.toHaveBeenCalled();
    expect(store.nativeHeld()).toBe(false);
});

test('an earlier purchase of the same pack can never settle a new attempt', async () => {
    // The account already holds tx-1 for this pack; a result naming tx-1 again proves nothing about this attempt.
    jest.mocked(Purchases.getCustomerInfo).mockResolvedValue({ ...info(), nonSubscriptionTransactions: [
        { productIdentifier: 'ai.veyrnox.credits.100', transactionIdentifier: 'tx-1', purchaseDate: new Date(Date.now() - 1000).toISOString() }] });
    jest.mocked(Purchases.purchasePackage).mockResolvedValue(packTx('ai.veyrnox.credits.100', 'tx-1'));
    await act(async () => { await expect(buy(pack)).resolves.toBe('pending'); });
    expect(ledger.pendingAttemptsSnapshot()[0]).toEqual(expect.objectContaining({ baseline: ['tx-1'], transactionId: null }));
});

test('a charged pack is never released by a balance that covers its credits', async () => {
    jest.mocked(Purchases.purchasePackage).mockResolvedValue(packTx('ai.veyrnox.credits.100', 'tx-7'));
    await act(async () => { await expect(buy(pack)).resolves.toBe('purchased'); });
    publishBalance('alice', 10_000);
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).toMatchObject({ transactionId: 'tx-7' });
});

test('one store transaction proves one attempt only', async () => {
    jest.mocked(Purchases.purchasePackage).mockResolvedValue(packTx('ai.veyrnox.credits.100', 'tx-5'));
    await act(async () => { await expect(buy(pack)).resolves.toBe('purchased'); });
    ledger.settleFulfilledPack('alice', 'tx-5');
    await act(async () => { await expect(buy(pack)).resolves.toBe('pending'); });
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).not.toBeNull();
    expect(ledger.consumedTransactionsSnapshot()).toEqual([{ owner: 'alice', transactionId: 'tx-5', kind: 'store' }]);
});

test('a balance rise without the pack\'s own transaction never settles it', async () => {
    jest.mocked(Purchases.purchasePackage).mockResolvedValue(packTx(undefined, ''));
    await act(async () => { await expect(buy(pack)).resolves.toBe('pending'); });
    publishBalance('alice', 10_000);
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).not.toBeNull();
});

test('restore settles only what the record proves and never clears pending attempts wholesale', async () => {
    jest.mocked(Purchases.purchasePackage).mockRejectedValueOnce(Object.assign(new Error('deferred'), { code: '20' }));
    await act(async () => { await expect(buy(pack)).resolves.toBe('pending'); });
    jest.mocked(Purchases.restorePurchases).mockResolvedValue(info({ generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.lite.monthly' } }));
    await act(async () => { await billing.restore(); });
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).not.toBeNull();
});

test.each([
    ['a changed grant', { trial_days: 0, plans: [{ id: 'starter-monthly', credits: 450, billing_interval: 'month' }] }],
    ['a missing trial_days', { plans: [{ id: 'starter-monthly', credits: 500, billing_interval: 'month' }] }],
    ['a positive trial_days', { trial_days: 7, plans: [{ id: 'starter-monthly', credits: 500, billing_interval: 'month' }] }],
    ['a failed catalog read', new Error('offline')],
] as const)('a Generation plan whose fresh server catalog shows %s is refused at the handoff', async (_name, catalog) => {
    const plan = paid('ai.veyrnox.generation.starter.monthly');
    const accepted = accept(plan)!;
    routes['/api/credit-subscription-plans'] = catalog;
    await act(async () => { await expect(billing.purchase(plan, undefined, accepted)).rejects.toThrow('offer_unavailable'); });
    expect(Purchases.purchasePackage).not.toHaveBeenCalled();
    expect(ledger.pendingAttemptsSnapshot()).toEqual([]);
});

test('a pack whose fresh server grant changed after the card was drawn is refused at the handoff', async () => {
    routes['/api/credit-packs?channel=ios'] = { packs: [{ store_product_id: 'ai.veyrnox.credits.100', credits: 90 }] };
    await act(async () => { await expect(buy(pack)).rejects.toThrow('offer_unavailable'); });
    expect(Purchases.purchasePackage).not.toHaveBeenCalled();
});

test('a store price that changed after the card was drawn is refused at the handoff', async () => {
    const accepted = accept(pack)!;
    await act(async () => { await expect(billing.purchase(paid('ai.veyrnox.credits.100', { price: 12.99, priceString: '$12.99' }), undefined, accepted)).rejects.toThrow('offer_unavailable'); });
    expect(Purchases.purchasePackage).not.toHaveBeenCalled();
});

test('a cancelled store sheet settles its attempt immediately', async () => {
    jest.mocked(Purchases.purchasePackage).mockRejectedValueOnce(Object.assign(new Error('cancel'), { userCancelled: true }));
    await act(async () => { await expect(buy(pack)).resolves.toBe('cancelled'); });
    expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).toBeNull();
});

test('dashboard CustomerInfo with a missing or forged claim writes nothing', async () => {
    const generationInfo = info({ generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.starter.monthly' } }, ['ai.veyrnox.generation.starter.monthly']);
    for (const bad of [null, undefined, { token: Symbol('forged'), opId: 1 }]) {
        await act(async () => { expect(billing.applyCustomerInfo(generationInfo, bad as any)).toBe(false); });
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
        await act(async () => { await expect(method === 'purchase' ? buy(pack) : stayBuy(stay)).rejects.toThrow('sales_closed'); });
        expect(billing.canPurchase).toBe(false);
        expect(Purchases.purchasePackage).not.toHaveBeenCalled();
        expect(Purchases.purchaseDiscountedPackage).not.toHaveBeenCalled();
        expect(mockApi.request).toHaveBeenLastCalledWith('/api/v1/store-purchases/customer', { cache: 'no-store' }, { task: expect.objectContaining({ gen: 0 }) });
    }
});
test('discounted purchase checks after obtaining the promotional offer', async () => {
    const order: string[] = [];
    jest.mocked(Purchases.getPromotionalOffer).mockImplementation(async () => { order.push('offer'); return {} as any; });
    mockApi.request.mockImplementation(async path => { order.push('sales'); return mockServe(path); });
    jest.mocked(Purchases.purchaseDiscountedPackage).mockImplementation(async () => { order.push('purchase'); return { customerInfo: info({ publish: { isActive: true, productIdentifier: 'ai.veyrnox.publish.monthly' } }) } as any; });
    await act(async () => { expect(await stayBuy(stay)).toBe('purchased'); });
    expect(order).toEqual(['offer', 'sales', 'purchase']);
});
test('a plan with the three-day trial sells its own coded stay offer', async () => {
    const lite = paid('ai.veyrnox.generation.lite.monthly', { price: 10, priceString: '$10.00',
        introPrice: { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 3, cycles: 1, period: 'P3D' },
        discounts: [{ identifier: 'stay15_lite_monthly', price: 8.5, priceString: '$8.50', cycles: 3, period: 'P1M' }] });
    const signed = { identifier: 'stay15_lite_monthly' } as any;
    jest.mocked(Purchases.getPromotionalOffer).mockResolvedValue(signed);
    jest.mocked(Purchases.checkTrialOrIntroductoryPriceEligibility).mockResolvedValue({ 'ai.veyrnox.generation.lite.monthly': { status: 1, description: 'ineligible' } });
    jest.mocked(Purchases.purchaseDiscountedPackage).mockResolvedValue({ customerInfo: info() } as any);
    await act(async () => { expect(await stayBuy(lite)).toBe('pending'); });
    expect(Purchases.getPromotionalOffer).toHaveBeenCalledWith(lite.product, lite.product.discounts[0]);
    expect(Purchases.purchaseDiscountedPackage).toHaveBeenCalledWith(lite, signed);
});
test.each([
    ['that never subscribed', { status: 2, description: 'eligible' }, 'stay_offer_ineligible'],
    ['whose history is unknown', { status: 0, description: 'unknown' }, 'stay_offer_unavailable'],
    ['with no answer for the plan', undefined, 'stay_offer_unavailable'],
] as const)('a store account %s is refused the stay offer before the store sheet', async (_name, answer, code) => {
    const id = 'ai.veyrnox.generation.lite.monthly';
    const lite = paid(id, { price: 10, priceString: '$10.00', introPrice: { price: 0, periodUnit: 'DAY', periodNumberOfUnits: 3, cycles: 1, period: 'P3D' },
        discounts: [{ identifier: 'stay15_lite_monthly', price: 8.5, priceString: '$8.50', cycles: 3, period: 'P1M' }] });
    jest.mocked(Purchases.getPromotionalOffer).mockResolvedValue({ identifier: 'stay15_lite_monthly' } as any);
    jest.mocked(Purchases.checkTrialOrIntroductoryPriceEligibility).mockResolvedValue(answer ? { [id]: answer } : {});
    await act(async () => { await expect(stayBuy(lite)).rejects.toThrow(code); });
    expect(Purchases.purchaseDiscountedPackage).not.toHaveBeenCalled();
});
test('a discounted purchase whose entitlement does not name the product waits instead of reporting success', async () => {
    jest.mocked(Purchases.getPromotionalOffer).mockResolvedValue({ identifier: 'stay15' } as any);
    jest.mocked(Purchases.purchaseDiscountedPackage).mockResolvedValue({ customerInfo: info() } as any);
    await act(async () => { expect(await stayBuy(stay)).toBe('pending'); });
});
test.each([
    ['no discount period', { discounts: [{ identifier: 'stay15', price: 8.5, priceString: '$8.50', cycles: 1 }] }],
    ['no discount cycles', { discounts: [{ identifier: 'stay15', price: 8.5, priceString: '$8.50', period: 'P1M' }] }],
    ['a discount above the base price', { discounts: [{ identifier: 'stay15', price: 12, priceString: '$12.00', cycles: 1, period: 'P1M' }] }],
    ['a free trial on the base product', { introPrice: { price: 0, periodUnit: 'WEEK', periodNumberOfUnits: 1 } }],
] as const)('the stay offer with %s is refused before any store call', async (_name, extra) => {
    const bad = paid('ai.veyrnox.publish.monthly', { price: 10, priceString: '$10.00',
        discounts: [{ identifier: 'stay15', price: 8.5, priceString: '$8.50', cycles: 1, period: 'P1M' }], ...extra });
    expect(acceptOffer(bad, 'stay', null)).toBeNull();
    await expect(billing.purchaseStayOffer(bad, undefined, acceptOffer(stay, 'stay', null)!)).rejects.toThrow('stay_offer_unavailable');
    expect(Purchases.getPromotionalOffer).not.toHaveBeenCalled();
    expect(Purchases.purchaseDiscountedPackage).not.toHaveBeenCalled();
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
        await act(async () => { listeners.forEach(listener => listener('active')); });
        expect(billing.salesOpen).toBe(sales_open); expect(billing.canPurchase).toBe(sales_open);
        expect(billing.canRestore).toBe(true);
    }
    expect(Purchases.logIn).toHaveBeenCalledTimes(logins);
    await act(async () => root.unmount()); expect(remove).toHaveBeenCalled(); spy.mockRestore();
});
describe('a purchase setup that failed at launch', () => {
    const listeners: ((state: AppStateStatus) => void)[] = [];
    const relaunch = async () => {
        await act(async () => root.unmount()); listeners.length = 0;
        jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => { listeners.push(listener); return { remove: jest.fn() }; });
        jest.mocked(Purchases.logIn).mockClear();
        root = createRoot(); await act(async () => root.render(<BillingProvider><Probe /></BillingProvider>));
        expect(billing.canPurchase).toBe(false);
    };
    // React applies a state change when act ends, so each wait for a retry needs its own act.
    const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());
    test('is tried again by itself after a failed customer read', async () => {
        routes['/api/v1/store-purchases/customer'] = new Error('offline');
        await relaunch(); routes = {};
        await pass(1_999); expect(billing.canPurchase).toBe(false);
        await pass(1);
        expect(billing.canPurchase).toBe(true); expect(Purchases.logIn).toHaveBeenCalledTimes(1);
    });
    test('is tried again by itself after the store refused the login', async () => {
        jest.mocked(Purchases.logIn).mockRejectedValue(new Error('store'));
        await relaunch();
        jest.mocked(Purchases.logIn).mockResolvedValue({ customerInfo: info(), created: false });
        await pass(2_000);
        expect(billing.canPurchase).toBe(true);
    });
    test('stops its timed retries, and the next return to the app recovers it', async () => {
        routes['/api/v1/store-purchases/customer'] = new Error('offline');
        await relaunch();
        for (let minute = 0; minute < 6; minute++) await pass(60_000);
        const reads = () => mockApi.request.mock.calls.filter(([path]) => path.includes('/customer')).length;
        const settled = reads();
        for (let minute = 0; minute < 6; minute++) await pass(60_000);
        expect(reads()).toBe(settled); expect(billing.canPurchase).toBe(false);
        routes = {};
        await act(async () => { listeners.forEach(listener => listener('active')); await jest.advanceTimersByTimeAsync(0); });
        expect(billing.canPurchase).toBe(true); expect(Purchases.logIn).toHaveBeenCalledTimes(1);
    });
    test('an account the store does not know (404) is not retried on a timer', async () => {
        const { ApiError } = require('../src/lib/api') as typeof import('../src/lib/api');
        routes['/api/v1/store-purchases/customer'] = new ApiError(404, 'not_found');
        await relaunch(); routes = {};
        for (let minute = 0; minute < 3; minute++) await pass(60_000);
        expect(Purchases.logIn).not.toHaveBeenCalled();
    });
    test('a retry never binds the account that was signed in before', async () => {
        routes['/api/v1/store-purchases/customer'] = new Error('offline');
        await relaunch(); routes = {}; mockGeneration++;
        for (let minute = 0; minute < 3; minute++) await pass(60_000);
        expect(Purchases.logIn).not.toHaveBeenCalled();
    });
});
test('late sales reads cannot update another session or purchase under it', async () => {
    let resolve!: (v: any) => void;
    mockApi.request.mockImplementation(() => new Promise(done => { resolve = done; }));
    let purchase!: Promise<unknown>;
    await act(async () => { purchase = buy(pack); });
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
        await expect(billing[method](legacy, undefined, null as any)).rejects.toThrow('billing_not_ready');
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

test.each([1, 2])('Apple trial eligibility is checked again at handoff (status %i)', async status => {
    const id = 'ai.veyrnox.generation.starter.monthly';
    const plan = paid(id, { introPrice: { price: 0, period: 'P3D', periodUnit: 'DAY', periodNumberOfUnits: 3, cycles: 1 } });
    jest.mocked(Purchases.getOfferings).mockResolvedValue({ current: null, all: { generation: { availablePackages: [plan] } } } as any);
    const eligibility = jest.mocked(Purchases.checkTrialOrIntroductoryPriceEligibility);
    eligibility.mockResolvedValueOnce({ [id]: { status: 2, description: 'eligible' } })
        .mockResolvedValueOnce({ [id]: { status, description: 'rechecked' } });
    await act(async () => billing.retryOfferings());
    const shown = billing.offerings!.all.generation.availablePackages[0];
    expect(accept(shown)).not.toBeNull();
    jest.mocked(Purchases.purchasePackage).mockResolvedValue({ customerInfo: info({ generation: { isActive: true, productIdentifier: id } }, [id]) } as any);
    await act(async () => {
        if (status === 2) await expect(buy(shown)).resolves.toBe('purchased');
        else await expect(buy(shown)).rejects.toThrow('offer_unavailable');
    });
    expect(eligibility).toHaveBeenCalledTimes(2);
    expect(Purchases.purchasePackage).toHaveBeenCalledTimes(status === 2 ? 1 : 0);
});

test('the charged pack leaves the list as soon as the purchase itself is confirmed, without waiting for the next check', async () => {
    const pack = paid('ai.veyrnox.credits.100');
    let answers = 0;
    mockApi.request.mockImplementation(async (path: string) => {
        if (!path.startsWith('/api/v1/store-purchases/status')) return mockServe(path);
        answers += 1; return { status: answers > 2 ? 'credited' : 'pending' };
    });
    jest.mocked(Purchases.purchasePackage).mockResolvedValue({ customerInfo: info(), productIdentifier: 'ai.veyrnox.credits.100',
        transaction: { productIdentifier: 'ai.veyrnox.credits.100', transactionIdentifier: 'tx-7' } } as any);
    jest.useFakeTimers();
    try {
        let started!: ReturnType<typeof store.startPurchase>;
        await act(async () => { started = store.startPurchase({ kind: 'pack', pkg: pack, expectedCredits: 100, accepted: accept(pack)! },
            { api: mockApi as any, billing, beginSessionTask: mockBeginSessionTask as any }); await jest.advanceTimersByTimeAsync(0); });
        expect(typeof started).toBe('object');
        expect(billing.chargedPacks).toHaveLength(1);
        await act(async () => { await jest.advanceTimersByTimeAsync(4_000); });
        expect(store.getPurchaseSnapshot().outcome).toMatchObject({ kind: 'credited' });
        expect(billing.chargedPacks).toHaveLength(0);
    } finally { jest.useRealTimers(); }
});

test('credits confirmed after the purchase stopped waiting clear the unconfirmed message and let packs be bought again', async () => {
    const pack = paid('ai.veyrnox.credits.100');
    let credited = false;
    mockApi.request.mockImplementation(async (path: string) => path.startsWith('/api/v1/store-purchases/status')
        ? { status: credited ? 'credited' : 'pending' } : mockServe(path));
    jest.mocked(Purchases.purchasePackage).mockResolvedValue({ customerInfo: info(), productIdentifier: 'ai.veyrnox.credits.100',
        transaction: { productIdentifier: 'ai.veyrnox.credits.100', transactionIdentifier: 'tx-8' } } as any);
    jest.useFakeTimers();
    try {
        await act(async () => { store.startPurchase({ kind: 'pack', pkg: pack, expectedCredits: 100, accepted: accept(pack)! },
            { api: mockApi as any, billing, beginSessionTask: mockBeginSessionTask as any }); await jest.advanceTimersByTimeAsync(41_000); });
        expect(store.getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'pending' } });
        await act(async () => { await billing.checkChargedPacks(); });
        expect(store.getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'pending' } });
        credited = true;
        await act(async () => { await billing.checkChargedPacks(); });
        expect(billing.chargedPacks).toHaveLength(0);
        expect(store.getPurchaseSnapshot()).toMatchObject({ phase: 'idle', outcome: null });
    } finally { jest.useRealTimers(); }
});

describe('a pack the App Store refused', () => {
    const TEN_MINUTES = 10 * 60_000;
    const pack = paid('ai.veyrnox.credits.100');
    const record = (transactions: unknown[] = []) => ({ ...info(), entitlements: { active: {}, verification: 'NOT_REQUESTED' }, nonSubscriptionTransactions: transactions }) as any;
    const press = () => store.startPurchase({ kind: 'pack', pkg: pack, expectedCredits: 100, accepted: accept(pack)! },
        { api: mockApi as any, billing, beginSessionTask: mockBeginSessionTask as any });
    beforeEach(() => {
        jest.useFakeTimers();
        jest.mocked(Purchases.getCustomerInfo).mockResolvedValue(record());
        mockListed.mockReset().mockResolvedValue({ ids: [], unfinished: [] });
    });
    afterEach(() => { jest.useRealTimers(); });
    async function refuse(code: string) {
        jest.mocked(Purchases.purchasePackage).mockRejectedValueOnce(Object.assign(new Error('store'), { code }));
        await act(async () => { press(); await jest.advanceTimersByTimeAsync(0); });
        expect(store.getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'pending' } });
    }

    test('unlocks by itself after ten minutes, and the next press opens the store again', async () => {
        await refuse('2');
        await act(async () => { await jest.advanceTimersByTimeAsync(TEN_MINUTES - 1000); });
        expect(store.getPurchaseSnapshot().phase).toBe('done');
        await act(async () => { await jest.advanceTimersByTimeAsync(2000); });
        expect(Purchases.invalidateCustomerInfoCache).toHaveBeenCalled();
        expect(store.getPurchaseSnapshot()).toMatchObject({ phase: 'idle', outcome: null });
        jest.mocked(Purchases.purchasePackage).mockRejectedValueOnce({ code: '1', userCancelled: true });
        await act(async () => { press(); await jest.advanceTimersByTimeAsync(0); });
        expect(Purchases.purchasePackage).toHaveBeenCalledTimes(2);
    });
    test('stays locked when the phone lists a payment that was not there before the sheet opened', async () => {
        await refuse('2'); mockListed.mockResolvedValue({ ids: ['new'], unfinished: [] });
        await act(async () => { await jest.advanceTimersByTimeAsync(3 * TEN_MINUTES); });
        expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).not.toBeNull();
    });
    test('the phone list is read before the store sheet opens', async () => {
        await refuse('2');
        expect(mockListed).toHaveBeenCalledWith('ai.veyrnox.credits.100');
        expect(mockListed.mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(Purchases.purchasePackage).mock.invocationCallOrder[0]);
    });
    test('a phone list that cannot be read does not stop the purchase, but that pack then never unlocks by time', async () => {
        mockListed.mockRejectedValueOnce(new Error('unavailable'));
        await refuse('2'); expect(Purchases.purchasePackage).toHaveBeenCalledTimes(1);
        await act(async () => { await jest.advanceTimersByTimeAsync(3 * TEN_MINUTES); });
        expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).not.toBeNull();
    });
    test.each(['20', '10', '0'])('error %s, which is not an App Store refusal, never unlocks by time', async code => {
        await refuse(code); await act(async () => { await jest.advanceTimersByTimeAsync(3 * TEN_MINUTES); });
        expect(ledger.blockingAttempt('alice', 'ai.veyrnox.credits.100')).not.toBeNull();
    });
});

describe('a plan purchase cut off while the App Store sheet was open', () => {
    const plan = paid('ai.veyrnox.generation.starter.monthly'), lite = paid('ai.veyrnox.generation.lite.monthly');
    const live = (active = {}) => ({ ...info(active), entitlements: { active, verification: 'NOT_REQUESTED' }, nonSubscriptionTransactions: [] }) as any;
    let saved: string | null, clock: number, began: number;
    const DAY = ledger.PENDING_ATTEMPT_TTL_MS;
    async function relaunch() {
        await act(async () => root.unmount());
        ledger.resetPendingAttemptsForTests({ get: async () => saved, set: async value => { saved = value; } }, () => clock);
        store.resetNativeLeaseForTests();
        root = createRoot(); await act(async () => root.render(<BillingProvider><Probe /></BillingProvider>));
    }
    const press = async (pkg = plan) => {
        const started = store.startPurchase({ kind: 'plan', pkg, accepted: accept(pkg)! }, { api: mockApi as any, billing, beginSessionTask: mockBeginSessionTask as any });
        if (typeof started === 'string') throw Error(started);
        await act(async () => { await started.completion; });
        return store.getPurchaseSnapshot().outcome;
    };
    const sheets = () => jest.mocked(Purchases.purchasePackage).mock.calls.length;
    // The app is closed before the store answers, then opened again.
    async function cutOff() {
        jest.mocked(Purchases.purchasePackage).mockImplementationOnce(() => new Promise(() => undefined));
        await act(async () => { void buy(plan); });
        expect(sheets()).toBe(1);
        await relaunch();
    }
    beforeEach(async () => {
        saved = null; began = clock = Date.now(); mockListed.mockReset().mockResolvedValue({ ids: [], unfinished: [] });
        jest.mocked(Purchases.purchasePackage).mockReset(); await relaunch();
        jest.mocked(Purchases.getCustomerInfo).mockResolvedValue(live());
    });

    test('stays locked for a day even when the phone lists no payment, because a request awaiting approval is not listed', async () => {
        await cutOff(); clock = began + DAY;
        expect(await press()).toEqual({ kind: 'pending', retryAt: began + DAY });
        expect(await press(lite)).toEqual({ kind: 'pending', retryAt: began + DAY });
        expect(sheets()).toBe(1);
    });
    test('killed before payment: the first press after the retry time opens the store, without another restart', async () => {
        await cutOff(); clock = began + DAY + 1;
        jest.mocked(Purchases.purchasePackage).mockRejectedValueOnce({ code: '1', userCancelled: true });
        expect(await press()).toEqual({ kind: 'cancelled' });
        expect(sheets()).toBe(2);
        expect(Purchases.invalidateCustomerInfoCache).toHaveBeenCalled();
    });
    test('charged but not recorded: the plan found at the retry time is shown as active and never bought again', async () => {
        await cutOff(); clock = began + DAY + 1;
        jest.mocked(Purchases.getCustomerInfo).mockResolvedValue(live({ generation: { isActive: true, productIdentifier: plan.product.identifier } }));
        expect(await press()).toMatchObject({ kind: 'pending' });
        expect(sheets()).toBe(1); expect(billing.generationActive).toBe(true);
    });
    test('Ask to Buy pending: the request blocks for the same day, also after a restart', async () => {
        jest.mocked(Purchases.purchasePackage).mockRejectedValueOnce(Object.assign(new Error('deferred'), { code: '20' }));
        expect(await press()).toEqual({ kind: 'pending', retryAt: began + DAY });
        await relaunch(); clock = began + DAY;
        expect(await press()).toEqual({ kind: 'pending', retryAt: began + DAY });
        expect(sheets()).toBe(1);
    });
    test('unreadable: past the retry time a record that cannot be read keeps the plan locked', async () => {
        await cutOff(); clock = began + DAY + 1;
        jest.mocked(Purchases.getCustomerInfo).mockRejectedValue(new Error('offline'));
        expect(await press()).toMatchObject({ kind: 'pending' }); expect(sheets()).toBe(1);
        expect(ledger.blockingAttempt('alice', plan.product.identifier)).not.toBeNull();
    });
    test('account switch: a record that lands for the next account releases nothing and opens nothing', async () => {
        await cutOff(); clock = began + DAY + 1;
        jest.mocked(Purchases.getCustomerInfo).mockImplementation(async () => { mockUser = 'bob'; return live(); });
        await act(async () => { await expect(buy(plan)).resolves.toBe('cancelled'); });
        expect(sheets()).toBe(1); expect(ledger.blockingAttempt('alice', plan.product.identifier)).not.toBeNull();
        expect(ledger.blockingAttempt('bob', plan.product.identifier)).toBeNull();
    });
});
