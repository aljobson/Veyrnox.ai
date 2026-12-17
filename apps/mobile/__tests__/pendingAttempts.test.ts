import {
    PENDING_ATTEMPT_TTL_MS, blockingAttempt, clearPendingAttempt, consumedTransactionsSnapshot, loadPendingAttempts, markPackCharged, pendingAttemptId,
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
    expect(await recordPendingAttempt('alice', PACK, 'pack')).toBeNull();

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

test('the first release\'s bare list of attempts is still read, each entry validated in full', async () => {
    const legacy = JSON.stringify([{ owner: 'alice', productId: PLAN, kind: 'plan', startedAt: clock }, { owner: 'alice', productId: PACK, kind: 'pack', startedAt: clock, baseline: ['tx-old'] }]);
    resetPendingAttemptsForTests(memory(legacy).storage, () => clock);
    expect(await loadPendingAttempts()).toBe(true);
    expect(pendingAttemptsSnapshot()).toHaveLength(2);
    expect(blockingAttempt('alice', 'ai.veyrnox.generation.plus.monthly')).toMatchObject({ productId: PLAN });
    // A legacy entry gets a stable, durable id derived from what it saved.
    expect(pendingAttemptId('alice', PACK)).toBe(`legacy:alice:${PACK}:${clock}`);
});

describe('a readable envelope holding anything invalid is unresolved, never silently trimmed (CWE-20)', () => {
    const good = { attemptId: 'a1', owner: 'alice', productId: PACK, kind: 'pack', startedAt: 1_000_000, baseline: [], transactionId: null, credits: 156, balanceBefore: 10 };
    const cases: [string, unknown][] = [
        ['a valid entry beside an invalid one', { v: 2, attempts: [good, { owner: '', productId: PLAN, kind: 'plan', startedAt: 1 }], consumed: [] }],
        ['a legacy list with one invalid entry', [{ owner: 'alice', productId: PLAN, kind: 'plan', startedAt: 1 }, { owner: 'alice', productId: PACK, kind: 'gift', startedAt: 1 }]],
        ['an empty (truncated) transaction id', { v: 2, attempts: [{ ...good, transactionId: '' }], consumed: [] }],
        ['a non-string transaction id', { v: 2, attempts: [{ ...good, transactionId: 42 }], consumed: [] }],
        ['an empty consumed transaction id', { v: 2, attempts: [good], consumed: [{ owner: 'alice', transactionId: '' }] }],
        ['a baseline with a truncated id', { v: 2, attempts: [{ ...good, baseline: ['tx-old', ''] }], consumed: [] }],
        ['a baseline that is not a list', { v: 2, attempts: [{ ...good, baseline: 'tx-old' }], consumed: [] }],
        ['fractional or negative credits', { v: 2, attempts: [{ ...good, credits: -1 }], consumed: [] }],
        ['a non-numeric balance', { v: 2, attempts: [{ ...good, balanceBefore: '10' }], consumed: [] }],
        ['a missing start time', { v: 2, attempts: [{ ...good, startedAt: undefined }], consumed: [] }],
        ['an empty attempt id', { v: 2, attempts: [{ ...good, attemptId: '' }], consumed: [] }],
        ['a plan tied to a transaction', { v: 2, attempts: [{ ...good, productId: PLAN, kind: 'plan', transactionId: 'tx-1' }], consumed: [] }],
        ['two entries with one attempt id', { v: 2, attempts: [good, { ...good, productId: 'ai.veyrnox.credits.392' }], consumed: [] }],
        ['two entries for one product', { v: 2, attempts: [good, { ...good, attemptId: 'a2' }], consumed: [] }],
        ['one transaction tying two attempts', { v: 2, attempts: [{ ...good, transactionId: 'tx-1' }, { ...good, attemptId: 'a2', productId: 'ai.veyrnox.credits.392', transactionId: 'tx-1' }], consumed: [] }],
        ['an unknown ledger version', { v: 3, attempts: [good], consumed: [] }],
        ['a null entry', { v: 2, attempts: [null], consumed: [] }],
    ];
    test.each(cases)('%s', async (_name, saved) => {
        resetPendingAttemptsForTests(memory(JSON.stringify(saved)).storage, () => clock);
        expect(await loadPendingAttempts()).toBe(false);
        expect(blockingAttempt('alice', PACK)).toBe('unresolved');
        expect(blockingAttempt('alice', 'ai.veyrnox.credits.392')).toBe('unresolved');
        expect(pendingAttemptsSnapshot()).toEqual([]);
    });
    test('a wholly valid current ledger loads unchanged', async () => {
        resetPendingAttemptsForTests(memory(JSON.stringify({ v: 2, attempts: [{ ...good, transactionId: 'tx-1' }], consumed: [{ owner: 'alice', transactionId: 'tx-1' }] })).storage, () => clock);
        expect(await loadPendingAttempts()).toBe(true);
        expect(blockingAttempt('alice', PACK)).toMatchObject({ attemptId: 'a1', transactionId: 'tx-1', credits: 156 });
    });
});

test('a record survives a relaunch, and the write is confirmed before the caller may open the store', async () => {
    const disk = memory();
    resetPendingAttemptsForTests(disk.storage, () => clock);
    const id = await recordPendingAttempt('alice', PACK, 'pack', { baseline: ['tx-old'], credits: 156, balanceBefore: 10 });
    expect(id).toEqual(expect.any(String));
    expect(disk.storage.set).toHaveBeenCalledTimes(1);
    resetPendingAttemptsForTests(disk.storage, () => clock);
    expect(await loadPendingAttempts()).toBe(true);
    expect(blockingAttempt('alice', PACK)).toMatchObject({ attemptId: id, productId: PACK, baseline: ['tx-old'], credits: 156, balanceBefore: 10 });
    expect(blockingAttempt('bob', PACK)).toBeNull();
});

test('an existing attempt is never replaced by a second reservation', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    const first = await recordPendingAttempt('alice', PACK, 'pack', { baseline: ['tx-old'] });
    expect(await recordPendingAttempt('alice', PACK, 'pack', { baseline: [] })).toBeNull();
    expect(pendingAttemptsSnapshot()).toHaveLength(1);
    expect(blockingAttempt('alice', PACK)).toMatchObject({ attemptId: first, baseline: ['tx-old'] });
});

