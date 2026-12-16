import { resetNativeLeaseForTests, reserveNative, releaseNative, nativeHeld, transactionMatches, runExclusiveRestore, EXTERNAL_PREPARE_TIMEOUT_MS, settleExternalUnmount, startExternalPurchase, startPurchase, getPurchaseSnapshot, abortPreparing, purchaseBusy, syncPurchaseSession, acquirePurchaseAuxiliary } from '../src/billing/storePurchaseStore';
import { bindCacheUser, getCacheUser, wipeCache } from '../src/lib/appCache';
import { subscribeBalance } from '../src/lib/balanceEvents';
import { waitForBalanceChange } from '../src/lib/billing';
import { blockingAttempt, pendingAttemptsSnapshot, recordPendingAttempt, resetPendingAttemptsForTests } from '../src/billing/pendingAttempts';
function deferred<T>() {
    let resolve!: (value: T) => void, reject!: (error: Error) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
}
const pkg = { identifier: 'pack', product: { identifier: 'ai.veyrnox.credits.100', priceString: '£4.99' } } as any;
const planPkg = { identifier: 'starter', product: { identifier: 'ai.veyrnox.generation.starter.monthly', priceString: '£9.99' } } as any;
const publishPkg = { identifier: 'publish', product: { identifier: 'ai.veyrnox.publish.monthly', priceString: '£19.99' } } as any;
let generation = 0;
const beginSessionTask = () => {
    const gen = generation, user = getCacheUser();
    return { gen, user: user ?? null, current: () => gen === generation && user === getCacheUser(), tokens: {} as any };
};
const api = { getBalance: jest.fn() };
const billing = { canPurchase: true, canRestore: true, generationPurchaseReady: true, purchase: jest.fn(), restore: jest.fn() };
const deps = { api, billing, beginSessionTask };
const pack = { kind: 'pack' as const, pkg, expectedCredits: 100 };
function start() { const op = startPurchase(pack, deps); if (typeof op === 'string') throw Error(op); return op; }
function external(request: Parameters<typeof startExternalPurchase>[0] = pack) {
    const op = startExternalPurchase(request, deps); if (typeof op === 'string') throw Error(op); return op;
}
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
beforeEach(async () => {
    jest.useFakeTimers(); resetPendingAttemptsForTests(); await wipeCache(); await bindCacheUser('buyer'); generation++; resetNativeLeaseForTests();
    api.getBalance.mockReset().mockResolvedValue({ balance: 0 }); billing.purchase.mockReset().mockResolvedValue('purchased');
    billing.restore.mockReset().mockResolvedValue(true); billing.canPurchase = true; billing.canRestore = true; billing.generationPurchaseReady = true;
});
afterEach(async () => { await wipeCache(); jest.clearAllTimers(); jest.useRealTimers(); });
test('locks synchronously during a slow baseline and aborts before the native call', async () => {
    const baseline = deferred<{ balance: number }>(); api.getBalance.mockReturnValue(baseline.promise);
    const op = start(); expect(getPurchaseSnapshot().phase).toBe('preparing');
    expect(startPurchase(pack, deps)).toBe('busy'); expect(api.getBalance).toHaveBeenCalledTimes(1);
    abortPreparing(op.opId);
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'idle', outcome: null });
    expect(getPurchaseSnapshot().opId).not.toBe(op.opId);
    baseline.resolve({ balance: 0 }); await op.completion;
    expect(billing.purchase).not.toHaveBeenCalled(); expect(getPurchaseSnapshot().outcome).toBeNull();
});
test('confirmation survives dismissal, keeps the shared lock and publishes only the minimum increase', async () => {
    const published = jest.fn(), unsubscribe = subscribeBalance(published);
    api.getBalance.mockResolvedValueOnce({ balance: 5 }).mockResolvedValueOnce({ balance: 104 }).mockResolvedValue({ balance: 105 });
    const op = start(); await flush();
    expect(getPurchaseSnapshot().phase).toBe('confirming'); abortPreparing(op.opId);
    expect(startPurchase(pack, deps)).toBe('busy'); expect(published).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(2000); await op.completion;
    expect(getPurchaseSnapshot().outcome).toEqual({ kind: 'credited', balance: 105, credits: 100, price: '£4.99' });
    expect(published).toHaveBeenCalledWith('buyer', 105); expect(purchaseBusy()).toBe(false); unsubscribe();
});
test.each(['owner', 'generation'])('late native completion after %s change keeps the store reserved, then cannot touch a replacement', async change => {
    const published = jest.fn(), unsubscribe = subscribeBalance(published);
    const oldNative = deferred<string>(), newBaseline = deferred<{ balance: number }>();
    billing.purchase.mockReturnValueOnce(oldNative.promise);
    const old = start(); await flush(); expect(getPurchaseSnapshot().phase).toBe('store');
    if (change === 'owner') await bindCacheUser('other'); else generation++;
    syncPurchaseSession(beginSessionTask());
    // The old sheet is still open natively: nothing new may start until it settles.
    expect(startPurchase(pack, deps)).toBe('busy'); expect(nativeHeld()).toBe(true);
    oldNative.resolve('purchased'); await old.completion;
    expect(nativeHeld()).toBe(false);
    api.getBalance.mockReturnValueOnce(newBaseline.promise);
    const replacement = start(); const snapshot = getPurchaseSnapshot();
    await flush();
    expect(getPurchaseSnapshot()).toBe(snapshot); expect(purchaseBusy()).toBe(true);
    expect(published).not.toHaveBeenCalled();
    abortPreparing(replacement.opId); newBaseline.resolve({ balance: 0 }); await replacement.completion; unsubscribe();
});

