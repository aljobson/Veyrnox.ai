import { act, createElement } from 'react';
import * as ReactNative from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { createRoot, type Root } from 'test-renderer';
import { CheckInModal } from '../src/components/CheckInModal';
import { NotificationPrimerGate } from '../src/components/NotificationPrimerGate';
import { PaywallPrompt } from '../src/components/PaywallPrompt';
import { bindCacheUser, getCacheUser, wipeCache } from '../src/lib/appCache';
import { peekCheckin, requestCheckinOpen } from '../src/lib/checkinEntry';
import { firstResultState, firstRunSince } from '../src/lib/firstResult';
import { setFirstRunPending } from '../src/lib/firstRunPending';
import { markNotificationPrimerPending, readNotificationPrimer } from '../src/lib/notificationPrimer';
import { READ_MS, resetOptionalPrompts, RETRY_MS } from '../src/lib/optionalPrompts';

const SINCE = '2026-12-10', NEW = '2026-12-11T09:00:00Z';
let mockPath = '/', mockAccount: () => Promise<unknown>;
const mockPush = jest.fn(), mockRouter = { push: mockPush };
const status = { ok: true, claimed_today: false, streak: 0, next_day: 1, next_credits: 1, rewards: [1, 1, 2, 2, 2, 3] };
const mockRequest = jest.fn(async (path: string, ..._rest: unknown[]) => path === '/api/v1/account' ? mockAccount() : path === '/api/v1/checkin' ? status : {});
const mockApi = { request: mockRequest, getBalance: async () => ({ balance: 0, free_credits: 0, free_expires_at: null }) };
const mockSecure = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
    getItemAsync: async (key: string) => mockSecure.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => { mockSecure.set(key, value); },
    deleteItemAsync: async (key: string) => { mockSecure.delete(key); },
}));
jest.mock('expo-router', () => ({ usePathname: () => mockPath, useRouter: () => mockRouter }));
jest.mock('../src/auth/AuthProvider', () => ({ useAuth: () => ({ api: mockApi, status: 'signedIn', generation: 1 }) }));
jest.mock('../src/billing/BillingProvider', () => ({ useBilling: () => ({ generationConfirmed: true, publishConfirmed: false }) }));
jest.mock('../src/push/pushContext', () => ({ usePush: () => ({ enabled: false, supported: true }) }));
jest.mock('../src/lib/useBalance', () => ({ useBalance: () => 0 }));
jest.mock('../src/components/paywall/PaywallSheet', () => ({ PaywallSheet: ({ reason }: { reason: string }) => {
    const { Text } = require('react-native'); return require('react').createElement(Text, null, `pack:${reason}`);
} }));
void [ReactNative.Modal, ReactNative.ScrollView, ReactNative.Text, ReactNative.Pressable];

let root: Root, serial = 0;
const has = (text: string) => root.container.queryAll(n => n.children.includes(text)).length > 0;
const checkin = () => has('Earn Credits by Checking In');
const pack = () => has('pack:depleted');
const accountReads = () => mockRequest.mock.calls.filter(([path]) => path === '/api/v1/account').length;
const account = (assets: unknown, created_at: string | null = NEW) => { mockAccount = async () => ({ created_at, assets }); };
async function render(...parts: (() => any)[]) { await act(async () => root.render(createElement('view' as any, null, ...parts.map((part, key) => createElement(part, { key }))))); await act(async () => {}); }
async function go(path: string, ...parts: (() => any)[]) { mockPath = path; await render(...parts); }
beforeEach(async () => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask', 'nextTick'] });
    process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'true'; process.env.EXPO_PUBLIC_FIRST_RUN_SINCE = SINCE;
    await wipeCache(); resetOptionalPrompts(); await bindCacheUser(`optional-${++serial}`);
    mockSecure.clear();
    setFirstRunPending(false); mockPath = '/'; mockRequest.mockClear(); mockPush.mockClear(); account(0);
    root = createRoot();
});
afterEach(async () => { await act(async () => root.unmount()); await wipeCache(); jest.useRealTimers(); delete process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED; delete process.env.EXPO_PUBLIC_FIRST_RUN_SINCE; });

test('the wait needs the switch and a usable date', () => {
    expect(firstRunSince(SINCE, true)).toBe(SINCE);
    for (const value of ['', 'soon', '10/12/2026', '2026-13-40', '2026-12-10T08:30:00']) expect(firstRunSince(value, true)).toBeNull();
    expect(firstRunSince(SINCE, false)).toBeNull();
});

test('a direct Xcode release uses the same first-run date as production EAS', () => {
    delete process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED;
    delete process.env.EXPO_PUBLIC_FIRST_RUN_SINCE;
    const prior = (globalThis as { __DEV__?: boolean }).__DEV__;
    try {
        (globalThis as { __DEV__?: boolean }).__DEV__ = false;
        expect(firstRunSince()).toBe('2026-12-06');
        expect(firstRunSince('')).toBeNull();
        process.env.EXPO_PUBLIC_FIRST_RUN_ENABLED = 'false';
        expect(firstRunSince()).toBeNull();
    } finally {
        (globalThis as { __DEV__?: boolean }).__DEV__ = prior;
    }
});

