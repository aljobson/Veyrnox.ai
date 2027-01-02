import { act, useEffect } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Publish from '../src/app/(app)/(tabs)/publish';
import { UnlockCard } from '../src/components/UnlockCard';
import { verifiedProduct } from '../src/billing/paidOffer';
import { t } from '../src/lib/i18n';
import { tokensForScheme } from '../src/theme';
import { textOf } from './publishDepthTestHelpers';
const mockBaseRequest = jest.fn(), mockBrandRequest = jest.fn();
const mockBaseApi = { request: mockBaseRequest }, mockApi = { request: mockBrandRequest };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockBaseApi }) }));
jest.mock('../src/lib/usePublishApi', () => ({ usePublishApi: () => mockApi }));
jest.mock('../src/billing/BillingProvider', () => ({ useBilling: () => ({ status: 'ready', publishActive: mockPublishConfirmed, publishConfirmed: mockPublishConfirmed, offerings: mockOfferings, canPurchase: mockCanPurchase, canRestore: true, refreshSales: jest.fn(), purchase: mockPurchase, restore: mockRestore }) }));
const mockPurchase = jest.fn(), mockRestore = jest.fn();
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: mockPush }), useFocusEffect: (fn: () => void) => require('react').useEffect(fn, [fn]) }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('../src/components/VeyCardPeek', () => ({ VeyCardPeek: () => require('react').createElement(require('react-native').View, { testID: 'vey-peek' }), peekRoom: () => 37 }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {} }));
void [useEffect, RN.Text, RN.View, RN.ScrollView, RN.ActivityIndicator, RN.Pressable, RN.StyleSheet, RN.RefreshControl];
let mockOfferings: unknown = null, mockCanPurchase = false, mockPublishConfirmed = false;
let root: Root;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); jest.clearAllMocks(); mockOfferings = null; mockCanPurchase = false; mockPublishConfirmed = false;
    mockBrandRequest.mockImplementation(async (url: string) => url.endsWith('/accounts') ? { brandRole: 'owner', planTier: 'publish', plansEnabled: true, accounts: [] } : { posts: [] });
    mockBaseRequest.mockImplementation(async () => ({ brands: [] }));
});
afterEach(async () => { await act(async () => root.unmount()); });
test.each(['store', 'stripe', null, 'free', 'failure'])('management source %s appears only for a known own publish plan', async source => {
    mockBaseRequest.mockImplementation(async (url: string) => {
        if (url.endsWith('/plan')) {
            if (source === 'failure') throw new Error('offline');
            return { entitlement: { tier: source === 'free' ? 'free' : 'publish', subscription: { source } } };
        }
        return { brands: [] };
    });
    await act(async () => root.render(<Publish />));
    const text = textOf(root.container);
    expect(mockBaseRequest).toHaveBeenCalledWith('/api/v1/social/plan');
    expect(mockBrandRequest.mock.calls.some(([url]) => url.endsWith('/plan'))).toBe(false);
    for (const [value, key] of [['store', 'publishWorkflows.manageStore'], ['stripe', 'publishWorkflows.manageWeb']]) {
        expect(text.includes(t(key))).toBe(source === value);
    }
});
test('plans disabled does not fetch the management source', async () => {
    mockBrandRequest.mockResolvedValue({ plansEnabled: false, planTier: 'publish', accounts: [] });
    await act(async () => root.render(<Publish />)); expect(mockBaseRequest.mock.calls.some(([url]) => url.endsWith('/plan'))).toBe(false);
});

const publishPkg = (cadence: 'monthly' | 'annual', price: number) => ({ identifier: `publish-${cadence}`,
    product: { identifier: `ai.veyrnox.publish.${cadence}`, title: 'Publish', price, priceString: `£${price.toFixed(2)}`, currencyCode: 'GBP' } });
const planCards = () => root.container.queryAll(n => n.props.accessibilityRole === 'radio' && !!n.props.onClick);
const offerPublish = async (packages: unknown[]) => {
    mockOfferings = { all: { publish: { availablePackages: packages } } };
    mockBrandRequest.mockImplementation(async (url: string) => url.endsWith('/accounts') ? { brandRole: 'owner', planTier: 'free', plansEnabled: true, accounts: [] } : { posts: [] });
    await act(async () => root.render(<Publish />));
};
test('the yearly Publish plan, already chosen for the person, is the one marked Recommended', async () => {
    await offerPublish([publishPkg('monthly', 10), publishPkg('annual', 100)]);
    const badged = planCards().filter(card => textOf(card).includes(t('paywallOffer.recommended')));
    expect(planCards()).toHaveLength(2);
    expect(badged).toHaveLength(1);
    expect(textOf(badged[0])).toContain('£100.00');
    expect(badged[0].props.accessibilityState).toMatchObject({ selected: true });
});
test('a single Publish plan has nothing to be recommended over', async () => {
    await offerPublish([publishPkg('monthly', 10)]);
    expect(planCards()).toHaveLength(1);
    expect(textOf(root.container)).not.toContain(t('paywallOffer.recommended'));
});

