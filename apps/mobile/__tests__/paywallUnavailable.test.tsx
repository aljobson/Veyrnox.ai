import { act } from 'react';
import { AccessibilityInfo, ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { createRoot, type Root } from 'test-renderer';
import Paywall from '../src/app/(app)/paywall';
import { t } from '../src/lib/i18n';

void [ActivityIndicator, Pressable, Text, View];
const mockNativePaywall = jest.fn(() => null);
let nativeProps: any;
const mockRedirect = jest.fn((_props: unknown) => null);
const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = true;
let mockPaywallsEnabled = true;
const mockRetryOfferings = jest.fn();
const mockRefreshSales = jest.fn(async () => true);
let mockBilling: Record<string, unknown>;
jest.mock('expo-router', () => ({ Redirect: (props: unknown) => mockRedirect(props), Stack: { Screen: () => null }, useRouter: () => ({ back: mockBack, replace: mockReplace, canGoBack: () => mockCanGoBack }), useLocalSearchParams: () => ({ offering: mockOffering }) }));
let mockOffering = 'generation';
jest.mock('react-native-safe-area-context', () => ({ ...jest.requireActual('react-native-safe-area-context'), useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('react-native-purchases-ui', () => ({ __esModule: true, default: { Paywall: (props: unknown) => { nativeProps = props; return mockNativePaywall(); } } }), { virtual: true });
jest.mock('../src/lib/usePackCatalog', () => ({ usePackCatalog: () => ({ catalog: [156,392,1177].map(credits => ({ store_product_id: `ai.veyrnox.credits.${credits}`, credits })), status: 'ready', retry: jest.fn() }) }));
// The server's public plan list: every Generation plan grants credits monthly or yearly, and no plan has a trial.
let mockPlanCatalog: { catalog: unknown[]; status: string; retry: jest.Mock };
const mockRetryPlanCatalog = jest.fn();
const PLAN_ROWS = ['lite', 'starter', 'plus', 'pro', 'max', 'creator', 'studio'].flatMap(id => [
    { id: `${id}-monthly`, credits: 500, interval: 'month', trialDays: 0 }, { id: `${id}-yearly`, credits: 6000, interval: 'year', trialDays: 0 }]);
jest.mock('../src/lib/usePlanCatalog', () => ({ usePlanCatalog: () => mockPlanCatalog }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: {} }) }));
jest.mock('../src/billing/BillingProvider', () => ({ useBilling: () => mockBilling }));
const mockStartExternal = jest.fn();
const mockAbortPreparing = jest.fn();
jest.mock('../src/billing/useStorePurchase', () => ({ useStorePurchase: () => ({
    startExternal: mockStartExternal, abortPreparing: mockAbortPreparing, busy: false, viewState: { tag: 'ready' },
    actions: { buy: true, restore: true, manage: true, retry: false, close: true },
}) }));
jest.mock('../src/billing/paywallGate', () => ({ ...jest.requireActual('../src/billing/paywallGate'), paywallsEnabled: () => mockPaywallsEnabled }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));

let root: Root;
// A single-use proof the shared store hands back once a callback matches the live operation.
const claimFor = (opId: number) => ({ token: Symbol('claim'), opId });
const ORIGIN = { owner: 'paywall-user', opId: 1, gen: 0, epoch: 0 };
const SHEET = expect.objectContaining({ kind: 'sheet', owner: 'paywall-user' });
const button = (label: string) => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityLabel === label);
// The dashboard sheet opens only while this screen holds the shared store lock, which belongs to a signed-in account.
const store = jest.requireActual('../src/billing/storePurchaseStore') as typeof import('../src/billing/storePurchaseStore');
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.clearAllMocks();
    store.resetNativeLeaseForTests(); await jest.requireActual('../src/lib/appCache').bindCacheUser('paywall-user');
    mockCanGoBack = true;
    mockOffering = 'generation';
    mockPaywallsEnabled = true;
    nativeProps = undefined;
    mockPlanCatalog = { catalog: PLAN_ROWS, status: 'ready', retry: mockRetryPlanCatalog };
    mockBilling = { status: 'unavailable', offerings: null, canPurchase: false, canRestore: false, salesOpen: true,
        generationActive: false, generationAccessResolved: true, publishActive: false, publishAccessResolved: true,
        generationSource: null, generationPeriodEnd: null, publishSource: null, publishPeriodEnd: null,
        retryOfferings: mockRetryOfferings, refreshSales: mockRefreshSales, refreshGenerationAccess: jest.fn(async () => false), refreshAccess: jest.fn(async () => true),
        applyCustomerInfo: jest.fn(() => true), managementURL: null,
        refreshStoreRecord: jest.fn(async () => undefined), refreshPublishAccess: jest.fn(async () => false) };
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); });

