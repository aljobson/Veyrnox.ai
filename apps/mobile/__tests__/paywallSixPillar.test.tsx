import { purchaseOutcomeText } from '../src/components/credits/PurchaseOutcomeState';
import { verifiedProduct } from '../src/billing/paidOffer';
import { requestOffer } from '../src/lib/paywallPrompt';
import * as handoff from '../src/lib/offerDismissal';
const mockPermission = jest.fn(async () => ({ granted: false, canAskAgain: true }));
const mockAsk = jest.fn();
jest.mock('expo-notifications', () => ({ getPermissionsAsync: () => mockPermission(), requestPermissionsAsync: () => mockAsk() }));
const mockExample = jest.fn();
jest.mock('../src/components/GoalPreviewStage', () => ({ GoalPreviewStage: (props: unknown) => { mockExample(props); return null; } }));
jest.mock('../src/lib/useExampleCatalog', () => ({ useExampleCatalog: () => [
    { modality: 'text-to-image', credits: 2 },
    { id: 'clip', name: 'Clip Model (5s)', modality: 'text-to-video', credits: 20, durations: [5] },
    { modality: 'text-to-audio', credits: 5, capabilities: { inputs: { lyrics: {} } } },
] }));
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { HardPaywallGate, PLAN_CONFIRMATION_MS } from '../src/components/HardPaywallGate';
import { setLocaleFromDevice, t } from '../src/lib/i18n';

// PAYWALL-6PILLAR-MOBILE-01: the hard paywall's feature tour, paid-only plan cards, renewal summary and states.
type Product = { identifier: string; title: string; price: number; priceString: string; currencyCode: string; introPrice?: unknown; pricePerMonthString?: string };
const pkg = (tier: string, cadence: 'monthly' | 'annual', price: number, extra: Partial<Product> = {}) => ({
    identifier: `${tier}-${cadence}`,
    product: { identifier: `ai.veyrnox.generation.${tier}.${cadence}`, title: tier, price, priceString: `£${price.toFixed(2)}`, currencyCode: 'GBP', ...extra },
});
const CATALOG = { trial_days: 0, plans: [
    { id: 'lite-monthly', credits: 100, billing_interval: 'month' }, { id: 'starter-monthly', credits: 200, billing_interval: 'month' },
    { id: 'plus-monthly', credits: 500, billing_interval: 'month' },
    { id: 'lite-yearly', credits: 100, billing_interval: 'year' }, { id: 'starter-yearly', credits: 200, billing_interval: 'year' },
] };
const MONTHLY = [pkg('lite', 'monthly', 5), pkg('starter', 'monthly', 10), pkg('plus', 'monthly', 25)];
const YEARLY = [pkg('lite', 'annual', 50), pkg('starter', 'annual', 100, { pricePerMonthString: '£8.33' })];
let mockPackages: unknown[] = [];
const mockStart = jest.fn();
let mockOperation: { phase: string; kind: string | null; outcome: { kind: string } | null } = { phase: 'idle', kind: null, outcome: null };
let mockBusy = false;
const mockBilling = {
    status: 'ready', paidAccess: false, accessResolved: true, canPurchase: true, canRestore: true, generationPurchaseReady: true,
    refreshSales: jest.fn(), refreshGenerationAccess: jest.fn(),
    get offerings() { return { all: { generation: { availablePackages: mockPackages } } }; },
};
jest.mock('../src/lib/hardPaywall', () => ({ ...jest.requireActual('../src/lib/hardPaywall'), hardPaywallEnabled: () => true }));
const mockApi = { request: jest.fn(async (_path: string): Promise<unknown> => CATALOG), getBalance: async () => ({ balance: 0, free_credits: 0, free_expires_at: null }) };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, status: 'signedIn', signOut: jest.fn() }) }));
jest.mock('../src/billing/BillingProvider', () => ({ useBilling: () => mockBilling }));
jest.mock('../src/billing/useStorePurchase', () => ({ useStorePurchase: () => ({ busy: mockBusy, start: mockStart, operation: mockOperation,
    actions: { buy: true, restore: true, manage: true, retry: false, close: true } }) }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: () => null }));