test('provider exclusion survives an A to B to A switch until the native work settles', async () => {
    const oldNative = deferred<string>();
    billing.purchase.mockReturnValueOnce(oldNative.promise);
    const old = start(); await flush(); expect(billing.purchase).toHaveBeenCalledTimes(1);
    await bindCacheUser('other'); syncPurchaseSession(beginSessionTask());
    await bindCacheUser('buyer'); generation++; syncPurchaseSession(beginSessionTask());
    expect(startPurchase(pack, deps)).toBe('busy');
    expect(await runExclusiveRestore(billing.restore)).toBe('busy');
    expect(reserveNative('purchase')).toBeNull();
    expect(billing.restore).not.toHaveBeenCalled(); expect(billing.purchase).toHaveBeenCalledTimes(1);
    oldNative.resolve('cancelled'); await old.completion;
    expect(nativeHeld()).toBe(false);
    expect(await runExclusiveRestore(billing.restore)).toBe('restored');
});

test.each(['restore first', 'purchase first'])('Restore racing a direct purchase starts exactly one provider call (%s)', async order => {
    const native = jest.fn(), gate = deferred<void>();
    const directPurchase = () => { const lease = reserveNative('purchase'); if (!lease) return 'busy'; native('purchase'); return gate.promise.finally(() => releaseNative(lease)); };
    const restore = () => runExclusiveRestore(async () => { native('restore'); await gate.promise; return 'none'; });
    const [first, second] = order === 'restore first' ? [restore(), directPurchase()] : [directPurchase(), restore()];
    expect(native).toHaveBeenCalledTimes(1);
    expect(order === 'restore first' ? second : await second).toBe('busy');
    gate.resolve(); await first;
    expect(nativeHeld()).toBe(false);
});

test('a screen restore that outlives its account reports stale so the screen stays quiet', async () => {
    const native = deferred<boolean>();
    const verdict = runExclusiveRestore(() => native.promise);
    await bindCacheUser('other'); syncPurchaseSession(beginSessionTask());
    native.resolve(true);
    expect(await verdict).toBe('stale');
});

