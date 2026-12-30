import { Platform } from 'react-native';
import { clearSettledPending, consumeClaim, resetNativeLeaseForTests, reserveNative, releaseNative, nativeHeld, transactionMatches, runExclusiveRestore, EXTERNAL_PREPARE_TIMEOUT_MS, settleExternalUnmount, startExternalPurchase, startPurchase, getPurchaseSnapshot, abortPreparing, purchaseBusy, syncPurchaseSession, acquirePurchaseAuxiliary } from '../src/billing/storePurchaseStore';
import { bindCacheUser, getCacheUser, wipeCache } from '../src/lib/appCache';
import { subscribeBalance } from '../src/lib/balanceEvents';
import { waitForBalanceChange } from '../src/lib/billing';
import { purchaseActionPolicy, selectPurchaseViewState } from '../src/billing/purchaseViewState';
import { blockingAttempt, consumedTransactionsSnapshot, failedPacks, markPackCharged, PENDING_ATTEMPT_TTL_MS, pendingAttemptsSnapshot, reconcilePendingAttempts, recordPendingAttempt, resetPendingAttemptsForTests } from '../src/billing/pendingAttempts';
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
const api = { getBalance: jest.fn(), request: jest.fn() };
// The provider's final handoff, reduced to its last step: the durable pending record (its offer checks are tested in
// billingProviderSafety). A failed write means no sheet.
const handoff = async (target: any) => {
    const id = target.product.identifier;
    if (!(await recordPendingAttempt(getCacheUser()!, id, id.startsWith('ai.veyrnox.credits.') ? 'pack' : 'plan', { appleIds: [] }))) throw new Error('pending_unresolved');
    return 'ok' as const;
};
const billing = { canPurchase: true, canRestore: true, generationPurchaseReady: true, purchase: jest.fn(), restore: jest.fn(), prepareStoreHandoff: jest.fn(handoff) };
const deps = { api, billing, beginSessionTask };
const accepted = (target: any, kind: 'pack' | 'generation' | 'publish', grant: number | null = null) =>
    ({ kind, productId: target.product.identifier as string, grant, fingerprint: `fp:${target.product.identifier}` });
const pack = { kind: 'pack' as const, pkg, expectedCredits: 100, accepted: accepted(pkg, 'pack', 100) };
const plan = (target: any) => ({ kind: 'plan' as const, pkg: target,
    accepted: accepted(target, target.product.identifier.includes('.publish.') ? 'publish' : 'generation') });
const entitled = (productIdentifier: string, key = productIdentifier.includes('.publish.') ? 'publish' : 'generation') =>
    ({ entitlements: { active: { [key]: { isActive: true, productIdentifier } } } }) as any;
