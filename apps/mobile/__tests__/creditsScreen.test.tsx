import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import Credits from '../src/app/(app)/credits';
import { publishBalance } from '../src/lib/balanceEvents';
import { ApiError } from '../src/lib/api';
import { planName } from '../src/lib/creditOffers';
import { bindCacheUser, getCacheUser, wipeCache } from '../src/lib/appCache';
import { setLocaleFromDevice, t } from '../src/lib/i18n';
import { markOffline, markOnline } from '../src/lib/network';
const pkg = (id: string, product: string, price: number) => ({ identifier: id, product: { identifier: product, title: id, price, priceString: `£${price}.00`, currencyCode: 'GBP', pricePerMonthString: '£8.33' } });
const monthly = pkg('monthly', 'ai.veyrnox.generation.starter.monthly', 10), annual = pkg('annual', 'ai.veyrnox.generation.starter.annual', 100);
const baseRow = { id: '11111111-1111-1111-1111-111111111111', plan_id: 'starter-monthly', status: 'active', credits: 200, price_usd_cents: 999, current_period_end: '2026-11-27T00:00:00Z', cancel_at_period_end: false, started_at: '2026-10-27T00:00:00Z', ended_at: null, end_reason: null };
let mockRow: any = null;
let mockBalance = { balance: 1234, free_credits: 20, free_expires_at: '2026-11-01T00:00:00Z' };
const mockPost = jest.fn();
const mockPlansOk = async (): Promise<unknown> => ({ trial_days: 0, plans: [{ id: 'starter-monthly', credits: 200, billing_interval: 'month' }, { id: 'starter-yearly', credits: 200, billing_interval: 'year' }] });
let mockPlans = mockPlansOk;
const mockApi = { getBalance: jest.fn(async () => mockBalance), request: jest.fn(async (path: string, init?: RequestInit) => {
    if (init?.method === 'POST') return mockPost(path, init);
    if (path.startsWith('/api/credit-packs')) return { packs: [156,392,1177].map(credits => ({ store_product_id: `ai.veyrnox.credits.${credits}`, credits })) };
    if (path === '/api/v1/subscriptions') return { subscription: mockRow };
    return mockPlans();
}) };
const mockBilling = { status: 'ready', chargedPacks: [] as any[], checkChargedPacks: jest.fn(), salesOpen: true, canPurchase: true, canRestore: true, refreshSales: jest.fn(), generationActive: false, generationAccessResolved: true, generationPurchaseReady: true,
    activeProductIds: [] as string[], managementURL: null, offerings: { all: { generation: { availablePackages: [monthly, annual] }, credits: { availablePackages: [pkg('pack', 'ai.veyrnox.credits.156', 10), pkg('large', 'ai.veyrnox.credits.1177', 70)] } } },
    purchase: jest.fn(), restore: jest.fn(), refreshGenerationAccess: jest.fn(), retryOfferings: jest.fn(),
};
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, generation: 0, beginSessionTask: () => {
    const owner = require('../src/lib/appCache').getCacheUser();
    return { gen: 0, user: owner, current: () => owner === require('../src/lib/appCache').getCacheUser() };
} }) }));
jest.mock('../src/billing/BillingProvider', () => ({ useBilling: () => mockBilling }));
jest.mock('expo-router', () => ({ Link: ({ children }: any) => children, Stack: { Screen: (props: any) => { (globalThis as any).__stackTitle = props.options?.title; return null; } }, router: { push: jest.fn() }, useFocusEffect: (fn: any) => require('react').useEffect(fn, [fn]) }));
jest.mock('../src/components/VeyCardPeek', () => ({ VeyCardPeek: () => null, peekRoom: () => 0 }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: async () => [] }));
void [RN.View, RN.Text, RN.Pressable, RN.ScrollView, RN.ActivityIndicator];
let root: Root, serial = 0;
let mockInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const textOf = (node: TestInstance): string => node.props.accessibilityElementsHidden ? '' : node.children.map(c => typeof c === 'string' ? c : textOf(c)).join('');
const text = () => textOf(root.container);
// The plan button names the chosen plan, price and period (the gate's own words).
const planCta = (interval: 'month' | 'year', price: string) => t(interval === 'year' ? 'paywallOffer.ctaYearly' : 'paywallOffer.ctaMonthly', { plan: planName('starter'), price });
const controls = (label: string) => root.container.queryAll(n => n.props.accessibilityLabel === label && n.props.accessibilityRole === 'button');
async function click(node: TestInstance) { await act(async () => node.props.onClick({ nativeEvent: {}, currentTarget: 1, target: 1 })); }
async function press(label: string) { const nodes = controls(label); expect(nodes).toHaveLength(1); await click(nodes[0]); }
async function mount() { await act(async () => root.render(<SafeAreaInsetsContext.Provider value={mockInsets}><Credits /></SafeAreaInsetsContext.Provider>)); }
async function cancel(label = t('creditsPage.cancel')) {
    await press(label);
    expect(controls(t('creditsPage.confirm'))[0].props.accessibilityState.disabled).toBe(true);
    await click(root.container.queryAll(n => n.props.accessibilityRole === 'checkbox')[0]);
    await press(t('creditsPage.confirm'));
}
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; setLocaleFromDevice(['en']); markOnline();
    mockInsets = { top: 0, right: 0, bottom: 0, left: 0 };
    await wipeCache(); await bindCacheUser(`credits-${++serial}`); root = createRoot();
    mockRow = null; mockPlans = mockPlansOk; mockBalance = { balance: 1234, free_credits: 20, free_expires_at: '2026-11-01T00:00:00Z' };
    mockApi.getBalance.mockReset().mockImplementation(async () => mockBalance); mockApi.request.mockClear(); mockPost.mockReset();
    mockBilling.status = 'ready'; mockBilling.salesOpen = true; mockBilling.canPurchase = true; mockBilling.canRestore = true; mockBilling.refreshSales.mockClear(); mockBilling.retryOfferings.mockClear();
    mockBilling.offerings = { all: { generation: { availablePackages: [monthly, annual] }, credits: { availablePackages: [pkg('pack', 'ai.veyrnox.credits.156', 10), pkg('large', 'ai.veyrnox.credits.1177', 70)] } } };
    mockBilling.generationActive = false; mockBilling.activeProductIds = []; mockBilling.offerings.all.generation.availablePackages = [monthly, annual];
    mockBilling.purchase.mockReset().mockResolvedValue('purchased'); mockBilling.restore.mockReset().mockResolvedValue(undefined); mockBilling.refreshGenerationAccess.mockReset().mockResolvedValue(false);
});
afterEach(async () => { await act(async () => root.unmount()); await wipeCache(); markOnline(); jest.restoreAllMocks(); });
test('renders balance, free-credit expiry, store cards and no per-credit price', async () => {
    await mount(); expect(text()).toContain('1,234'); expect(text()).toContain('20 credits'); expect(text()).toContain('Nov 1, 2026');
    expect(text()).toContain('Best value'); expect(text()).toContain('£70.00'); expect(text()).not.toMatch(/per credit|\/ credit/i);
});
test('Credits keeps every purchase surface inside landscape physical edges', async () => {
    mockInsets = { top: 0, right: 59, bottom: 21, left: 59 };
    await mount();
    const page = root.container.queryAll(node => node.props.contentInsetAdjustmentBehavior === 'automatic')[0];
    expect(RN.StyleSheet.flatten(page.props.contentContainerStyle)).toMatchObject({ paddingLeft: 75, paddingRight: 75, paddingBottom: 61 });
});
test('switching cadence keeps the same tier selected and names its new price; the grey fallback never shows', async () => {
    await mount();
    await click(root.container.queryAll(n => n.props.accessibilityRole === 'tab' && textOf(n) === 'Monthly')[0]);
    expect(controls(planCta('month', '£10.00'))[0].props.accessibilityState.disabled).toBe(false);
    await click(root.container.queryAll(n => n.props.accessibilityRole === 'tab' && textOf(n).startsWith('Yearly'))[0]);
    expect(controls(t('credits.subscriptions.continue'))).toHaveLength(0);
    expect(controls(planCta('year', '£100.00'))[0].props.accessibilityState.disabled).toBe(false);
    expect(text()).toContain('Renews automatically');
    const radios = root.container.queryAll(n => n.props.accessibilityRole === 'radio'); expect(radios).toHaveLength(1);
    expect(textOf(radios[0])).toContain('£100.00'); expect(radios[0].props.accessibilityState.checked).toBe(true);
    expect(mockBilling.purchase).not.toHaveBeenCalled();
    await press(planCta('year', '£100.00'));
    expect(mockBilling.purchase).toHaveBeenCalledWith(annual, expect.objectContaining({ kind: 'purchase' }), expect.objectContaining({ kind: 'generation', grant: 200 }));
});