test('store transactions match exactly, allowing only a Google Play subscription id for its own base plan', () => {
    expect(transactionMatches('ai.veyrnox.credits.100', 'ai.veyrnox.credits.100')).toBe(true);
    expect(transactionMatches('ai.veyrnox.generation.starter.annual', 'ai.veyrnox.generation.starter.annual:annual')).toBe(true);
    expect(transactionMatches('ai.veyrnox.generation.starter.annual:promo', 'ai.veyrnox.generation.starter.annual:annual')).toBe(false);
    expect(transactionMatches('ai.veyrnox.generation.starter.annual:annual', 'ai.veyrnox.generation.starter.annual')).toBe(false);
    expect(transactionMatches('ai.veyrnox.credits.392', 'ai.veyrnox.credits.100')).toBe(false);
    expect(transactionMatches('', 'ai.veyrnox.credits.100')).toBe(false);
    expect(transactionMatches(undefined, 'ai.veyrnox.credits.100')).toBe(false);
});
test('owner change during confirmation publishes nothing', async () => {
    const read = deferred<{ balance: number }>(), published = jest.fn(), unsubscribe = subscribeBalance(published);
    api.getBalance.mockResolvedValueOnce({ balance: 0 }).mockReturnValue(read.promise);
    const op = start(); await flush(); expect(getPurchaseSnapshot().phase).toBe('confirming');
    await bindCacheUser('other'); await op.completion;
    read.resolve({ balance: 100 }); await flush();
    expect(published).not.toHaveBeenCalled(); expect(getPurchaseSnapshot().phase).toBe('idle'); unsubscribe();
});
test.each([
    ['same-account re-login', 'balance'], ['same-account re-login', 'failure'],
    ['sign-out', 'balance'], ['sign-out', 'failure'],
])('%s during confirming resets identity and ignores a late %s', async (change, completion) => {
    const read = deferred<{ balance: number }>(), published = jest.fn(), unsubscribe = subscribeBalance(published);
    api.getBalance.mockResolvedValueOnce({ balance: 0 }).mockReturnValue(read.promise);
    const op = start(); await flush(); expect(getPurchaseSnapshot().phase).toBe('confirming');
    if (change === 'sign-out') await wipeCache();
    else { generation++; syncPurchaseSession(beginSessionTask()); }
    const reset = getPurchaseSnapshot();
    expect(reset).toMatchObject({ phase: 'idle', kind: null, productId: null, outcome: null }); expect(reset.opId).not.toBe(op.opId);
    expect(reset.owner).toBe(change === 'sign-out' ? undefined : 'buyer'); expect(purchaseBusy()).toBe(false);
    // Completes before the old read and without advancing the 40-second deadline.
    await op.completion;
    if (completion === 'balance') read.resolve({ balance: 100 }); else read.reject(new Error('offline'));
    await flush();
    expect(getPurchaseSnapshot()).toBe(reset); expect(published).not.toHaveBeenCalled();
    expect(api.getBalance).toHaveBeenCalledTimes(2); unsubscribe();
});
test.each(['owner', 'generation', 'sign-out'])('%s invalidation interrupts the confirmation retry interval immediately', async change => {
    const op = start(); await flush(); expect(getPurchaseSnapshot().phase).toBe('confirming');
    expect(api.getBalance).toHaveBeenCalledTimes(2);
    if (change === 'owner') await bindCacheUser('other');
    else if (change === 'sign-out') await wipeCache();
    else { generation++; syncPurchaseSession(beginSessionTask()); }
    await op.completion;
    await jest.advanceTimersByTimeAsync(40000);
    expect(api.getBalance).toHaveBeenCalledTimes(2);
});
test('a real elapsed deadline includes a stalled read and rejects a late balance', async () => {
    const read = deferred<number>();
    const pending = waitForBalanceChange(() => read.promise, 0, { minimumIncrease: 100, deadlineMs: Date.now() + 40000 });
    await jest.advanceTimersByTimeAsync(40000); expect(await pending).toEqual({ changed: false, balance: 0 });
    read.resolve(100); await flush();
});
test('auxiliary cancellation and retry work excludes purchases in both directions', async () => {
    const release = acquirePurchaseAuxiliary(beginSessionTask()); expect(release).not.toBeNull();
    expect(startPurchase(pack, deps)).toBe('busy'); release!();
    const baseline = deferred<{ balance: number }>(); api.getBalance.mockReturnValueOnce(baseline.promise);
    const op = start(); expect(acquirePurchaseAuxiliary(beginSessionTask())).toBeNull();
    abortPreparing(op.opId); baseline.resolve({ balance: 0 }); await op.completion;
});
test('restore remains available with sales closed', async () => {
    billing.canPurchase = false; expect(startPurchase(pack, deps)).toBe('unavailable');
    const restored = startPurchase({ kind: 'restore' }, deps); if (typeof restored === 'string') throw Error(restored);
    await restored.completion; expect(billing.restore).toHaveBeenCalledTimes(1); expect(getPurchaseSnapshot().outcome?.kind).toBe('restored');
});

