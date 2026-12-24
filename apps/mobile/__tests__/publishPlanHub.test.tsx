import { act, useEffect } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root } from 'test-renderer';
import Publish from '../src/app/(app)/(tabs)/publish';
import { t } from '../src/lib/i18n';
import { textOf } from './publishDepthTestHelpers';
const mockBaseRequest = jest.fn(), mockBrandRequest = jest.fn();
const mockBaseApi = { request: mockBaseRequest }, mockApi = { request: mockBrandRequest };
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockBaseApi }) }));
jest.mock('../src/lib/usePublishApi', () => ({ usePublishApi: () => mockApi }));
jest.mock('../src/billing/BillingProvider', () => ({ useBilling: () => ({ status: 'ready', publishActive: false, offerings: mockOfferings, canPurchase: false, canRestore: true, refreshSales: jest.fn() }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, useRouter: () => ({ push: jest.fn() }), useFocusEffect: (fn: () => void) => require('react').useEffect(fn, [fn]) }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('../src/components/VeyCardPeek', () => ({ VeyCardPeek: () => null, peekRoom: () => ({}) }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'owner', subscribeCacheUser: () => () => {} }));
void [useEffect, RN.Text, RN.View, RN.ScrollView, RN.ActivityIndicator, RN.Pressable, RN.StyleSheet, RN.RefreshControl];
let mockOfferings: unknown = null;
let root: Root;
beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; root = createRoot(); jest.clearAllMocks(); mockOfferings = null;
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
