import { ApiError } from '../src/lib/api';
import {
    PACK_CREDIT_POLL_DELAYS_MS, PACK_STATUS_TIMEOUT_MS, awaitPackCredit, checkChargedPacks, publishBalanceAfterCredit, readPackStatus,
    settleCreditedPack, type PackStatusClient,
} from '../src/billing/packCredit';
import { subscribeBalance } from '../src/lib/balanceEvents';
import {
    blockingAttempt, chargedPacks, loadPendingAttempts, markPackCharged, pendingAttemptsSnapshot, recordPendingAttempt,
    resetPendingAttemptsForTests,
} from '../src/billing/pendingAttempts';

// jest hoists this above the import.
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => undefined) }));

// A fake keychain that keeps what was written, so a "relaunch" can read it back.
function memory(initial: string | null = null) {
    let saved = initial;
    return { storage: { get: jest.fn(async () => saved), set: jest.fn(async (value: string) => { saved = value; }) }, read: () => saved };
}
const fakeApi = (answer: (path: string) => Promise<unknown>) => ({ request: jest.fn(async (path: string) => answer(path)) }) as unknown as PackStatusClient & { request: jest.Mock };
const PACK = 'ai.veyrnox.credits.156';
const OWNER = 'alice';
let clock = 1_000_000;
beforeEach(() => { clock = 1_000_000; });

// A pack whose store charge is proven and tied to its attempt (the state after a purchase that was charged).
async function chargedPack(tx = 'tx-1') {
    expect(await recordPendingAttempt(OWNER, PACK, 'pack', { baseline: [], credits: 156, balanceBefore: 0 })).not.toBeNull();
    expect(await markPackCharged(OWNER, PACK, tx, 'store')).toBe(true);
}

test('only a credited status settles a charged pack, and the same pack can then be bought again', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    expect(await loadPendingAttempts()).toBe(true);
    await chargedPack();
    const api = fakeApi(async () => ({ status: 'credited' }));

    expect(await settleCreditedPack(api, OWNER, 'tx-1', 'store')).toBe(true);

    expect(api.request).toHaveBeenCalledWith('/api/v1/store-purchases/status?transactionId=tx-1',
        { cache: 'no-store' }, expect.objectContaining({ owner: OWNER, timeoutMs: PACK_STATUS_TIMEOUT_MS }));
    expect(blockingAttempt(OWNER, PACK)).toBeNull();
    expect(await recordPendingAttempt(OWNER, PACK, 'pack', { baseline: [], credits: 156, balanceBefore: 0 })).not.toBeNull();
});

// Every answer that is not "credited" keeps the entry. None of them may settle or clear it on a guess.
const notCredited: Array<[string, () => Promise<unknown>]> = [
    ['pending', async () => ({ status: 'pending' })],
    ['unknown', async () => ({ status: 'unknown' })],
    ['an answer with no status', async () => ({})],
    ['a null answer', async () => null],
    ['an upper-case status', async () => ({ status: 'CREDITED' })],
    ['404 (store billing off)', async () => { throw new ApiError(404, 'not_found'); }],
    ['401 (not signed in)', async () => { throw new ApiError(401, 'unauthorized'); }],
    ['400 (bad id)', async () => { throw new ApiError(400, 'transaction_id_invalid'); }],
    ['429 (rate limited)', async () => { throw new ApiError(429, 'rate_limited'); }],
    ['503 (try later)', async () => { throw new ApiError(503, 'service_unavailable'); }],
    ['a timeout', async () => { throw new Error('request_timeout'); }],
    ['offline', async () => { throw new TypeError('Network request failed'); }],
];

test.each(notCredited)('%s keeps the charged pack pending and still blocking', async (_name, answer) => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await loadPendingAttempts();
    await chargedPack();
    const api = fakeApi(answer);

    expect(await settleCreditedPack(api, OWNER, 'tx-1', 'store')).toBe(false);

    expect(api.request).toHaveBeenCalledTimes(1);
    expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
    expect(chargedPacks(OWNER)).toEqual([{ productId: PACK, transactionId: 'tx-1', transactionKind: 'store' }]);
    expect(pendingAttemptsSnapshot()).toHaveLength(1);
});

test('a transaction id outside the server rule is never sent, and the entry stays', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await loadPendingAttempts();
    await chargedPack('tx-1');
    const api = fakeApi(async () => ({ status: 'credited' }));

    for (const bad of ['', 'has space', 'tx/1', 'x'.repeat(201)]) {
        expect(await readPackStatus(api, OWNER, bad, 'store')).toBe('unresolved');
    }
    expect(api.request).not.toHaveBeenCalled();
    expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});