const LARGE_TEXT = { width: 750, height: 1334, scale: 2, fontScale: 2 };
let mockDimensions = LARGE_TEXT;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ default: () => mockDimensions }));
jest.mock('react-native-purchases', () => ({ __esModule: true, default: {} }));
let mockRoute = '/';
const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({ usePathname: () => mockRoute, useRouter: () => ({ push: mockNavigate }) }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.ActivityIndicator, RN.Modal];

let root: Root;
const textOf = (node: TestInstance): string => node.children.map(c => typeof c === 'string' ? c : textOf(c)).join('');
const all = () => textOf(root.container);
const radios = () => root.container.queryAll(n => n.props.accessibilityRole === 'radio' && n.props.onClick && n.props.testID?.startsWith('plan-'));
const radio = (id: string) => radios().find(n => n.props.testID === `plan-ai.veyrnox.generation.${id.replace('-', '.')}`)!;
const bigPrice = () => root.container.queryAll(n => n.props.testID === 'plan-price')[0];
const cta = () => root.container.queryAll(n => n.props.testID === 'paywall-cta' && n.props.onClick)[0];
const press = (node: TestInstance) => act(async () => node.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 }));
const period = (value: 'month' | 'year') => press(root.container.queryAll(n => n.props.testID === `cadence-${value}` && n.props.onClick)[0]);
const render = async () => { await act(async () => root.render(<HardPaywallGate><RN.Text>Inside</RN.Text></HardPaywallGate>)); await act(async () => requestOffer('image', { balance: 0, price: 1 })); };

beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    setLocaleFromDevice(['en']);
    mockPackages = [...MONTHLY, ...YEARLY];
    mockDimensions = LARGE_TEXT;
    mockStart.mockReset();
    mockOperation = { phase: 'idle', kind: null, outcome: null };
    mockBusy = false;
    mockRoute = '/';
    mockBilling.status = 'ready';
    jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(false);
    mockApi.request.mockReset().mockImplementation(async () => CATALOG);
    root = createRoot();
});
afterEach(async () => act(async () => root.unmount()));

const order = (...ids: string[]) => {
    const seen = root.container.queryAll(n => ids.includes(n.props.testID)).map(n => n.props.testID);
    return ids.map(id => seen.indexOf(id));
};
test.each(['video', 'image', 'song'] as const)('the tour opens above the plans for %s, with nothing to tap first', async kind => {
    await act(async () => root.render(<HardPaywallGate><RN.Text>Inside</RN.Text></HardPaywallGate>));
    await act(async () => requestOffer(kind, { balance: 0, price: 1 }));
    expect(order('feature-tour', 'plan-price')).toEqual([0, 1]);
    expect(all()).toContain(t('paywallOffer.guide.studioBody'));
    expect(all()).toContain(t('paywallOffer.publishSeparate'));
    expect(root.container.queryAll(n => n.props.testID === 'toggle-tool-guide')).toHaveLength(0);
});

test('the video example waits for Play while the tour above it is playing', async () => {
    await act(async () => root.render(<HardPaywallGate><RN.Text>Inside</RN.Text></HardPaywallGate>));
    mockExample.mockClear();
    await act(async () => requestOffer('video', { balance: 0, price: 1 }));
    const examples = mockExample.mock.calls.map(([props]) => props).filter(props => !props.firstRun);
    expect(examples.length).toBeGreaterThan(0);
    expect(examples.every(props => props.autoplay === false)).toBe(true);
});

test('the example of what the person was making stays, under the plans', async () => {
    await render();
    expect(order('feature-tour', 'plan-price', 'goal-image-example')).toEqual([0, 1, 2]);
});

test('the offer opens on yearly Starter, chosen and recommended, and its button buys that plan', async () => {
    await render();
    expect(radios().map(n => n.props.testID)).toEqual(['plan-ai.veyrnox.generation.starter.annual', 'plan-ai.veyrnox.generation.lite.annual']);
    expect(radio('starter-annual').props.accessibilityState).toMatchObject({ checked: true });
    expect(textOf(radio('starter-annual'))).toContain(t('paywallOffer.recommended'));
    expect(textOf(radio('lite-annual'))).not.toContain(t('paywallOffer.recommended'));
    expect(textOf(cta())).toBe(t('paywallOffer.ctaYearly', { plan: t('credits.plan.starter'), price: '£100.00' }));
    await press(cta());
    expect(mockStart).toHaveBeenCalledWith(expect.objectContaining({ kind: 'plan', pkg: YEARLY[1] }));
});

