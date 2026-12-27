import { FAILED_PACK_RETRY_MAX_MS, FAILED_PACK_RETRY_MS, FAILED_PACK_WAIT_MS, releaseFailedPacks, type AppleRecord } from '../src/billing/failedPackRelease';
import { storeReportedFailure } from '../src/billing/storeErrors';
import { blockingAttempt, chargedPacks, loadPendingAttempts, markAttemptFailed, markPackCharged, recordPendingAttempt, resetPendingAttemptsForTests } from '../src/billing/pendingAttempts';

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => undefined) }));
jest.mock('react-native-purchases', () => ({ __esModule: true, default: {} }));

const PACK = 'ai.veyrnox.credits.1050', OTHER = 'ai.veyrnox.credits.156', OWNER = 'alice';
let clock = 0, saved: string | null = null;
const storage = { get: async () => saved, set: async (value: string) => { saved = value; } };
const iso = (ms: number) => new Date(ms).toISOString();
type Tx = { productIdentifier: string; transactionIdentifier: string; purchaseDate: string };
const record = (transactions: Tx[] = [], verification = 'NOT_REQUESTED') =>
    ({ entitlements: { active: {}, verification }, nonSubscriptionTransactions: transactions }) as any;
const listed = (ids: string[] = [], unfinished: string[] = []) => ({ ids, unfinished });
const apple = (over: Partial<AppleRecord> = {}): AppleRecord => ({ purchases: jest.fn(async () => listed()), freshRecord: jest.fn(async () => record()), ...over });
const run = (from: AppleRecord, current = () => true) => releaseFailedPacks(OWNER, from, current, () => clock);
async function failed(productId = PACK, baseline: string[] = [], appleIds: string[] | null = []) {
    const id = (await recordPendingAttempt(OWNER, productId, 'pack', { baseline, appleIds }))!;
    await markAttemptFailed(OWNER, id);
    return id;
}
beforeEach(async () => {
    clock = Date.parse('2026-12-27T14:28:00Z'); saved = null;
    resetPendingAttemptsForTests(storage, () => clock); await loadPendingAttempts();
});

test('before ten minutes nothing is asked and the pack stays locked until exactly then', async () => {
    await failed(); clock += FAILED_PACK_WAIT_MS - 1;
    const from = apple();
    expect(await run(from)).toEqual({ released: 0, nextCheckMs: 1 });
    expect(from.freshRecord).not.toHaveBeenCalled(); expect(from.purchases).not.toHaveBeenCalled();
    expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});
test('after ten minutes with no payment at Apple the pack unlocks, also after a restart', async () => {
    await failed(); clock += FAILED_PACK_WAIT_MS;
    resetPendingAttemptsForTests(storage, () => clock); await loadPendingAttempts();
    expect(await run(apple())).toEqual({ released: 1, nextCheckMs: null });
    expect(blockingAttempt(OWNER, PACK)).toBeNull();
    resetPendingAttemptsForTests(storage, () => clock); await loadPendingAttempts();
    expect(blockingAttempt(OWNER, PACK)).toBeNull();
});
test('an earlier purchase of the same pack, known before this attempt, does not keep it locked', async () => {
    await failed(PACK, ['old']); clock += FAILED_PACK_WAIT_MS;
    const from = apple({ freshRecord: async () => record([{ productIdentifier: PACK, transactionIdentifier: 'old', purchaseDate: iso(clock - 9e9) }]) });
    expect((await run(from)).released).toBe(1);
});
test('a payment found in the record is tied to the pack, which stays locked', async () => {
    await failed(); clock += FAILED_PACK_WAIT_MS;
    const from = apple({ freshRecord: async () => record([{ productIdentifier: PACK, transactionIdentifier: 'new', purchaseDate: iso(clock - 1000) }]) });
    expect((await run(from)).released).toBe(0);
    expect(chargedPacks(OWNER)).toEqual([{ productId: PACK, transactionId: 'new', transactionKind: 'rc' }]);
    clock += FAILED_PACK_WAIT_MS;
    expect(await run(apple())).toEqual({ released: 0, nextCheckMs: null });
    expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});
test('an unknown payment whose date does not fit still keeps the pack locked', async () => {
    await failed(); clock += FAILED_PACK_WAIT_MS;
    const from = apple({ freshRecord: async () => record([{ productIdentifier: PACK, transactionIdentifier: 'new', purchaseDate: iso(clock - 9e9) }]) });
    expect(await run(from)).toEqual({ released: 0, nextCheckMs: FAILED_PACK_RETRY_MS });
    expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});
test.each<[string, Partial<AppleRecord>]>([
    ['a payment still waiting on the phone', { purchases: async () => listed(['new'], ['new']) }],
    ['a payment RevenueCat finished but never recorded', { purchases: async () => listed(['new']) }],
    ['a phone list that cannot be read', { purchases: async () => { throw new Error('unavailable'); } }],
    ['a record that cannot be read', { freshRecord: async () => { throw new Error('offline'); } }],
    ['a record worked out offline', { freshRecord: async () => record([], 'VERIFIED_ON_DEVICE') }],
    ['a record that failed its check', { freshRecord: async () => record([], 'FAILED') }],
    ['a record with no purchase list', { freshRecord: async () => ({ entitlements: { active: {}, verification: 'NOT_REQUESTED' } }) as any }],
])('%s keeps the pack locked and is asked again', async (_name, over) => {
    await failed(); clock += FAILED_PACK_WAIT_MS;
    expect(await run(apple(over))).toEqual({ released: 0, nextCheckMs: FAILED_PACK_RETRY_MS });
    expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});
