import { requestOffer } from '../src/lib/paywallPrompt';
jest.mock('../src/components/GoalPreviewStage', () => ({ GoalPreviewStage: () => null }));
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { HardPaywallGate } from '../src/components/HardPaywallGate';
import { setLocaleFromDevice, t } from '../src/lib/i18n';

const pkg = (id: string, product: string, price: number) => ({ identifier: id, product: { identifier: product, title: id, price, priceString: `£${price}.00`, currencyCode: 'GBP' } });
const mockRequest = jest.fn(async (_path: string): Promise<unknown> => ({ trial_days: 0, plans: [{ id: 'starter-monthly', credits: 200, billing_interval: 'month' }] }));
const mockBilling = {
    status: 'ready', paidAccess: false, accessResolved: true, canPurchase: true, canRestore: true, generationPurchaseReady: true,
    refreshSales: jest.fn(), refreshGenerationAccess: jest.fn(),
    offerings: { all: { generation: { availablePackages: [pkg('monthly', 'ai.veyrnox.generation.starter.monthly', 10)] } } },
};
jest.mock('../src/lib/hardPaywall', () => ({ ...jest.requireActual('../src/lib/hardPaywall'), hardPaywallEnabled: () => true }));
const mockApi = { request: (path: string) => mockRequest(path), getBalance: async () => ({ balance: 0, free_credits: 0, free_expires_at: null }) };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, status: 'signedIn', signOut: jest.fn() }) }));
jest.mock('../src/billing/BillingProvider', () => ({ useBilling: () => mockBilling }));
jest.mock('../src/billing/useStorePurchase', () => ({ useStorePurchase: () => ({ busy: false, start: jest.fn(), operation: { outcome: null },
    actions: { buy: true, restore: true, manage: true, retry: false, close: true } }) }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
jest.mock('react-native-purchases', () => ({ __esModule: true, default: {} }));
jest.mock('expo-router', () => ({ usePathname: () => '/', useRouter: () => ({ push: jest.fn() }) }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.ActivityIndicator, RN.Modal];

let root: Root;
const textOf = (node: TestInstance): string => node.children.map(c => typeof c === 'string' ? c : textOf(c)).join('');
const notNow = () => t('credits.paywall.later');
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; setLocaleFromDevice(['en']); mockRequest.mockClear(); root = createRoot(); });
afterEach(async () => act(async () => root.unmount()));

test('"Not now" sits in a fixed band above the scroll area, not inside it', async () => {
    await act(async () => root.render(<HardPaywallGate><RN.Text>Inside</RN.Text></HardPaywallGate>));
    await act(async () => requestOffer('image', { hard: true, balance: 0, price: 1 }));
    const bands = root.container.queryAll(n => n.props.testID === 'hard-paywall-top');
    expect(bands).toHaveLength(1);
    expect(textOf(bands[0])).toContain(notNow());
    const scrollers = root.container.queryAll(n => n.props.contentContainerStyle !== undefined && n.props.testID !== 'hard-paywall-top');
    expect(scrollers.length).toBeGreaterThan(0);
    for (const scroller of scrollers) expect(textOf(scroller)).not.toContain(notNow());
});

test('the top band is opaque so scrolled text cannot show behind the clock', async () => {
    await act(async () => root.render(<HardPaywallGate><RN.Text>Inside</RN.Text></HardPaywallGate>));
    await act(async () => requestOffer('image', { hard: true, balance: 0, price: 1 }));
    const band = root.container.queryAll(n => n.props.testID === 'hard-paywall-top')[0];
    const style = RN.StyleSheet.flatten(band.props.style);
    expect(style.backgroundColor).toBeDefined();
    expect(style.paddingTop).toBeGreaterThanOrEqual(20);
});

test('"Not now" closes the gate', async () => {
    await act(async () => root.render(<HardPaywallGate><RN.Text>Inside</RN.Text></HardPaywallGate>));
    await act(async () => requestOffer('image', { hard: true, balance: 0, price: 1 }));
    expect(root.container.queryAll(n => n.props.testID === 'hard-paywall')).not.toHaveLength(0);
    const later = root.container.queryAll(n => n.props.accessibilityRole === 'button' && textOf(n) === notNow() && typeof n.props.onClick === 'function');
    expect(later.length).toBeGreaterThan(0);
    await act(async () => later[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    expect(root.container.queryAll(n => n.props.testID === 'hard-paywall')).toHaveLength(0);
});