test('QA-008: when purchases are not ready the paywall offers Try again and Close and announces why', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await act(async () => root.render(<Paywall />));
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Purchases are not ready yet. Try again in a moment.');
    const retry = button('Try again'), close = button('Close');
    expect(root.container.queryAll(n => n.props.testID === 'purchase-state-unavailable')).toHaveLength(1);
    expect(root.container.queryAll(n => n.props.contentInsetAdjustmentBehavior === 'automatic')).toHaveLength(1);
    expect(retry.length).toBeGreaterThan(0);
    expect(close.length).toBeGreaterThan(0);
    await act(async () => retry[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(mockRetryOfferings).toHaveBeenCalledTimes(1);
    expect(mockRefreshSales).toHaveBeenCalledTimes(1);
    await act(async () => close[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(mockBack).toHaveBeenCalledTimes(1);
});

test('unavailable paywall fallback keeps its controls inside landscape side and bottom insets', async () => {
    await act(async () => root.render(
        <SafeAreaInsetsContext.Provider value={{ top: 0, right: 59, bottom: 21, left: 59 }}><Paywall /></SafeAreaInsetsContext.Provider>,
    ));
    expect(root.container.queryAll(node => {
        const style = StyleSheet.flatten(node.props.contentContainerStyle);
        return style?.paddingLeft === 83 && style?.paddingRight === 83 && style?.paddingBottom === 45;
    })).toHaveLength(1);
    expect(button('Try again').length).toBeGreaterThan(0);
    expect(button('Close').length).toBeGreaterThan(0);
});

test('sales closed also shows the escape hatch', async () => {
    mockBilling = { ...mockBilling, status: 'ready', salesOpen: false };
    await act(async () => root.render(<Paywall />));
    expect(button('Close').length).toBeGreaterThan(0);
    expect(button('Try again').length).toBeGreaterThan(0);
});

test('Close stays visible while a retry is loading', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    mockBilling = { ...mockBilling, status: 'loading' };
    await act(async () => root.render(<Paywall />));
    expect(root.container.queryAll(n => n.props.testID === 'purchase-state-loading')).toHaveLength(1);
    expect(announce).toHaveBeenCalledWith('Loading');
    expect(button('Close').length).toBeGreaterThan(0);
});

test('Close falls back to the credits screen when there is no history (cold deep link)', async () => {
    mockCanGoBack = false;
    await act(async () => root.render(<Paywall />));
    await act(async () => button('Close')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(mockBack).not.toHaveBeenCalled();
    expect(mockReplace).toHaveBeenCalledWith('/credits');
});

test('a build with dashboard paywalls disabled shows a terminal state without spinner or busy semantics', async () => {
    mockPaywallsEnabled = false;
    await act(async () => root.render(<Paywall />));
    const state = root.container.queryAll(n => n.props.testID === 'purchase-state-unavailable');
    expect(state).toHaveLength(1);
    expect(state[0].props.accessibilityState).toEqual({ busy: false });
    expect(root.container.queryAll(n => n.props.testID === 'purchase-state-spinner')).toHaveLength(0);
    expect(button('Try again')).toHaveLength(0);
    expect(button('Close')).toHaveLength(1);
});

test.each([true, false])('native paywall routes retired offerings to filtered custom Credits: %s', async retired => {
    const families = retired ? ['lite', 'starter', 'plus', 'ultra'] : ['lite', 'starter', 'plus'];
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, offerings: { all: { generation: { availablePackages: families.map(f => ({ product: { identifier: `ai.veyrnox.generation.${f}.monthly`, price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } })) } } } };
    await act(async () => root.render(<Paywall />));
    if (retired) {
        expect(mockRedirect).toHaveBeenCalledWith({ href: '/credits' });
        expect(mockNativePaywall).not.toHaveBeenCalled();
    } else {
        expect(mockRedirect).not.toHaveBeenCalled();
        expect(mockNativePaywall).toHaveBeenCalled();
    }
});

test.each([
    ['a free calendar-month trial', { price: 9.99, priceString: '£9.99', currencyCode: 'GBP', introPrice: { price: 0, periodUnit: 'MONTH', periodNumberOfUnits: 1 } }],
    ['a paid introductory price', { price: 9.99, priceString: '£9.99', currencyCode: 'GBP', introPrice: { price: 4.99, periodUnit: 'MONTH', periodNumberOfUnits: 1 } }],
    ['a malformed intro', { price: 9.99, priceString: '£9.99', currencyCode: 'GBP', introPrice: 'free' }],
    ['a missing price', {}],
] as const)('a Generation offering with %s never opens the dashboard paywall', async (_name, terms) => {
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, offerings: { all: { generation: { availablePackages: [
        { identifier: 'lite', product: { identifier: 'ai.veyrnox.generation.lite.monthly', price: 4.99, priceString: '£4.99', currencyCode: 'GBP' } },
        { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', ...terms } },
    ] } } } };
    await act(async () => root.render(<Paywall />));
    expect(mockRedirect).toHaveBeenCalledWith({ href: '/credits' });
    expect(mockNativePaywall).not.toHaveBeenCalled();
});

test('an active Generation subscriber sees status and management instead of acquisition', async () => {
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, generationActive: true, generationSource: 'web', generationPeriodEnd: '2026-12-01T00:00:00Z',
        offerings: { all: { generation: { availablePackages: [] } } } };
    await act(async () => root.render(<Paywall />));
    expect(mockNativePaywall).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.props.contentInsetAdjustmentBehavior === 'automatic')).toHaveLength(1);
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'header' && n.children.join('').includes('AI Generation plan is active'))).toHaveLength(1);
    const manage = button('Manage web subscription');
    expect(manage).toHaveLength(1);
    await act(async () => manage[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(mockReplace).toHaveBeenCalledWith('/credits');
});