test.each([['side by side', 1], ['stacked for large text', 2]])('the words of a period button keep clear of its edge, %s', async (_layout, fontScale) => {
    mockDimensions = { ...LARGE_TEXT, fontScale };
    await render();
    for (const value of ['month', 'year']) {
        const button = root.container.queryAll(n => n.props.testID === `cadence-${value}` && n.props.onClick)[0];
        expect(Number(RN.StyleSheet.flatten(button.props.style).paddingVertical)).toBeGreaterThanOrEqual(8);
    }
});

test('three monthly cards show the store price verbatim and the server grant, with Starter kept and none recommended', async () => {
    await render();
    await period('month');
    expect(radios().map(n => n.props.testID)).toEqual(['plan-ai.veyrnox.generation.starter.monthly', 'plan-ai.veyrnox.generation.lite.monthly', 'plan-ai.veyrnox.generation.plus.monthly']);
    expect(all()).toContain('£10.00 / month');
    expect(all()).toContain('200 creation credits each month');
    expect(all()).toContain('500 creation credits each month');
    for (const card of radios()) expect(textOf(card)).not.toContain(t('paywallOffer.recommended'));
    expect(radio('starter-monthly').props.accessibilityState).toMatchObject({ checked: true });
    expect(radio('lite-monthly').props.accessibilityState).toMatchObject({ checked: false });
    expect(all()).not.toContain(t('paywallOffer.summaryMonthly'));
    expect(all()).toContain(t('paywallOffer.noRollover'));
    // At this text size the amount and its period are two lines.
    expect(textOf(bigPrice())).toBe('Starter plan£10.00/ month');
    // Only the period switch names the yearly saving; no monthly card claims one without a weekly plan.
    expect(all().replace('Yearly \u221216%', '')).not.toMatch(/save|saving|%/i);
    expect(textOf(cta())).toBe(t('paywallOffer.ctaMonthly', { plan: t('credits.plan.starter'), price: '£10.00' }));
});

test('at large text sizes the price has a line of its own that shrinks to fit, so an amount never splits over two lines', async () => {
    mockDimensions = { ...LARGE_TEXT, fontScale: 3 };
    await render();
    const shrinking = bigPrice().queryAll(n => n.type === 'Text' && n.props.adjustsFontSizeToFit);
    expect(shrinking.map(textOf)).toEqual(['£100.00', '/ year']);
    for (const line of shrinking) expect(line.props.numberOfLines).toBe(1);
    expect(bigPrice().queryAll(n => n.props.accessibilityLabel === '£100.00 / year')).not.toHaveLength(0);
});

test('the saving sits centred on its own line under the period, and is read out as one phrase', async () => {
    mockDimensions = { ...LARGE_TEXT, fontScale: 1 };
    await render();
    const tab = root.container.queryAll(n => n.props.testID === 'cadence-year' && n.props.onClick)[0];
    expect(tab.props.accessibilityLabel).toBe('Yearly \u221216%, Recommended');
    // Each line is its own one-line text: a word that is too long shrinks and cannot push the saving out.
    const lines = tab.queryAll(n => n.type === 'Text');
    expect(lines.map(textOf)).toEqual(['Yearly', '\u221216%', 'Recommended']);
    for (const line of lines) {
        expect(RN.StyleSheet.flatten(line.props.style)).toMatchObject({ textAlign: 'center' });
        expect(line.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
    }
});

test('at large text sizes the full-width period rows keep the saving on the same line and never shrink it', async () => {
    mockDimensions = { ...LARGE_TEXT, fontScale: 2 };
    await render();
    const words = root.container.queryAll(n => n.props.testID === 'cadence-year' && n.props.onClick)[0].queryAll(n => n.type === 'Text')[0];
    expect(textOf(words)).toBe('Yearly \u221216%, Recommended');
    expect(words.props.adjustsFontSizeToFit).toBeFalsy();
});

test('selecting a card never charges; only the CTA starts the chosen package', async () => {
    await render();
    await period('month');
    await press(radio('plus-monthly'));
    expect(mockStart).not.toHaveBeenCalled();
    expect(radio('plus-monthly').props.accessibilityState).toMatchObject({ checked: true });
    await press(cta());
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockStart).toHaveBeenCalledWith({ kind: 'plan', pkg: MONTHLY[2], accepted: expect.objectContaining({ kind: 'generation', productId: MONTHLY[2].product.identifier, grant: 500 }) });
});