test('external pack locks synchronously and captures its baseline before StoreKit may resume', async () => {
    const baseline = deferred<{ balance: number }>(); api.getBalance.mockReturnValueOnce(baseline.promise);
    const op = external();
    expect(getPurchaseSnapshot()).toMatchObject({ opId: op.opId, phase: 'preparing', kind: 'pack', productId: pkg.product.identifier });
    expect(startPurchase(pack, deps)).toBe('busy');
    expect(startExternalPurchase(pack, deps)).toBe('busy');
    expect(op.markStore()).toBe(false);
    baseline.resolve({ balance: 4 });
    expect(await op.ready).toBe(true);
    expect(op.markStore()).toBe(true);
    expect(getPurchaseSnapshot().phase).toBe('store');
});

test('external pack completion shares webhook reconciliation and the exact receipt outcome', async () => {
    const published = jest.fn(), unsubscribe = subscribeBalance(published);
    api.getBalance.mockResolvedValueOnce({ balance: 5 }).mockResolvedValueOnce({ balance: 104 }).mockResolvedValue({ balance: 105 });
    const op = external(); expect(await op.ready).toBe(true); expect(op.markStore()).toBe(true);
    const completion = op.complete(pkg.product.identifier, undefined, 'GPA.1234');
    expect(getPurchaseSnapshot().phase).toBe('confirming');
    await jest.advanceTimersByTimeAsync(2000);
    expect(await completion).toEqual({ kind: 'credited', balance: 105, credits: 100, price: '£4.99' });
    expect(getPurchaseSnapshot().outcome).toEqual({ kind: 'credited', balance: 105, credits: 100, price: '£4.99' });
    expect(published).toHaveBeenCalledWith('buyer', 105); unsubscribe();
});

test('an unrelated balance increase never confirms a pack without its own store transaction', async () => {
    const published = jest.fn(), unsubscribe = subscribeBalance(published);
    api.getBalance.mockResolvedValueOnce({ balance: 5 }).mockResolvedValue({ balance: 500 });
    const op = external(); expect(await op.ready).toBe(true); expect(op.markStore()).toBe(true);
    expect(await op.complete(pkg.product.identifier)).toEqual({ kind: 'pending' });
    expect(published).not.toHaveBeenCalled();
    expect(blockingAttempt('buyer', pkg.product.identifier)).not.toBeNull();
    unsubscribe();
});

test('an unreconciled attempt survives relaunch and blocks a duplicate with zero store sheets', async () => {
    recordPendingAttempt('buyer', planPkg.product.identifier, 'plan', 1);
    const saved = JSON.stringify(pendingAttemptsSnapshot());
    resetPendingAttemptsForTests({ get: async () => saved, set: async () => undefined }); // a fresh launch
    const op = external({ kind: 'plan', pkg: { ...planPkg, identifier: 'starter-y', product: { ...planPkg.product, identifier: 'ai.veyrnox.generation.starter.annual' } } });
    expect(await op.ready).toBe(false); expect(op.markStore()).toBe(false);
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'pending' } });
    // Another account on the same phone is not blocked by the first account's attempt.
    await bindCacheUser('other'); syncPurchaseSession(beginSessionTask());
    const other = external({ kind: 'plan', pkg: planPkg }); expect(await other.ready).toBe(true);
});

test('a cancelled or failed sheet settles its attempt; a pending one keeps it', async () => {
    for (const [kind, kept] of [['cancelled', false], ['error', false], ['pending', true]] as const) {
        resetPendingAttemptsForTests();
        const op = external({ kind: 'plan', pkg: publishPkg }); expect(await op.ready).toBe(true); op.markStore();
        expect(blockingAttempt('buyer', publishPkg.product.identifier)).not.toBeNull();
        op.finish({ kind });
        expect(blockingAttempt('buyer', publishPkg.product.identifier) !== null).toBe(kept);
    }
});

test('external pack ends pending instead of locking forever on a mismatched completion callback', async () => {
    api.getBalance.mockResolvedValue({ balance: 0 });
    const op = external(); expect(await op.ready).toBe(true); op.markStore();
    expect(await op.complete('ai.veyrnox.credits.392')).toEqual({ kind: 'pending' });
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'pending' } });
});

