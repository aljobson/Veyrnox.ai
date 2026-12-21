import { useWelcomeFlow } from '../src/lib/WelcomeFlow';
import { useEffect } from 'react';
import { createApiClient } from '../src/lib/api';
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
jest.mock('../src/lib/hardPaywall', () => ({ ...jest.requireActual('../src/lib/hardPaywall'), hardPaywallEnabled: () => mockEnabled }));
const mockGetBalance = jest.fn(async (): Promise<unknown> => ({ balance: 0, free_credits: 0, free_expires_at: null }));
const mockApi = { request: (path: string) => mockRequest(path), getBalance: () => mockGetBalance() };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, status: 'signedIn', signOut: jest.fn() }) }));
jest.mock('../src/billing/BillingProvider', () => ({ useBilling: () => mockBilling }));
jest.mock('../src/billing/useStorePurchase', () => ({ useStorePurchase: () => ({ busy: false, start: jest.fn(), operation: { outcome: null },
    actions: { buy: true, restore: true, manage: true, retry: false, close: true } }) }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
jest.mock('react-native-purchases', () => ({ __esModule: true, default: {} }));
let mockEnabled = false;
let flow: ReturnType<typeof useWelcomeFlow>;
function FlowProbe() {
    const current = useWelcomeFlow();
    useEffect(() => { flow = current; }, [current]);
    return null;
}
jest.mock('../src/lib/firstRunPending', () => ({ useFirstRunPending: () => false }));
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
    await act(async () => requestOffer('image', { balance: 0, price: 1 }));
    expect(paywall()).toBeGreaterThan(0);
});
test('a failed balance read shows the retry state, never the plans, and retry recovers', async () => {
    mockGetBalance.mockRejectedValueOnce(new Error('offline'));
    await render();
    expect(paywall()).toBe(0);
    await act(async () => requestOffer('image', { balance: 0, price: 1 }));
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
    await act(async () => requestOffer('image', { balance: 0, price: 1 }));
    expect(paywall()).toBeGreaterThan(0);
});
test('a screen change with no spend re-reads the balance', async () => {
    mockGetBalance.mockResolvedValue({ balance: 5, free_credits: 0, free_expires_at: null });
    await render();
    mockGetBalance.mockResolvedValue({ balance: 0, free_credits: 0, free_expires_at: null });
    mockPath = '/other';
    await render();
    expect(paywall()).toBe(0);
    await act(async () => requestOffer('image', { balance: 0, price: 1 }));
    expect(paywall()).toBeGreaterThan(0);
});

test('credit that arrives while locked is not a spend: the balance is read again and the paywall clears', async () => {
    await render();
    expect(paywall()).toBe(0);
    await act(async () => requestOffer('image', { balance: 0, price: 1 }));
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

import { guardedBeforeSend, onPaymentRequired } from '../src/lib/guardedBeforeSend';
import { aiConsent } from '../src/lib/aiConsentStore';

test('initial read and retry block chat dispatch until affirmative access, including delayed consent', async () => {
    const send = jest.fn(async () => ({ status: 200, ok: true } as Response));
    const client = createApiClient({
        baseUrl: 'https://example.invalid', getAccessToken: async () => 'fixture',
        onSessionLost: jest.fn(), beforeSend: guardedBeforeSend, streamFetch: send,
    });
    const press = (path = 'chat/threads/x/messages') => client.stream('/api/v1/' + path, { method: 'POST' });
    const consent = jest.spyOn(aiConsent, 'ensure').mockResolvedValue(undefined);
    let reject!: (reason: Error) => void;
    const pending = () => new Promise<never>((_, fail) => { reject = fail; });
    mockGetBalance.mockImplementationOnce(pending).mockImplementationOnce(pending);
    await render();
    const blocked = async () => act(async () => {
        for (const path of ['generations', 'music/generations', 'music/videos/submit', 'chat/threads/x/messages', 'editor/server-render', 'montage']) {
            await expect(press(path)).rejects.toMatchObject({ status: 402 });
        }
    });
    await blocked();
    const fail = () => act(async () => reject(new Error('offline')));
    await fail();
    const retry = () => act(async () => {
        root.container.queryAll(n => n.props.accessibilityLabel === t('credits.hardPaywall.retry') && n.props.onClick)[0].props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 });
    });
    await retry();
    await blocked();
    await fail();
    await blocked();
    expect(send).not.toHaveBeenCalled();
    mockGetBalance.mockResolvedValue({ balance: 2 });
    await retry();
    await press();
    expect(send).toHaveBeenCalledTimes(1);
    let allow!: () => void;
    consent.mockImplementationOnce(() => new Promise<void>(resolve => { allow = resolve; }));
    const delayed = press();
    mockGetBalance.mockResolvedValue({ balance: 0 });
    mockPath = '/chat';
    await render();
    await act(async () => { allow(); await expect(delayed).rejects.toMatchObject({ status: 402 }); });
    expect(send).toHaveBeenCalledTimes(1);
    consent.mockRestore();
});