test('an unresolved access check is retryable and never becomes a permanent spinner', async () => {
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, generationAccessResolved: false,
        offerings: { all: { generation: { availablePackages: [] } } } };
    await act(async () => root.render(<Paywall />));
    expect(root.container.queryAll(n => n.props.testID === 'purchase-state-spinner')).toHaveLength(0);
    expect(root.container.queryAll(n => n.props.testID === 'purchase-state-unavailable')).toHaveLength(1);
    await act(async () => button('Try again')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(mockBilling.refreshAccess).toHaveBeenCalledTimes(1);
});

test('dashboard initiation acquires the shared operation before resuming StoreKit', async () => {
    const packageBeingPurchased = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    const operation = { opId: 41, kind: 'plan', productId: packageBeingPurchased.product.identifier, origin: ORIGIN, live: () => true, ready: Promise.resolve(true), markStore: jest.fn(async () => true), complete: jest.fn(), finish: jest.fn(), abort: jest.fn() };
    mockStartExternal.mockReturnValue(operation);
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true,
        offerings: { all: { generation: { availablePackages: [packageBeingPurchased] } } } };
    await act(async () => root.render(<Paywall />));
    const resume = jest.fn();
    await act(async () => { nativeProps.onPurchasePackageInitiated({ packageBeingPurchased, resume }); await Promise.resolve(); });
    expect(mockStartExternal).toHaveBeenCalledWith({ kind: 'plan', pkg: packageBeingPurchased,
        accepted: expect.objectContaining({ kind: 'generation', productId: packageBeingPurchased.product.identifier, grant: 500 }) }, SHEET);
    expect(operation.markStore).toHaveBeenCalledTimes(1);
    expect(resume).toHaveBeenCalledWith(true);
});

test('a busy shared operation refuses the dashboard purchase exactly once', async () => {
    const packageBeingPurchased = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    mockStartExternal.mockReturnValue('busy');
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true,
        offerings: { all: { generation: { availablePackages: [packageBeingPurchased] } } } };
    await act(async () => root.render(<Paywall />));
    const resume = jest.fn();
    await act(async () => nativeProps.onPurchasePackageInitiated({ packageBeingPurchased, resume }));
    expect(resume).toHaveBeenCalledTimes(1);
    expect(resume).toHaveBeenCalledWith(false);
});

test('dashboard completion applies RevenueCat state and completes the matching shared operation', async () => {
    const packageBeingPurchased = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    const complete = jest.fn(async () => ({ kind: 'subscribed' }));
    const claim = claimFor(42);
    const operation = { opId: 42, kind: 'plan', productId: packageBeingPurchased.product.identifier, origin: ORIGIN, live: () => true, ready: Promise.resolve(true), markStore: jest.fn(async () => true), claim: jest.fn(() => claim), complete, finish: jest.fn(), abort: jest.fn() };
    mockStartExternal.mockReturnValue(operation);
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true,
        offerings: { all: { generation: { availablePackages: [packageBeingPurchased] } } } };
    await act(async () => root.render(<Paywall />));
    await act(async () => { nativeProps.onPurchasePackageInitiated({ packageBeingPurchased, resume: jest.fn() }); await Promise.resolve(); });
    const customerInfo = { entitlements: { active: {} }, activeSubscriptions: [packageBeingPurchased.product.identifier] };
    await act(async () => {
        nativeProps.onPurchaseCompleted({ customerInfo, storeTransaction: { productIdentifier: packageBeingPurchased.product.identifier, transactionIdentifier: 'tx-1' } });
        await Promise.resolve();
    });
    // The store's evidence goes to the shared operation first; only its single-use claim may write.
    expect(operation.claim).toHaveBeenCalledWith({ productId: packageBeingPurchased.product.identifier, transactionId: 'tx-1', info: customerInfo });
    expect(mockBilling.applyCustomerInfo).toHaveBeenCalledWith(customerInfo, claim);
    expect(complete).toHaveBeenCalledWith(claim);
});

