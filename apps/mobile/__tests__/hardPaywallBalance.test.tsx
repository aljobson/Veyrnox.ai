import { requestOffer } from '../src/lib/paywallPrompt';
jest.mock('../src/components/GoalPreviewStage', () => ({ GoalPreviewStage: () => null }));
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { HardPaywallGate } from '../src/components/HardPaywallGate';
import { setLocaleFromDevice, t } from '../src/lib/i18n';
import { markSpend, publishBalance } from '../src/lib/balanceEvents';

const pkg = (id: string, product: string, price: number) => ({ identifier: id, product: { identifier: product, title: id, price, priceString: `£${price}.00`, currencyCode: 'GBP' } });
const mockRequest = jest.fn(async (_path: string): Promise<unknown> => ({ plans: [] }));
const mockBilling = {
    status: 'ready', paidAccess: false, accessResolved: true, canPurchase: true, canRestore: true, generationPurchaseReady: true,
    refreshSales: jest.fn(), refreshGenerationAccess: jest.fn(),
    offerings: { all: { generation: { availablePackages: [pkg('monthly', 'ai.veyrnox.generation.starter.monthly', 10)] } } },
};
jest.mock('../src/lib/hardPaywall', () => ({ ...jest.requireActual('../src/lib/hardPaywall'), hardPaywallEnabled: () => true }));
const mockGetBalance = jest.fn(async (): Promise<unknown> => ({ balance: 0, free_credits: 0, free_expires_at: null }));
const mockApi = { request: (path: string) => mockRequest(path), getBalance: () => mockGetBalance() };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, status: 'signedIn', signOut: jest.fn() }) }));
jest.mock('../src/billing/BillingProvider', () => ({ useBilling: () => mockBilling }));
jest.mock('../src/billing/useStorePurchase', () => ({ useStorePurchase: () => ({ busy: false, start: jest.fn(), operation: { outcome: null },
    actions: { buy: true, restore: true, manage: true, retry: false, close: true } }) }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
jest.mock('react-native-purchases', () => ({ __esModule: true, default: {} }));
let mockPath = '/';
jest.mock('expo-router', () => ({ usePathname: () => mockPath, useRouter: () => ({ push: jest.fn() }) }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.ActivityIndicator, RN.Modal];
let root: Root;
const textOf = (node: TestInstance): string => node.children.map(c => typeof c === 'string' ? c : textOf(c)).join('');
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; setLocaleFromDevice(['en']); mockRequest.mockReset().mockImplementation(async () => ({ plans: [] })); mockPath = '/'; root = createRoot(); mockGetBalance.mockReset().mockImplementation(async () => ({ balance: 0, free_credits: 0, free_expires_at: null })); });
afterEach(async () => act(async () => root.unmount()));

const paywall = () => root.container.queryAll(n => n.props.testID === 'hard-paywall').length;
const render = () => act(async () => root.render(<HardPaywallGate><RN.Text>Inside</RN.Text></HardPaywallGate>));

test('an account holding credits and no plan is not locked', async () => {
    mockGetBalance.mockResolvedValue({ balance: 12, free_credits: 0, free_expires_at: null });
    await render();
    expect(paywall()).toBe(0);
    expect(textOf(root.container)).toContain('Inside');
});
test('zero credits and no plan opens only on Create', async () => {
    await render();
    expect(paywall()).toBe(0);
    await act(async () => requestOffer('image', { hard: true, balance: 0, price: 1 }));
    expect(paywall()).toBeGreaterThan(0);
});
test('a failed balance read shows the retry state, never the plans, and retry recovers', async () => {
    mockGetBalance.mockRejectedValueOnce(new Error('offline'));
    await render();
    expect(paywall()).toBe(0);
    await act(async () => requestOffer('image', { hard: true, balance: 0, price: 1 }));
    expect(paywall()).toBeGreaterThan(0);
    expect(textOf(root.container)).toContain(t('credits.hardPaywall.unavailable'));
    mockGetBalance.mockResolvedValue({ balance: 4, free_credits: 0, free_expires_at: null });
    const retry = root.container.queryAll(n => n.props.accessibilityLabel === t('credits.hardPaywall.retry') && n.props.onClick);
    await act(async () => retry[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(paywall()).toBe(0);
});
test('spending to zero does not open the paywall over a result', async () => {
    mockGetBalance.mockResolvedValue({ balance: 5, free_credits: 0, free_expires_at: null });
    await render();
    expect(paywall()).toBe(0);
    mockGetBalance.mockResolvedValue({ balance: 0, free_credits: 0, free_expires_at: null });
    await act(async () => { publishBalance('u1', 0); });
    expect(paywall()).toBe(0);
});

test('the screen change right after a spend is not judged; the next one is', async () => {
    mockGetBalance.mockResolvedValue({ balance: 5, free_credits: 0, free_expires_at: null });
    await render();
    mockGetBalance.mockResolvedValue({ balance: 0, free_credits: 0, free_expires_at: null });
    await act(async () => { publishBalance('u1', 0); });
    mockPath = '/result';
    await render();
    expect(paywall()).toBe(0);
    mockPath = '/library';
    await render();
    expect(paywall()).toBe(0);
    await act(async () => requestOffer('image', { hard: true, balance: 0, price: 1 }));
    expect(paywall()).toBeGreaterThan(0);
});
test('a screen change with no spend re-reads the balance', async () => {
    mockGetBalance.mockResolvedValue({ balance: 5, free_credits: 0, free_expires_at: null });
    await render();
    mockGetBalance.mockResolvedValue({ balance: 0, free_credits: 0, free_expires_at: null });
    mockPath = '/other';
    await render();
    expect(paywall()).toBe(0);
    await act(async () => requestOffer('image', { hard: true, balance: 0, price: 1 }));
    expect(paywall()).toBeGreaterThan(0);
});

test('credit that arrives while locked is not a spend: the balance is read again and the paywall clears', async () => {
    await render();
    expect(paywall()).toBe(0);
    await act(async () => requestOffer('image', { hard: true, balance: 0, price: 1 }));
    expect(paywall()).toBeGreaterThan(0);
    mockGetBalance.mockResolvedValue({ balance: 30, free_credits: 0, free_expires_at: null });
    await act(async () => { publishBalance('u1', 30); });
    expect(paywall()).toBe(0);
});
test('a read that began before a spend cannot open the paywall over the result', async () => {
    mockGetBalance.mockResolvedValue({ balance: 5, free_credits: 0, free_expires_at: null });
    await render();
    let finish: (value: unknown) => void = () => undefined;
    mockGetBalance.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    mockPath = '/slow';
    await render();
    await act(async () => { markSpend(); });
    await act(async () => { finish({ balance: 0, free_credits: 0, free_expires_at: null }); });
    expect(paywall()).toBe(0);
});
test('an accepted spend with no balance event still defers the next screen change', async () => {
    mockGetBalance.mockResolvedValue({ balance: 5, free_credits: 0, free_expires_at: null });
    await render();
    mockGetBalance.mockResolvedValue({ balance: 0, free_credits: 0, free_expires_at: null });
    await act(async () => { markSpend(); });
    mockPath = '/job/1';
    await render();
    expect(paywall()).toBe(0);
});
