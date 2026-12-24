import { requestOffer } from '../src/lib/paywallPrompt';
jest.mock('../src/components/GoalPreviewStage', () => ({ GoalPreviewStage: () => null }));
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { HardPaywallGate } from '../src/components/HardPaywallGate';
import { setLocaleFromDevice, t } from '../src/lib/i18n';
import { publishBalance } from '../src/lib/balanceEvents';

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
let mockKept: string | null = 'm1';
let mockGoal: string | null = null;
jest.mock('../src/lib/firstGoalStore', () => ({ readFirstGoal: jest.fn(async () => mockGoal) }));
const mockCatalog = jest.fn(async () => ({ value: [{ id: 'm1', name: 'Model One', credits: 12 }] as unknown[], meta: { fromCache: false, stale: false } }));
jest.mock('../src/lib/signupDraft', () => ({ ...jest.requireActual('../src/lib/signupDraft'), firstRunEnabled: () => true, signupKeptModel: () => mockKept }));
jest.mock('../src/lib/appCache', () => ({ ...jest.requireActual('../src/lib/appCache'), getCacheUser: () => 'u1' }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchAllCatalog: async () => { const { value, meta } = await mockCatalog(); return meta.stale || meta.fromCache ? [] : value; } }));
jest.mock('expo-router', () => ({ usePathname: () => mockPath, useRouter: () => ({ push: jest.fn() }) }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.ActivityIndicator, RN.Modal];
let root: Root;
const textOf = (node: TestInstance): string => node.children.map(c => typeof c === 'string' ? c : textOf(c)).join('');
import { readFirstGoal } from '../src/lib/firstGoalStore';
import { exampleCatalog, clearExampleCatalog } from '../src/lib/useExampleCatalog';
beforeEach(() => { jest.mocked(readFirstGoal).mockClear(); clearExampleCatalog(); (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; setLocaleFromDevice(['en']); mockRequest.mockReset().mockImplementation(async () => ({ plans: [] })); mockPath = '/'; mockKept = 'm1'; mockGoal = null; mockCatalog.mockClear(); root = createRoot(); mockGetBalance.mockReset().mockImplementation(async () => ({ balance: 0, free_credits: 0, free_expires_at: null })); });
afterEach(async () => act(async () => root.unmount()));

const note = () => root.container.queryAll(n => n.props.testID === 'hard-paywall-first-run-note').map(textOf);
const render = async () => { await act(async () => root.render(<HardPaywallGate><RN.Text>Inside</RN.Text></HardPaywallGate>)); await act(async () => requestOffer(mockGoal === 'audio' ? 'song' : mockGoal === 'image' || mockGoal === 'video' ? mockGoal : 'studio', { balance: 0, price: 1 })); };

test('kept words: the paywall says they are saved and quotes the catalog price', async () => {
    await render();
    expect(note().join(' ')).toContain('Your first prompt is saved');
    expect(note().join(' ')).toContain('Model One');
    expect(note().join(' ')).toContain('12 credits');
});
test('no catalog answer: saved, with no price', async () => {
    mockCatalog.mockRejectedValueOnce(new Error('offline'));
    await render();
    expect(note().join(' ')).toContain('Your first prompt is saved');
    expect(note().join(' ')).not.toContain('credits,');
});
test('no kept words: the paywall is unchanged', async () => {
    mockKept = null;
    await render();
    expect(note()).toEqual([]);
});
test('a saved catalog copy never quotes a price', async () => {
    mockCatalog.mockResolvedValueOnce({ value: [{ id: 'm1', name: 'Model One', credits: 12 }], meta: { fromCache: true, stale: true } });
    await render();
    expect(note().join(' ')).toContain('Your first prompt is saved');
    expect(note().join(' ')).not.toContain('12 credits');
});

const header = () => root.container.queryAll(n => n.props.accessibilityRole === 'header').map(textOf);
test.each([
    ['video', 'Your first video is one plan away'],
    ['image', 'Your first image is one plan away'],
    ['audio', 'Your first track is one plan away'],
])('the first goal %s names what the paywall unlocks', async (goal, title) => {
    mockGoal = goal;
    await render();
    expect(readFirstGoal).not.toHaveBeenCalled();
    expect(header()).toContain(title);
});
test.each([null, 'edit', 'publish', 'unsure', 'skipped'])('no media goal (%s) keeps the general title', async goal => {
    mockGoal = goal;
    await render();
    expect(header()).toContain(t('credits.hardPaywall.title'));
});

const STALE = { value: [{ id: 'm1', name: 'Model One', credits: 12 }], meta: { fromCache: true, stale: true } };
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

test('a fresh catalog answer is shared until it expires, then asked for again', async () => {
    const [a, b] = await Promise.all([exampleCatalog(), exampleCatalog()]);
    expect(a).toBe(b);
    expect(await exampleCatalog()).toBe(a);
    expect(mockCatalog).toHaveBeenCalledTimes(1);
    const now = jest.spyOn(Date, 'now').mockReturnValue(a.expires);
    try {
        expect(await exampleCatalog()).not.toBe(a);
        expect(mockCatalog).toHaveBeenCalledTimes(2);
    } finally { now.mockRestore(); }
});
test('an answer still on its way when the account changes does not become the next account\'s answer', async () => {
    const old = exampleCatalog();
    clearExampleCatalog();
    const next = exampleCatalog();
    expect(await next).not.toBe(await old);
    expect(await exampleCatalog()).toBe(await next);
    expect(mockCatalog).toHaveBeenCalledTimes(2);
});
describe('with the clock under test', () => {
    beforeEach(() => { jest.useFakeTimers(); });
    afterEach(() => { mockCatalog.mockReset().mockImplementation(async () => ({ value: [{ id: 'm1', name: 'Model One', credits: 12 }], meta: { fromCache: false, stale: false } })); jest.useRealTimers(); });

    test('a saved copy is followed by a fresh one a few seconds later', async () => {
        mockCatalog.mockResolvedValueOnce(STALE);
        await render();
        expect(note().join(' ')).not.toContain('12 credits');
        await wait(3_000);
        expect(note().join(' ')).toContain('12 credits');
        expect(mockCatalog).toHaveBeenCalledTimes(2);
    });
    test('it stops asking after three more tries, and asks again when the offer is reopened', async () => {
        mockCatalog.mockResolvedValue(STALE);
        await render();
        await wait(60_000);
        expect(mockCatalog).toHaveBeenCalledTimes(4);
        await act(async () => root.unmount());
        root = createRoot();
        await render();
        expect(mockCatalog).toHaveBeenCalledTimes(5);
    });
    test('an expired price is replaced, never kept', async () => {
        await render();
        expect(note().join(' ')).toContain('12 credits');
        mockCatalog.mockResolvedValueOnce(STALE).mockResolvedValueOnce({ value: [{ id: 'm1', name: 'Model One', credits: 15 }], meta: { fromCache: false, stale: false } });
        await wait(300_000);
        expect(note().join(' ')).not.toMatch(/1[25] credits/);
        await wait(3_000);
        expect(note().join(' ')).toContain('15 credits');
    });
    test('a closed offer asks for nothing more', async () => {
        mockCatalog.mockResolvedValue(STALE);
        await render();
        await act(async () => root.unmount());
        await wait(60_000);
        expect(mockCatalog).toHaveBeenCalledTimes(1);
        root = createRoot();
    });
});
test('image example names the scene, model and fresh cost', async () => {
    mockGoal = 'image';
    mockCatalog.mockResolvedValueOnce({ value: [{ id: 'nano-banana-pro-grsai', credits: 17 }], meta: { fromCache: false, stale: false } });
    await render();
    const label = root.container.queryAll(n => n.props.testID === 'goal-image-example')[0].props.accessibilityLabel;
    expect(label).toContain(t('paywallOffer.cabin'));
    expect(label).toContain(t('paywallOffer.example'));
    expect(label).toMatch(/Nano Banana Pro · 17/);
    expect(textOf(root.container)).toMatch(/Nano Banana Pro · 17/);
});

test('enlarged captions follow the picture, with no expired prices on the spoken label', async () => {
    const dims = jest.spyOn(RN as { useWindowDimensions: unknown }, 'useWindowDimensions', 'get').mockReturnValue(() => ({ width: 375, height: 667, fontScale: 1.6, scale: 2 }));
    try {
        mockGoal = 'image';
        mockCatalog.mockRejectedValueOnce(new Error('offline'));
        await render();
        const picture = root.container.queryAll(n => n.props.testID === 'goal-image-example')[0];
        expect(picture.props.style.flexDirection).toBe('column');
        expect(picture.props.accessibilityLabel).toContain('Nano Banana Pro');
        expect(picture.props.accessibilityLabel).not.toMatch(/credits/);
        expect(mockCatalog).toHaveBeenCalledTimes(1);
    } finally { dims.mockRestore(); }
});
