import { act } from 'react';
import * as RN from 'react-native';
import { createRoot, type Root, type TestInstance } from 'test-renderer';
import Credits from '../src/app/(app)/credits';
import { bindCacheUser, wipeCache } from '../src/lib/appCache';
import { setLocaleFromDevice } from '../src/lib/i18n';

const starter = {
    id: '11111111-1111-1111-1111-111111111111', plan_id: 'starter-weekly', status: 'active', credits: 460, price_usd_cents: 699,
    current_period_end: '2027-01-08T00:00:00Z', cancel_at_period_end: false, started_at: '2027-01-01T00:00:00Z', ended_at: null,
    end_reason: null, billed_by: 'store',
};
const plus = { ...starter, plan_id: 'plus-weekly', credits: 1430, price_usd_cents: 1999 };
// The server names the store only while a store plan runs.
const ended = { ...starter, status: 'ended', end_reason: 'subscription_ended', ended_at: '2027-01-01T05:00:00Z', billed_by: null };
let mockRow: unknown = starter;
let mockBalance = { balance: 3110, free_credits: 50, free_expires_at: '2027-03-31T00:00:00Z' };
const mockApi = {
    getBalance: jest.fn(async () => mockBalance),
    request: jest.fn(async (path: string): Promise<unknown> => path === '/api/v1/subscriptions' ? { subscription: mockRow } : { packs: [], plans: [] }),
};
const mockBilling = {
    status: 'ready', chargedPacks: [], canPurchase: true, canRestore: true, refreshSales: jest.fn(), generationActive: true, generationConfirmed: true,
    generationAccessResolved: true, generationPurchaseReady: true, managementURL: null, offerings: { all: {} }, retryOfferings: jest.fn(),
    refreshGenerationAccess: jest.fn(async () => false), refetchStoreRecord: jest.fn(async () => true),
};
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, generation: 0, beginSessionTask: () => ({ gen: 0, user: 'u', current: () => true }) }) }));
jest.mock('../src/billing/BillingProvider', () => ({ useBilling: () => mockBilling }));
jest.mock('expo-router', () => ({ Link: ({ children }: any) => children, Stack: { Screen: () => null }, router: { push: jest.fn() }, useFocusEffect: (fn: any) => require('react').useEffect(fn, [fn]) }));
jest.mock('../src/components/VeyCardPeek', () => ({ VeyCardPeek: () => null, peekRoom: () => 0 }));
jest.mock('../src/lib/media', () => ({ ...jest.requireActual('../src/lib/media'), fetchCatalog: async () => [] }));

let root: Root, serial = 0;
const listeners = new Set<(state: RN.AppStateStatus) => void>();
const textOf = (node: TestInstance): string => node.children.map(c => typeof c === 'string' ? c : textOf(c)).join('');
const text = () => textOf(root.container);
const planReads = () => mockApi.request.mock.calls.filter(([path]) => path === '/api/v1/subscriptions').length;
const appState = (state: RN.AppStateStatus) => act(async () => { for (const listener of [...listeners]) listener(state); });
const after = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
async function leaveAndReturn() { await appState('background'); await appState('active'); }

beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; setLocaleFromDevice(['en']);
    jest.useFakeTimers(); listeners.clear();
    jest.spyOn(RN.AppState, 'addEventListener').mockImplementation((_event, listener) => {
        listeners.add(listener as (state: RN.AppStateStatus) => void);
        return { remove: () => listeners.delete(listener as (state: RN.AppStateStatus) => void) } as never;
    });
    mockRow = starter; mockBalance = { balance: 3110, free_credits: 50, free_expires_at: '2027-03-31T00:00:00Z' };
    mockApi.request.mockClear(); mockApi.getBalance.mockClear(); mockBilling.refreshGenerationAccess.mockReset().mockResolvedValue(false); mockBilling.refetchStoreRecord.mockReset().mockResolvedValue(true); mockBilling.generationActive = true;
    await wipeCache(); await bindCacheUser(`return-${++serial}`); root = createRoot();
    await act(async () => root.render(<Credits />));
});
afterEach(async () => { await act(async () => root.unmount()); await wipeCache(); jest.useRealTimers(); jest.restoreAllMocks(); });

test('a plan changed on the store page shows with its credits when the app comes back', async () => {
    expect(text()).toContain('Starter plan'); expect(text()).toContain('3,110');
    mockRow = plus; mockBalance = { ...mockBalance, balance: 4080 };
    await leaveAndReturn();
    expect(text()).toContain('Plus plan'); expect(text()).not.toContain('Starter plan');
    expect(text()).toContain('1,430'); expect(text()).toContain('4,080');
});

test('a change the server hears about 15 seconds later still shows without leaving the page', async () => {
    await leaveAndReturn(); await after(15_000);
    expect(text()).toContain('Starter plan');
    mockRow = plus; mockBalance = { ...mockBalance, balance: 4080 };
    await after(6_000);
    expect(text()).toContain('Plus plan'); expect(text()).toContain('4,080');
});

test('a plan that did not change stops being asked about', async () => {
    await leaveAndReturn(); await after(60_000);
    const asked = planReads();
    await after(120_000);
    expect(planReads()).toBe(asked); expect(text()).toContain('Starter plan');
});

