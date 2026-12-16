import {
    PENDING_ATTEMPT_TTL_MS, blockingAttempt, clearPendingAttempt, consumedTransactionsSnapshot, loadPendingAttempts, markPackCharged,
    pendingAttemptsSnapshot, recordPendingAttempt, reconcilePendingAttempts, resetPendingAttemptsForTests, settleFulfilledPack, transactionIdsFor,
} from '../src/billing/pendingAttempts';

// jest hoists this above the import.
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => undefined) }));

// A fake keychain that keeps what was written, so a "relaunch" can read it back.
function memory(initial: string | null = null) {
    let saved = initial;
    return { storage: { get: jest.fn(async () => saved), set: jest.fn(async (value: string) => { saved = value; }) }, read: () => saved };
}
const PACK = 'ai.veyrnox.credits.156', PLAN = 'ai.veyrnox.generation.starter.monthly';
let clock = 1_000_000;
const flush = () => new Promise(resolve => setImmediate(resolve));
beforeEach(() => { clock = 1_000_000; });

test('nothing saved reads as an empty, readable ledger', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    expect(await loadPendingAttempts()).toBe(true);
    expect(blockingAttempt('alice', PACK)).toBeNull();
});

test('a ledger that cannot be read, or a failed read, is unresolved and never "nothing pending"', async () => {
    resetPendingAttemptsForTests(memory('{not json').storage, () => clock);
    expect(await loadPendingAttempts()).toBe(false);
    expect(blockingAttempt('alice', PACK)).toBe('unresolved');
    expect(await recordPendingAttempt('alice', PACK, 'pack')).toBe(false);

    resetPendingAttemptsForTests({ get: async () => { throw new Error('locked'); }, set: async () => undefined }, () => clock);
    expect(await loadPendingAttempts()).toBe(false);
    expect(blockingAttempt('alice', PACK)).toBe('unresolved');

    resetPendingAttemptsForTests(memory(JSON.stringify({ attempts: 'nope', consumed: [] })).storage, () => clock);
    expect(await loadPendingAttempts()).toBe(false);
});

test('a failed read is retried on the next call instead of being remembered', async () => {
    let fail = true;
    resetPendingAttemptsForTests({ get: async () => { if (fail) throw new Error('locked'); return null; }, set: async () => undefined }, () => clock);
    expect(await loadPendingAttempts()).toBe(false);
    fail = false;
    expect(await loadPendingAttempts()).toBe(true);
    expect(blockingAttempt('alice', PACK)).toBeNull();
});

test('the first release\'s bare list of attempts is still read', async () => {
    const legacy = JSON.stringify([{ owner: 'alice', productId: PLAN, kind: 'plan', startedAt: clock }, { owner: '', productId: PACK, kind: 'pack', startedAt: clock }]);
    resetPendingAttemptsForTests(memory(legacy).storage, () => clock);
    expect(await loadPendingAttempts()).toBe(true);
    expect(pendingAttemptsSnapshot()).toHaveLength(1);
    expect(blockingAttempt('alice', 'ai.veyrnox.generation.plus.monthly')).toMatchObject({ productId: PLAN });
});

test('a record survives a relaunch, and the write is confirmed before the caller may open the store', async () => {
    const disk = memory();
    resetPendingAttemptsForTests(disk.storage, () => clock);
    expect(await recordPendingAttempt('alice', PACK, 'pack', { baseline: ['tx-old'], credits: 156, balanceBefore: 10 })).toBe(true);
    expect(disk.storage.set).toHaveBeenCalledTimes(1);
    resetPendingAttemptsForTests(disk.storage, () => clock);
    expect(await loadPendingAttempts()).toBe(true);
    expect(blockingAttempt('alice', PACK)).toMatchObject({ productId: PACK, baseline: ['tx-old'], credits: 156, balanceBefore: 10 });
    expect(blockingAttempt('bob', PACK)).toBeNull();
});

test('a failed write reports false so no store sheet opens', async () => {
    resetPendingAttemptsForTests({ get: async () => null, set: async () => { throw new Error('full'); } }, () => clock);
    expect(await recordPendingAttempt('alice', PACK, 'pack')).toBe(false);
});

test('a plan blocks its whole family; a pack blocks only the same pack', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await recordPendingAttempt('alice', PLAN, 'plan');
    await recordPendingAttempt('alice', PACK, 'pack');
    expect(blockingAttempt('alice', 'ai.veyrnox.generation.plus.annual')).toMatchObject({ productId: PLAN });
    expect(blockingAttempt('alice', 'ai.veyrnox.credits.392')).toBeNull();
    expect(blockingAttempt('alice', PACK)).toMatchObject({ productId: PACK });
});

test('an attempt with no evidence stops blocking after its time limit', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await recordPendingAttempt('alice', PACK, 'pack');
    clock += PENDING_ATTEMPT_TTL_MS + 1;
    expect(blockingAttempt('alice', PACK)).toBeNull();
});

test('clearing removes only the matching attempt for the matching account', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await recordPendingAttempt('alice', PLAN, 'plan');
    await recordPendingAttempt('alice', PACK, 'pack');
    await recordPendingAttempt('bob', PACK, 'pack');
    clearPendingAttempt('alice', PACK);
    expect(pendingAttemptsSnapshot().map(item => `${item.owner}:${item.productId}`)).toEqual([`alice:${PLAN}`, `bob:${PACK}`]);
});