test('a failed write reports false so no store sheet opens', async () => {
    resetPendingAttemptsForTests({ get: async () => null, set: async () => { throw new Error('full'); } }, () => clock);
    expect(await recordPendingAttempt('alice', PACK, 'pack')).toBeNull();
});

test('a plan blocks its whole family; a pack blocks only the same pack', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await recordPendingAttempt('alice', PLAN, 'plan');
    await recordPendingAttempt('alice', PACK, 'pack');
    expect(blockingAttempt('alice', 'ai.veyrnox.generation.plus.annual')).toMatchObject({ productId: PLAN });
    expect(blockingAttempt('alice', 'ai.veyrnox.credits.392')).toBeNull();
    expect(blockingAttempt('alice', PACK)).toMatchObject({ productId: PACK });
});

test('no attempt stops blocking by the clock alone', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await recordPendingAttempt('alice', PACK, 'pack');
    await recordPendingAttempt('alice', PLAN, 'plan');
    clock += PENDING_ATTEMPT_TTL_MS * 10;
    expect(blockingAttempt('alice', PACK)).toMatchObject({ productId: PACK });
    expect(blockingAttempt('alice', PLAN)).toMatchObject({ productId: PLAN });
});

test('an old pack handoff stays blocked across a failed charge save, a restart, stale history and 24 hours (CWE-390/841)', async () => {
    let saved: string | null = null;
    let failWrites = false;
    const disk = { get: jest.fn(async () => saved), set: jest.fn(async (value: string) => { if (failWrites) throw new Error('keychain'); saved = value; }) };
    resetPendingAttemptsForTests(disk, () => clock);
    // The reservation reaches storage before the sheet opens.
    expect(await recordPendingAttempt('alice', PACK, 'pack', { baseline: ['tx-old'], credits: 156, balanceBefore: 10 })).toEqual(expect.any(String));
    // The store charges; saving the charge fails on every retry, so it is never reported as saved.
    failWrites = true;
    expect(await markPackCharged('alice', PACK, 'tx-new', 'store')).toBe(false);
    expect(disk.set).toHaveBeenCalledTimes(4);
    // Relaunch: the ledger holds the uncharged reservation; the store history is stale (no tx-new); a day has passed.
    failWrites = false;
    resetPendingAttemptsForTests(disk, () => clock);
    clock += PENDING_ATTEMPT_TTL_MS + 60_000;
    expect(await loadPendingAttempts()).toBe(true);
    await reconcilePendingAttempts('alice', { entitlements: { active: {} }, nonSubscriptionTransactions: [
        { productIdentifier: PACK, transactionIdentifier: 'tx-old', purchaseDate: new Date(1_000).toISOString() },
    ] });
    // Zero repeat starts for the same pack: blocked, and a new reservation is refused.
    expect(blockingAttempt('alice', PACK)).toMatchObject({ productId: PACK, transactionId: null });
    expect(await recordPendingAttempt('alice', PACK, 'pack')).toBeNull();
    // Other packs stay available.
    expect(blockingAttempt('alice', 'ai.veyrnox.credits.392')).toBeNull();
    expect(await recordPendingAttempt('alice', 'ai.veyrnox.credits.392', 'pack')).toEqual(expect.any(String));
});