const storePlans = [
    { ...publishPkg('monthly', 14.99) },
    { identifier: 'publish-weekly', product: { identifier: 'ai.veyrnox.publish.weekly', title: 'Publish', price: 4.99, priceString: '£4.99', currencyCode: 'GBP' } },
    { identifier: 'publish-annual', product: { identifier: 'ai.veyrnox.publish.annual', title: 'Publish', price: 124.99, priceString: '£124.99', currencyCode: 'GBP', pricePerMonthString: '£10.41' } },
];
const saving = (pct: number) => t('creditsPage.saveVsWeekly', { pct });
test('monthly and yearly Publish plans say what they save against paying weekly', async () => {
    await offerPublish(storePlans);
    const [weekly, monthly, yearly] = planCards().map(textOf);
    expect(weekly).toContain('£4.99');
    expect(weekly).not.toContain('%');
    expect(monthly).toContain(saving(30));
    expect(yearly).toContain(saving(51));
    expect(yearly).toContain(t('creditsPage.yearlyMonthly', { amount: '£10.42' }));
});
test('without a weekly plan, only yearly shows a saving, against monthly', async () => {
    await offerPublish(storePlans.filter(plan => plan.identifier !== 'publish-weekly'));
    const [monthly, yearly] = planCards().map(textOf);
    expect(monthly).not.toContain('%');
    expect(yearly).toContain(t('creditsPage.yearlySave', { pct: 30 }));
});
test('the locked-feature card shows the same Publish savings', async () => {
    mockOfferings = { all: { publish: { availablePackages: storePlans } } };
    await act(async () => root.render(<UnlockCard feature="calendar" onUnlocked={() => {}} />));
    const text = textOf(root.container);
    for (const line of [saving(30), saving(51), t('creditsPage.yearlyMonthly', { amount: '£10.42' })]) expect(text).toContain(line);
});

const showUnlock = async (packages: unknown[]) => {
    mockOfferings = { all: { publish: { availablePackages: packages } } };
    await act(async () => root.render(<UnlockCard feature="calendar" onUnlocked={() => {}} />));
};
const unlockCards = () => root.container.queryAll(n => n.props.accessibilityRole === 'button' && n.props.accessibilityState?.selected !== undefined && !!n.props.onClick);
const peeks = (node: { queryAll: typeof root.container.queryAll }) => node.queryAll(n => n.props.testID === 'vey-peek').length;
const press = async (card: ReturnType<typeof planCards>[number]) => { await act(async () => card.props.onClick({ stopPropagation: () => {}, nativeEvent: {} })); };

test.each([
    ['the Publish tab', offerPublish, planCards],
    ['the locked-feature card', showUnlock, unlockCards],
] as const)('on %s each price leads its card with its period, and a trial is shown day by day only to a person who can have one', async (_screen, show, cards) => {
    await show(storePlans);
    expect(cards().map(card => card.queryAll(n => n.type === 'Text' && n.props.adjustsFontSizeToFit).map(line => textOf(line).replace('  / ', ' / ')))).toEqual([['£4.99 / week'], ['£14.99 / month'], ['£124.99 / year']]);
    expect(textOf(root.container)).not.toMatch(/days free/);
    const annual = storePlans[2];
    await show([{ ...annual, product: verifiedProduct({ ...annual.product, introPrice: { price: 0, period: 'P3D', periodUnit: 'DAY', periodNumberOfUnits: 3, cycles: 1 } } as never, 2) }]);
    const text = textOf(root.container);
    expect(text).toContain('3 days free, then £124.99 / year');
    expect(text).toContain('£124.99 / year is charged, unless you cancel at least a day before.');
});

test.each([
    ['the Publish tab', () => offerPublish(storePlans), planCards],
    ['the locked-feature card', () => showUnlock(storePlans), unlockCards],
] as const)('on %s Vey peeks over yearly from the start, then over the plan the person picks', async (_screen, show, cards) => {
    await show();
    expect(cards().map(peeks)).toEqual([0, 0, 1]);
    await press(cards()[0]);
    expect(cards().map(peeks)).toEqual([1, 0, 0]);
});
test('the locked-feature card marks only yearly as Recommended', async () => {
    await showUnlock(storePlans);
    expect(unlockCards().map(card => textOf(card).includes(t('paywallOffer.recommended')))).toEqual([false, false, true]);
});
test('a single plan on the locked-feature card has nothing to be recommended over', async () => {
    await showUnlock([publishPkg('annual', 100)]);
    expect(unlockCards()).toHaveLength(1);
    expect(textOf(root.container)).not.toContain(t('paywallOffer.recommended'));
});