// The dashboard flow: match the callback, spend the claim (the provider's write), then complete.
async function claimAndSpend(op: ReturnType<typeof external>, evidence: Parameters<ReturnType<typeof external>['claim']>[0]) {
    const claim = await op.claim(evidence);
    if (typeof claim === 'string') return claim;
    expect(consumeClaim(claim)).toEqual(op.origin);
    return claim;
}
function start() { const op = startPurchase(pack, deps); if (typeof op === 'string') throw Error(op); return op; }
function external(request: Parameters<typeof startExternalPurchase>[0] = pack) {
    const op = startExternalPurchase(request, deps); if (typeof op === 'string') throw Error(op); return op;
}
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
beforeEach(async () => {
    jest.useFakeTimers(); resetPendingAttemptsForTests(); await wipeCache(); await bindCacheUser('buyer'); generation++; resetNativeLeaseForTests();
    api.request.mockReset().mockResolvedValue({ status: 'pending' });
    api.getBalance.mockReset().mockResolvedValue({ balance: 0 }); billing.purchase.mockReset().mockResolvedValue('purchased');
    billing.restore.mockReset().mockResolvedValue(true); billing.prepareStoreHandoff.mockReset().mockImplementation(handoff); billing.canPurchase = true; billing.canRestore = true; billing.generationPurchaseReady = true;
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
test('confirmation survives dismissal, keeps the shared lock, publishes only the minimum increase and holds success as pending', async () => {
    const published = jest.fn(), unsubscribe = subscribeBalance(published);
    api.getBalance.mockResolvedValueOnce({ balance: 5 }).mockResolvedValueOnce({ balance: 104 }).mockResolvedValue({ balance: 105 });
    const op = start(); await flush();
    expect(getPurchaseSnapshot().phase).toBe('confirming'); abortPreparing(op.opId);
    expect(startPurchase(pack, deps)).toBe('busy'); expect(published).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(2000); await op.completion;
    // The delivered balance is published, but success is held: no server record ties it to this transaction.
    expect(getPurchaseSnapshot().outcome).toEqual({ kind: 'pending' });
    expect(published).toHaveBeenCalledWith('buyer', 105); expect(purchaseBusy()).toBe(false); unsubscribe();
});
describe('a pack is confirmed only by the server record of its own transaction', () => {
    const credited = { kind: 'credited', balance: 105, credits: 100, price: '£4.99' };
    // The provider's settled store charge: recorded handoff, then the tie to this exact transaction.
    const charge = async () => {
        await recordPendingAttempt('buyer', pkg.product.identifier, 'pack');
        await markPackCharged('buyer', pkg.product.identifier, 'tx-9', 'store');
        return 'purchased';
    };
    beforeEach(() => { billing.purchase.mockImplementation(charge); });

    test('the server says credited: the purchase ends as credited with the new balance, and packs can be bought again', async () => {
        const published = jest.fn(), unsubscribe = subscribeBalance(published);
        api.getBalance.mockResolvedValueOnce({ balance: 5 }).mockResolvedValue({ balance: 105 });
        api.request.mockResolvedValue({ status: 'credited' });
        const op = start(); await jest.advanceTimersByTimeAsync(0); await op.completion;
        expect(getPurchaseSnapshot().outcome).toEqual(credited);
        expect(api.request.mock.calls[0]![0]).toBe('/api/v1/store-purchases/status?transactionId=tx-9');
        expect(published).toHaveBeenCalledWith('buyer', 105); unsubscribe();
        expect(purchaseActionPolicy(selectPurchaseViewState(getPurchaseSnapshot(), 'ready', true)).buy).toBe(true);
    });
    test('credits that land between the two reads are still confirmed', async () => {
        api.getBalance.mockResolvedValueOnce({ balance: 5 }).mockResolvedValue({ balance: 105 });
        api.request.mockResolvedValueOnce({ status: 'unknown' }).mockResolvedValue({ status: 'credited' });
        const op = start(); await jest.advanceTimersByTimeAsync(2000); await op.completion;
        expect(getPurchaseSnapshot().outcome).toEqual(credited);
    });
    test('credited is confirmed even when other activity kept the balance from rising', async () => {
        api.getBalance.mockResolvedValue({ balance: 5 }); api.request.mockResolvedValue({ status: 'credited' });
        const op = start(); await jest.advanceTimersByTimeAsync(0); await op.completion;
        expect(getPurchaseSnapshot().outcome).toEqual({ ...credited, balance: 5 });
    });
    test.each([
        ['pending', () => Promise.resolve({ status: 'pending' })], ['unknown', () => Promise.resolve({ status: 'unknown' })],
        ['malformed', () => Promise.resolve(null)], ['failed', () => Promise.reject(new Error('offline'))],
    ])('a risen balance with a %s server answer is never called credited, and the pack stays blocked', async (_name, answer) => {
        api.getBalance.mockResolvedValueOnce({ balance: 5 }).mockResolvedValue({ balance: 105 }); api.request.mockImplementation(answer);
        const op = start(); await jest.advanceTimersByTimeAsync(40_000); await op.completion;
        expect(getPurchaseSnapshot().outcome).toEqual({ kind: 'pending' });
        expect(blockingAttempt('buyer', pkg.product.identifier)).not.toBeNull();
    });
    test('credited without a balance to show stays pending', async () => {
        api.getBalance.mockResolvedValueOnce({ balance: 5 }).mockRejectedValue(new Error('offline'));
        api.request.mockResolvedValue({ status: 'credited' });
        const op = start(); await jest.advanceTimersByTimeAsync(40_000); await op.completion;
        expect(getPurchaseSnapshot().outcome).toEqual({ kind: 'pending' });
    });
    test('a RevenueCat-only charge id is never sent to the server and never confirmed', async () => {
        billing.purchase.mockImplementation(async () => {
            await recordPendingAttempt('buyer', pkg.product.identifier, 'pack');
            await markPackCharged('buyer', pkg.product.identifier, 'rc-9', 'rc');
            return 'purchased';
        });
        api.getBalance.mockResolvedValueOnce({ balance: 5 }).mockResolvedValue({ balance: 105 }); api.request.mockResolvedValue({ status: 'credited' });
        const op = start(); await jest.advanceTimersByTimeAsync(40_000); await op.completion;
        expect(getPurchaseSnapshot().outcome).toEqual({ kind: 'pending' }); expect(api.request).not.toHaveBeenCalled();
    });
    test('an account change while the server is being asked confirms nothing', async () => {
        const status = deferred<{ status: string }>(); api.request.mockReturnValue(status.promise);
        const op = start(); await jest.advanceTimersByTimeAsync(0); expect(getPurchaseSnapshot().phase).toBe('confirming');
        const published = jest.fn(), unsubscribe = subscribeBalance(published); const reads = api.getBalance.mock.calls.length;
        await bindCacheUser('other'); status.resolve({ status: 'credited' }); await op.completion; await flush();
        expect(getPurchaseSnapshot()).toMatchObject({ phase: 'idle', outcome: null });
        expect(api.getBalance).toHaveBeenCalledTimes(reads); expect(published).not.toHaveBeenCalled(); unsubscribe();
    });
    test('a RevenueCat Paywalls purchase is confirmed the same way', async () => {
        api.getBalance.mockResolvedValueOnce({ balance: 5 }).mockResolvedValue({ balance: 105 }); api.request.mockResolvedValue({ status: 'credited' });
        const op = external(); await op.ready; await op.markStore();
        const claim = await claimAndSpend(op, { productId: pkg.product.identifier, transactionId: 'tx-9' });
        const completion = op.complete(claim as any); await jest.advanceTimersByTimeAsync(0);
        expect(await completion).toEqual(credited);
    });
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
    expect(await op.markStore()).toBe(false);
    baseline.resolve({ balance: 4 });
    expect(await op.ready).toBe(true);
    expect(await op.markStore()).toBe(true);
    expect(getPurchaseSnapshot().phase).toBe('store');
});

test('a request whose accepted offer names another product or grant never starts', () => {
    expect(startExternalPurchase({ ...pack, accepted: accepted(planPkg, 'pack', 100) }, deps)).toBe('unavailable');
    expect(startExternalPurchase({ ...pack, accepted: accepted(pkg, 'pack', 90) }, deps)).toBe('unavailable');
    expect(startPurchase({ ...pack, accepted: accepted(pkg, 'pack', 90) }, deps)).toBe('unavailable');
    expect(purchaseBusy()).toBe(false); expect(nativeHeld()).toBe(false);
});

test('the pending record is durably written before the store phase, and a failed write keeps the sheet closed', async () => {
    let written = false;
    resetPendingAttemptsForTests({ get: async () => null, set: async () => { await flush(); written = true; } });
    const op = external(); expect(await op.ready).toBe(true);
    const marking = op.markStore();
    expect(getPurchaseSnapshot().phase).toBe('preparing');
    expect(await marking).toBe(true); expect(written).toBe(true);
    op.finish({ kind: 'cancelled' });
    resetPendingAttemptsForTests({ get: async () => null, set: async () => { throw new Error('locked'); } });
    const failed = external(); expect(await failed.ready).toBe(true);
    expect(await failed.markStore()).toBe(false);
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'error' } });
});