test('dismissal permits browsing but cannot grant a paid send or a zero-price submission', async () => {
    const send = jest.fn();
    const client = createApiClient({
        baseUrl: 'https://example.invalid', getAccessToken: async () => 'fixture',
        onSessionLost: jest.fn(), beforeSend: guardedBeforeSend, streamFetch: send,
    });
    await render();
    await act(async () => requestOffer('image', { balance: 0, price: 0 }));
    expect(paywall()).toBeGreaterThan(0);
    await act(async () => root.container.queryAll(n => n.props.onClick && n.props.accessibilityLabel === t('credits.paywall.later'))[0]
        .props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
    mockPath = '/library';
    await render();
    expect(paywall()).toBe(0);
    await act(async () => {
        await expect(client.stream('/api/v1/generations', { method: 'POST' })).rejects.toMatchObject({ status: 402 });
    });
    expect(paywall()).toBeGreaterThan(0);
    expect(send).not.toHaveBeenCalled();
});

test('a server 402 overrides stale access without repeating the chat request', async () => {
    mockGetBalance.mockResolvedValue({ balance: 5 });
    await render();
    const send = jest.fn(async () => ({ status: 402, ok: false } as Response));
    const client = createApiClient({
        baseUrl: 'https://example.invalid', getAccessToken: async () => 'fixture',
        onSessionLost: jest.fn(), onPaymentRequired, streamFetch: send,
    });
    await act(async () => {
        await expect(client.stream('/api/v1/chat/threads/x/messages', { method: 'POST' })).resolves.toMatchObject({ status: 402 });
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(paywall()).toBeGreaterThan(0);
});


describe('automatic signed-in offer', () => {
    beforeEach(() => { mockEnabled = true; });
    afterEach(() => { mockEnabled = false; mockBilling.paidAccess = false; mockBilling.accessResolved = true; });
    const screen = () => act(async () => root.render(<HardPaywallGate><FlowProbe /></HardPaywallGate>));

    test('opens by default at zero, and stays closed after dismissal', async () => {
        await screen();
        const modal = root.container.queryAll(n => n.props.testID === 'hard-paywall')[0];
        expect(modal).toBeDefined();
        await act(async () => modal.props.onAccessibilityEscape());
        mockPath = '/library';
        await screen();
        expect(paywall()).toBe(0);
    });

    test.each([0, 10])('shows only after Welcome Vibe with %i credits and resumes the chosen tool', async balance => {
        mockGetBalance.mockResolvedValue({ balance });
        mockPath = '/first-run';
        await screen();
        expect(paywall()).toBe(0);
        flow!.deferTool('/editor');
        mockPath = '/vibe';
        await screen();
        await act(async () => { expect(flow!.finishVibe()).toBe('/editor'); });
        expect(paywall()).toBe(0);
        mockPath = '/editor';
        await screen();
        expect(paywall()).toBeGreaterThan(0);
        const modal = root.container.queryAll(n => n.props.testID === 'hard-paywall')[0];
        await act(async () => modal.props.onAccessibilityEscape());
        await screen();
        expect(paywall()).toBe(0);
    });

    test.each([0, 10])('waits for plan resolution and skips paid accounts with %i credits', async balance => {
        mockBilling.accessResolved = false;
        mockGetBalance.mockResolvedValue({ balance });
        mockPath = '/vibe';
        await screen();
        await act(async () => { flow!.finishVibe(); });
        mockPath = '/';
        await screen();
        expect(paywall()).toBe(0);
        mockBilling.paidAccess = true;
        mockBilling.accessResolved = true;
        await screen();
        expect(paywall()).toBe(0);
    });
});