test('the plan button centres its label in English too, so a wrapped label at the largest text size stays centred', async () => {
    await mount();
    const labels = root.container.queryAll(n => n.props.children === planCta('year', '£100.00') && n.props.style !== undefined);
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.some(n => RN.StyleSheet.flatten(n.props.style)?.textAlign === 'center')).toBe(true);
});
test.each([monthly, annual])('single cadence $identifier hides tabs and remains buyable', async plan => {
    mockBilling.offerings.all.generation.availablePackages = [plan]; await mount();
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'tab')).toHaveLength(0);
    await press(planCta(plan === annual ? 'year' : 'month', plan.product.priceString)); expect(mockBilling.purchase).toHaveBeenCalledWith(plan,expect.objectContaining({ kind: 'purchase' }), expect.objectContaining({ kind: 'generation', grant: 200 }));
});
test.each(['pending','flagged','active','past_due','ended'])('status %s is independent of generationActive', async status => {
    mockRow = { ...baseRow, status, end_reason: status === 'ended' ? 'cancelled_cooling_off' : null }; await mount();
    expect(text()).toContain(t(`creditsPage.status.${status}`)); expect(text()).toContain('Credits each month: 200');
    if (status === 'ended') expect(text()).toContain(t('creditsPage.checkRefund'));
});
test('other ended rows are hidden', async () => { mockRow = { ...baseRow, status: 'ended', end_reason: 'expired' }; await mount(); expect(text()).not.toContain('Credits each month:'); });
test('Stripe row remains cancellable with a flagged store product; success retains the ended refund card beside offers', async () => {
    mockRow = { ...baseRow }; mockBilling.activeProductIds = [annual.product.identifier];
    mockPost.mockImplementation(async () => { mockRow = { ...baseRow, status: 'ended', end_reason: 'cancelled_cooling_off' }; return { ok: true, mode: 'cooling_off', pending: true }; });
    await mount(); await cancel();
    expect(text()).toContain(t('creditsPage.refundPending')); expect(text()).toContain(t('creditsPage.checkRefund')); expect(root.container.queryAll(n => n.props.accessibilityLabel === '£100.00 / year')).not.toHaveLength(0);
    expect(mockBilling.refreshGenerationAccess).toHaveBeenCalledTimes(1);
});
test.each(['active', 'past_due'])('a %s plan billed by a store offers Manage subscription and never our own cancel actions', async status => {
    const url = 'https://apps.apple.com/account/subscriptions';
    const openURL = jest.spyOn(RN.Linking, 'openURL').mockResolvedValue(undefined);
    mockRow = { ...baseRow, status, billed_by: 'store' };
    Object.assign(mockBilling, { generationActive: true, generationSource: 'store', managementURL: url });
    try {
        await mount();
        expect(text()).toContain(t('creditsPage.storeBilled'));
        expect(controls(t('creditsPage.stop'))).toHaveLength(0); expect(controls(t('creditsPage.cancel'))).toHaveLength(0);
        const manage = root.container.queryAll(n => n.props.accessibilityRole === 'link' && n.props.accessibilityLabel === t('credits.manage'));
        expect(manage).toHaveLength(1);
        await click(manage[0]);
        expect(openURL).toHaveBeenCalledWith(url); expect(mockPost).not.toHaveBeenCalled();
    } finally { Object.assign(mockBilling, { generationSource: undefined, managementURL: null }); }
});
test('a store plan with no store page on this phone still says where to change it', async () => {
    mockRow = { ...baseRow, billed_by: 'store' }; await mount();
    expect(text()).toContain(t('creditsPage.storeBilled'));
    expect(controls(t('creditsPage.stop'))).toHaveLength(0); expect(controls(t('creditsPage.cancel'))).toHaveLength(0);
    expect(root.container.queryAll(n => n.props.accessibilityLabel === t('credits.manage'))).toHaveLength(0);
});
test('a plan bought on the website keeps its own cancel actions', async () => {
    mockRow = { ...baseRow, billed_by: 'web' }; await mount();
    expect(text()).not.toContain(t('creditsPage.storeBilled'));
    expect(controls(t('creditsPage.stop'))).toHaveLength(1); expect(controls(t('creditsPage.cancel'))).toHaveLength(1);
});
test('a server that does not say who bills still answers 404, which replaces the actions', async () => {
    mockRow = { ...baseRow }; mockPost.mockRejectedValue(new ApiError(404, 'no_live_subscription')); await mount();
    expect(text()).not.toContain(t('creditsPage.storeBilled')); await cancel(); expect(text()).toContain(t('creditsPage.storeBilled'));
    expect(controls(t('creditsPage.cancel'))).toHaveLength(0); expect(controls(t('creditsPage.stop'))).toHaveLength(0);
});
test.each(['post','access','balance'])('refreshes independent pieces despite %s failure', async failure => {
    mockRow = { ...baseRow }; await mount(); const before = mockApi.getBalance.mock.calls.length;
    mockPost.mockImplementation(async () => {
        mockRow = { ...baseRow, status: 'ended', end_reason: 'cancelled_cooling_off' }; mockBalance = { ...mockBalance, balance: 900 };
        if (failure === 'post') throw new ApiError(503, 'refund_failed', { credits_removed: true });
        return { ok: true, mode: 'cooling_off', pending: true };
    });
    if (failure === 'access') mockBilling.refreshGenerationAccess.mockRejectedValue(new Error('network'));
    if (failure === 'balance') mockApi.getBalance.mockRejectedValue(new Error('network'));
    await cancel();
    expect(text()).toContain(t('creditsPage.status.ended')); expect(mockBilling.refreshGenerationAccess).toHaveBeenCalled();
    expect(mockApi.getBalance.mock.calls.length).toBeGreaterThan(before);
    expect(text()).toContain(failure === 'balance' ? '1,234' : '900');
    if (failure === 'post') expect(text()).toContain(t('creditsPage.retry'));
});
test('top-up updates the mounted focused balance card and refreshes free fields', async () => {
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await mount(); mockBilling.purchase.mockImplementation(async () => { mockBalance = { balance: 1443, free_credits: 30, free_expires_at: '2026-12-01T00:00:00Z' }; return 'purchased'; });
    await press(`${t('pricing.packs.buy')}, 156 credits, £10.00`); expect(text()).toContain('1,443'); expect(text()).toContain('30 credits'); expect(text()).toContain('Dec 1, 2026');
    // Without per-transaction proof from the server a pack is held as pending, never announced as credited.
    expect(announce).toHaveBeenCalledWith(t('credits.pending'));
    expect(announce).not.toHaveBeenCalledWith(t('credits.added', { balance: 1443 }));
});
test('a plan the server hears about late shows its card and credits without leaving the page', async () => {
    mockBilling.purchase.mockResolvedValue('purchased');
    await mount(); await press(planCta('year', '£100.00'));
    expect(text()).toContain('1,234'); expect(text()).not.toContain(t('creditsPage.status.active'));
    mockRow = { ...baseRow, billed_by: 'store' }; mockBalance = { balance: 1284, free_credits: 70, free_expires_at: '2026-12-01T00:00:00Z' };
    Object.assign(mockBilling, { generationActive: true, generationConfirmed: true });
    try {
        await mount();
        expect(text()).toContain('1,284'); expect(text()).toContain('70 credits'); expect(text()).toContain(t('creditsPage.status.active'));
    } finally { Object.assign(mockBilling, { generationConfirmed: undefined }); }
});
test('a plan that was already confirmed when the page opened is read once, not twice', async () => {
    mockRow = { ...baseRow }; Object.assign(mockBilling, { generationActive: true, generationConfirmed: true });
    try {
        await mount();
        expect(mockApi.request.mock.calls.filter(([path]) => path === '/api/v1/subscriptions')).toHaveLength(1);
    } finally { Object.assign(mockBilling, { generationConfirmed: undefined }); }
});
test.each(['pending', 'cancelled'])('a %s pack purchase explains itself once, right under the pack that was pressed', async result => {
    jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    mockBilling.purchase.mockResolvedValue(result);
    await mount(); await press(`${t('pricing.packs.buy')}, 156 credits, £10.00`);
    const order = root.container.queryAll(n => n.props.testID === `purchase-outcome-${result}`
        || (n.props.accessibilityRole === 'button' && /(156|1,?177) credits/.test(String(n.props.accessibilityLabel))))
        .map(n => n.props.testID ?? n.props.accessibilityLabel);
    expect(order).toHaveLength(3);
    expect(order[0]).toContain('156 credits'); expect(order[1]).toBe(`purchase-outcome-${result}`); expect(order[2]).toMatch(/1,?177 credits/);
});
test('a pack outcome from another screen is announced once, although the pack list loads after it', async () => {
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    mockBilling.purchase.mockResolvedValue('pending');
    await mount(); await press(`${t('pricing.packs.buy')}, 156 credits, £10.00`);
    await act(async () => root.unmount()); announce.mockClear();
    root = createRoot(); await mount();
    expect(text()).toContain(t('credits.pending'));
    expect(announce.mock.calls.filter(([said]) => said === t('credits.pending'))).toHaveLength(1);
});
test('restore republishes balance and rereads details', async () => {
    await mount(); mockBilling.restore.mockImplementation(async () => { mockBalance = { ...mockBalance, balance: 1500 }; });
    await press(t('credits.restore')); expect(text()).toContain('1,500');
});
test('restore keeps a labelled in-place progress state until the store finishes', async () => {
    let finish!: (value: boolean) => void;
    mockBilling.restore.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    await mount(); await press(t('credits.restore'));
    expect(root.container.queryAll(n => n.props.testID === 'purchase-state-restoring')).toHaveLength(1);
    expect(text()).toContain(t('projectDocument.restoring'));
    expect(controls(t('credits.restore'))[0].props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    await act(async () => finish(true));
    expect(root.container.queryAll(n => n.props.testID === 'purchase-state-restoring')).toHaveLength(0);
});
test('offline confirmation is disabled and keeping a subscription makes no POST', async () => {
    mockRow = { ...baseRow }; await mount(); await press(t('creditsPage.stop'));
    await click(root.container.queryAll(n => n.props.accessibilityRole === 'checkbox')[0]);
    await act(async () => markOffline()); expect(controls(t('creditsPage.confirm'))[0].props.accessibilityState.disabled).toBe(true);
    await press(t('creditsPage.keep')); expect(mockPost).not.toHaveBeenCalled();
});
test('stopping renewal reports the monthly expiry rule and hides only the stop-renewal action', async () => {
    mockRow = { ...baseRow }; mockPost.mockImplementation(async () => { mockRow = { ...baseRow, cancel_at_period_end: true }; return { ok: true, mode: 'period_end' }; });
    await mount(); await cancel(t('creditsPage.stop'));
    expect(text()).toContain(t('creditsPage.stopSuccess')); expect(text()).toContain(t('creditsPage.stopped'));
    expect(controls(t('creditsPage.stop'))).toHaveLength(0); expect(controls(t('creditsPage.cancel'))).toHaveLength(1);
});
test('subscription_not_found hides actions and preserves the polite outcome when the next read is null', async () => {
    mockRow = { ...baseRow }; mockPost.mockImplementation(async () => { mockRow = null; throw new ApiError(404, 'subscription_not_found'); });
    await mount(); await cancel(); expect(text()).toContain(t('creditsPage.error.subscription_not_found'));
    expect(controls(t('creditsPage.cancel'))).toHaveLength(0);
});
test.each([true, false])('failed subscription read falls back only for generationActive=%s', async active => {
    mockBilling.generationActive = active;
    mockApi.request.mockImplementationOnce(async () => { throw new Error('network'); });
    await mount(); expect(text().includes(t('credits.subscriptions.active'))).toBe(active);
});
test('numeric balance publications preserve the existing free-credit fields', async () => {
    await mount(); const { publishBalance } = require('../src/lib/balanceEvents'), { getCacheUser } = require('../src/lib/appCache');
    await act(async () => publishBalance(getCacheUser(), 1800));
    expect(text()).toContain('1,800'); expect(text()).toContain('20 credits'); expect(text()).toContain('Nov 1, 2026');
});
test('late subscription results from another owner are discarded', async () => {
    let resolve!: (result: any) => void;
    mockApi.request.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    await mount(); await act(async () => bindCacheUser('replacement-owner'));
    await act(async () => resolve({ subscription: baseRow }));
    expect(text()).not.toContain('Credits each month: 200');
});

test('tapping the active cadence preserves selection, renewal terms and Continue', async () => {
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await mount();
    const before = text();
    await click(root.container.queryAll(n => n.props.accessibilityRole === 'tab' && textOf(n).startsWith('Yearly'))[0]);
    expect(text()).toBe(before);
    expect(controls(planCta('year', '£100.00'))[0].props.accessibilityState.disabled).toBe(false);
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'radiogroup')).toHaveLength(1);
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'radio')[0].props.accessibilityState.checked).toBe(true);
    await press(planCta('year', '£100.00')); expect(mockBilling.purchase).toHaveBeenCalledWith(annual, expect.objectContaining({ kind: 'purchase' }), expect.objectContaining({ kind: 'generation', grant: 200 }));
    expect(announce).toHaveBeenCalledWith(t('credits.subscriptions.started'));
});
test('a previously ended cooling-off row shows neutral refund guidance until an action returns a result', async () => {
    mockRow = { ...baseRow, status: 'ended', end_reason: 'cancelled_cooling_off' };
    await mount(); expect(text()).toContain(t('creditsPage.refundStatus'));
    expect(text()).not.toContain(t('creditsPage.refundUnknown'));
    mockPost.mockResolvedValue({ ok: true, mode: 'cooling_off' });
    await cancel(t('creditsPage.checkRefund'));
    expect(text()).toContain(t('creditsPage.refundUnknown'));
    expect(text()).not.toContain(t('creditsPage.refundStatus'));
});
test('a balance publication during the first read keeps its amount and receives the free-credit fields', async () => {
    let resolve!: (result: typeof mockBalance) => void;
    mockApi.getBalance.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    await mount();
    await act(async () => publishBalance(getCacheUser()!, 1800));
    expect(text()).toContain('1,800');
    await act(async () => resolve(mockBalance));
    expect(text()).toContain('1,800'); expect(text()).toContain('20 credits'); expect(text()).toContain('Nov 1, 2026');
    expect(mockApi.getBalance).toHaveBeenCalledTimes(1);
});