test('external generation and Publish plans complete as subscribed only with a verified entitlement, without a balance read', async () => {
    for (const candidate of [planPkg, publishPkg]) {
        billing.generationPurchaseReady = candidate === planPkg;
        const op = external({ kind: 'plan', pkg: candidate });
        expect(await op.ready).toBe(true); expect(op.markStore()).toBe(true);
        expect(await op.complete(candidate.product.identifier, true)).toEqual({ kind: 'subscribed' });
        expect(api.getBalance).not.toHaveBeenCalled();
    }
});

test.each([undefined, false, 'unverified'] as const)('an external plan without verified entitlement (%p) waits for confirmation instead of reporting success', async confirmed => {
    const op = external({ kind: 'plan', pkg: publishPkg }); expect(await op.ready).toBe(true); op.markStore();
    expect(await op.complete(publishPkg.product.identifier, confirmed)).toEqual({ kind: 'pending' });
});

test('external Android plan completion accepts the subscription id only with an exact entitlement', async () => {
    const android = { identifier: 'starter-year', product: { identifier: 'ai.veyrnox.generation.starter.annual:annual', priceString: '£99.99' } } as any;
    const op = external({ kind: 'plan', pkg: android }); expect(await op.ready).toBe(true); op.markStore();
    expect(await op.complete('ai.veyrnox.generation.starter.annual', true)).toEqual({ kind: 'subscribed' });
});

test('external preparation is bounded while StoreKit remains locked until its callback', async () => {
    const baseline = deferred<{ balance: number }>(); api.getBalance.mockReturnValueOnce(baseline.promise);
    const preparing = external();
    await jest.advanceTimersByTimeAsync(EXTERNAL_PREPARE_TIMEOUT_MS);
    expect(await preparing.ready).toBe(false);
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'error' } });
    baseline.resolve({ balance: 0 });

    const store = external({ kind: 'plan', pkg: publishPkg }); expect(await store.ready).toBe(true); store.markStore();
    await jest.advanceTimersByTimeAsync(120_000);
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'store', outcome: null });
    expect(startPurchase(pack, deps)).toBe('busy');
    expect(await store.complete(publishPkg.product.identifier, true)).toEqual({ kind: 'subscribed' });
});

test('unmount aborts preparation, ends StoreKit as pending, and leaves confirmation running', async () => {
    const baseline = deferred<{ balance: number }>(); api.getBalance.mockReturnValueOnce(baseline.promise);
    const preparing = external(); settleExternalUnmount(preparing);
    expect(getPurchaseSnapshot().phase).toBe('idle'); baseline.resolve({ balance: 0 }); await preparing.ready;

    const store = external({ kind: 'plan', pkg: publishPkg }); await store.ready; store.markStore(); settleExternalUnmount(store);
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'pending' } });

    api.getBalance.mockResolvedValueOnce({ balance: 0 }).mockResolvedValue({ balance: 0 });
    const confirming = external(); await confirming.ready; confirming.markStore();
    const completion = confirming.complete(pkg.product.identifier, undefined, 'tx-1'); settleExternalUnmount(confirming);
    expect(getPurchaseSnapshot().phase).toBe('confirming');
    await jest.advanceTimersByTimeAsync(40_000); expect(await completion).toEqual({ kind: 'pending' });
});

test.each([
    ['cancelled', 'cancelled'], ['pending', 'pending'], ['error', 'error'], ['sales_closed', 'sales_closed'],
] as const)('external terminal %s is idempotent', (kind, expected) => {
    const op = external({ kind: 'plan', pkg: publishPkg });
    const first = op.finish({ kind });
    expect(first?.kind).toBe(expected);
    expect(op.finish({ kind: 'error' })).toBe(first);
    expect(getPurchaseSnapshot().outcome).toBe(first);
});

test.each([true, false])('external restore distinguishes restored=%s and keeps success when balance refresh is offline', async restored => {
    if (!restored) api.getBalance.mockRejectedValue(new Error('offline'));
    const op = external({ kind: 'restore' }); expect(await op.ready).toBe(true); op.markStore();
    expect(await op.complete(undefined, restored)).toEqual({ kind: restored ? 'restored' : 'nothingToRestore' });
});

test.each([
    ['restored', 'restored'], ['none', 'nothingToRestore'], ['unverified', 'pending'], [undefined, 'pending'],
] as const)('external restore verdict %p maps to %s; only a definitive answer says nothing was found', async (verdict, outcome) => {
    const op = external({ kind: 'restore' }); expect(await op.ready).toBe(true); op.markStore();
    expect(await op.complete(undefined, verdict)).toEqual({ kind: outcome });
});

