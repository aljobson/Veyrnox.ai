import { requestOffer, setOfferAccess } from '../src/lib/paywallPrompt';
import * as handoff from '../src/lib/offerDismissal';
import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { PaywallPrompt } from '../src/components/PaywallPrompt';
import Credits from '../src/app/(app)/credits';
import { bindCacheUser, getCacheUser, wipeCache } from '../src/lib/appCache';
import { publishBalance } from '../src/lib/balanceEvents';
import { getPurchaseSnapshot, startPurchase } from '../src/billing/storePurchaseStore';
import { acceptOffer } from '../src/billing/acceptedOffer';
import { playError, playSelection, playSuccess } from '../src/lib/haptics';
import { useAnnouncement } from '../src/lib/useAnnouncement';
import { LEGAL_LINKS } from '../src/lib/account';
import { setLocaleFromDevice, t } from '../src/lib/i18n';
const pkg = (id: string, product: string, price: number) => ({ identifier: id, product: { identifier: product, title: id, price, priceString: `£${price}.00`, currencyCode: 'GBP' } });
const packs = [pkg('small', 'ai.veyrnox.credits.156', 10), pkg('medium', 'ai.veyrnox.credits.392', 25), pkg('best', 'ai.veyrnox.credits.1177', 70)];
const plans = [pkg('starter', 'ai.veyrnox.generation.starter.monthly', 10), pkg('annual', 'ai.veyrnox.generation.starter.annual', 100)];
let mockBalance = 0, mockGeneration = 1, mockPath = '/', mockCreated = new Date().toISOString(), mockSubscription: unknown = null;
const mockPush = jest.fn();
const mockBegin = () => { const gen = mockGeneration, user = getCacheUser(); return { gen, user: user ?? null, tokens: {} as any, current: () => gen === mockGeneration && user === getCacheUser() }; };
const mockApi = { getBalance: jest.fn(async () => ({ balance: mockBalance, free_credits: 0, free_expires_at: null })), request: jest.fn(async (path: string) => {
    if (path === '/api/v1/account') return { created_at: mockCreated };
    if (path.startsWith('/api/credit-packs')) return { packs: [156,392,1177].map(credits => ({ store_product_id: `ai.veyrnox.credits.${credits}`, credits })) };
    if (path === '/api/v1/subscriptions') return { subscription: mockSubscription };
    // The server's plan list: no trial, and each listed Starter cadence grants its credits.
    return { trial_days: 0, plans: [{ id: 'starter-monthly', credits: 200, billing_interval: 'month' }, { id: 'starter-yearly', credits: 2400, billing_interval: 'year' }] };
}) };
const mockBilling = { status: 'ready', chargedPacks: [] as any[], checkChargedPacks: jest.fn(), canPurchase: true, canRestore: true, salesOpen: true, paidAccess: false, generationActive: false,
    generationSource: null as 'store' | 'web' | 'both' | 'complimentary' | null, generationPeriodEnd: null as string | null,
    generationPurchaseReady: true, generationAccessResolved: true, refreshSales: jest.fn(async () => true), refreshGenerationAccess: jest.fn(async () => false),
    retryOfferings: jest.fn(), managementURL: null as string | null,
    offerings: { all: { credits: { availablePackages: packs }, generation: { availablePackages: plans } } },
    purchase: jest.fn(), restore: jest.fn(async () => true) };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, generation: mockGeneration, beginSessionTask: mockBegin }) }));
jest.mock('../src/billing/BillingProvider', () => ({ useBilling: () => mockBilling }));
jest.mock('../src/lib/firstRunPending', () => ({ useFirstRunPending: () => false }));
jest.mock('../src/lib/haptics', () => ({ playImpact: jest.fn(), playSelection: jest.fn(), playSuccess: jest.fn(), playError: jest.fn() }));
jest.mock('../src/lib/useAnnouncement', () => ({ ...jest.requireActual('../src/lib/useAnnouncement'), useAnnouncement: jest.fn() }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: async () => [] }));
jest.mock('expo-router', () => ({ usePathname: () => mockPath, useRouter: () => ({ push: mockPush }), router: { push: mockPush },
    Stack: { Screen: () => null }, Link: ({ children }: any) => children, useFocusEffect: (fn: any) => require('react').useEffect(fn, [fn]) }));