test('a plan handoff past its time limit is released only when a fresh record shows no entitlement in its family', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await recordPendingAttempt('alice', PLAN, 'plan');
    clock += PENDING_ATTEMPT_TTL_MS + 1;
    await reconcilePendingAttempts('alice', { entitlements: null });
    expect(blockingAttempt('alice', PLAN)).not.toBeNull(); // unknown entitlements fail closed
    await reconcilePendingAttempts('alice', { entitlements: { active: { generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.plus.monthly' } } } });
    expect(blockingAttempt('alice', PLAN)).not.toBeNull(); // an entitlement in its family may be this charge
    await reconcilePendingAttempts('alice', { entitlements: { active: {} } });
    expect(blockingAttempt('alice', PLAN)).toBeNull();
});

test('clearing removes only the attempt with that durable id, for that account, while uncharged', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    const plan = await recordPendingAttempt('alice', PLAN, 'plan');
    const pack = await recordPendingAttempt('alice', PACK, 'pack');
    const bobs = await recordPendingAttempt('bob', PACK, 'pack');
    expect(await clearPendingAttempt('bob', pack)).toBe(false); // right id, wrong account
    expect(await clearPendingAttempt('alice', 'not-an-attempt')).toBe(false);
    expect(await clearPendingAttempt('alice', null)).toBe(false);
    expect(await clearPendingAttempt('alice', pack)).toBe(true);
    expect(await clearPendingAttempt('alice', pack)).toBe(false); // single use
    expect(pendingAttemptsSnapshot().map(item => item.attemptId)).toEqual([plan, bobs]);
});

test('a charged attempt can never be cleared by a terminal event, even with its own id', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    const pack = await recordPendingAttempt('alice', PACK, 'pack');
    expect(await markPackCharged('alice', PACK, 'tx-new', 'store')).toBe(true);
    expect(await clearPendingAttempt('alice', pack)).toBe(false);
    expect(blockingAttempt('alice', PACK)).toMatchObject({ attemptId: pack, transactionId: 'tx-new' });
});

test('a replacement attempt for the same product is not cleared by the old attempt\'s id', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    const old = await recordPendingAttempt('alice', PACK, 'pack');
    expect(await clearPendingAttempt('alice', old)).toBe(true);
    const next = await recordPendingAttempt('alice', PACK, 'pack');
    expect(next).not.toBe(old);
    expect(await clearPendingAttempt('alice', old)).toBe(false);
    expect(blockingAttempt('alice', PACK)).toMatchObject({ attemptId: next });
});