test.each([true, false])('restore feedback reflects returned active access=%s', async restored => {
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    mockBilling.restore.mockResolvedValue(restored); await mount(); await press(t('credits.restore'));
    expect(text()).toContain(t(restored ? 'credits.restored' : 'credits.nothingToRestore'));
    expect(text()).not.toContain(t(restored ? 'credits.nothingToRestore' : 'credits.restored'));
    expect(announce).toHaveBeenCalledWith(t(restored ? 'credits.restored' : 'credits.nothingToRestore'));
});
test('restore failure retains the existing error path', async () => {
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    mockBilling.restore.mockRejectedValue(new Error('offline')); await mount(); await press(t('credits.restore'));
    expect(text()).toContain(t('credits.error')); expect(text()).not.toContain(t('credits.restored'));
    expect(announce).toHaveBeenCalledWith(t('credits.error'));
});
test('sales closure is announced once through the shared outcome state', async () => {
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    mockBilling.purchase.mockRejectedValue(new Error('sales_closed')); await mount(); await press(`${t('pricing.packs.buy')}, 156 credits, £10.00`);
    expect(text()).toContain(t('credits.notOpen'));
    expect(announce).toHaveBeenCalledWith(t('credits.notOpen'));
});
test.each(['pending', 'throwAfterPurchase', 'cancelled', 'failed'])('purchase result %s uses the correct feedback', async result => {
    const announce = jest.spyOn(RN.AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    await mount();
    const unsubscribe = result === 'throwAfterPurchase'
        ? require('../src/lib/balanceEvents').subscribeBalance(() => { throw new Error('bookkeeping'); }) : () => {};
    if (result === 'failed') mockBilling.purchase.mockRejectedValue(new Error('store failed'));
    else mockBilling.purchase.mockImplementation(async () => {
        if (result === 'throwAfterPurchase') mockBalance = { ...mockBalance, balance: 1443 };
        return result === 'throwAfterPurchase' ? 'purchased' : result;
    });
    try {
        await press(`${t('pricing.packs.buy')}, 156 credits, £10.00`);
        const key = result === 'cancelled' ? 'credits.cancelled' : result === 'failed' ? 'credits.error' : 'credits.pending';
        expect(text()).toContain(t(key));
        if (key !== 'credits.error') expect(text()).not.toContain(t('credits.error'));
        expect(announce).toHaveBeenCalledWith(t(key));
    } finally { unsubscribe(); }
});

test.each([true, false])('cached {} never reaches BalanceCard; refresh succeeds=%s', async succeeds => {
    const { appStorage } = require('../src/lib/appCache');
    await appStorage.set(`veyrnox.cache.v1.balance.${getCacheUser()}`, JSON.stringify({ savedAt: Date.now(), value: {} }));
    if (!succeeds) mockApi.getBalance.mockRejectedValue(new Error('offline'));
    await mount();
    expect(text()).not.toContain('NaN');
    if (succeeds) expect(text()).toContain('1,234');
    else { expect(text()).toContain('—'); expect(text()).toContain(t('creditsPage.balanceUnavailable')); }
});

test('closed sales retain Restore and still refresh sales on focus', async () => {
    mockBilling.canPurchase = false; await mount();
    expect(mockBilling.refreshSales).toHaveBeenCalled();
    expect(controls(t('credits.restore'))[0].props.accessibilityState.disabled).toBe(false);
    await press(t('credits.restore')); expect(mockBilling.restore).toHaveBeenCalled();
});
test.each(['missing', 'null-products', 'error'])('catalog %s shows unavailable copy without fallback prices', async kind => {
    mockBilling.offerings = (kind === 'missing' ? { current: null, all: {} } : kind === 'error' ? null : {
        all: { credits: { availablePackages: [{ identifier: 'empty', product: null }] }, generation: { availablePackages: [] } },
    }) as any;
    if (kind === 'error') { mockBilling.status = 'unavailable'; mockBilling.canPurchase = false; }
    await mount(); expect(text()).toContain(t('credits.unavailable'));
    expect(text()).not.toContain('£'); expect(text()).not.toContain('$');
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'radio')).toHaveLength(0);
    expect(root.container.queryAll(n => n.props.testID === 'purchase-state-unavailable')).toHaveLength(1);
    expect(text()).not.toContain(t('credits.notOpen'));
});
test('the combined unavailable store state retries offerings and sales once', async () => {
    mockBilling.offerings = { current: null, all: {} } as any;
    await mount(); await press(t('credits.hardPaywall.retry'));
    expect(mockBilling.retryOfferings).toHaveBeenCalledTimes(1);
    expect(mockBilling.refreshSales.mock.calls.length).toBeGreaterThanOrEqual(2);
});
test('billing-off Credits has one honest unavailable state and no dead retry', async () => {
    mockBilling.status = 'off'; mockBilling.canPurchase = false; mockBilling.canRestore = false; mockBilling.offerings = null as any;
    await mount();
    expect(text()).toContain(t('billing.paywall.unavailableBuild'));
    expect(root.container.queryAll(n => n.props.testID === 'purchase-state-unavailable')).toHaveLength(1);
    expect(controls(t('credits.hardPaywall.retry'))).toHaveLength(0);
    expect(text()).not.toContain(t('credits.notOpen'));
    // QA 2026-12-06: no plan or pack headings over nothing when billing is off.
    expect(text()).not.toContain(t('credits.subscriptions.title'));
    expect(text()).not.toContain(t('credits.packs.title'));
});
test('the Credits lead names no other platform\'s store', async () => {
    await mount();
    expect(text()).toContain(t('credits.lead'));
    expect(t('credits.lead')).not.toMatch(/Google Play|App Store/);
});
test('an active Generation subscriber with an empty store sees only the relevant pack message', async () => {
    mockBilling.generationActive = true; mockBilling.offerings = { current: null, all: {} } as any;
    await mount();
    expect(text()).toContain(t('credits.unavailable'));
    expect(text()).not.toContain(t('credits.subscriptions.unavailable'));
});
test('Manage subscription opens the phone\'s own subscriptions screen, never a web page that asks for a sign-in', async () => {
    const url = 'https://apps.apple.com/account/subscriptions';
    const openURL = jest.spyOn(RN.Linking, 'openURL').mockResolvedValue(undefined);
    Object.assign(mockBilling, { generationActive: true, generationSource: 'store', managementURL: url });
    try {
        await mount();
        const manage = root.container.queryAll(n => n.props.accessibilityRole === 'link' && n.props.accessibilityLabel === t('credits.manage'));
        expect(manage).toHaveLength(1);
        await click(manage[0]);
        expect(openURL).toHaveBeenCalledWith(url);
    } finally { Object.assign(mockBilling, { generationSource: undefined, managementURL: null }); }
});
test('a failed plan-credits load shows an error with a retry beside the plan cards; retrying loads the amounts', async () => {
    mockPlans = async () => { throw new Error('offline'); };
    await mount();
    expect(text()).toContain(t('credits.planDetails.failed')); expect(text()).not.toContain('200 creation credits each month');
    // Paid-only: no plan card until the server confirms its grant and that it has no trial.
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'radio')).toHaveLength(0);
    mockPlans = mockPlansOk; await press(t('credits.planDetails.retry'));
    expect(text()).not.toContain(t('credits.planDetails.failed')); expect(text()).toContain('200 creation credits each month');
    expect(root.container.queryAll(n => n.props.accessibilityRole === 'radio').length).toBeGreaterThan(0);
});
test('plan credits show a loading line while the request is open', async () => {
    let answer!: (value: unknown) => void;
    mockPlans = () => new Promise(resolve => { answer = resolve; });
    await mount(); expect(text()).toContain(t('credits.planDetails.loading'));
    await act(async () => answer({ trial_days: 0, plans: [{ id: 'starter-monthly', credits: 200, billing_interval: 'month' }] }));
    expect(text()).not.toContain(t('credits.planDetails.loading')); expect(text()).toContain('200 creation credits each month');
});