test.each([
    ['restored', 'restored'], ['none', 'nothingToRestore'], ['unverified', 'pending'],
] as const)('internal restore verdict %s maps to %s', async (verdict, outcome) => {
    billing.restore.mockResolvedValue(verdict);
    const op = startPurchase({ kind: 'restore' }, deps); if (typeof op === 'string') throw Error(op);
    await op.completion; expect(getPurchaseSnapshot().outcome?.kind).toBe(outcome);
});

test('a second restore is refused while one is running, so Restore stays exclusive', async () => {
    const pending = deferred<boolean>(); billing.restore.mockReturnValueOnce(pending.promise);
    const first = startPurchase({ kind: 'restore' }, deps); if (typeof first === 'string') throw Error(first);
    expect(startPurchase({ kind: 'restore' }, deps)).toBe('busy');
    expect(startExternalPurchase({ kind: 'restore' }, deps)).toBe('busy');
    pending.resolve(true); await first.completion;
    expect(billing.restore).toHaveBeenCalledTimes(1);
});

test('late external callbacks after an account change cannot mutate the replacement operation', async () => {
    const old = external({ kind: 'plan', pkg: publishPkg }); expect(await old.ready).toBe(true); old.markStore();
    await bindCacheUser('other'); syncPurchaseSession(beginSessionTask());
    // The old sheet still holds the store until its callback arrives.
    expect(startExternalPurchase(pack, deps)).toBe('busy');
    expect(await old.complete(publishPkg.product.identifier)).toBeNull();
    const baseline = deferred<{ balance: number }>(); api.getBalance.mockReturnValueOnce(baseline.promise);
    const replacement = external(); const snapshot = getPurchaseSnapshot();
    expect(old.finish({ kind: 'error' })).toBeNull();
    expect(getPurchaseSnapshot()).toBe(snapshot);
    abortPreparing(replacement.opId); baseline.resolve({ balance: 0 }); await replacement.ready;
});

test.each([
    ['plan', 'purchased', 'subscribed'],
    ['pack', 'cancelled', 'cancelled'],
    ['pack', 'pending', 'pending'],
] as const)('internal %s result %s maps to %s', async (kind, result, outcome) => {
    billing.purchase.mockResolvedValue(result);
    const request = kind === 'plan' ? { kind: 'plan' as const, pkg: planPkg } : pack;
    const op = startPurchase(request, deps); if (typeof op === 'string') throw Error(op);
    await op.completion;
    expect(getPurchaseSnapshot().outcome?.kind).toBe(outcome);
});

test('internal restore false maps to nothing-to-restore and pre-store errors remain distinct', async () => {
    billing.restore.mockResolvedValue(false);
    const restored = startPurchase({ kind: 'restore' }, deps); if (typeof restored === 'string') throw Error(restored);
    await restored.completion; expect(getPurchaseSnapshot().outcome?.kind).toBe('nothingToRestore');
    billing.purchase.mockRejectedValue(new Error('sales_closed'));
    const closed = startPurchase(pack, deps); if (typeof closed === 'string') throw Error(closed);
    await closed.completion; expect(getPurchaseSnapshot().outcome?.kind).toBe('sales_closed');
});

test('screen restores outside the purchase flow share the lock and report verdicts, never a blind success', async () => {
    const slow = deferred<boolean>();
    const running = runExclusiveRestore(() => slow.promise);
    expect(startPurchase(pack, deps)).toBe('busy');
    expect(await runExclusiveRestore(async () => 'restored')).toBe('busy');
    slow.resolve(false);
    expect(await running).toBe('none');
    expect(await runExclusiveRestore(async () => true)).toBe('restored');
    expect(await runExclusiveRestore(async () => 'unverified')).toBe('unverified');
    expect(await runExclusiveRestore(async () => undefined as any)).toBe('unverified');
    await expect(runExclusiveRestore(async () => { throw new Error('store'); })).rejects.toThrow('store');
    const baseline = deferred<{ balance: number }>(); api.getBalance.mockReturnValueOnce(baseline.promise);
    const op = start(); expect(await runExclusiveRestore(async () => 'restored')).toBe('busy');
    abortPreparing(op.opId); baseline.resolve({ balance: 0 }); await op.completion;
});