test('a callback for this plan without the account\'s proof writes nothing and ends pending', async () => {
    const packageBeingPurchased = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    const complete = jest.fn(async () => ({ kind: 'subscribed' }));
    const finish = jest.fn((outcome: unknown) => outcome);
    const operation = { opId: 48, kind: 'plan', productId: packageBeingPurchased.product.identifier, origin: ORIGIN, live: () => true, ready: Promise.resolve(true), markStore: jest.fn(async () => true), claim: jest.fn(() => 'unproven'), complete, finish, abort: jest.fn() };
    mockStartExternal.mockReturnValue(operation);
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true,
        offerings: { all: { generation: { availablePackages: [packageBeingPurchased] } } } };
    await act(async () => root.render(<Paywall />));
    await act(async () => { nativeProps.onPurchasePackageInitiated({ packageBeingPurchased, resume: jest.fn() }); await Promise.resolve(); });
    const customerInfo = { entitlements: { active: { generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.starter.monthly' } } }, activeSubscriptions: [] };
    await act(async () => { nativeProps.onPurchaseCompleted({ customerInfo, storeTransaction: { productIdentifier: 'ai.veyrnox.generation.starter.monthly', transactionIdentifier: 'tx-1' } }); await Promise.resolve(); });
    expect(mockBilling.applyCustomerInfo).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith({ kind: 'pending' });
    expect(mockBilling.refreshStoreRecord).toHaveBeenCalled();
});

test.each([
    ['a free calendar-month trial', 'generation', { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP', introPrice: { price: 0, periodUnit: 'MONTH', periodNumberOfUnits: 1 } } }],
    ['a malformed intro', 'generation', { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP', introPrice: 'free' } }],
    ['a zero price', 'generation', { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 0, priceString: '£0.00', currencyCode: 'GBP' } }],
    ['a Publish product in the Generation offering', 'generation', { identifier: 'publish', product: { identifier: 'ai.veyrnox.publish.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } }],
    ['a credit pack in the Generation offering', 'generation', { identifier: 'pack', product: { identifier: 'ai.veyrnox.credits.156', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } }],
    ['a Generation plan in the Publish offering', 'publish', { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } }],
    ['a package not in the named offering', 'generation', { identifier: 'ghost', product: { identifier: 'ai.veyrnox.generation.plus.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } }],
] as const)('%s is refused before any shared operation or StoreKit start', async (_name, offering, packageBeingPurchased) => {
    mockOffering = offering;
    const listed = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    // A Generation offering with intro terms now redirects before rendering, so those cases start from a clean listed offering.
    const unlisted = packageBeingPurchased.identifier === 'ghost' || (offering === 'generation' && packageBeingPurchased.product.identifier.startsWith('ai.veyrnox.generation.'));
    // The Generation dashboard is shown only for a verified plan list, so the foreign package sits beside a listed plan.
    const available = unlisted ? [listed] : offering === 'generation' ? [listed, packageBeingPurchased] : [packageBeingPurchased];
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, offerings: { all: { [offering]: { availablePackages: available } } } };
    await act(async () => root.render(<Paywall />));
    const resume = jest.fn();
    await act(async () => { nativeProps.onPurchasePackageInitiated({ packageBeingPurchased, resume }); await Promise.resolve(); });
    expect(mockStartExternal).not.toHaveBeenCalled();
    expect(resume).toHaveBeenCalledTimes(1);
    expect(resume).toHaveBeenCalledWith(false);
});

const INFINITE = 1;
describe('Packs and Publish freeze the displayed offer and compare it with the package at handoff (CWE-367)', () => {
    // A valid store option for the shown price; a change keeps the package on paid-only terms, so only the frozen
    // offer comparison can refuse it.
    const option = (amountMicros: number, id = 'base') => ({ id, isBasePlan: true, pricingPhases: [{ recurrenceMode: INFINITE,
        price: { amountMicros, currencyCode: 'GBP' }, billingPeriod: { iso8601: 'P1M' } }] });
    const shown = {
        credits: { identifier: 'pack-156', product: { identifier: 'ai.veyrnox.credits.156', price: 4.99, priceString: '£4.99', currencyCode: 'GBP' } },
        publish: { identifier: 'publish-monthly', product: { identifier: 'ai.veyrnox.publish.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP', defaultOption: option(9_990_000) } },
    };
    type Product = Record<string, unknown>;
    const repriced = (product: Product, price: number, priceString: string): Product => ({ ...product, price, priceString,
        ...(product.defaultOption ? { defaultOption: option(Math.round(price * 1_000_000)) } : {}) });
    const changes = [
        ['a different positive price', (product: Product) => repriced(product, 12.99, '£12.99')],
        ['a different price with the same price text', (product: Product) => ({ ...repriced(product, 1.99, '£1.99'), priceString: product.priceString })],
        ['a different store option', (product: Product) => ({ ...product, defaultOption: option(Math.round((product.price as number) * 1_000_000), 'base-b') })],
    ] as const;
    const cases = (['credits', 'publish'] as const).flatMap(offering => changes.map(([name, change]) => [offering, name, change] as const));
    test.each(cases)('%s: %s under identical ids resumes false before any operation', async (offering, _name, change) => {
        mockOffering = offering;
        const listed = shown[offering];
        mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, offerings: { all: { [offering]: { availablePackages: [listed] } } } };
        await act(async () => root.render(<Paywall />));
        const packageBeingPurchased = { identifier: listed.identifier, product: change(listed.product) };
        const resume = jest.fn();
        await act(async () => { nativeProps.onPurchasePackageInitiated({ packageBeingPurchased, resume }); await Promise.resolve(); });
        expect(mockStartExternal).not.toHaveBeenCalled();
        expect(resume).toHaveBeenCalledTimes(1);
        expect(resume).toHaveBeenCalledWith(false);
    });
    test.each(['credits', 'publish'] as const)('%s: the unchanged package starts with the offer as displayed', async offering => {
        mockOffering = offering;
        const listed = shown[offering];
        const operation = { opId: 60, kind: offering === 'credits' ? 'pack' : 'plan', productId: listed.product.identifier, origin: ORIGIN, live: () => true,
            ready: Promise.resolve(true), markStore: jest.fn(async () => true), claim: jest.fn(), complete: jest.fn(), finish: jest.fn(), abort: jest.fn() };
        mockStartExternal.mockReturnValue(operation);
        mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, offerings: { all: { [offering]: { availablePackages: [listed] } } } };
        await act(async () => root.render(<Paywall />));
        const packageBeingPurchased = { identifier: listed.identifier, product: { ...listed.product } };
        const resume = jest.fn();
        await act(async () => { nativeProps.onPurchasePackageInitiated({ packageBeingPurchased, resume }); await Promise.resolve(); });
        expect(mockStartExternal).toHaveBeenCalledWith(expect.objectContaining({ pkg: packageBeingPurchased,
            accepted: expect.objectContaining({ kind: offering === 'credits' ? 'pack' : 'publish', productId: listed.product.identifier }) }), SHEET);
    });
});

test('an unapplied CustomerInfo ends the live purchase as pending instead of keeping the app locked', async () => {
    const packageBeingPurchased = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    const finish = jest.fn((outcome: unknown) => outcome), complete = jest.fn();
    const operation = { opId: 45, kind: 'plan', productId: packageBeingPurchased.product.identifier, origin: ORIGIN, live: () => true, ready: Promise.resolve(true), markStore: jest.fn(async () => true), claim: jest.fn(() => claimFor(45)), complete, finish, abort: jest.fn() };
    mockStartExternal.mockReturnValue(operation);
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, applyCustomerInfo: jest.fn(() => false),
        offerings: { all: { generation: { availablePackages: [packageBeingPurchased] } } } };
    await act(async () => root.render(<Paywall />));
    await act(async () => { nativeProps.onPurchasePackageInitiated({ packageBeingPurchased, resume: jest.fn() }); await Promise.resolve(); });
    await act(async () => nativeProps.onPurchaseCompleted({ customerInfo: {}, storeTransaction: { productIdentifier: packageBeingPurchased.product.identifier, transactionIdentifier: 'tx-1' } }));
    expect(finish).toHaveBeenCalledWith({ kind: 'pending' });
    expect(complete).not.toHaveBeenCalled();
});

test('an unapplied CustomerInfo leaves a credit pack pending and refreshes instead of crediting', async () => {
    const packageBeingPurchased = { identifier: 'pack', product: { identifier: 'ai.veyrnox.credits.156', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    const complete = jest.fn(async () => ({ kind: 'pending' }));
    const operation = { opId: 46, kind: 'pack', productId: packageBeingPurchased.product.identifier, origin: ORIGIN, live: () => true, ready: Promise.resolve(true), markStore: jest.fn(async () => true), claim: jest.fn(() => claimFor(46)), complete, finish: jest.fn(), abort: jest.fn() };
    mockStartExternal.mockReturnValue(operation);
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, applyCustomerInfo: jest.fn(() => false),
        offerings: { all: { credits: { availablePackages: [packageBeingPurchased] } } } };
    mockOffering = 'credits';
    await act(async () => root.render(<Paywall />));
    await act(async () => { nativeProps.onPurchasePackageInitiated({ packageBeingPurchased, resume: jest.fn() }); await Promise.resolve(); });
    await act(async () => { nativeProps.onPurchaseCompleted({ customerInfo: {}, storeTransaction: { productIdentifier: packageBeingPurchased.product.identifier, transactionIdentifier: 'tx-1' } }); await Promise.resolve(); });
    expect(complete).not.toHaveBeenCalled();
    expect(operation.finish).toHaveBeenCalledWith({ kind: 'pending' });
    expect(mockBilling.refreshStoreRecord).toHaveBeenCalled();
    expect(mockBilling.refreshAccess).toHaveBeenCalled();
});

test('a failed external preparation shows failure feedback and never resumes StoreKit', async () => {
    const packageBeingPurchased = { identifier: 'pack', product: { identifier: 'ai.veyrnox.credits.156', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    const operation = { opId: 47, kind: 'pack', productId: packageBeingPurchased.product.identifier, origin: ORIGIN, live: () => true, ready: Promise.resolve(false), markStore: jest.fn(), complete: jest.fn(), finish: jest.fn(), abort: jest.fn() };
    mockStartExternal.mockReturnValue(operation);
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true,
        offerings: { all: { credits: { availablePackages: [packageBeingPurchased] } } } };
    mockOffering = 'credits';
    await act(async () => root.render(<Paywall />));
    const resume = jest.fn();
    await act(async () => { nativeProps.onPurchasePackageInitiated({ packageBeingPurchased, resume }); await Promise.resolve(); });
    expect(resume).toHaveBeenCalledWith(false);
    expect(operation.markStore).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.props.children === "That didn't go through. Try again in a moment.")).toHaveLength(1);
});

test.each([['20', 'pending', false, false], ['1', 'cancelled', true, false], ['2', 'error', false, true]] as const)('dashboard error code %s records %s (charged nothing: %s, reported by the App Store as failed: %s)', async (code, kind, definitive, reported) => {
    const packageBeingPurchased = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    const finish = jest.fn((outcome: unknown) => outcome);
    const operation = { opId: 43, kind: 'plan', productId: packageBeingPurchased.product.identifier, origin: ORIGIN, live: () => true, ready: Promise.resolve(true), markStore: jest.fn(async () => true), complete: jest.fn(), finish, abort: jest.fn() };
    mockStartExternal.mockReturnValue(operation);
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true,
        offerings: { all: { generation: { availablePackages: [packageBeingPurchased] } } } };
    await act(async () => root.render(<Paywall />));
    await act(async () => { nativeProps.onPurchasePackageInitiated({ packageBeingPurchased, resume: jest.fn() }); await Promise.resolve(); });
    await act(async () => nativeProps.onPurchaseError({ error: { code } }));
    expect(finish).toHaveBeenCalledWith({ kind }, definitive, reported);
});

test.each([true, false])('dashboard restore reports restored=%s through the shared operation', async restored => {
    const packageBeingPurchased = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    const complete = jest.fn(async (_claim: unknown, verdict: string) => ({ kind: verdict === 'restored' ? 'restored' : 'nothingToRestore' }));
    const claim = claimFor(44);
    const operation = { opId: 44, kind: 'restore', productId: null, origin: ORIGIN, live: () => true, ready: Promise.resolve(true), markStore: jest.fn(async () => true), claim: jest.fn(() => claim), complete, finish: jest.fn(), abort: jest.fn() };
    mockStartExternal.mockReturnValue(operation);
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, canRestore: true,
        offerings: { all: { generation: { availablePackages: [packageBeingPurchased] } } } };
    await act(async () => root.render(<Paywall />));
    await act(async () => { nativeProps.onRestoreStarted(); await Promise.resolve(); });
    const customerInfo = { entitlements: { active: restored ? { generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.starter.monthly' } } : {} }, activeSubscriptions: [] };
    await act(async () => { nativeProps.onRestoreCompleted({ customerInfo }); await Promise.resolve(); });
    expect(mockStartExternal).toHaveBeenCalledWith({ kind: 'restore' }, SHEET);
    expect(operation.claim).toHaveBeenCalledWith({ info: customerInfo });
    expect(mockBilling.applyCustomerInfo).toHaveBeenCalledWith(customerInfo, claim);
    expect(complete).toHaveBeenCalledWith(claim, restored ? 'restored' : 'none');
});

test('a RevenueCat restore that could not acquire the app lock writes nothing and refreshes the bound account', async () => {
    const packageBeingPurchased = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    mockStartExternal.mockReturnValue('busy');
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, canRestore: true,
        offerings: { all: { generation: { availablePackages: [packageBeingPurchased] } } } };
    await act(async () => root.render(<Paywall />));
    await act(async () => nativeProps.onRestoreStarted());
    const customerInfo = { entitlements: { active: { generation: {} } }, activeSubscriptions: [] };
    await act(async () => nativeProps.onRestoreCompleted({ customerInfo }));
    expect(mockBilling.applyCustomerInfo).not.toHaveBeenCalled();
    // Untracked: zero writes; the bound account is refreshed on its own and success is never claimed.
    expect(root.container.queryAll(n => n.props.children === t('credits.restored'))).toHaveLength(0);
    expect(root.container.queryAll(n => n.props.children === t('credits.nothingToRestore'))).toHaveLength(0);
    expect(mockBilling.refreshAccess).toHaveBeenCalled();
});

test('an untracked RevenueCat restore with no entitlements never says nothing was found', async () => {
    mockStartExternal.mockReturnValue('busy');
    const listed = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, canRestore: true, offerings: { all: { generation: { availablePackages: [listed] } } } };
    await act(async () => root.render(<Paywall />));
    await act(async () => nativeProps.onRestoreStarted());
    await act(async () => nativeProps.onRestoreCompleted({ customerInfo: { entitlements: { active: {} }, activeSubscriptions: [] } }));
    expect(root.container.queryAll(n => n.props.children === t('credits.nothingToRestore'))).toHaveLength(0);
});

test('a tracked restore whose CustomerInfo belongs to no bound account stays unverified', async () => {
    const complete = jest.fn(async () => ({ kind: 'pending' }));
    const claim = claimFor(49);
    const operation = { opId: 49, kind: 'restore', productId: null, origin: ORIGIN, live: () => true, ready: Promise.resolve(true), markStore: jest.fn(async () => true), claim: jest.fn(() => claim), complete, finish: jest.fn(), abort: jest.fn() };
    mockStartExternal.mockReturnValue(operation);
    const listed = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, canRestore: true, applyCustomerInfo: jest.fn(() => false),
        offerings: { all: { generation: { availablePackages: [listed] } } } };
    await act(async () => root.render(<Paywall />));
    await act(async () => { nativeProps.onRestoreStarted(); await Promise.resolve(); });
    await act(async () => { nativeProps.onRestoreCompleted({ customerInfo: { entitlements: { active: { generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.starter.monthly' } } }, activeSubscriptions: [] } }); await Promise.resolve(); });
    expect(complete).toHaveBeenCalledWith(claim, 'unverified');
});

test('a purchase callback with no tracked operation, or for another product, writes nothing, leaves the live operation alone and refreshes', async () => {
    const packageBeingPurchased = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    const finish = jest.fn((outcome: unknown) => outcome), complete = jest.fn();
    mockStartExternal.mockReturnValue({ opId: 50, kind: 'plan', productId: packageBeingPurchased.product.identifier, origin: ORIGIN, live: () => true,
        ready: Promise.resolve(true), markStore: jest.fn(async () => true), claim: jest.fn(() => 'ignored'), complete, finish, abort: jest.fn() });
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, offerings: { all: { generation: { availablePackages: [packageBeingPurchased] } } } };
    await act(async () => root.render(<Paywall />));
    const info = { entitlements: { active: { generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.plus.monthly' } } }, activeSubscriptions: [] };
    // Untracked: no initiation went through this screen.
    await act(async () => { nativeProps.onPurchaseCompleted({ customerInfo: info, storeTransaction: { productIdentifier: 'ai.veyrnox.generation.plus.monthly', transactionIdentifier: 'tx-0' } }); await Promise.resolve(); });
    // Unmatched: the store reports a different product from the one this operation started.
    await act(async () => { nativeProps.onPurchasePackageInitiated({ packageBeingPurchased, resume: jest.fn() }); await Promise.resolve(); });
    await act(async () => { nativeProps.onPurchaseCompleted({ customerInfo: info, storeTransaction: { productIdentifier: 'ai.veyrnox.generation.plus.monthly', transactionIdentifier: 'tx-2' } }); await Promise.resolve(); });
    expect(mockBilling.applyCustomerInfo).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect(finish).not.toHaveBeenCalled();
    expect(mockBilling.refreshStoreRecord).toHaveBeenCalledTimes(2);
    expect(mockBilling.refreshAccess).toHaveBeenCalledTimes(2);
});

test('a stale operation (owner or session changed) writes nothing', async () => {
    const packageBeingPurchased = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    const complete = jest.fn();
    mockStartExternal.mockReturnValue({ opId: 51, kind: 'plan', productId: packageBeingPurchased.product.identifier, origin: ORIGIN, live: () => false,
        ready: Promise.resolve(true), markStore: jest.fn(async () => true), claim: jest.fn(() => 'ignored'), complete, finish: jest.fn(), abort: jest.fn() });
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, offerings: { all: { generation: { availablePackages: [packageBeingPurchased] } } } };
    await act(async () => root.render(<Paywall />));
    await act(async () => { nativeProps.onPurchasePackageInitiated({ packageBeingPurchased, resume: jest.fn() }); await Promise.resolve(); });
    await act(async () => { nativeProps.onPurchaseCompleted({ customerInfo: { entitlements: { active: {} } }, storeTransaction: { productIdentifier: packageBeingPurchased.product.identifier, transactionIdentifier: 'tx-3' } }); await Promise.resolve(); });
    expect(mockBilling.applyCustomerInfo).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
});

test('the dashboard sheet is withheld while another store purchase holds the lock, and opens once it is released', async () => {
    const listed = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, offerings: { all: { generation: { availablePackages: [listed] } } } };
    const other = store.reserveNative('purchase')!;
    await act(async () => root.render(<Paywall />));
    expect(mockNativePaywall).not.toHaveBeenCalled();
    expect(root.container.queryAll(n => n.props.children === t('paywallOffer.busy')).length).toBeGreaterThan(0);
    await act(async () => store.releaseNative(other));
    expect(mockNativePaywall).toHaveBeenCalled();
    // While the sheet is open it holds the lock, so a direct purchase elsewhere cannot start.
    expect(store.reserveNative('purchase')).toBeNull();
    await act(async () => root.unmount());
    root = createRoot();
    expect(store.nativeHeld()).toBe(false);
});

describe('O-1: the dashboard Generation paywall needs the server to say trial_days is exactly 0', () => {
    const listed = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', price: 9.99, priceString: '£9.99', currencyCode: 'GBP' } };
    beforeEach(() => {
        mockBilling = { ...mockBilling, status: 'ready', canPurchase: true, offerings: { all: { generation: { availablePackages: [listed] } } } };
    });

    test.each([
        ['a positive trial', 7],
        ['a missing trial value', null],
    ])('%s sends the shopper to the Credits screen and never shows the dashboard', async (_name, trialDays) => {
        mockPlanCatalog = { ...mockPlanCatalog, catalog: PLAN_ROWS.map(row => ({ ...row, trialDays })) };
        await act(async () => root.render(<Paywall />));
        expect(mockRedirect).toHaveBeenCalledWith(expect.objectContaining({ href: '/credits' }));
        expect(mockNativePaywall).not.toHaveBeenCalled();
    });

    test('a listed plan the server does not grant sends the shopper to the Credits screen', async () => {
        mockPlanCatalog = { ...mockPlanCatalog, catalog: PLAN_ROWS.filter(row => !row.id.startsWith('starter')) };
        await act(async () => root.render(<Paywall />));
        expect(mockRedirect).toHaveBeenCalledWith(expect.objectContaining({ href: '/credits' }));
        expect(mockNativePaywall).not.toHaveBeenCalled();
    });

    test('while the plan list loads, a loading state shows and no dashboard opens', async () => {
        mockPlanCatalog = { ...mockPlanCatalog, catalog: [], status: 'loading' };
        await act(async () => root.render(<Paywall />));
        expect(mockNativePaywall).not.toHaveBeenCalled();
        expect(mockRedirect).not.toHaveBeenCalled();
        expect(button('Try again')).toHaveLength(0);
    });

    test('a failed plan list shows Try again, which asks for the plan list again', async () => {
        mockPlanCatalog = { ...mockPlanCatalog, catalog: [], status: 'error' };
        await act(async () => root.render(<Paywall />));
        expect(mockNativePaywall).not.toHaveBeenCalled();
        expect(root.container.queryAll(n => n.props.testID === 'purchase-state-unavailable')).toHaveLength(1);
        await act(async () => button('Try again')[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
        expect(mockRetryPlanCatalog).toHaveBeenCalledTimes(1);
    });

    test('a verified no-trial plan list shows the dashboard', async () => {
        await act(async () => root.render(<Paywall />));
        expect(mockRedirect).not.toHaveBeenCalled();
        expect(mockNativePaywall).toHaveBeenCalled();
    });
});