test('screen title is Credits while purchases are closed and Buy credits once they are open', async () => {
    mockBilling.canPurchase = false; await mount();
    expect((globalThis as any).__stackTitle).toBe(t('menu.credits'));
    await act(async () => root.unmount()); root = createRoot();
    mockBilling.canPurchase = true; await mount();
    expect((globalThis as any).__stackTitle).toBe(t('pricing.packs.buy'));
});

describe('Pass 3 UI/UX: catalog loading and failure never flicker the store to unavailable', () => {
    const storeWide = () => `${t('credits.subscriptions.unavailable')} ${t('credits.unavailable')}`;
    const planRequests = () => mockApi.request.mock.calls.filter(([path]) => path === '/api/credit-subscription-plans').length;

    test('while the plan list loads, the plan section says so and the store is never called unavailable', async () => {
        mockPlans = () => new Promise(() => undefined);
        await mount();
        expect(text()).toContain(t('credits.planDetails.loading'));
        expect(text()).not.toContain(storeWide());
        expect(text()).toContain('156 credits');
    });

    test('a failed plan list with no credit packs shows the plan notice and its Retry asks again', async () => {
        mockPlans = async () => { throw new ApiError(503, 'unavailable'); };
        mockBilling.offerings.all.credits.availablePackages = [];
        await mount();
        expect(text()).toContain(t('credits.planDetails.failed'));
        expect(text()).not.toContain(storeWide());
        const before = planRequests();
        mockPlans = mockPlansOk;
        // The plan section's Retry comes first; the empty pack section has its own.
        await click(controls(t('credits.planDetails.retry'))[0]);
        expect(planRequests()).toBe(before + 1);
        expect(text()).not.toContain(t('credits.planDetails.failed'));
    });

    test('the store-wide Retry also asks for the plan list again', async () => {
        mockBilling.status = 'unavailable';
        await mount();
        const before = planRequests();
        await press(t('credits.hardPaywall.retry'));
        expect(mockBilling.retryOfferings).toHaveBeenCalledTimes(1);
        expect(planRequests()).toBe(before + 1);
    });
});