test('an unreadable ledger is unresolved: no store sheet', async () => {
    resetPendingAttemptsForTests({ get: async () => '{broken', set: async () => undefined });
    const op = external(); expect(await op.ready).toBe(false); expect(await op.markStore()).toBe(false);
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'error' } });
    expect(billing.prepareStoreHandoff).not.toHaveBeenCalled();
});

test('external pack completion with its own transaction confirms delivery but holds success as pending', async () => {
    const published = jest.fn(), unsubscribe = subscribeBalance(published);
    api.getBalance.mockResolvedValueOnce({ balance: 5 }).mockResolvedValueOnce({ balance: 104 }).mockResolvedValue({ balance: 105 });
    const op = external(); expect(await op.ready).toBe(true); expect(await op.markStore()).toBe(true);
    const claim = await claimAndSpend(op, { productId: pkg.product.identifier, transactionId: 'GPA.1234' });
    expect(typeof claim).toBe('object');
    const completion = op.complete(claim as any);
    expect(getPurchaseSnapshot().phase).toBe('confirming');
    await jest.advanceTimersByTimeAsync(40_000);
    // The server never confirmed this transaction, so "credited" is never claimed.
    expect(await completion).toEqual({ kind: 'pending' });
    expect(published).toHaveBeenCalledWith('buyer', 105);
    unsubscribe();
});