test('both periods show monthly output and the yearly card announces its saving', async () => {
    await render();
    await period('month');
    const checkCounts = () => {
        expect(all()).toContain('Up to 100 images each month at 2 credits each');
        expect(all()).toContain('Or 5 s clips with Clip Model: up to 10 each month, at 20 credits each');
        expect(all()).toContain('A 30 s video costs 120 credits (clips needed: 6). Other models may cost more.');
        expect(all()).not.toMatch(/\d videos/);
        expect(all()).toContain('Or 40 songs each month (60 seconds max) at 5 credits each');
    };
    checkCounts();
    expect(all()).not.toContain('Over 12 months');
    expect(all()).not.toContain('Save 16% compared with paying monthly');
    await press(root.container.queryAll(n => n.props.testID === 'cadence-year' && n.props.onClick)[0]);
    checkCounts();
    expect(all()).toContain('Over 12 months, up to 1,200 images, 120 clips (5 s) or 480 songs');
    const annual = radio('starter-annual');
    for (const line of ['Credits arrive monthly', 'Save 16% compared with paying monthly', '£8.33 a month, billed yearly']) {
        expect(all().split(line)).toHaveLength(2); // Said once on the page, for the chosen plan.
        expect(annual.props.accessibilityLabel).toContain(line);
    }
    expect(radio('lite-annual').props.accessibilityLabel).toContain('Save 16%');
});

test('one big price follows the chosen plan and period, and what a plan makes is said for that plan only', async () => {
    mockDimensions = { ...LARGE_TEXT, fontScale: 1 };
    await render();
    expect(textOf(bigPrice())).toBe('Starter plan£100.00 / year£8.33 a month, billed yearlySave 16% compared with paying monthly');
    expect(all()).toContain('Up to 100 images each month');
    expect(all()).not.toContain('Up to 50 images each month');
    await press(radio('lite-annual'));
    expect(textOf(bigPrice())).toContain('Lite plan£50.00 / year');
    expect(all()).toContain('Up to 50 images each month');
    expect(all()).not.toContain('Up to 100 images each month');
    await period('month');
    expect(textOf(bigPrice())).toBe('Lite plan£5.00 / month');
    expect(mockStart).not.toHaveBeenCalled();
});

test.each([1, 2])('at text size %s a long price shrinks to fit its line instead of being cut', async fontScale => {
    mockDimensions = { ...LARGE_TEXT, fontScale };
    await render();
    const price = bigPrice().queryAll(n => n.type === 'Text' && n.props.adjustsFontSizeToFit)[0];
    expect(price.props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true });
    expect(RN.StyleSheet.flatten(price.props.style)).toMatchObject({ fontVariant: ['tabular-nums'], fontSize: 34 });
});

test('switching to monthly and back keeps the tier and shows yearly terms with the store monthly equivalent', async () => {
    await render();
    await period('month');
    expect(radio('starter-monthly').props.accessibilityState).toMatchObject({ checked: true });
    await period('year');
    expect(radios().map(n => n.props.testID)).toEqual(['plan-ai.veyrnox.generation.starter.annual', 'plan-ai.veyrnox.generation.lite.annual']);
    expect(radio('starter-annual').props.accessibilityState).toMatchObject({ checked: true });
    expect(all()).toContain(t('paywallOffer.billedYearly'));
    expect(all()).toContain(t('creditsPage.yearlyMonthly', { amount: '£8.33' }));
    expect(all()).not.toContain(t('paywallOffer.summaryYearly'));
    await press(cta());
    expect(mockStart).toHaveBeenCalledWith({ kind: 'plan', pkg: YEARLY[1], accepted: expect.objectContaining({ kind: 'generation', productId: YEARLY[1].product.identifier, grant: 200 }) });
});