jest.mock('../src/components/VeyCharacter', () => ({ VeyCharacter: ({ mood, interactive }: any) => {
    const { Pressable } = require('react-native'); return <Pressable accessibilityRole={interactive ? 'button' : undefined} accessibilityLabel="Vey" testID={`vey-${mood}`} />;
} }));
jest.mock('../src/components/VeyCardPeek', () => ({ VeyCardPeek: () => null, peekRoom: () => 0 }));
void [RN.Modal, RN.Pressable, RN.Text, RN.View, RN.ScrollView];
let root: Root, serial = 0;
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
const textOf = (node: TestInstance): string => node.props.accessibilityElementsHidden ? '' : node.children.map(c => typeof c === 'string' ? c : textOf(c)).join('');
const text = () => textOf(root.container);
const nodes = (role: string) => root.container.queryAll(n => n.props.accessibilityRole === role);
const button = (label: string) => nodes('button').find(n => n.props.accessibilityLabel === label)!;
const mood = (value: string) => root.container.queryAll(n => n.props.testID === `vey-${value}`).length > 0;
async function click(node: TestInstance) { expect(node).toBeDefined(); await act(async () => node.props.onClick?.({ nativeEvent: {}, currentTarget: 1, target: 1 })); }
async function press(label: string) { await click(button(label)); }
async function mount(pressCreate = true) { await act(async () => root.render(<PaywallPrompt />));
    setOfferAccess(true); // Exercise the credit sheet for existing subscribers.
    if (pressCreate) await act(async () => requestOffer('image', { balance: mockBalance, price: mockBalance + 1 }));
}
async function balance(value: number) { mockBalance = value; await act(async () => publishBalance(getCacheUser()!, value)); }
const buy = () => nodes('button').find(n => n.props.accessibilityLabel?.startsWith('Buy ') || n.props.accessibilityLabel?.startsWith('Start '))!;
const tick = async (ms: number) => { await act(async () => jest.advanceTimersByTimeAsync(ms)); };
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); jest.clearAllMocks(); setLocaleFromDevice(['en']);
    await wipeCache(); await bindCacheUser(`paywall-${++serial}`); mockGeneration++; mockBalance = 0; mockPath = '/'; mockCreated = new Date().toISOString(); mockSubscription = null;
    mockBilling.status = 'ready'; mockBilling.canPurchase = true; mockBilling.canRestore = true; mockBilling.salesOpen = true; mockBilling.paidAccess = false; mockBilling.managementURL = null;
    mockBilling.generationSource = null; mockBilling.generationPeriodEnd = null;
    mockBilling.offerings = { all: { credits: { availablePackages: packs }, generation: { availablePackages: plans } } };
    mockBilling.purchase.mockReset().mockResolvedValue('cancelled');
    mockBilling.restore.mockReset().mockResolvedValue(true);
    mockApi.getBalance.mockReset().mockImplementation(async () => ({ balance: mockBalance, free_credits: 0, free_expires_at: null }));
    jest.spyOn(RN.AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); await wipeCache(); jest.clearAllTimers(); jest.useRealTimers(); jest.restoreAllMocks(); });