// Each charged pack gets the message its kind allows: a store charge is checked, a RevenueCat-only charge is not.
describe('R2: charged packs say only what the app can check', () => {
    const charged = (transactionKind: 'store' | 'rc') => ({ productId: 'ai.veyrnox.credits.156', transactionId: transactionKind === 'store' ? 'S7' : 'rc_1', transactionKind });
    afterEach(() => { mockBilling.chargedPacks = []; });

    test('a RevenueCat-only pack shows the support message, with no confirming copy and no Check again', async () => {
        mockBilling.chargedPacks = [charged('rc')];
        await mount();
        expect(text()).toContain(t('paywallOffer.notConfirmed'));
        expect(text()).not.toContain(t('paywallOffer.creditsOnTheWay'));
        expect(controls(t('paywallOffer.checkAgain'))).toHaveLength(0);
    });

    test('a store pack shows the confirming copy and Check again', async () => {
        mockBilling.chargedPacks = [charged('store')];
        await mount();
        expect(text()).toContain(t('paywallOffer.creditsOnTheWay'));
        expect(text()).not.toContain(t('paywallOffer.notConfirmed'));
        expect(controls(t('paywallOffer.checkAgain'))).toHaveLength(1);
    });

    test('with both kinds pending, each message appears once and Check again still asks the store-kind pack', async () => {
        mockBilling.chargedPacks = [charged('store'), charged('rc')];
        await mount();
        expect(text()).toContain(t('paywallOffer.creditsOnTheWay'));
        expect(text()).toContain(t('paywallOffer.notConfirmed'));
        await press(t('paywallOffer.checkAgain'));
        expect(mockBilling.checkChargedPacks).toHaveBeenCalledTimes(1);
    });
});