test('a period that is tapped keeps a readable label until the pill has slid under it', async () => {
    mockDimensions = { ...LARGE_TEXT, fontScale: 1 };
    let arrive: ((result: { finished: boolean }) => void) | undefined;
    const timing = jest.spyOn(RN.Animated, 'timing').mockImplementation(() => ({ start: (done?: typeof arrive) => { arrive = done ?? arrive; }, stop: () => undefined, reset: () => undefined }) as never);
    try {
        await render();
        const group = root.container.queryAll(n => n.props.accessibilityLabel === t('paywallOffer.billingPeriod') && n.props.onLayout)[0];
        await act(async () => { group.props.onLayout({ nativeEvent: { layout: { width: 360 } } }); });
        const weight = (option: string) => RN.StyleSheet.flatten(root.container.queryAll(n => n.props.testID === `cadence-${option}` && n.props.onClick)[0].queryAll(n => n.type === 'Text')[0].props.style).fontWeight;
        expect(weight('year')).toBe('700');
        await period('month');
        expect([weight('month'), weight('year')]).not.toContain('700');
        await act(async () => { arrive?.({ finished: true }); });
        expect(weight('month')).toBe('700');
    } finally { timing.mockRestore(); }
});

test('a tier missing in the new period clears the choice and disables the CTA', async () => {
    await render();
    await period('month');
    await press(radio('plus-monthly'));
    await press(root.container.queryAll(n => n.props.testID === 'cadence-year' && n.props.onClick)[0]);
    expect(radios().every(n => n.props.accessibilityState.checked === false)).toBe(true);
    expect(all()).toContain(t('paywallOffer.choose'));
    expect(cta().props.accessibilityState).toMatchObject({ disabled: true });
    await press(cta());
    expect(mockStart).not.toHaveBeenCalled();
});

test('the cadence switch is hidden when only one period is offered', async () => {
    mockPackages = [...MONTHLY];
    await render();
    expect(root.container.queryAll(n => n.props.testID === 'cadence-year')).toHaveLength(0);
});

test.each([
    ['a free trial', { introPrice: { price: 0, periodUnit: 'WEEK', periodNumberOfUnits: 1 } }],
    ['a paid intro price', { introPrice: { price: 1.99, periodUnit: 'MONTH', periodNumberOfUnits: 1 } }],
    ['a malformed intro', { introPrice: { price: 0 } }],
])('a plan carrying %s is withheld, never shown as a trial', async (_name, extra) => {
    mockPackages = [pkg('lite', 'monthly', 5), pkg('starter', 'monthly', 10, extra), pkg('plus', 'monthly', 25)];
    await render();
    expect(radios().map(n => n.props.testID)).toEqual(['plan-ai.veyrnox.generation.lite.monthly', 'plan-ai.veyrnox.generation.plus.monthly']);
    expect(all()).not.toMatch(/trial|free for|free week|free month/i);
});

test('a plan with no server grant is withheld; with none left the paywall says plans could not load', async () => {
    mockApi.request.mockImplementation(async () => ({ trial_days: 0, plans: [{ id: 'plus-monthly', credits: 500, billing_interval: 'month' }] }));
    await render();
    expect(radios().map(n => n.props.testID)).toEqual(['plan-ai.veyrnox.generation.plus.monthly']);
    mockApi.request.mockImplementation(async () => ({ trial_days: 0, plans: [{ id: 'other', credits: 1, billing_interval: 'month' }] }));
    await act(async () => root.unmount());
    root = createRoot();
    await render();
    expect(radios()).toHaveLength(0);
    expect(all()).toContain(t('paywallOffer.loadFailed'));
});

test('a changed price for the chosen plan asks for a fresh review before buying', async () => {
    mockPackages = [...MONTHLY];
    await render();
    mockPackages = [pkg('lite', 'monthly', 5), pkg('starter', 'monthly', 12), pkg('plus', 'monthly', 25)];
    await render();
    expect(all()).toContain(t('paywallOffer.offerChanged'));
    expect(cta().props.accessibilityState).toMatchObject({ disabled: true });
    await press(radio('starter-monthly'));
    expect(all()).not.toContain(t('paywallOffer.offerChanged'));
    await press(cta());
    expect(mockStart).toHaveBeenCalledTimes(1);
});