test.each([[true, 1], [false, 0]])('a sheet error the App Store reported as a failure (%s) starts the pack\'s wait and never frees it at once', async (reported, waiting) => {
    const op = external(); expect(await op.ready).toBe(true); expect(await op.markStore()).toBe(true);
    expect(op.finish({ kind: 'error' }, false, reported)).toEqual({ kind: 'error' }); await flush();
    expect(failedPacks('buyer')).toHaveLength(waiting);
    expect(blockingAttempt('buyer', pkg.product.identifier)).not.toBeNull();
    op.finish({ kind: 'error' }, false, true); await flush();
    expect(failedPacks('buyer')).toHaveLength(waiting);
});

test('an unrelated balance increase never confirms a pack without its own store transaction', async () => {
    const published = jest.fn(), unsubscribe = subscribeBalance(published);
    api.getBalance.mockResolvedValueOnce({ balance: 5 }).mockResolvedValue({ balance: 500 });
    const op = external(); expect(await op.ready).toBe(true); expect(await op.markStore()).toBe(true);
    expect(await op.claim({ productId: pkg.product.identifier })).toBe('unproven');
    expect(op.finish({ kind: 'pending' })).toEqual({ kind: 'pending' });
    expect(published).not.toHaveBeenCalled();
    expect(blockingAttempt('buyer', pkg.product.identifier)).not.toBeNull();
    unsubscribe();
});

test('a claim is single use: a duplicate callback, a replayed claim and an unspent claim write nothing', async () => {
    const op = external(plan(publishPkg)); expect(await op.ready).toBe(true); expect(await op.markStore()).toBe(true);
    const evidence = { productId: publishPkg.product.identifier, info: entitled(publishPkg.product.identifier) };
    const claim = await op.claim(evidence);
    if (typeof claim === 'string') throw new Error(claim);
    expect(await op.claim(evidence)).toBe('ignored');
    // Not yet spent by the provider's write: completion refuses it.
    expect(await op.complete(claim)).toBeNull();
    expect(consumeClaim(claim)).toEqual(op.origin);
    expect(consumeClaim(claim)).toBeNull();
    expect(consumeClaim({ token: Symbol('forged'), opId: op.opId })).toBeNull();
    expect(await op.complete(claim)).toEqual({ kind: 'subscribed' });
});

test('an unreconciled attempt survives relaunch and blocks a duplicate with zero store sheets', async () => {
    expect(await recordPendingAttempt('buyer', planPkg.product.identifier, 'plan', {})).toEqual(expect.any(String));
    const saved = JSON.stringify(pendingAttemptsSnapshot());
    resetPendingAttemptsForTests({ get: async () => saved, set: async () => undefined }); // a fresh launch
    const op = external(plan({ ...planPkg, identifier: 'starter-y', product: { ...planPkg.product, identifier: 'ai.veyrnox.generation.starter.annual' } }));
    expect(await op.ready).toBe(false); expect(await op.markStore()).toBe(false);
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'pending' } });
    expect(billing.prepareStoreHandoff).not.toHaveBeenCalled();
    // Another account on the same phone is not blocked by the first account's attempt.
    await bindCacheUser('other'); syncPurchaseSession(beginSessionTask());
    const other = external(plan(planPkg)); expect(await other.ready).toBe(true);
});

test('only a cancel or a definitive no-charge error settles the attempt; anything ambiguous keeps it', async () => {
    for (const [kind, definitive, kept] of [['cancelled', false, false], ['error', true, false], ['error', false, true], ['pending', false, true]] as const) {
        resetPendingAttemptsForTests();
        const op = external(plan(publishPkg)); expect(await op.ready).toBe(true); expect(await op.markStore()).toBe(true);
        expect(blockingAttempt('buyer', publishPkg.product.identifier)).not.toBeNull();
        op.finish({ kind }, definitive); await flush();
        expect(blockingAttempt('buyer', publishPkg.product.identifier) !== null).toBe(kept);
    }
});