describe('R3: a charged pack is on its way, and Arabic keeps the price in order', () => {
    afterEach(() => { mockBilling.chargedPacks = []; setLocaleFromDevice(['en']); });

    test('a charged pack reads as on its way, is disabled, and a press starts no purchase', async () => {
        mockBilling.chargedPacks = [{ productId: 'ai.veyrnox.credits.156', transactionId: 'tx-1', transactionKind: 'store' }];
        await mount();
        const card = root.container.queryAll(n => n.props.accessibilityRole === 'button' && typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.endsWith('156 credits, £10.00'));
        expect(card).toHaveLength(1);
        expect(card[0].props.accessibilityLabel).toBe(`${t('credits.packs.onItsWay')}, 156 credits, £10.00`);
        expect(card[0].props.accessibilityState.disabled).toBe(true);
        await click(card[0]);
        expect(mockBilling.purchase).not.toHaveBeenCalled();
    });

    test('an uncharged pack keeps its buy control, and only the charged pack loses it', async () => {
        mockBilling.chargedPacks = [{ productId: 'ai.veyrnox.credits.156', transactionId: 'tx-1', transactionKind: 'store' }];
        await mount();
        const buyCards = root.container.queryAll(n => n.props.accessibilityRole === 'button' && typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith(t('pricing.packs.buy')));
        expect(buyCards).toHaveLength(1);
        expect(buyCards[0].props.accessibilityLabel).not.toContain('156 credits');
    });

    test('Arabic isolates the pack price inside its buy label, so the price reads before its dollar sign', async () => {
        setLocaleFromDevice(['ar']);
        await mount();
        expect(root.container.queryAll(n => n.props.children === `${t('pricing.packs.buy')} · \u2066£10.00\u2069`).length).toBeGreaterThan(0);
    });
});