test('the Publish tab draws its buying button as the main button on the card', async () => {
    mockCanPurchase = true;
    await offerPublish(storePlans);
    const buy = root.container.queryAll(n => n.props.accessibilityLabel === t('unlock.subscribe') && !!n.props.onClick)[0];
    expect(RN.StyleSheet.flatten(buy.props.style).backgroundColor).toBe(tokensForScheme('light').accent);
});
test.each([['plan.terms', '/legal/terms'], ['plan.privacy', '/legal/privacy']] as const)('the locked-feature card links to %s', async (label, route) => {
    await showUnlock(storePlans);
    const link = root.container.queryAll(n => n.props.accessibilityRole === 'link' && !!n.props.onClick && textOf(n) === t(label))[0];
    await press(link);
    expect(mockPush).toHaveBeenCalledWith(route);
});
test('the locked-feature card says while a purchase is running and when it has ended', async () => {
    mockCanPurchase = true;
    let finish!: (result: string) => void;
    mockPurchase.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    mockOfferings = { all: { publish: { availablePackages: storePlans } } };
    const onBusy = jest.fn();
    await act(async () => root.render(<UnlockCard feature="calendar" onUnlocked={() => {}} onBusy={onBusy} />));
    await press(root.container.queryAll(n => textOf(n) === t('unlock.subscribe') && !!n.props.onClick)[0]);
    expect(onBusy).toHaveBeenLastCalledWith(true);
    await act(async () => finish('cancelled'));
    expect(onBusy).toHaveBeenLastCalledWith(false);
});
test('after a purchase the locked-feature card reloads its screen when the server has the plan, and only once', async () => {
    mockCanPurchase = true; mockPurchase.mockResolvedValue('purchased');
    mockOfferings = { all: { publish: { availablePackages: storePlans } } };
    const onUnlocked = jest.fn();
    const show = () => act(async () => root.render(<UnlockCard feature="calendar" onUnlocked={() => onUnlocked()} />));
    await show();
    await press(root.container.queryAll(n => textOf(n) === t('unlock.subscribe') && !!n.props.onClick)[0]);
    expect(textOf(root.container)).toContain(t('unlock.purchased'));
    expect(onUnlocked).not.toHaveBeenCalled();
    mockPublishConfirmed = true;
    await show(); await show();
    expect(onUnlocked).toHaveBeenCalledTimes(1);
});
test('a restore the server hears about late reloads the screen when the server has the plan, not before', async () => {
    mockRestore.mockResolvedValue('restored');
    const onUnlocked = jest.fn();
    const show = () => act(async () => root.render(<UnlockCard feature="calendar" onUnlocked={() => onUnlocked()} />));
    await show();
    await press(root.container.queryAll(n => textOf(n) === t('unlock.restore') && !!n.props.onClick)[0]);
    expect(textOf(root.container)).toContain(t('unlock.restored'));
    expect(onUnlocked).not.toHaveBeenCalled();
    mockPublishConfirmed = true;
    await show();
    expect(onUnlocked).toHaveBeenCalledTimes(1);
});
test('a locked card shown to someone whose own plan is already on never reloads by itself', async () => {
    mockPublishConfirmed = true;
    const onUnlocked = jest.fn();
    await act(async () => root.render(<UnlockCard feature="ads" onUnlocked={onUnlocked} />));
    expect(onUnlocked).not.toHaveBeenCalled();
});
test('the Publish tab reads its menu again once the server has the plan', async () => {
    let planTier = 'free';
    mockBrandRequest.mockImplementation(async (url: string) => url.endsWith('/accounts') ? { brandRole: 'owner', planTier, plansEnabled: true, accounts: [] } : { posts: [] });
    await act(async () => root.render(<Publish />));
    expect(textOf(root.container)).not.toContain(t('publishHome.tool.calendar'));
    planTier = 'publish'; mockPublishConfirmed = true;
    await act(async () => root.render(<Publish />));
    expect(textOf(root.container)).toContain(t('publishHome.tool.calendar'));
});
test('a slow answer from before the plan does not put the free menu back', async () => {
    const accounts = (planTier: string) => ({ brandRole: 'owner', planTier, plansEnabled: true, accounts: [] });
    let answerOld: (value: unknown) => void = () => undefined, reads = 0;
    mockBrandRequest.mockImplementation(async (url: string) => {
        if (!url.endsWith('/accounts')) return { posts: [] };
        reads += 1;
        return reads === 1 ? new Promise(resolve => { answerOld = resolve; }) : accounts('publish');
    });
    await act(async () => root.render(<Publish />));
    mockPublishConfirmed = true;
    await act(async () => root.render(<Publish />));
    expect(textOf(root.container)).toContain(t('publishHome.tool.calendar'));
    await act(async () => { answerOld(accounts('free')); });
    expect(textOf(root.container)).toContain(t('publishHome.tool.calendar'));
});