test.each([
    [{ phase: 'store', kind: 'plan', outcome: null }, 'paywallOffer.waitingStore'],
    [{ phase: 'preparing', kind: 'restore', outcome: null }, 'paywallOffer.restoring'],
    [{ phase: 'done', kind: 'plan', outcome: { kind: 'cancelled' } }, 'paywallOffer.cancelled'],
    [{ phase: 'done', kind: 'plan', outcome: { kind: 'pending' } }, 'paywallOffer.pending'],
    [{ phase: 'done', kind: 'restore', outcome: { kind: 'pending' } }, 'paywallOffer.restorePending'],
    [{ phase: 'done', kind: 'restore', outcome: { kind: 'nothingToRestore' } }, 'paywallOffer.none'],
    [{ phase: 'done', kind: 'plan', outcome: { kind: 'subscribed' } }, 'paywallOffer.active'],
    [{ phase: 'done', kind: 'plan', outcome: { kind: 'sales_closed' } }, 'paywallOffer.storeUnavailable'],
] as const)('operation %p shows %s', async (operation, key) => {
    mockOperation = operation as typeof mockOperation;
    mockBusy = operation.phase !== 'done';
    await render();
    expect(all()).toContain(t(key));
});

test('store unavailable says so and offers no checkout', async () => {
    mockBilling.status = 'unavailable';
    await render();
    expect(all()).toContain(t('paywallOffer.storeUnavailable'));
    expect(cta()?.props.accessibilityState?.disabled ?? true).toBe(true);
});

test('Restore starts the tracked, exclusive restore and the legal links stay reachable', async () => {
    await render();
    const restore = root.container.queryAll(n => n.props.accessibilityLabel === t('credits.restore') && n.props.onClick)[0];
    await press(restore);
    expect(mockStart).toHaveBeenCalledWith({ kind: 'restore' });
    expect(all()).toContain('Secure payment through Apple');
    expect(all()).toContain('Renews automatically. Cancel anytime in your store account.');
    for (const [label, path] of [['Terms of Use', '/legal/terms'], ['Privacy Policy', '/legal/privacy']]) {
        // Following a link ends the presentation. Request a fresh offer for the next link.
        if (path === '/legal/privacy') await render();
        await press(root.container.queryAll(n => n.props.accessibilityLabel === label && n.props.onClick)[0]);
        expect(mockNavigate).toHaveBeenCalledWith(path);
    }
});

test.each([
    ['no trial length', { plans: CATALOG.plans }], ['a 7-day trial', { ...CATALOG, trial_days: 7 }], ['a text trial length', { ...CATALOG, trial_days: '0' }],
])('a server catalog with %s withholds every Generation plan', async (_name, catalog) => {
    mockApi.request.mockImplementation(async () => catalog);
    await render();
    expect(radios()).toHaveLength(0);
    expect(all()).not.toMatch(/trial|free for|free week|free month/i);
});

test('largest text stacks periods and places the inline renewal after account controls', async () => {
    const dims = jest.spyOn(RN as { useWindowDimensions: unknown }, 'useWindowDimensions', 'get').mockReturnValue(() => ({ width: 375, height: 667, fontScale: 3, scale: 2 }));
    try {
        await render();
        const nodes = root.container.queryAll(n => !!n.props.nativeID || !!n.props.testID || n.props.accessibilityRole === 'radiogroup');
        const periods = nodes.find(n => n.props.accessibilityRole === 'radiogroup')!;
        expect(RN.StyleSheet.flatten(periods.props.style).flexDirection).toBe('column');
        expect(nodes.find(n => n.props.testID === 'hard-paywall')?.props.experimental_accessibilityOrder).toEqual(['offer-body', 'offer-dismiss']);
    } finally { dims.mockRestore(); }
});

test('verified plan access leaves a focus target after dismissal, ordinary dismissal does not', async () => {
    const active = () => root.container.queryAll(n => n.props.testID === 'plan-active-confirmation');
    await render();
    const dismiss = root.container.queryAll(n => n.props.onDismiss && n.props.onRequestClose)[0].props;
    await act(async () => dismiss.onRequestClose());
    await act(async () => dismiss.onDismiss());
    expect(active()).toHaveLength(0);
    await render();
    try {
        const presented = root.container.queryAll(n => n.props.onDismiss && n.props.onRequestClose)[0].props;
        mockBilling.paidAccess = true;
        await act(async () => root.render(<HardPaywallGate><RN.Text>Inside</RN.Text></HardPaywallGate>));
        await act(async () => presented.onDismiss());
        expect(active()[0].props.accessibilityLabel).toBe(t('paywallOffer.active'));
        expect(active()[0].props.accessible).toBe(true);
    } finally { mockBilling.paidAccess = false; }
});