test('a callback for another product never ends the live operation', async () => {
    const op = external(); expect(await op.ready).toBe(true); expect(await op.markStore()).toBe(true);
    expect(await op.claim({ productId: 'ai.veyrnox.credits.392', transactionId: 'tx-9' })).toBe('ignored');
    expect(getPurchaseSnapshot()).toMatchObject({ opId: op.opId, phase: 'store', outcome: null });
    expect(pendingAttemptsSnapshot()[0]).toMatchObject({ transactionId: null });
    expect(typeof await op.claim({ productId: pkg.product.identifier, transactionId: 'tx-10' })).toBe('object');
});

test('external generation and Publish plans complete as subscribed only with a verified entitlement, without a balance read', async () => {
    for (const candidate of [planPkg, publishPkg]) {
        billing.generationPurchaseReady = candidate === planPkg;
        const op = external(plan(candidate));
        expect(await op.ready).toBe(true); expect(await op.markStore()).toBe(true);
        const claim = await claimAndSpend(op, { productId: candidate.product.identifier, info: entitled(candidate.product.identifier) });
        expect(await op.complete(claim as any)).toEqual({ kind: 'subscribed' });
        expect(api.getBalance).not.toHaveBeenCalled();
        expect(blockingAttempt('buyer', candidate.product.identifier)).toBeNull();
    }
});

test.each([
    ['no record', undefined], ['an empty record', {}], ['another tier', 'weekly'],
] as const)('an external plan callback with %s is unproven and waits instead of reporting success', async (_name, info) => {
    const op = external(plan(publishPkg)); expect(await op.ready).toBe(true); await op.markStore();
    const evidence = info === 'weekly' ? entitled('ai.veyrnox.publish.weekly') : info;
    expect(await op.claim({ productId: publishPkg.product.identifier, info: evidence as any })).toBe('unproven');
    expect(op.finish({ kind: 'pending' })).toEqual({ kind: 'pending', retryAt: expect.any(Number) });
    expect(blockingAttempt('buyer', publishPkg.product.identifier)).not.toBeNull();
});

test('external Android plan completion accepts the subscription id only with an exact entitlement', async () => {
    const android = { identifier: 'starter-year', product: { identifier: 'ai.veyrnox.generation.starter.annual:annual', priceString: '£99.99' } } as any;
    const op = external(plan(android)); expect(await op.ready).toBe(true); await op.markStore();
    expect(await op.claim({ productId: 'ai.veyrnox.generation.starter.annual:promo', info: entitled('ai.veyrnox.generation.starter.annual:annual') })).toBe('ignored');
    const claim = await claimAndSpend(op, { productId: 'ai.veyrnox.generation.starter.annual', info: entitled('ai.veyrnox.generation.starter.annual:annual') });
    expect(await op.complete(claim as any)).toEqual({ kind: 'subscribed' });
});

test('external preparation is bounded while StoreKit remains locked until its callback', async () => {
    const baseline = deferred<{ balance: number }>(); api.getBalance.mockReturnValueOnce(baseline.promise);
    const preparing = external();
    await jest.advanceTimersByTimeAsync(EXTERNAL_PREPARE_TIMEOUT_MS);
    expect(await preparing.ready).toBe(false);
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'error' } });
    baseline.resolve({ balance: 0 });

    const store = external(plan(publishPkg)); expect(await store.ready).toBe(true); await store.markStore();
    await jest.advanceTimersByTimeAsync(120_000);
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'store', outcome: null });
    expect(startPurchase(pack, deps)).toBe('busy');
    const claim = await claimAndSpend(store, { productId: publishPkg.product.identifier, info: entitled(publishPkg.product.identifier) });
    expect(await store.complete(claim as any)).toEqual({ kind: 'subscribed' });
});