test('a payment the phone already listed before the sheet opened does not keep the pack locked, unless it is unfinished', async () => {
    await failed(PACK, [], ['old']); clock += FAILED_PACK_WAIT_MS;
    expect((await run(apple({ purchases: async () => listed(['old'], ['old']) }))).released).toBe(0);
    expect((await run(apple({ purchases: async () => listed(['old']) }))).released).toBe(1);
});
test('a payment that arrives while the record is being read keeps the pack locked', async () => {
    await failed(); clock += FAILED_PACK_WAIT_MS; let ids: string[] = [];
    const from = apple({ purchases: async () => listed(ids), freshRecord: async () => { ids = ['new']; return record(); } });
    expect((await run(from)).released).toBe(0); expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});
test('a payment credited to another account on this phone still keeps the pack locked: it may have been this one\'s', async () => {
    await failed(); await recordPendingAttempt('bob', PACK, 'pack', { appleIds: [] }); await markPackCharged('bob', PACK, 'bobs', 'store');
    clock += FAILED_PACK_WAIT_MS;
    expect((await run(apple({ purchases: async () => listed(['bobs']) }))).released).toBe(0);
    expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});
test('an account change during the last phone read releases nothing', async () => {
    await failed(); clock += FAILED_PACK_WAIT_MS; let current = true, reads = 0;
    const from = apple({ purchases: async () => { reads += 1; if (reads === 2) current = false; return listed(); } });
    expect((await run(from, () => current)).released).toBe(0);
    expect(reads).toBe(2); expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});
test('a pack whose purchase began without a readable phone list never unlocks by time, also after a restart', async () => {
    await failed(PACK, [], null); clock += 100 * FAILED_PACK_WAIT_MS;
    resetPendingAttemptsForTests(storage, () => clock); await loadPendingAttempts();
    const from = apple();
    expect(await run(from)).toEqual({ released: 0, nextCheckMs: null });
    expect(from.freshRecord).not.toHaveBeenCalled(); expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});
test('the stored record is not refreshed while the phone alone already keeps the pack locked', async () => {
    await failed(); clock += FAILED_PACK_WAIT_MS;
    const from = apple({ purchases: async () => listed(['new']) }); await run(from);
    expect(from.freshRecord).not.toHaveBeenCalled();
});
test('a pack that stays locked is asked about less and less often, down to every fifteen minutes', async () => {
    await failed(); clock += FAILED_PACK_WAIT_MS;
    const from = apple({ purchases: async () => listed(['new']) }), waits: number[] = [];
    for (let check = 0; check < 7; check++) { const { nextCheckMs } = await run(from); waits.push(nextCheckMs! / 60_000); clock += nextCheckMs!; }
    expect(waits).toEqual([1, 1, 2, 4, 8, 15, 15]); expect(FAILED_PACK_RETRY_MAX_MS).toBe(15 * 60_000);
});
test('a pack with no failure reported by the store never unlocks by time', async () => {
    await recordPendingAttempt(OWNER, PACK, 'pack'); clock += 100 * FAILED_PACK_WAIT_MS;
    const from = apple();
    expect(await run(from)).toEqual({ released: 0, nextCheckMs: null });
    expect(from.freshRecord).not.toHaveBeenCalled(); expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});
test('a charge recorded while Apple is being asked keeps the pack locked', async () => {
    await failed(); clock += FAILED_PACK_WAIT_MS;
    const from = apple({ freshRecord: async () => { await markPackCharged(OWNER, PACK, 'tx', 'store'); return record(); } });
    expect((await run(from)).released).toBe(0); expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});
test('an account change while Apple is being asked releases nothing', async () => {
    await failed(); clock += FAILED_PACK_WAIT_MS; let current = true;
    const from = apple({ freshRecord: async () => { current = false; return record(); } });
    expect(await run(from, () => current)).toEqual({ released: 0, nextCheckMs: null });
    expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});
test('each pack is judged on its own, and the next check is the earliest one due', async () => {
    await failed(PACK); clock += FAILED_PACK_WAIT_MS - 1000; await failed(OTHER); clock += 1000;
    expect(await run(apple())).toEqual({ released: 1, nextCheckMs: FAILED_PACK_WAIT_MS - 1000 });
    expect(blockingAttempt(OWNER, PACK)).toBeNull(); expect(blockingAttempt(OWNER, OTHER)).not.toBeNull();
});
test('another account\'s failed pack is left alone', async () => {
    await failed(); clock += FAILED_PACK_WAIT_MS;
    expect(await releaseFailedPacks('bob', apple(), () => true, () => clock)).toEqual({ released: 0, nextCheckMs: null });
    expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});
test('only an App Store problem counts as a reported failure: a waiting approval, network or unknown error does not', () => {
    expect(['2', 2].map(code => storeReportedFailure({ code }))).toEqual([true, true]);
    expect([{ code: '20' }, { code: '10' }, { code: '0' }, { code: '1', userCancelled: true }, {}, null].map(storeReportedFailure)).toEqual(Array(6).fill(false));
});