test.each([
    [{ created_at: NEW, assets: 0 }, 'held'], [{ created_at: NEW, assets: 1 }, 'made'],
    [{ created_at: '2026-12-09T23:59:59Z', assets: 0 }, 'older'], [{ created_at: '2026-12-09T23:59:59Z', assets: null }, 'older'],
    [null, 'unknown'], [{}, 'unknown'], [{ created_at: null, assets: 3 }, 'unknown'], [{ created_at: NEW, assets: null }, 'unknown'],
    [{ created_at: NEW, assets: '2' }, 'unknown'], [{ created_at: NEW, assets: -1 }, 'unknown'],
])('%j is %s', (value, expected) => { expect(firstResultState(value, SINCE)).toBe(expected); });

test.each([['EXPO_PUBLIC_FIRST_RUN_ENABLED'], ['EXPO_PUBLIC_FIRST_RUN_SINCE']])('%s unset: only check-in appears', async name => {
    delete process.env[name];
    await render(CheckInModal, PaywallPrompt);
    expect(checkin()).toBe(true); expect(pack()).toBe(false); expect(accountReads()).toBe(0);
});

test('a new account sees no optional prompt, and one read serves all three', async () => {
    await markNotificationPrimerPending('video');
    await render(CheckInModal, PaywallPrompt, NotificationPrimerGate);
    await act(async () => { await jest.advanceTimersByTimeAsync(5000); });
    expect(checkin()).toBe(false); expect(pack()).toBe(false); expect(mockPush).not.toHaveBeenCalled();
    expect(accountReads()).toBe(1);
    expect(await readNotificationPrimer()).toEqual({ pending: true, shown: false, kind: 'video' });
});

test('check-in can still be opened by hand before the first result', async () => {
    await render(CheckInModal);
    expect(checkin()).toBe(false); expect(peekCheckin(getCacheUser())).toEqual(status);
    await act(async () => requestCheckinOpen());
    expect(checkin()).toBe(true);
});

test('the first result releases them on the next screen, not on the one showing it', async () => {
    const all = [CheckInModal, PaywallPrompt, NotificationPrimerGate];
    await markNotificationPrimerPending('video');
    await go('/job/1', ...all);
    account(1); await render(...all);
    expect(pack()).toBe(false);
    await go('/', ...all);
    expect(checkin()).toBe(true); expect(pack()).toBe(false);
    await act(async () => { await jest.advanceTimersByTimeAsync(1000); });
    expect(mockPush).toHaveBeenCalledWith('/notification-primer');
});

test('once released, this phone does not ask again, even after the creation is deleted', async () => {
    account(1); await render(CheckInModal); expect(checkin()).toBe(true);
    await act(async () => root.unmount()); resetOptionalPrompts(); account(0); mockRequest.mockClear();
    root = createRoot(); await render(CheckInModal);
    expect(checkin()).toBe(true); expect(accountReads()).toBe(0);
});

test('an account from before the switch keeps its prompts with nothing made', async () => {
    account(0, '2026-01-01T00:00:00Z'); await render(CheckInModal, PaywallPrompt);
    expect(checkin()).toBe(true); expect(pack()).toBe(false);
});

test('failed reads show nothing, retry three times, then ask again on the next screen', async () => {
    mockAccount = async () => { throw new Error('offline'); };
    await render(CheckInModal);
    for (const ms of RETRY_MS) await act(async () => { await jest.advanceTimersByTimeAsync(ms); });
    await act(async () => { await jest.advanceTimersByTimeAsync(50_000); });
    expect(accountReads()).toBe(4); expect(checkin()).toBe(false);
    account(2); await go('/credits', CheckInModal);
    expect(checkin()).toBe(true);
});

test.each([[NEW, false], ['2026-01-01T00:00:00Z', true]])('a retry that finds a result, account of %s: released at once is %s', async (created, shown) => {
    mockAccount = async () => { throw new Error('offline'); };
    await render(CheckInModal);
    account(1, created);
    await act(async () => { await jest.advanceTimersByTimeAsync(RETRY_MS[0]); });
    expect(checkin()).toBe(shown);
    await go('/credits', CheckInModal);
    expect(checkin()).toBe(true);
});

test("an earlier screen's slow answer does not release a new account over the screen it is on now", async () => {
    let release!: (value: unknown) => void;
    mockAccount = () => new Promise(resolve => { release = resolve; });
    await render(CheckInModal);
    account(0); await go('/credits', CheckInModal);
    await act(async () => release({ created_at: NEW, assets: 1 }));
    expect(checkin()).toBe(false);
});

test('a read is bounded, so a stalled one reaches the retry', async () => {
    await render(CheckInModal);
    expect(mockRequest).toHaveBeenCalledWith('/api/v1/account', {}, { timeoutMs: READ_MS });
});

test('shared phone: a late answer for the account that left opens nothing for the next one', async () => {
    let release!: (value: unknown) => void;
    mockAccount = () => new Promise(resolve => { release = resolve; });
    const first = getCacheUser()!;
    await render(CheckInModal);
    account(0);
    await act(async () => { await wipeCache(); await bindCacheUser(`optional-${++serial}`); });
    await act(async () => release({ created_at: NEW, assets: 5 }));
    await render(CheckInModal);
    expect(checkin()).toBe(false);
    expect(await SecureStore.getItemAsync(`veyrnox.promptsOpen.${first}`)).toBeNull();
});