// F2 (Security, Low): "On its way" is a promise only a store charge can keep. A RevenueCat-only charge is not checkable, so
// its card says what the notice says: it cannot be bought again now. Both stay disabled with no buy control.
describe('F2: only a store charge says On its way; a RevenueCat-only charge says it cannot be bought now', () => {
    afterEach(() => { mockBilling.chargedPacks = []; setLocaleFromDevice(['en']); });
    const cardsEnding = (ending: string) => root.container.queryAll(n => n.props.accessibilityRole === 'button' && typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.includes(ending));

    test('a RevenueCat-only charge shows no On its way wording, is disabled, and its spoken label says it cannot be bought now', async () => {
        mockBilling.chargedPacks = [{ productId: 'ai.veyrnox.credits.156', transactionId: 'rc_1', transactionKind: 'rc' }];
        await mount();
        const card = cardsEnding('156 credits, £10.00');
        expect(card).toHaveLength(1);
        expect(card[0].props.accessibilityLabel).toBe(`${t('paywallOffer.notConfirmed')}, 156 credits, £10.00`);
        expect(card[0].props.accessibilityState.disabled).toBe(true);
        expect(text()).not.toContain(t('credits.packs.onItsWay'));
        expect(root.container.queryAll(n => n.props.accessibilityLabel?.includes(t('credits.packs.onItsWay')))).toHaveLength(0);
        expect(root.container.queryAll(n => typeof n.props.children === 'string' && n.props.children === `${t('pricing.packs.buy')} · £10.00`)).toHaveLength(0);
        expect(root.container.queryAll(n => n.props.testID === 'pack-on-its-way')).toHaveLength(0);
        await click(card[0]);
        expect(mockBilling.purchase).not.toHaveBeenCalled();
    });

    test('a store charge still reads On its way, and only the store charge says so', async () => {
        mockBilling.chargedPacks = [{ productId: 'ai.veyrnox.credits.156', transactionId: 'S7', transactionKind: 'store' }];
        await mount();
        expect(cardsEnding('156 credits, £10.00')[0].props.accessibilityLabel).toBe(`${t('credits.packs.onItsWay')}, 156 credits, £10.00`);
        expect(cardsEnding(t('paywallOffer.notConfirmed'))).toHaveLength(0);
    });

    test('a user with one store charge and one RevenueCat-only charge gets each card its own wording, both disabled, and no buy control left', async () => {
        mockBilling.chargedPacks = [
            { productId: 'ai.veyrnox.credits.156', transactionId: 'S7', transactionKind: 'store' },
            { productId: 'ai.veyrnox.credits.1177', transactionId: 'rc_2', transactionKind: 'rc' },
        ];
        await mount();
        const store = cardsEnding('156 credits, £10.00');
        const rc = cardsEnding('1,177 credits, £70.00');
        expect(store).toHaveLength(1);
        expect(rc).toHaveLength(1);
        expect(store[0].props.accessibilityLabel).toBe(`${t('credits.packs.onItsWay')}, 156 credits, £10.00`);
        expect(rc[0].props.accessibilityLabel).toContain(t('paywallOffer.notConfirmed'));
        expect(rc[0].props.accessibilityLabel).not.toContain(t('credits.packs.onItsWay'));
        expect(store[0].props.accessibilityState.disabled).toBe(true);
        expect(rc[0].props.accessibilityState.disabled).toBe(true);
        expect(cardsEnding(t('pricing.packs.buy'))).toHaveLength(0);
        expect(text()).toContain(t('paywallOffer.notConfirmed'));
    });
});