test('a charged pack survives an app restart mid-wait and settles on the first credited answer after it', async () => {
    const first = memory();
    resetPendingAttemptsForTests(first.storage, () => clock);
    await loadPendingAttempts();
    await chargedPack();

    // Relaunch: a new process reads the saved ledger again.
    const second = memory(first.read());
    resetPendingAttemptsForTests(second.storage, () => clock);
    expect(await loadPendingAttempts()).toBe(true);
    expect(chargedPacks(OWNER)).toEqual([{ productId: PACK, transactionId: 'tx-1', transactionKind: 'store' }]);

    expect(await settleCreditedPack(fakeApi(async () => ({ status: 'pending' })), OWNER, 'tx-1', 'store')).toBe(false);
    expect(blockingAttempt(OWNER, PACK)).not.toBeNull();

    expect(await settleCreditedPack(fakeApi(async () => ({ status: 'credited' })), OWNER, 'tx-1', 'store')).toBe(true);
    expect(JSON.parse(second.read() ?? '{}').attempts).toEqual([]); // the settle is saved, not only in memory
});

test('after a purchase, polling is bounded by the backoff and stops at the first credited answer', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await loadPendingAttempts();
    await chargedPack();
    const sleeps: number[] = [];
    let calls = 0;
    const api = fakeApi(async () => (++calls === 2 ? { status: 'credited' } : { status: 'pending' }));

    const credited = await awaitPackCredit(api, OWNER, 'tx-1', 'store', { sleep: async ms => { sleeps.push(ms); }, stillOwner: () => true });

    expect(credited).toBe(true);
    expect(calls).toBe(2);
    expect(sleeps).toEqual(PACK_CREDIT_POLL_DELAYS_MS.slice(0, 2));
    expect(blockingAttempt(OWNER, PACK)).toBeNull();
});

test('polling with no credited answer gives up after the fixed number of checks and keeps the entry', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await loadPendingAttempts();
    await chargedPack();
    const sleeps: number[] = [];
    const api = fakeApi(async () => ({ status: 'pending' }));

    expect(await awaitPackCredit(api, OWNER, 'tx-1', 'store', { sleep: async ms => { sleeps.push(ms); }, stillOwner: () => true })).toBe(false);

    expect(api.request).toHaveBeenCalledTimes(PACK_CREDIT_POLL_DELAYS_MS.length);
    expect(sleeps).toEqual([...PACK_CREDIT_POLL_DELAYS_MS]);
    expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});

test('polling stops at once when the account has changed, without any request', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await loadPendingAttempts();
    await chargedPack();
    const api = fakeApi(async () => ({ status: 'credited' }));

    expect(await awaitPackCredit(api, OWNER, 'tx-1', 'store', { sleep: async () => undefined, stillOwner: () => false })).toBe(false);
    expect(api.request).not.toHaveBeenCalled();
    expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
});

test('a check on app start or foreground settles only the bound account\'s credited packs', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    await loadPendingAttempts();
    await chargedPack('tx-1');
    expect(await recordPendingAttempt('bob', PACK, 'pack', { baseline: [], credits: 156, balanceBefore: 0 })).not.toBeNull();
    expect(await markPackCharged('bob', PACK, 'tx-bob', 'store')).toBe(true);
    const api = fakeApi(async () => ({ status: 'credited' }));

    await checkChargedPacks(api, OWNER);

    expect(api.request).toHaveBeenCalledTimes(1);
    expect(api.request.mock.calls[0][0]).toBe('/api/v1/store-purchases/status?transactionId=tx-1');
    expect(blockingAttempt(OWNER, PACK)).toBeNull();
    expect(blockingAttempt('bob', PACK)).not.toBeNull();
});

test('checkChargedPacks reports how many packs it released, so the balance can follow at once', async () => {
    resetPendingAttemptsForTests(memory().storage, () => clock);
    expect(await loadPendingAttempts()).toBe(true);
    await chargedPack('tx-1');
    const api = fakeApi(async () => ({ status: 'credited' }));

    expect(await checkChargedPacks(api, OWNER)).toBe(1);
});

test('a released pack publishes the server balance to mounted balance views, and nothing is published otherwise', async () => {
    const seen: [string, number][] = [];
    const unsubscribe = subscribeBalance((user, balance) => { seen.push([user, balance]); });
    const api = { getBalance: jest.fn(async () => ({ balance: 1050 })) };
    try {
        await publishBalanceAfterCredit(api, OWNER, 0);
        expect(api.getBalance).not.toHaveBeenCalled();
        await publishBalanceAfterCredit(api, OWNER, 1);
    } finally {
        unsubscribe();
    }
    expect(api.getBalance).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([[OWNER, 1050]]);
});

test('a failed balance read after a release does not throw; the next balance read still corrects it', async () => {
    const api = { getBalance: jest.fn(async () => { throw new Error('offline'); }) };
    await expect(publishBalanceAfterCredit(api, OWNER, 1)).resolves.toBeUndefined();
});