describe('pack fulfilment is tied to one transaction', () => {
    beforeEach(async () => {
        resetPendingAttemptsForTests(memory().storage, () => clock);
        await recordPendingAttempt('alice', PACK, 'pack', { baseline: ['tx-old'], credits: 156, balanceBefore: 10 });
    });

    test('a transaction that existed before the attempt cannot settle it', async () => {
        expect(await markPackCharged('alice', PACK, 'tx-old', 'store')).toBe(false);
        expect(await markPackCharged('alice', PACK, undefined, 'store')).toBe(false);
        expect(await markPackCharged('alice', PACK, '', 'store')).toBe(false);
    });
    test('one transaction proves one attempt, and is remembered', async () => {
        expect(await markPackCharged('alice', PACK, 'tx-new', 'store')).toBe(true);
        expect(await markPackCharged('alice', PACK, 'tx-new', 'store')).toBe(true); // the same proof again is idempotent
        expect(await markPackCharged('alice', PACK, 'tx-other', 'store')).toBe(false); // a second transaction cannot re-tie it
        expect(consumedTransactionsSnapshot()).toEqual([{ owner: 'alice', transactionId: 'tx-new', kind: 'store' }]);
        expect(settleFulfilledPack('alice', 'tx-new')).toBe(true);
        await recordPendingAttempt('alice', PACK, 'pack', { baseline: [], credits: 156, balanceBefore: 166 });
        expect(await markPackCharged('alice', PACK, 'tx-new', 'store')).toBe(false);
    });
    test('the charge is reported saved only after storage has it, retrying a failed write', async () => {
        let fails = 2;
        const disk = memory();
        const flaky = { get: disk.storage.get, set: jest.fn(async (value: string) => { if (fails-- > 0) throw new Error('busy'); await disk.storage.set(value); }) };
        resetPendingAttemptsForTests(flaky, () => clock);
        await loadPendingAttempts();
        fails = 0;
        await recordPendingAttempt('alice', PACK, 'pack', { baseline: [] });
        fails = 2;
        expect(await markPackCharged('alice', PACK, 'tx-new', 'store')).toBe(true);
        expect(JSON.parse(disk.read() as string).attempts[0].transactionId).toBe('tx-new');
    });
    test('no balance reading exists that can release a pack, charged or not', async () => {
        expect(Object.keys(jest.requireActual('../src/billing/pendingAttempts'))).not.toContain('releaseDeliveredPacks');
        await markPackCharged('alice', PACK, 'tx-new', 'store');
        expect(blockingAttempt('alice', PACK)).toMatchObject({ productId: PACK, transactionId: 'tx-new' });
    });
    test('a charged pack never expires while its fulfilment is unresolved', async () => {
        await markPackCharged('alice', PACK, 'tx-new', 'store');
        clock += PENDING_ATTEMPT_TTL_MS * 30;
        expect(blockingAttempt('alice', PACK)).toMatchObject({ transactionId: 'tx-new' });
    });
    test('only proof for its own transaction and account releases a charged pack', async () => {
        await markPackCharged('alice', PACK, 'tx-new', 'store');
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
    test('reconcile ties a new, recent transaction and ignores old or used ones', async () => {
        const at = (ms: number) => new Date(ms).toISOString();
        await reconcilePendingAttempts('alice', { nonSubscriptionTransactions: [
            { productIdentifier: PACK, transactionIdentifier: 'tx-old', purchaseDate: at(clock) },
            { productIdentifier: PACK, transactionIdentifier: 'tx-stale', purchaseDate: at(clock - 3_600_000) },
        ] });
        expect(pendingAttemptsSnapshot()[0].transactionId).toBeNull();
        await reconcilePendingAttempts('alice', { nonSubscriptionTransactions: [{ productIdentifier: PACK, transactionIdentifier: 'tx-new', purchaseDate: at(clock + 1000) }] });
        expect(pendingAttemptsSnapshot()[0].transactionId).toBe('tx-new');
    });
});

test('reconcile clears a plan only on its exact entitlement, and never clears everything', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await recordPendingAttempt('alice', PLAN, 'plan');
    await recordPendingAttempt('alice', PACK, 'pack');
    await reconcilePendingAttempts('alice', { entitlements: { active: { generation: { isActive: true, productIdentifier: 'ai.veyrnox.generation.plus.monthly' } } } });
    expect(blockingAttempt('alice', PLAN)).not.toBeNull();
    await reconcilePendingAttempts('alice', { entitlements: { active: { generation: { isActive: true, productIdentifier: PLAN } } } });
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