test('the plan confirmation floats over the page, then leaves by itself', async () => {
    const active = () => root.container.queryAll(n => n.props.testID === 'plan-active-confirmation');
    await render();
    const presented = root.container.queryAll(n => n.props.onDismiss && n.props.onRequestClose)[0].props;
    jest.useFakeTimers();
    try {
        mockBilling.paidAccess = true;
        await act(async () => root.render(<HardPaywallGate><RN.Text>Inside</RN.Text></HardPaywallGate>));
        await act(async () => presented.onDismiss());
        expect(RN.StyleSheet.flatten(active()[0].props.style)).toMatchObject({ position: 'absolute' });
        await act(async () => { jest.advanceTimersByTime(PLAN_CONFIRMATION_MS - 1); });
        expect(active()).toHaveLength(1);
        await act(async () => { jest.advanceTimersByTime(1); });
        expect(active()).toHaveLength(0);
        expect(all()).toContain('Inside');
    } finally { jest.useRealTimers(); mockBilling.paidAccess = false; }
});
test('the plan confirmation stays for a screen reader, which was moved to it', async () => {
    const active = () => root.container.queryAll(n => n.props.testID === 'plan-active-confirmation');
    const reader = jest.spyOn(RN.AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
    await render();
    const presented = root.container.queryAll(n => n.props.onDismiss && n.props.onRequestClose)[0].props;
    jest.useFakeTimers();
    try {
        mockBilling.paidAccess = true;
        await act(async () => root.render(<HardPaywallGate><RN.Text>Inside</RN.Text></HardPaywallGate>));
        await act(async () => presented.onDismiss());
        await act(async () => { jest.advanceTimersByTime(PLAN_CONFIRMATION_MS * 2); });
        expect(active()).toHaveLength(1);
    } finally { jest.useRealTimers(); reader.mockRestore(); mockBilling.paidAccess = false; }
});

test.each([['Terms of Use', '/legal/terms'], ['Privacy Policy', '/legal/privacy']])('%s leaves chat hidden even on Back', async (label, path) => {
    await render();
    const dismiss = root.container.queryAll(n => n.props.onDismiss && n.props.onRequestClose)[0].props;
    const resume = jest.fn();
    const stop = handoff.afterOfferDismissal(resume);
    const dismissal = jest.spyOn(handoff, 'offerDismissed');
    const visit = async (route: string) => {
        mockRoute = route;
        await act(async () => root.render(<HardPaywallGate><RN.Text>Inside</RN.Text></HardPaywallGate>));
    };
    try {
        await press(root.container.queryAll(n => n.props.accessibilityLabel === label && n.props.onClick)[0]);
        expect(mockNavigate).toHaveBeenLastCalledWith(path);
        await visit(path);
        await act(async () => dismiss.onDismiss());
        expect(dismissal).not.toHaveBeenCalled();
        expect(resume).not.toHaveBeenCalled();
        await visit('/');
        expect(cta()).toBeUndefined();
        handoff.offerDismissed(); // A later offer must not wake the old panel either.
        expect(resume).not.toHaveBeenCalled();
    } finally { dismissal.mockRestore(); stop(); }
});

test('eligible trial with web off discloses the first paid renewal before purchase', async () => {
    const starter = pkg('starter', 'monthly', 10, { introPrice: { price: 0, period: 'P3D', periodUnit: 'DAY', periodNumberOfUnits: 3, cycles: 1 } });
    mockPackages = [{ ...starter, product: verifiedProduct(starter.product, 2) }];
    await render();
    expect(all()).toContain('Subscribe, 3 days free, cancel any time');
    expect(all()).toContain('Plan credits start at the first paid renewal.');
    expect(all()).not.toContain(t('credits.hardPaywall.paidBody'));
    expect(textOf(cta())).toBe(t('credits.hardPaywall.buyTrial', { days: '3' }));
    expect(mockStart).not.toHaveBeenCalled();
});

test.each([
    [50, "Includes 50 trial credits if you haven't had free credits before. They expire after 90 days."],
    [0, null],
] as const)('with %s trial credits on the server, the trial terms are said once', async (store_trial_credits, line) => {
    mockApi.request.mockImplementation(async () => ({ ...CATALOG, store_trial_credits }));
    const starter = pkg('starter', 'monthly', 10, { introPrice: { price: 0, period: 'P3D', periodUnit: 'DAY', periodNumberOfUnits: 3, cycles: 1 } });
    mockPackages = [{ ...starter, product: verifiedProduct(starter.product, 2) }];
    await render();
    const times = (text: string) => all().split(text).length - 1;
    expect(times('Plan credits start at the first paid renewal.')).toBe(1);
    expect(times('trial credits')).toBe(line ? 1 : 0);
    if (line) expect(all()).toContain(line);
});

const TRIAL = { introPrice: { price: 0, period: 'P3D', periodUnit: 'DAY', periodNumberOfUnits: 3, cycles: 1 } };
const trialStep = (id: string) => root.container.queryAll(n => n.props.testID === `trial-${id}`)[0];
test.each([true, false])('the trial is shown day by day, with a reminder day only when the phone can send one: %s', async possible => {
    jest.useFakeTimers({ now: new Date(2027, 0, 2, 10), doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
    mockPermission.mockResolvedValue({ granted: false, canAskAgain: possible });
    try {
        const starter = pkg('starter', 'monthly', 10, TRIAL);
        mockPackages = [{ ...starter, product: verifiedProduct(starter.product, 2) }];
        await render();
        expect(textOf(trialStep('today'))).toContain('TodayYour 3 free days start. You pay nothing today.');
        expect(Boolean(trialStep('reminder'))).toBe(possible);
        if (possible) expect(textOf(trialStep('reminder'))).toMatch(/^Tomorrow.*if you allow notifications/);
        expect(textOf(trialStep('charge'))).toContain('5 January£10.00 / month is charged, unless you cancel at least a day before.');
        // The length and the price after it also sit beside the button, which has not charged or asked for anything.
        expect(textOf(root.container.queryAll(n => n.props.testID === 'offer-summary')[0])).toContain('3 days free, then £10.00 / month');
        expect(mockStart).not.toHaveBeenCalled();
        expect(mockAsk).not.toHaveBeenCalled();
    } finally { jest.useRealTimers(); }
});

test.each([['a store account that already used its trial', 1], ['an unknown answer from the store', 0]] as const)('%s sees no trial', async (_who, status) => {
    const starter = pkg('starter', 'monthly', 10, TRIAL);
    mockPackages = [{ ...starter, product: verifiedProduct(starter.product, status) }];
    await render();
    expect(trialStep('today')).toBeUndefined();
    expect(all()).not.toMatch(/trial|days free/i);
});

test('a grey block holds the price\u2019s place while plans load, and goes when they arrive', async () => {
    let answer!: (value: unknown) => void;
    mockApi.request.mockImplementation(() => new Promise(resolve => { answer = resolve; }));
    await render();
    const block = () => root.container.queryAll(n => n.props.testID === 'price-placeholder');
    expect(block()).toHaveLength(1);
    expect(bigPrice()).toBeUndefined();
    await act(async () => answer(CATALOG));
    expect(block()).toHaveLength(0);
    expect(bigPrice()).toBeDefined();
});

test('price, renewal and how to cancel stay in the panel with the buy button; the other notes scroll with the plans', async () => {
    await render();
    const panel = textOf(root.container.queryAll(n => n.props.testID === 'offer-summary')[0]);
    expect(panel).toContain('£100.00');
    expect(panel).toContain(t('paywallOffer.renewal'));
    for (const note of [t('paywallOffer.noRollover'), t('paywallOffer.secure', { store: 'Apple' })]) {
        expect(panel).not.toContain(note);
        expect(all()).toContain(note);
    }
});

test('trial confirmation never promises an immediate grant and paid confirmations stay unchanged', () => {
    expect(purchaseOutcomeText({ kind: 'subscribed', trial: true })).toBe('Plan active. Plan credits start at the first paid renewal.');
    expect(purchaseOutcomeText({ kind: 'subscribed' })).toContain('New credits can take a moment to appear.');
});