describe('pack fulfilment is tied to one transaction', () => {
    beforeEach(async () => {
        resetPendingAttemptsForTests(memory().storage, () => clock);
        await recordPendingAttempt('alice', PACK, 'pack', { baseline: ['tx-old'], credits: 156, balanceBefore: 10 });
    });

    test('a transaction that existed before the attempt cannot settle it', () => {
        expect(markPackCharged('alice', PACK, 'tx-old')).toBe(false);
        expect(markPackCharged('alice', PACK, undefined)).toBe(false);
    });
    test('one transaction proves one attempt, and is remembered', async () => {
        expect(markPackCharged('alice', PACK, 'tx-new')).toBe(true);
        expect(markPackCharged('alice', PACK, 'tx-new')).toBe(true); // the same proof again is idempotent
        expect(markPackCharged('alice', PACK, 'tx-other')).toBe(false); // a second transaction cannot re-tie it
        expect(consumedTransactionsSnapshot()).toEqual([{ owner: 'alice', transactionId: 'tx-new' }]);
        expect(settleFulfilledPack('alice', 'tx-new')).toBe(true);
        await recordPendingAttempt('alice', PACK, 'pack', { baseline: [], credits: 156, balanceBefore: 166 });
        expect(markPackCharged('alice', PACK, 'tx-new')).toBe(false);
    });
    test('no balance reading exists that can release a pack, charged or not', () => {
        expect(Object.keys(jest.requireActual('../src/billing/pendingAttempts'))).not.toContain('releaseDeliveredPacks');
        markPackCharged('alice', PACK, 'tx-new');
        expect(blockingAttempt('alice', PACK)).toMatchObject({ productId: PACK, transactionId: 'tx-new' });
    });
    test('a charged pack never expires while its fulfilment is unresolved', () => {
        markPackCharged('alice', PACK, 'tx-new');
        clock += PENDING_ATTEMPT_TTL_MS * 30;
        expect(blockingAttempt('alice', PACK)).toMatchObject({ transactionId: 'tx-new' });
    });
    test('only proof for its own transaction and account releases a charged pack', () => {
        markPackCharged('alice', PACK, 'tx-new');
        expect(settleFulfilledPack('alice', 'tx-other')).toBe(false);
        expect(settleFulfilledPack('bob', 'tx-new')).toBe(false);
        expect(settleFulfilledPack('alice', '')).toBe(false);
        expect(blockingAttempt('alice', PACK)).not.toBeNull();
        expect(settleFulfilledPack('alice', 'tx-new')).toBe(true);
        expect(blockingAttempt('alice', PACK)).toBeNull();
    });
    test('an uncharged attempt cannot be released by fulfilment proof', () => {
        expect(settleFulfilledPack('alice', 'tx-old')).toBe(false);
        expect(blockingAttempt('alice', PACK)).not.toBeNull();
    });
    test('reconcile ties a new, recent transaction and ignores old or used ones', () => {
        const at = (ms: number) => new Date(ms).toISOString();
        reconcilePendingAttempts('alice', { nonSubscriptionTransactions: [
            { productIdentifier: PACK, transactionIdentifier: 'tx-old', purchaseDate: at(clock) },
            { productIdentifier: PACK, transactionIdentifier: 'tx-stale', purchaseDate: at(clock - 3_600_000) },
        ] });
        expect(pendingAttemptsSnapshot()[0].transactionId).toBeNull();
        reconcilePendingAttempts('alice', { nonSubscriptionTransactions: [{ productIdentifier: PACK, transactionIdentifier: 'tx-new', purchaseDate: at(clock + 1000) }] });
        expect(pendingAttemptsSnapshot()[0].transactionId).toBe('tx-new');
    });
});

test('reconcile clears a plan only on its exact entitlement, and never clears everything', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await recordPendingAttempt('alice', PLAN, 'plan');
    await recordPendingAttempt('alice', PACK, 'pack');
    reconcilePendingAttempts('alice', { entitlements: { active: { generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.plus.monthly' } } } });
    expect(blockingAttempt('alice', PLAN)).not.toBeNull();
    reconcilePendingAttempts('alice', { entitlements: { active: { generation: { isActive: true, productIdentifier: PLAN } } } });
    expect(blockingAttempt('alice', PLAN)).toBeNull();
    expect(blockingAttempt('alice', PACK)).not.toBeNull();
});

test('later writes never land before earlier ones', async () => {
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    resetPendingAttemptsForTests({ get: async () => null, set: async (value: string) => { if (order.length === 0) await gate; order.push(value); } }, () => clock);
    const first = recordPendingAttempt('alice', PACK, 'pack');
    await flush();
    const second = recordPendingAttempt('alice', PLAN, 'plan');
    await flush();
    release();
    await Promise.all([first, second]);
    expect(order).toHaveLength(2);
    expect(JSON.parse(order[1]).attempts).toHaveLength(2);
});

test('transactionIdsFor lists only this product\'s readable ids', () => {
    expect(transactionIdsFor({ nonSubscriptionTransactions: [
        { productIdentifier: PACK, transactionIdentifier: 'a' }, { productIdentifier: 'other', transactionIdentifier: 'b' }, { productIdentifier: PACK, transactionIdentifier: 7 },
    ] }, PACK)).toEqual(['a']);
    expect(transactionIdsFor(null, PACK)).toEqual([]);
});