test('depleted shows store prices, best radio, interactive Vey, selection and an in-place purchase', async () => {
    await mount(); expect(text()).toContain(t('credits.paywall.emptyTitle')); expect(mood('worried')).toBe(true); expect(button('Vey')).toBeDefined();
    const radios = nodes('radio'); expect(radios).toHaveLength(3); expect(radios[2].props.accessibilityState.checked).toBe(true);
    expect(text()).toContain('£70.00'); await click(radios[0]); expect(playSelection).toHaveBeenCalledTimes(1);
    expect(nodes('radio')[0].props.accessibilityState.checked).toBe(true); expect(mood('hop')).toBe(true);
    await click(buy()); expect(mockBilling.purchase).toHaveBeenCalledWith(packs[0], expect.objectContaining({ kind: 'purchase' }), expect.objectContaining({ kind: 'pack', grant: 156 })); expect(mockPush).not.toHaveBeenCalled();
    expect(text()).toContain(t('credits.cancelled')); expect(mood('worried')).toBe(true); expect(button(t('credits.paywall.later'))).toBeDefined();
});
test('a pack without per-transaction proof is held as pending: no clap, no success sound, no credited line', async () => {
    await mount(); mockBilling.purchase.mockImplementation(async () => { mockBalance = 1571; return 'purchased'; });
    await click(buy()); await tick(2000);
    expect(mood('clap')).toBe(false); expect(playSuccess).not.toHaveBeenCalled();
    expect(useAnnouncement).not.toHaveBeenCalledWith(t('credits.added', { balance: 1571 }), expect.anything());
    expect(text()).toContain(t('credits.pending'));
});
async function planTab() { await click(nodes('tab').find(n => n.props.accessibilityLabel === t('credits.paywall.planTab'))!); }
test('success announces, claps then cheers for 1.5s, suppresses first/low and ignores the retained outcome next cycle', async () => {
    await mount(); await planTab(); mockBilling.purchase.mockImplementation(async () => { mockBalance = 1571; return 'purchased'; });
    await click(buy()); expect(mood('clap')).toBe(true); expect(playSuccess).toHaveBeenCalledTimes(1);
    expect(useAnnouncement).toHaveBeenCalledWith(t('credits.subscriptions.started'), { onMount: true });
    await tick(700); expect(mood('cheer')).toBe(true); await tick(799); expect(button(t('credits.paywall.later'))).toBeDefined();
    await tick(1); expect(nodes('radio')).toHaveLength(0); await balance(5); expect(nodes('radio')).toHaveLength(0);
    await balance(0); expect(nodes('radio')).toHaveLength(0); await mount(); expect(mood('worried')).toBe(true); expect(text()).not.toContain(t('credits.subscriptions.started'));
    await tick(2000); expect(nodes('radio')).toHaveLength(3); expect(playSuccess).toHaveBeenCalledTimes(1);
});
test('Reduce Motion announces success and closes immediately', async () => {
    jest.spyOn(RN.AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await mount(); await planTab(); mockBilling.purchase.mockImplementation(async () => { mockBalance = 1571; return 'purchased'; });
    await click(buy()); expect(useAnnouncement).toHaveBeenCalledWith(t('credits.subscriptions.started'), { onMount: true });
    expect(playSuccess).toHaveBeenCalledTimes(1); expect(nodes('radio')).toHaveLength(0);
});
test.each(['error', 'sales_closed'])('%s shows existing feedback and worried Vey', async error => {
    await mount(); mockBilling.purchase.mockImplementation(async () => { if (error === 'sales_closed') mockBilling.canPurchase = false; throw Error(error); });
    await click(buy()); expect(mood('worried')).toBe(true); expect(playError).toHaveBeenCalledTimes(1);
    expect(text()).toContain(t(error === 'error' ? 'credits.error' : 'credits.notOpen'));
    if (error === 'sales_closed') expect(buy().props.accessibilityState.disabled).toBe(true);
    expect(button(t('credits.restore')).props.accessibilityState.disabled).toBe(false);
});
test('restore presents localized progress until the store finishes', async () => {
    const restoring = deferred<boolean>(); mockBilling.restore.mockReturnValue(restoring.promise);
    await mount(); await press(t('credits.restore'));
    expect(root.container.queryAll(n => n.props.testID === 'purchase-state-restoring')).toHaveLength(1);
    expect(text()).toContain(t('projectDocument.restoring'));
    expect(button(t('credits.restore')).props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    await act(async () => restoring.resolve(true));
    expect(root.container.queryAll(n => n.props.testID === 'purchase-state-restoring')).toHaveLength(0);
});
test.each(['empty', 'loading'])('%s store keeps recovery, legal and fallback actions', async mode => {
    if (mode === 'empty') mockBilling.offerings.all = {} as any; else mockBilling.status = 'loading';
    await mount(); expect(nodes('radio')).toHaveLength(0); expect(buy()).toBeUndefined(); expect(text()).not.toContain('£');
    expect(root.container.queryAll(n => n.props.testID === `purchase-state-${mode === 'empty' ? 'unavailable' : 'loading'}`)).toHaveLength(1);
    expect(button(t('credits.paywall.allOptions'))).toBeDefined(); expect(button(t('credits.paywall.later'))).toBeDefined(); expect(button(t('credits.restore'))).toBeDefined();
    expect(nodes('link')).toHaveLength(2);
    if (mode === 'empty') {
        await press(t('credits.hardPaywall.retry'));
        expect(mockBilling.retryOfferings).toHaveBeenCalledTimes(1);
        expect(mockBilling.refreshSales).toHaveBeenCalledTimes(2);
    } else expect(button(t('credits.hardPaywall.retry'))).toBeUndefined();
});
test('billing-off builds explain that purchases are unavailable without dead retry or restore actions', async () => {
    mockBilling.status = 'off'; mockBilling.canPurchase = false; mockBilling.canRestore = false; mockBilling.offerings = null as any;
    await mount();
    expect(text()).toContain(t('billing.paywall.unavailableBuild'));
    expect(button(t('credits.hardPaywall.retry'))).toBeUndefined();
    expect(button(t('credits.restore'))).toBeUndefined();
    expect(nodes('link')).toHaveLength(2);
});
test('an existing subscriber with no packs sees active status and the provider management action', async () => {
    mockBilling.paidAccess = true; mockBilling.generationActive = true; mockBilling.generationSource = 'store';
    mockBilling.generationPeriodEnd = '2026-11-27T00:00:00Z'; mockBilling.managementURL = 'https://apps.apple.com/account/subscriptions';
    mockSubscription = { id: '11111111-1111-1111-1111-111111111111', plan_id: 'starter-monthly', status: 'active', price_usd_cents: 999,
        credits: 200, current_period_end: '2026-11-27T00:00:00Z', cancel_at_period_end: false, started_at: '2026-10-27T00:00:00Z', ended_at: null, end_reason: null };
    mockBilling.offerings.all.credits.availablePackages = [];
    await mount();
    expect(text()).toContain(t('credits.subscriptions.active'));
    expect(text()).toContain(t('creditsPage.periodEnd', { date: 'Nov 27, 2026' }));
    expect(button(t('credits.hardPaywall.retry'))).toBeUndefined();
    expect(root.container.queryAll(n => n.props.testID === 'purchase-state-unavailable')).toHaveLength(0);
    const manage = root.container.queryAll(n => n.props.accessibilityRole === 'link' && n.props.accessibilityLabel === t('billing.paywall.manageStore'));
    expect(manage).toHaveLength(1);
    // The phone's own subscriptions screen, never a web page that asks for an Apple sign-in.
    const openURL = jest.spyOn(RN.Linking, 'openURL').mockResolvedValue(undefined);
    await click(manage[0]);
    expect(openURL).toHaveBeenCalledWith('https://apps.apple.com/account/subscriptions');
    openURL.mockRestore();
});
test('Publish-only access does not masquerade as an AI Generation subscription', async () => {
    mockBilling.paidAccess = true; mockBilling.generationActive = false; mockBilling.offerings.all.credits.availablePackages = [];
    await mount();
    expect(text()).not.toContain(t('credits.subscriptions.active'));
    expect(nodes('radio')).toHaveLength(1);
});
test('plans toggle opens on yearly Starter, with renewal and expiry terms without a never-expire line', async () => {
    await mount(); await click(nodes('tab').find(n => n.props.accessibilityLabel === t('credits.paywall.planTab'))!);
    expect(nodes('radio')).toHaveLength(1); expect(nodes('radio')[0].props.accessibilityState.checked).toBe(true);
    expect(text()).toContain(t('credits.paywall.emptyTitle'));
    expect(text()).not.toContain(t('credits.paywall.emptyBody'));
    expect(text()).toContain('Renews automatically'); expect(text()).toContain(t('creditsPage.yearlyExpiry'));
    expect(text()).not.toContain(t('credits.paywall.packsNeverExpire')); expect(text()).not.toContain('Credits never expire');
    await click(buy()); expect(mockBilling.purchase).toHaveBeenCalledWith(plans[1], expect.objectContaining({ kind: 'purchase' }), expect.objectContaining({ kind: 'generation', grant: 2400 }));
});
test.each(['generation-active', 'missing'])('plans toggle is absent for %s access/catalog', async kind => {
    if (kind === 'generation-active') { mockBilling.paidAccess = true; mockBilling.generationActive = true; }
    else mockBilling.offerings.all.generation.availablePackages = [];
    await mount(); expect(nodes('tab')).toHaveLength(0);
});
test('store blocks dismissal and every control; confirmation allows dismissal and Credits shares its lock and outcome', async () => {
    const native = deferred<string>(); mockBilling.purchase.mockReturnValue(native.promise); await mount(); await click(buy());
    expect(getPurchaseSnapshot().phase).toBe('store');
    expect(button(t('credits.paywall.later')).props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    for (const radio of nodes('radio')) expect(radio.props.accessibilityState.disabled).toBe(true);
    await press(t('credits.paywall.later')); expect(nodes('radio')).toHaveLength(3);
    const close = root.container.queryAll(n => typeof n.props.onRequestClose === 'function')[0];
    await act(async () => close.props.onRequestClose()); expect(nodes('radio')).toHaveLength(3);
    const escape = root.container.queryAll(n => typeof n.props.onAccessibilityEscape === 'function')[0];
    await act(async () => escape.props.onAccessibilityEscape()); expect(nodes('radio')).toHaveLength(3);
    await act(async () => native.resolve('purchased')); expect(getPurchaseSnapshot().phase).toBe('confirming');
    expect(button(t('credits.paywall.later')).props.accessibilityState).toMatchObject({ disabled: false, busy: false });
    await press(t('credits.paywall.later')); expect(nodes('radio')).toHaveLength(0);
    await act(async () => root.render(<Credits />));
    expect(getPurchaseSnapshot().phase).toBe('confirming'); expect(button(t('credits.restore')).props.accessibilityState.disabled).toBe(true);
    const pack = button(`${t('pricing.packs.buy')}, 156 credits, £10.00`); expect(pack.props.accessibilityState.disabled).toBe(true); await click(pack); expect(mockBilling.purchase).toHaveBeenCalledTimes(1);
    mockBalance = 1571; await tick(2000); expect(text()).toContain(t('credits.pending'));
    expect(text()).not.toContain(t('credits.added', { balance: 1571 }));
});
test('dismissing a slow preparation never calls native purchase', async () => {
    await mount(); const baseline = deferred<any>(); mockApi.getBalance.mockReturnValue(baseline.promise);
    await click(buy()); await click(buy()); expect(getPurchaseSnapshot().phase).toBe('preparing');
    await press(t('credits.paywall.later')); await act(async () => baseline.resolve({ balance: 0 }));
    expect(mockBilling.purchase).not.toHaveBeenCalled();
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'idle', outcome: null });
    await act(async () => root.render(<Credits />));
    expect(text()).not.toContain(t('credits.cancelled'));
});
test('slow preflight keeps Not now disabled and busy until the request fails', async () => {
    const preflight = deferred<void>();
    mockBilling.purchase.mockImplementation(async () => {
        await preflight.promise;
        throw new Error('request_timeout');
    });
    await mount(); await click(buy());
    expect(getPurchaseSnapshot().phase).toBe('store');
    await tick(5000);
    expect(button(t('credits.paywall.later')).props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    await press(t('credits.paywall.later'));
    expect(nodes('radio')).toHaveLength(3);
    await act(async () => preflight.resolve());
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'error' } });
    expect(button(t('credits.paywall.later')).props.accessibilityState).toMatchObject({ disabled: false, busy: false });
    expect(text()).toContain(t('credits.error'));
    await press(t('credits.paywall.later'));
    expect(nodes('radio')).toHaveLength(0);
});
test.each([['new', 0], ['new', 1], ['old', 0], ['old', 1]] as const)('%s account legal link %s closes, pushes exact route, suppresses return but allows next zero cycle', async (age, index) => {
    if (age === 'old') mockCreated = '2020-01-01T00:00:00Z'; await mount();
    await click(nodes('link').find(n => n.props.accessibilityLabel === t(LEGAL_LINKS[index].labelKey))!);
    expect(nodes('radio')).toHaveLength(0); expect(mockPush).toHaveBeenCalledWith(LEGAL_LINKS[index].route);
    mockPath = LEGAL_LINKS[index].route; await mount(false); mockPath = '/'; await mount(false); expect(nodes('radio')).toHaveLength(0);
    await balance(100); await balance(0); expect(nodes('radio')).toHaveLength(0); await mount(); expect(nodes('radio')).toHaveLength(3); expect(mood('worried')).toBe(true);
});
test.each([0, 5, 100])('no automatic offer at balance %i or on spend', async amount => {
    mockBalance = amount;
    await mount(false); await tick(2000); await balance(0);
    expect(nodes('radio')).toHaveLength(0);
    await mount(); expect(nodes('radio')).toHaveLength(3);
    await press(t('credits.paywall.later')); await balance(4); expect(nodes('radio')).toHaveLength(0);
});
test('new session at zero can open depleted and a previous Credits purchase outcome is ignored', async () => {
    mockBalance = 100; mockPath = '/credits'; await mount(false);
    mockBilling.purchase.mockResolvedValue('purchased');
    const result = startPurchase({ kind: 'plan', pkg: plans[0] as any, accepted: acceptOffer(plans[0] as any, 'generation', 200)! }, { api: mockApi as any, billing: mockBilling, beginSessionTask: mockBegin });
    if (typeof result === 'string') throw Error(result); await act(async () => result.completion);
    mockPath = '/'; mockBalance = 0; await balance(0); await mount(); expect(mood('worried')).toBe(true); await tick(2000); expect(nodes('radio')).toHaveLength(3);
    await balance(100); await press(t('credits.paywall.later'));
    const owner = getCacheUser()!;
    await act(async () => { await wipeCache(); mockBalance = 0; await bindCacheUser(owner); mockGeneration++; });
    await mount(); expect(mood('worried')).toBe(true);
});