// F-Q4 (Mobile QA pass 5, Low): in Arabic the English renewal terms ran into the right-to-left line and lost their
// price and full stop order. They take the same isolation the paywall footer uses, and the packs' prices already do.
describe('F-Q4: Arabic Credits terms keep the English price and sentence order', () => {
    afterEach(() => { setLocaleFromDevice(['en']); });

    test('the renewal terms are isolated in Arabic, and the same English text is unchanged in English', async () => {
        setLocaleFromDevice(['ar']);
        await mount();
        const terms = root.container.queryAll(n => typeof n.props.children === 'string' && n.props.children.includes('Renews automatically'));
        expect(terms).toHaveLength(1);
        expect(terms[0].props.children.startsWith('\u2066')).toBe(true);
        expect(terms[0].props.children.endsWith('\u2069')).toBe(true);
    });

    test('English renewal terms are not wrapped in isolation marks', async () => {
        await mount();
        const terms = root.container.queryAll(n => typeof n.props.children === 'string' && n.props.children.includes('Renews automatically'));
        expect(terms).toHaveLength(1);
        expect(terms[0].props.children).not.toContain('\u2066');
    });
});

// F-Q7 (Mobile QA pass 7): a RevenueCat-only card is disabled and its spoken label says why, but nothing visible on the
// card did. Its own grey panel now says the existing not-confirmed sentence, hidden from screen readers like its neighbours.
describe('F-Q7: the RevenueCat-only card says why, in its own visible panel', () => {
    afterEach(() => { mockBilling.chargedPacks = []; setLocaleFromDevice(['en']); });
    const ownText = (node: TestInstance): string => node.children.map(c => typeof c === 'string' ? c : ownText(c)).join('');
    const panels = () => root.container.queryAll(n => n.props.testID === 'pack-not-confirmed');
    const onItsWayPanels = () => root.container.queryAll(n => n.props.testID === 'pack-on-its-way');
    const buyControls = () => root.container.queryAll(n => n.props.testID === 'pack-buy-control');

    test('a RevenueCat-only card shows the not-confirmed sentence in its own panel, hidden from screen readers', async () => {
        mockBilling.chargedPacks = [{ productId: 'ai.veyrnox.credits.156', transactionId: 'rc_1', transactionKind: 'rc' }];
        await mount();
        expect(panels()).toHaveLength(1);
        expect(ownText(panels()[0])).toBe(t('paywallOffer.notConfirmed'));
        expect(panels()[0].props.accessibilityElementsHidden).toBe(true);
        expect(onItsWayPanels()).toHaveLength(0);
        expect(buyControls().filter(n => ownText(n).includes('£10.00'))).toHaveLength(0);
    });

    test('a store-charged card shows On its way, and no not-confirmed panel', async () => {
        mockBilling.chargedPacks = [{ productId: 'ai.veyrnox.credits.156', transactionId: 'S7', transactionKind: 'store' }];
        await mount();
        expect(panels()).toHaveLength(0);
        expect(onItsWayPanels()).toHaveLength(1);
        expect(ownText(onItsWayPanels()[0])).toBe(t('credits.packs.onItsWay'));
    });

    test('a normal pack shows neither panel and keeps its buy control', async () => {
        await mount();
        expect(panels()).toHaveLength(0);
        expect(onItsWayPanels()).toHaveLength(0);
        expect(buyControls().filter(n => ownText(n).includes('£10.00'))).toHaveLength(1);
    });

    test('when one product has both a store and a RevenueCat charge, On its way wins and no not-confirmed panel shows', async () => {
        mockBilling.chargedPacks = [
            { productId: 'ai.veyrnox.credits.156', transactionId: 'rc_1', transactionKind: 'rc' },
            { productId: 'ai.veyrnox.credits.156', transactionId: 'S7', transactionKind: 'store' },
        ];
        await mount();
        expect(panels()).toHaveLength(0);
        expect(onItsWayPanels()).toHaveLength(1);
    });
});