test('a plan bought on the website is read once on return: nobody changes it on a store page', async () => {
    mockRow = { ...starter, billed_by: 'web' };
    await act(async () => root.unmount()); root = createRoot(); await act(async () => root.render(<Credits />));
    const opened = planReads();
    await leaveAndReturn(); await after(60_000);
    expect(planReads()).toBe(opened + 1);
});

test('a plan that ended while the app was away asks the server and the store for access again, so a new plan can be bought', async () => {
    mockRow = ended;
    await leaveAndReturn();
    expect(text()).not.toContain('Starter plan');
    expect(mockBilling.refreshGenerationAccess).toHaveBeenCalledTimes(1);
    expect(mockBilling.refetchStoreRecord).toHaveBeenCalledTimes(1);
});

test('a lapsed store plan started again on the store page shows when the server hears of it', async () => {
    mockRow = ended;
    await act(async () => root.unmount()); root = createRoot(); await act(async () => root.render(<Credits />));
    await leaveAndReturn(); await after(15_000);
    mockRow = starter;
    await after(6_000);
    expect(text()).toContain('Starter plan');
});

test('a store plan that had not loaded before the app was left is still followed on return', async () => {
    mockApi.request.mockImplementation(async () => { throw new Error('offline'); });
    await act(async () => root.unmount()); root = createRoot(); await act(async () => root.render(<Credits />));
    expect(text()).not.toContain('Starter plan');
    mockApi.request.mockImplementation(async path => path === '/api/v1/subscriptions' ? { subscription: mockRow } : { packs: [], plans: [] });
    await leaveAndReturn(); await after(15_000);
    expect(text()).toContain('Starter plan');
    mockRow = plus;
    await after(6_000);
    expect(text()).toContain('Plus plan');
});

test('a change that arrives in two steps ends on the plan that was paid for', async () => {
    mockRow = { ...starter, cancel_at_period_end: true };
    await act(async () => root.unmount()); root = createRoot(); await act(async () => root.render(<Credits />));
    mockRow = starter;
    await leaveAndReturn();
    mockRow = plus; mockBalance = { ...mockBalance, balance: 4080 };
    await after(10_000);
    expect(text()).toContain('Plus plan'); expect(text()).toContain('4,080');
});

test('a failed read does not end the checks', async () => {
    mockApi.request.mockRejectedValueOnce(new Error('offline'));
    await leaveAndReturn();
    expect(text()).toContain('Starter plan');
    mockRow = plus;
    await after(5_000);
    expect(text()).toContain('Plus plan');
});

test('credits that could not be read after a plan change are read again', async () => {
    mockRow = plus; mockBalance = { ...mockBalance, balance: 4080 };
    mockApi.getBalance.mockRejectedValueOnce(new Error('offline'));
    await leaveAndReturn();
    expect(text()).toContain('Plus plan'); expect(text()).toContain('3,110');
    await after(5_000);
    expect(text()).toContain('4,080');
});

test('a store record that could not be fetched is fetched again, and then left alone', async () => {
    mockRow = ended;
    mockBilling.refetchStoreRecord.mockResolvedValueOnce(false);
    await leaveAndReturn(); await after(60_000);
    expect(mockBilling.refetchStoreRecord).toHaveBeenCalledTimes(2);
});

test.each([[true, 1], [false, 0]])('opening the page after the plan ended elsewhere, with access still %s, asks for access %i times', async (access, times) => {
    mockRow = ended; mockBilling.generationActive = access;
    await act(async () => root.unmount()); root = createRoot(); await act(async () => root.render(<Credits />));
    expect(mockBilling.refreshGenerationAccess).toHaveBeenCalledTimes(times);
    expect(mockBilling.refetchStoreRecord).toHaveBeenCalledTimes(times);
});

test('a store record that could not be fetched when the page opened is fetched on return, though the plan is the same', async () => {
    mockRow = ended; mockBilling.refetchStoreRecord.mockResolvedValueOnce(false);
    await act(async () => root.unmount()); root = createRoot(); await act(async () => root.render(<Credits />));
    expect(mockBilling.refetchStoreRecord).toHaveBeenCalledTimes(1);
    await leaveAndReturn(); await after(60_000);
    expect(mockBilling.refetchStoreRecord).toHaveBeenCalledTimes(2);
});

test('coming back several times does not multiply the checks', async () => {
    await leaveAndReturn(); const first = planReads(); await after(60_000); const once = planReads() - first;
    await leaveAndReturn(); await leaveAndReturn(); await leaveAndReturn(); const last = planReads(); await after(60_000);
    expect(planReads() - last).toBe(once);
});

test('another account signing in stops the checks', async () => {
    await leaveAndReturn();
    await act(async () => { await bindCacheUser(`other-${serial}`); });
    const asked = planReads();
    await after(60_000);
    expect(planReads()).toBe(asked);
});

test('closing the page stops the checks', async () => {
    await leaveAndReturn();
    await act(async () => root.render(<></>));
    const asked = planReads();
    await after(60_000); await leaveAndReturn();
    expect(planReads()).toBe(asked);
});
