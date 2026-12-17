import { checkChargedPacks, type PackStatusClient } from '../src/billing/packCredit';
import {
    blockingAttempt, chargedPacks, loadPendingAttempts, markPackCharged, pendingAttemptsSnapshot, recordPendingAttempt,
    reconcilePendingAttempts, resetPendingAttemptsForTests, settleCreditedPackDurably, transactionIdsFor,
} from '../src/billing/pendingAttempts';

// jest hoists this above the import.
jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => undefined) }));

// A fake keychain that keeps what was written, so a "relaunch" can read it back.
function memory(initial: string | null = null) {
    let saved = initial;
    return { storage: { get: jest.fn(async () => saved), set: jest.fn(async (value: string) => { saved = value; }) }, read: () => saved };
}
const api = () => ({ request: jest.fn(async () => ({ status: 'pending' })) }) as unknown as PackStatusClient & { request: jest.Mock };
const PACK = 'ai.veyrnox.credits.156';
const OWNER = 'alice';
const at = (ms: number) => new Date(ms).toISOString();
let clock = 1_000_000;
beforeEach(() => { clock = 1_000_000; });

describe('store and RevenueCat transaction ids are kept apart', () => {
    test('a purchase seen directly and later in the account record never matches a second attempt for the same pack', async () => {
        resetPendingAttemptsForTests(memory().storage, () => clock);
        await loadPendingAttempts();
        // Purchase 1: the store reports its own id S1; the account record also holds the RevenueCat id R1 for it.
        expect(await recordPendingAttempt(OWNER, PACK, 'pack', { baseline: [] })).not.toBeNull();
        expect(await markPackCharged(OWNER, PACK, 'S1', 'store', ['R1'])).toBe(true);
        expect(await settleCreditedPackDurably(OWNER, 'S1', 'store')).toBe(true);
        // Purchase 2 starts while the account record still lacks R1 (a lagging read); R1 then appears with a recent date.
        clock += 1000;
        expect(await recordPendingAttempt(OWNER, PACK, 'pack', { baseline: [] })).not.toBeNull();
        await reconcilePendingAttempts(OWNER, { nonSubscriptionTransactions: [
            { productIdentifier: PACK, transactionIdentifier: 'R1', purchaseDate: at(clock) },
        ] });
        expect(pendingAttemptsSnapshot()).toHaveLength(1);
        expect(pendingAttemptsSnapshot()[0].transactionId).toBeNull();
        expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
    });

    test('a genuine second purchase of the same pack still matches its own attempt', async () => {
        resetPendingAttemptsForTests(memory().storage, () => clock);
        await loadPendingAttempts();
        expect(await recordPendingAttempt(OWNER, PACK, 'pack', { baseline: [] })).not.toBeNull();
        expect(await markPackCharged(OWNER, PACK, 'S1', 'store', ['R1'])).toBe(true);
        expect(await settleCreditedPackDurably(OWNER, 'S1', 'store')).toBe(true);
        clock += 1000;
        const baseline = transactionIdsFor({ nonSubscriptionTransactions: [{ productIdentifier: PACK, transactionIdentifier: 'R1' }] }, PACK);
        expect(await recordPendingAttempt(OWNER, PACK, 'pack', { baseline })).not.toBeNull();
        clock += 1000;
        await reconcilePendingAttempts(OWNER, { nonSubscriptionTransactions: [
            { productIdentifier: PACK, transactionIdentifier: 'R1', purchaseDate: at(clock - 2000) },
            { productIdentifier: PACK, transactionIdentifier: 'R2', purchaseDate: at(clock) },
        ] });
        const [attempt] = pendingAttemptsSnapshot();
        expect(attempt.transactionId).toBe('R2');
        expect(attempt.transactionKind).toBe('rc');
    });

    test('a saved record with no id kind is a RevenueCat id: it is never sent to the status route', async () => {
        const legacy = JSON.stringify({ v: 2,
            attempts: [{ attemptId: 'a1', owner: OWNER, productId: PACK, kind: 'pack', startedAt: clock, baseline: [], transactionId: 'R9' }],
            consumed: [{ owner: OWNER, transactionId: 'R9' }] });
        resetPendingAttemptsForTests(memory(legacy).storage, () => clock);
        expect(await loadPendingAttempts()).toBe(true);
        expect(chargedPacks(OWNER)).toEqual([{ productId: PACK, transactionId: 'R9', transactionKind: 'rc' }]);
        const client = api();
        await checkChargedPacks(client, OWNER);
        expect(client.request).not.toHaveBeenCalled();
        expect(blockingAttempt(OWNER, PACK)).not.toBeNull();
    });

    test('a RevenueCat-only charge stays pending and sends nothing, while a store-kind charge is polled', async () => {
        resetPendingAttemptsForTests(memory().storage, () => clock);
        await loadPendingAttempts();
        expect(await recordPendingAttempt(OWNER, PACK, 'pack', { baseline: [] })).not.toBeNull();
        await reconcilePendingAttempts(OWNER, { nonSubscriptionTransactions: [
            { productIdentifier: PACK, transactionIdentifier: 'R1', purchaseDate: at(clock) },
        ] });
        const client = api();
        await checkChargedPacks(client, OWNER);
        expect(client.request).not.toHaveBeenCalled();
        expect(blockingAttempt(OWNER, PACK)).not.toBeNull();

        // Same account, a store-kind charge for a second pack attempt: this one is polled by its store id.
        const OTHER = 'ai.veyrnox.credits.450';
        expect(await recordPendingAttempt(OWNER, OTHER, 'pack', { baseline: [] })).not.toBeNull();
        expect(await markPackCharged(OWNER, OTHER, 'S7', 'store')).toBe(true);
        await checkChargedPacks(client, OWNER);
        expect(client.request).toHaveBeenCalledTimes(1);
        expect(client.request.mock.calls[0][0]).toBe('/api/v1/store-purchases/status?transactionId=S7');
    });

    test('a store proof for a purchase first matched by its RevenueCat id upgrades that attempt to the store id', async () => {
        resetPendingAttemptsForTests(memory().storage, () => clock);
        await loadPendingAttempts();
        expect(await recordPendingAttempt(OWNER, PACK, 'pack', { baseline: [] })).not.toBeNull();
        await reconcilePendingAttempts(OWNER, { nonSubscriptionTransactions: [
            { productIdentifier: PACK, transactionIdentifier: 'R1', purchaseDate: at(clock) },
        ] });
        expect(await markPackCharged(OWNER, PACK, 'S1', 'store', ['R1'])).toBe(true);
        expect(chargedPacks(OWNER)).toEqual([{ productId: PACK, transactionId: 'S1', transactionKind: 'store' }]);
    });
});