test('unmount aborts preparation, ends StoreKit as pending, and leaves confirmation running', async () => {
    const baseline = deferred<{ balance: number }>(); api.getBalance.mockReturnValueOnce(baseline.promise);
    const preparing = external(); settleExternalUnmount(preparing);
    expect(getPurchaseSnapshot().phase).toBe('idle'); baseline.resolve({ balance: 0 }); await preparing.ready;

    const store = external(plan(publishPkg)); await store.ready; await store.markStore(); settleExternalUnmount(store);
    expect(getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'pending' } });
    // Ending as pending keeps the attempt: the sheet may still have charged.
    expect(blockingAttempt('buyer', publishPkg.product.identifier)).not.toBeNull();

    api.getBalance.mockResolvedValueOnce({ balance: 0 }).mockResolvedValue({ balance: 0 });
    const confirming = external(); await confirming.ready; await confirming.markStore();
    const claim = await claimAndSpend(confirming, { productId: pkg.product.identifier, transactionId: 'tx-1' });
    const completion = confirming.complete(claim as any); settleExternalUnmount(confirming);
    expect(getPurchaseSnapshot().phase).toBe('confirming');
    await jest.advanceTimersByTimeAsync(40_000); expect(await completion).toEqual({ kind: 'pending' });
});

test.each([
    ['cancelled', 'cancelled'], ['pending', 'pending'], ['error', 'error'], ['sales_closed', 'sales_closed'],
] as const)('external terminal %s is idempotent', async (kind, expected) => {
    const op = external(plan(publishPkg)); expect(await op.ready).toBe(true); expect(await op.markStore()).toBe(true);
    const first = op.finish({ kind });
    expect(first?.kind).toBe(expected);
    expect(op.finish({ kind: 'error' })).toBe(first);
    expect(getPurchaseSnapshot().outcome).toBe(first);
});

test.each([true, false])('external restore distinguishes restored=%s and keeps success when balance refresh is offline', async restored => {
    if (!restored) api.getBalance.mockRejectedValue(new Error('offline'));
    const op = external({ kind: 'restore' }); expect(await op.ready).toBe(true); expect(await op.markStore()).toBe(true);
    const claim = await claimAndSpend(op, {});
    expect(await op.complete(claim as any, restored)).toEqual({ kind: restored ? 'restored' : 'nothingToRestore' });
});

