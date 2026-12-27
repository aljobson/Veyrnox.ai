import { act } from 'react';
import { AppState } from 'react-native';
import { createRoot } from 'test-renderer';
import { useFailedPackRelease } from '../src/billing/useFailedPackRelease';

const mockCheck = jest.fn();
jest.mock('../src/billing/failedPackRelease', () => ({ FAILED_PACK_RETRY_MAX_MS: 15 * 60_000, releaseFailedPacks: (...args: unknown[]) => mockCheck(...args) }));
jest.mock('../src/billing/applePurchases', () => ({ applePurchases: jest.fn() }));
jest.mock('../src/billing/storePurchaseStore', () => ({ clearSettledPending: jest.fn(), getPurchaseSnapshot: () => ({}), subscribePurchase: () => () => undefined }));
jest.mock('../src/lib/appCache', () => ({ getCacheUser: () => 'alice' }));
jest.mock('react-native-purchases', () => ({ __esModule: true, default: {} }));

const task = () => ({ gen: 1, user: 'alice', current: () => true, tokens: async () => null }) as any;
const MINUTE = 60_000;
let bound: { current: { gen: number } | null };
function Probe() { useFailedPackRelease(true, bound, task); return null; }

async function mount() {
    let foreground: (state: string) => void = () => undefined;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((_: string, listener: any) => { foreground = listener; return { remove: jest.fn() }; }) as any);
    const root = createRoot(); await act(async () => root.render(<Probe />));
    return { root, foreground: () => act(async () => { foreground('active'); }) };
}
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; jest.useFakeTimers(); mockCheck.mockReset(); bound = { current: { gen: 1 } }; });
afterEach(() => { jest.useRealTimers(); });

test('a slow earlier check does not cancel the wait a later check has set', async () => {
    let endFirst!: (value: unknown) => void;
    mockCheck.mockReturnValueOnce(new Promise(resolve => { endFirst = resolve; })).mockResolvedValue({ released: 0, nextCheckMs: 10 * MINUTE });
    const { root, foreground } = await mount(); await foreground();
    expect(mockCheck).toHaveBeenCalledTimes(2);
    await act(async () => { endFirst({ released: 1, nextCheckMs: null }); });
    await act(async () => { await jest.advanceTimersByTimeAsync(10 * MINUTE); });
    expect(mockCheck).toHaveBeenCalledTimes(3);
    await act(async () => root.unmount());
});
test('a check that fails outright is tried again', async () => {
    mockCheck.mockRejectedValueOnce(new Error('unexpected')).mockResolvedValue({ released: 0, nextCheckMs: null });
    const { root } = await mount();
    await act(async () => { await jest.advanceTimersByTimeAsync(15 * MINUTE); });
    expect(mockCheck).toHaveBeenCalledTimes(2);
    await act(async () => root.unmount());
});
test('nothing is checked while the store is signed in as another session', async () => {
    bound = { current: { gen: 0 } };
    const { root } = await mount();
    expect(mockCheck).not.toHaveBeenCalled();
    await act(async () => root.unmount());
});