test.each([...LEGAL_LINKS.slice(0, 2).map(link => link.route), '/credits'])('%s leaves no suspended chat on return', async path => {
    await mount();
    const dismiss = root.container.queryAll(n => n.props.onDismiss && n.props.onRequestClose)[0].props;
    const resume = jest.fn();
    const stop = handoff.afterOfferDismissal(resume);
    const dismissal = jest.spyOn(handoff, 'offerDismissed');
    try {
        const link = LEGAL_LINKS.find(item => item.route === path);
        if (link) await click(nodes('link').find(n => n.props.accessibilityLabel === t(link.labelKey))!);
        else await press(t('credits.paywall.allOptions'));
        expect(mockPush).toHaveBeenLastCalledWith(path);
        await act(async () => dismiss.onDismiss());
        expect(dismissal).not.toHaveBeenCalled();
        mockPath = path;
        await mount(false);
        mockPath = '/';
        await mount(false);
        expect(nodes('radio')).toHaveLength(0);
        handoff.offerDismissed();
        expect(resume).not.toHaveBeenCalled();
    } finally { dismissal.mockRestore(); stop(); }
});

test('Not now resumes the suspended chat exactly once after native dismissal', async () => {
    await mount();
    const dismiss = root.container.queryAll(n => n.props.onDismiss && n.props.onRequestClose)[0].props;
    const resume = jest.fn();
    const stop = handoff.afterOfferDismissal(resume);
    try {
        await press(t('credits.paywall.later'));
        expect(resume).not.toHaveBeenCalled();
        await act(async () => dismiss.onDismiss());
        expect(resume).toHaveBeenCalledTimes(1);
    } finally { stop(); }
});