test.each([
    ['restored', 'restored'], ['none', 'nothingToRestore'], ['unverified', 'pending'], [undefined, 'pending'],
] as const)('external restore verdict %p maps to %s; only a definitive answer says nothing was found', async (verdict, outcome) => {
    const op = external({ kind: 'restore' }); expect(await op.ready).toBe(true); await op.markStore();
    const claim = await claimAndSpend(op, {});
    expect(await op.complete(claim as any, verdict)).toEqual({ kind: outcome });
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
    const old = external(plan(publishPkg)); expect(await old.ready).toBe(true); await old.markStore();
    await bindCacheUser('other'); syncPurchaseSession(beginSessionTask());
    // The old sheet still holds the store until its callback arrives.
    expect(startExternalPurchase(pack, deps)).toBe('busy');
    expect(await old.claim({ productId: publishPkg.product.identifier, info: entitled(publishPkg.product.identifier) })).toBe('ignored');
    expect(await old.complete({ token: Symbol('forged'), opId: old.opId })).toBeNull();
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
    const request = kind === 'plan' ? plan(planPkg) : pack;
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

describe('terminal events are bound to the one live attempt (CWE-362)', () => {
    // Every ledger write goes through this disk, so "0 ledger changes" means no write and no in-memory change.
    let writes = 0;
    beforeEach(() => { writes = 0; resetPendingAttemptsForTests({ get: async () => null, set: async () => { writes++; } }); });
    const ledgerState = () => JSON.stringify([pendingAttemptsSnapshot(), consumedTransactionsSnapshot()]);
    async function expectNoLedgerChange(act: () => unknown) {
        const before = ledgerState(), count = writes;
        await act(); await flush();
        expect(ledgerState()).toBe(before);
        expect(writes).toBe(count);
    }

    test('(a) a pending completion, then a reconciled pack charge, then a late cancel changes nothing', async () => {
        const op = external(); expect(await op.ready).toBe(true); expect(await op.markStore()).toBe(true);
        expect(await op.claim({ productId: pkg.product.identifier })).toBe('unproven');
        expect(op.finish({ kind: 'pending' })).toEqual({ kind: 'pending' });
        await reconcilePendingAttempts('buyer', { nonSubscriptionTransactions: [
            { productIdentifier: pkg.product.identifier, transactionIdentifier: 'tx-77', purchaseDate: new Date(Date.now() + 1000).toISOString() }] });
        expect(blockingAttempt('buyer', pkg.product.identifier)).toMatchObject({ transactionId: 'tx-77' });
        await expectNoLedgerChange(() => {
            expect(op.finish({ kind: 'cancelled' })).toEqual({ kind: 'pending' });
            expect(op.finish({ kind: 'error' }, true)).toEqual({ kind: 'pending' });
        });
        expect(blockingAttempt('buyer', pkg.product.identifier)).toMatchObject({ transactionId: 'tx-77' });
    });

    test('(a) a late cancel after a pack is claimed and tied never clears the charged attempt', async () => {
        const op = external(); expect(await op.ready).toBe(true); expect(await op.markStore()).toBe(true);
        const claiming = op.claim({ productId: pkg.product.identifier, transactionId: 'tx-88' });
        // The cancel lands while the tie is still being saved: ignored, and only the tie's own write reaches the disk.
        const tied = pendingAttemptsSnapshot();
        expect(op.finish({ kind: 'cancelled' })).toBeNull();
        expect(typeof await claiming).toBe('object');
        expect(pendingAttemptsSnapshot()).toBe(tied);
        expect(writes).toBe(2); // the reservation, then the tie
        expect(getPurchaseSnapshot()).toMatchObject({ opId: op.opId, phase: 'confirming' });
        await expectNoLedgerChange(() => op.finish({ kind: 'cancelled' }));
        expect(blockingAttempt('buyer', pkg.product.identifier)).toMatchObject({ transactionId: 'tx-88' });
    });

    test('(b) a delayed cancel after a second operation starts changes nothing, on either operation', async () => {
        const first = external(); expect(await first.ready).toBe(true); expect(await first.markStore()).toBe(true);
        expect(await first.claim({ productId: pkg.product.identifier, transactionId: 'tx-1' })).not.toBe('ignored');
        settleExternalUnmount(first); first.finish({ kind: 'pending' });
        api.getBalance.mockResolvedValue({ balance: 0 }); await jest.advanceTimersByTimeAsync(40_000);
        const second = external(plan(publishPkg)); expect(await second.ready).toBe(true);
        // The first sheet's late cancel reaches the old operation, or the new one while it is still preparing.
        await expectNoLedgerChange(() => {
            expect(first.finish({ kind: 'cancelled' })).toBeNull();
            expect(second.finish({ kind: 'cancelled' })).toBeNull();
            expect(second.finish({ kind: 'error' }, true)).toBeNull();
        });
        expect(getPurchaseSnapshot()).toMatchObject({ opId: second.opId, phase: 'preparing' });
        expect(await second.markStore()).toBe(true);
        const secondAttempt = blockingAttempt('buyer', publishPkg.product.identifier);
        await expectNoLedgerChange(() => expect(first.finish({ kind: 'cancelled' })).toBeNull());
        expect(blockingAttempt('buyer', publishPkg.product.identifier)).toBe(secondAttempt);
        expect(blockingAttempt('buyer', pkg.product.identifier)).toMatchObject({ transactionId: 'tx-1' });
    });

    test('(b) same-product callbacks across operations never touch the replacement attempt', async () => {
        const first = external(plan(publishPkg)); expect(await first.ready).toBe(true); expect(await first.markStore()).toBe(true);
        const firstId = blockingAttempt('buyer', publishPkg.product.identifier);
        expect(first.finish({ kind: 'cancelled' })).toEqual({ kind: 'cancelled' }); await flush();
        expect(blockingAttempt('buyer', publishPkg.product.identifier)).toBeNull();
        const second = external(plan(publishPkg)); expect(await second.ready).toBe(true);
        // Duplicate cancel and success callbacks of the first sheet, before and after the second records its attempt.
        await expectNoLedgerChange(async () => {
            expect(first.finish({ kind: 'cancelled' })).toBeNull();
            expect(await first.claim({ productId: publishPkg.product.identifier, info: entitled(publishPkg.product.identifier) })).toBe('ignored');
            expect(second.finish({ kind: 'cancelled' })).toBeNull();
        });
        expect(await second.markStore()).toBe(true);
        const secondAttempt = blockingAttempt('buyer', publishPkg.product.identifier);
        expect(secondAttempt).not.toBe(firstId);
        await expectNoLedgerChange(async () => {
            expect(first.finish({ kind: 'cancelled' })).toBeNull();
            expect(first.finish({ kind: 'error' }, true)).toBeNull();
            expect(await first.claim({ productId: publishPkg.product.identifier, info: entitled(publishPkg.product.identifier) })).toBe('ignored');
        });
        expect(blockingAttempt('buyer', publishPkg.product.identifier)).toBe(secondAttempt);
        expect(getPurchaseSnapshot()).toMatchObject({ opId: second.opId, phase: 'store' });
    });

    test('a cancel for the live sheet removes only that operation\'s own uncharged attempt', async () => {
        expect(await recordPendingAttempt('buyer', 'ai.veyrnox.credits.392', 'pack')).toEqual(expect.any(String));
        const op = external(); expect(await op.ready).toBe(true); expect(await op.markStore()).toBe(true);
        expect(op.finish({ kind: 'cancelled' })).toEqual({ kind: 'cancelled' }); await flush();
        expect(blockingAttempt('buyer', pkg.product.identifier)).toBeNull();
        expect(blockingAttempt('buyer', 'ai.veyrnox.credits.392')).not.toBeNull();
    });

    test('a charge whose save fails is never reported as proven, and its sheet stays unresolved', async () => {
        let fail = false;
        resetPendingAttemptsForTests({ get: async () => null, set: async () => { if (fail) throw new Error('keychain'); writes++; } });
        const op = external(); expect(await op.ready).toBe(true); expect(await op.markStore()).toBe(true);
        fail = true;
        expect(await op.claim({ productId: pkg.product.identifier, transactionId: 'tx-9' })).toBe('unproven');
        expect(op.finish({ kind: 'pending' })).toEqual({ kind: 'pending' });
        expect(blockingAttempt('buyer', pkg.product.identifier)).not.toBeNull();
    });
});

describe('a held plan purchase and its retry time', () => {
    let clock: number, began: number;
    beforeEach(async () => {
        began = clock = 1_800_000_000_000;
        resetPendingAttemptsForTests({ get: async () => null, set: async () => undefined }, () => clock);
        await recordPendingAttempt('buyer', planPkg.product.identifier, 'plan');
    });
    const retryAt = () => began + PENDING_ATTEMPT_TTL_MS;

    test('a dashboard paywall says when to try again and reaches the final checks only after that time', async () => {
        const held = external(plan(planPkg)); clock = retryAt(); expect(await held.ready).toBe(false);
        expect(getPurchaseSnapshot().outcome).toEqual({ kind: 'pending', retryAt: retryAt() });
        clock = retryAt() + 1;
        // The provider's handoff reads the store record there; it found the attempt still unresolved.
        billing.prepareStoreHandoff.mockImplementationOnce(async () => 'pending' as any);
        const due = external(plan(planPkg)); expect(await due.ready).toBe(true); expect(await due.markStore()).toBe(false);
        expect(billing.prepareStoreHandoff).toHaveBeenCalledTimes(1);
        expect(getPurchaseSnapshot()).toMatchObject({ phase: 'done', outcome: { kind: 'pending' } });
    });
    test('Buy comes back once the retry time has passed, without a restart, and not before', async () => {
        const held = external(plan(planPkg)); await held.ready;
        const canPress = () => purchaseActionPolicy(selectPurchaseViewState(getPurchaseSnapshot(), 'ready', true)).buy;
        clock = retryAt(); clearSettledPending(); expect(canPress()).toBe(false);
        clock = retryAt() + 1; clearSettledPending(); expect(canPress()).toBe(true);
        expect(blockingAttempt('buyer', planPkg.product.identifier)).not.toBeNull();
    });
    test('Android keeps its own message and its own rules', async () => {
        jest.replaceProperty(Platform, 'OS', 'android');
        const held = external(plan(planPkg)); await held.ready;
        expect(getPurchaseSnapshot().outcome).toEqual({ kind: 'pending' });
        clock = retryAt() + 1; clearSettledPending(); expect(getPurchaseSnapshot().phase).toBe('done');
        const again = external(plan(planPkg)); expect(await again.ready).toBe(false);
        jest.restoreAllMocks();
    });
});
