import { Platform } from 'react-native';
import type { PurchasesPackage } from 'react-native-purchases';
import type { SessionTask } from '../auth/sessionTask';
import type { PurchaseResult } from './BillingProvider';
import { getCacheUser, subscribeCacheUser } from '../lib/appCache';
import { publishBalance } from '../lib/balanceEvents';
import { generationPlanFor, waitForBalanceChange } from '../lib/billing';
import type { AcceptedOffer } from './acceptedOffer';
import { subscriptionDays, planEntitled, type RestoreVerdict } from './paidOffer';
import { planRetryAt, planRetryDue } from './planRetry';
import { readPackStatus, type PackStatusClient } from './packCredit';
import { blockingAttempt, chargedPacks, clearPendingAttempt, loadPendingAttempts, markAttemptFailed, markPackCharged, pendingAttemptId, settleCreditedPackDurably,
    transactionIdsFor } from './pendingAttempts';

// `credits` and `price` describe the pack bought, for the receipt; `price` is the store's own localized string. 'credited'
// needs the server's own answer for this pack's exact store transaction; a risen balance alone ends 'pending'.
export type PurchaseOutcome = { kind: 'credited'; balance: number; credits: number; price: string }
    | { kind: 'subscribed'; trial?: true }
    // `retryAt`: when a held plan can be tried again, where that is known.
    | { kind: 'pending'; retryAt?: number }
    | { kind: 'restored' | 'nothingToRestore' | 'cancelled' | 'error' | 'sales_closed' };
export type PurchasePhase = 'idle' | 'preparing' | 'store' | 'confirming' | 'done';
export interface PurchaseOperation {
    readonly opId: number;
    readonly owner: string | undefined;
    readonly phase: PurchasePhase;
    readonly kind: 'pack' | 'plan' | 'restore' | null;
    readonly productId: string | null;
    readonly outcome: PurchaseOutcome | null;
}
interface Dependencies {
    beginSessionTask(): SessionTask;
    api: { getBalance(): Promise<{ balance: number }> } & PackStatusClient;
    billing: { canPurchase: boolean; canRestore: boolean; generationPurchaseReady: boolean;
        purchase(pkg: PurchasesPackage, lease: NativeLease | undefined, accepted: AcceptedOffer): Promise<PurchaseResult>;
        restore(lease?: NativeLease): Promise<boolean | RestoreVerdict>;
        /** The final checks and the durable pending record before a sheet RevenueCat Paywalls opens itself. */
        prepareStoreHandoff?(pkg: PurchasesPackage, accepted: AcceptedOffer, lease: NativeLease): Promise<HandoffResult> };
}
export type HandoffResult = 'ok' | 'pending' | 'cancelled';
type GuardDependencies = Pick<Dependencies, 'beginSessionTask'> & {
    billing: Pick<Dependencies['billing'], 'canPurchase' | 'canRestore' | 'generationPurchaseReady'>;
};
// Every purchase carries the one offer the person accepted on screen, checked again at the store handoff.
export type PurchaseRequest = { kind: 'pack'; pkg: PurchasesPackage; expectedCredits: number; accepted: AcceptedOffer }
    | { kind: 'plan'; pkg: PurchasesPackage; accepted: AcceptedOffer } | { kind: 'restore' };

function subscriptionOutcome(request: Extract<PurchaseRequest, { kind: 'plan' }>): PurchaseOutcome {
    return request.accepted.kind === 'generation' && subscriptionDays(request.pkg.product) === 3
        ? { kind: 'subscribed', trial: true } : { kind: 'subscribed' };
}

/** Proof that one store callback was matched to the live operation; usable once, for that operation only. */
export interface StoreClaim { readonly token: symbol; readonly opId: number; }
/** What a RevenueCat Paywalls callback reports: the product and transaction it names, and the SDK's customer record. */
export interface CallbackEvidence {
    readonly productId?: string | null;
    readonly transactionId?: string | null;
    readonly info?: Parameters<typeof planEntitled>[0];
}
export interface ExternalPurchaseOperation {
    readonly opId: number;
    readonly kind: PurchaseRequest['kind'];
    /** The exact store product this operation may complete (null for a restore). */
    readonly productId: string | null;
    /** Captures the pre-purchase balance for packs before RevenueCat is allowed to open StoreKit. */
    readonly ready: Promise<boolean>;
    /**
     * Runs the final offer, access and sales checks and durably records the attempt; true only when the store sheet may
     * open now. Any failure settles the operation and leaves the sheet closed.
     */
    markStore(): Promise<boolean>;
    /**
     * Matches one callback to this operation before anything is written: the operation must be live, in the store phase,
     * still holding its lease and session, and the callback must name exactly its product with proof (a plan's exact
     * entitlement, or a pack transaction never seen before). 'ignored' (duplicate, stale or another product) must not
     * touch this operation; 'unproven' (this product, no proof) ends it as pending. A claim is single use. A pack's
     * proof counts only once its transaction tie has reached storage.
     */
    claim(evidence: CallbackEvidence): Promise<StoreClaim | 'unproven' | 'ignored'>;
    /** Who started this operation, so a callback can be fenced to the account and session it began in. */
    readonly origin: PurchaseOrigin;
    /** Finishes the operation a consumed claim proved. A restore passes its verdict. */
    complete(claim: StoreClaim, verdict?: boolean | RestoreVerdict): Promise<PurchaseOutcome | null>;
    /** True while this operation is still the live one for its original account and session. */
    live(): boolean;
    /**
     * `definitive` marks an error the store says charged nothing. A cancel or a definitive error is a store-sheet
     * terminal event: it applies only while this operation is live with its sheet open (phase 'store'), and only then
     * is this operation's own attempt removed, by its durable id, if it has no recorded charge. Otherwise it changes
     * nothing (an ambiguous origin never clears). `reportedFailure` marks an App Store failure that does not say whether
     * it charged: the attempt stays, and a pack's wait for a fresh check starts.
     */
    finish(outcome: { kind: 'cancelled' | 'pending' | 'error' | 'sales_closed' }, definitive?: boolean, reportedFailure?: boolean): PurchaseOutcome | null;
    abort(): void;
}
// Below every real balance, so the first one read counts as the answer.
const ANY_BALANCE = -1;
let serial = 0;
let current: PurchaseOperation = empty();
let session: SessionTask | null = null;
let cancellation: AbortController | null = null;
let auxiliary: symbol | null = null;
let claimed: { readonly token: symbol; readonly opId: number; readonly origin: PurchaseOrigin; readonly used: boolean } | null = null;
// The one native store reservation (CWE-362). Taken synchronously before any await by every entry point that can open
// a store sheet or a restore, and released only when that native work has settled. An account switch does NOT clear
// it: a sheet opened for account A must finish before anything starts for B (or for A again).
export interface NativeLease { readonly token: symbol; readonly owner: string; readonly kind: 'purchase' | 'restore' | 'sheet'; }
let native: NativeLease | null = null;
// Bumped on every session reset, so a late result can tell that the session it started in is gone.
let epoch = 0;
export interface PurchaseOrigin { readonly owner: string; readonly opId: number; readonly gen: number; readonly epoch: number; }
const listeners = new Set<() => void>();
function empty(): PurchaseOperation {
    return { opId: ++serial, owner: getCacheUser(), phase: 'idle', kind: null, productId: null, outcome: null };
}
function emit() { listeners.forEach(listener => listener()); }
function reset() { cancellation?.abort(); cancellation = null; current = empty(); session = null; auxiliary = null; claimed = null; epoch++; emit(); }
subscribeCacheUser(reset);
export function syncPurchaseSession(task: SessionTask) {
    if (!task.current()) return;
    if (current.owner !== getCacheUser() || (session && (!session.current() || session.gen !== task.gen))) reset();
    session = task;
}
export const subscribePurchase = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const getPurchaseSnapshot = () => current;
export const purchaseBusy = () => current.phase !== 'idle' && current.phase !== 'done';
/** Anything holding the purchase exclusion: an operation, auxiliary work or unsettled native store work. */
export const exclusionHeld = () => purchaseBusy() || auxiliary !== null || native !== null;
export const nativeHeld = () => native !== null;
/** The current native reservation, for screens that hold a sheet lease and must re-render when it changes. */
export const getNativeSnapshot = () => native;
export const holdsNative = (lease: NativeLease | null | undefined) => !!lease && native?.token === lease.token;
export const currentEpoch = () => epoch;

/** Reserves the native store for the signed-in account, synchronously; null when anything else holds the exclusion. */
export function reserveNative(kind: NativeLease['kind']): NativeLease | null {
    const owner = getCacheUser();
    if (!owner || exclusionHeld()) return null;
    native = { token: Symbol(kind), owner, kind };
    emit();
    return native;
}
/** For tests: forget any native reservation left by an earlier case. */
export function resetNativeLeaseForTests() { native = null; reset(); }
/** Releases only the lease it is given; a stale holder can never release a newer reservation. */
export function releaseNative(lease: NativeLease | null | undefined) {
    if (!lease || native?.token !== lease.token) return;
    native = null;
    emit();
}
/**
 * Spends a claim once: only for the operation it was issued to, while that operation is confirming in the same epoch.
 * Returns the origin to fence the write with, or null.
 */
export function consumeClaim(claim: StoreClaim | null | undefined): PurchaseOrigin | null {
    if (!claim || !claimed || claimed.token !== claim.token || claimed.opId !== claim.opId || claimed.used) return null;
    if (current.opId !== claim.opId || current.phase !== 'confirming' || claimed.origin.epoch !== epoch) return null;
    claimed = { ...claimed, used: true };
    return claimed.origin;
}
export function abortPreparing(opId: number) {
    if (current.opId === opId && current.phase === 'preparing') reset();
}
/** A pack released by the server's answer, or on iOS a plan released or past its retry time, no longer blocks the store. */
export function clearSettledPending() {
    const { phase, kind, owner, productId, outcome } = current;
    if (phase !== 'done' || (kind !== 'pack' && !(kind === 'plan' && Platform.OS === 'ios')) || outcome?.kind !== 'pending' || !owner || !productId || owner !== getCacheUser()) return;
    if (blockingAttempt(owner, productId) !== null && !planRetryDue(owner, productId)) return;
    current = empty(); emit();
}
export function settleExternalUnmount(operation: ExternalPurchaseOperation) {
    if (current.opId !== operation.opId) { operation.abort(); return; }
    if (current.phase === 'store') operation.finish({ kind: 'pending' });
    else if (current.phase === 'preparing') operation.abort();
    // Confirmation is server reconciliation and safely continues without its originating screen.
}
// Cancellation / access retries keep their own UI state, but must also exclude purchases on another screen.
export function acquirePurchaseAuxiliary(task: SessionTask): (() => void) | null {
    syncPurchaseSession(task);
    if (!task.current() || exclusionHeld()) return null;
    const token = Symbol(); auxiliary = token;
    return () => { if (auxiliary === token) auxiliary = null; };
}

/**
 * A Restore started from a screen that does not show the purchase flow (Account, Unlock, Publish). It reserves the
 * same native lock as purchases before any await, so a restore and a purchase never overlap in either order, and it
 * returns the verified verdict so the screen never reports success it could not confirm. 'stale' means the account or
 * session changed while it ran: the caller must not touch its UI.
 */
export async function runExclusiveRestore(restore: (lease: NativeLease) => Promise<boolean | RestoreVerdict | undefined>): Promise<RestoreVerdict | 'busy' | 'stale'> {
    const owner = getCacheUser(), started = epoch;
    const lease = reserveNative('restore');
    if (!lease) return 'busy';
    const stale = () => owner !== getCacheUser() || started !== epoch;
    try {
        const verdict = await restore(lease);
        if (stale()) return 'stale';
        return verdict === true || verdict === 'restored' ? 'restored' : verdict === false || verdict === 'none' ? 'none' : 'unverified';
    } catch (error) {
        if (stale()) return 'stale';
        throw error;
    } finally { releaseNative(lease); }
}

interface OperationCore {
    readonly opId: number;
    readonly owner: string;
    readonly origin: PurchaseOrigin;
    readonly lease: NativeLease;
    /** True when this operation took its own lease (and so must release it); false under a parent sheet's lease. */
    readonly ownsLease: boolean;
    readonly controller: AbortController;
    live(): boolean;
    active(): boolean;
    phase(value: PurchasePhase): boolean;
    finish(outcome: PurchaseOutcome): PurchaseOutcome | null;
    confirmPack(request: Extract<PurchaseRequest, { kind: 'pack' }>, before: number, deps: Pick<Dependencies, 'api'>): Promise<PurchaseOutcome | null>;
    finishRestore(verdict: boolean | RestoreVerdict | undefined, deps: Pick<Dependencies, 'api'>): Promise<PurchaseOutcome | null>;
}

function beginOperation(request: PurchaseRequest, deps: GuardDependencies, parent?: NativeLease): OperationCore | 'busy' | 'unavailable' {
    const task = deps.beginSessionTask();
    syncPurchaseSession(task);
    // Under a parent (a dashboard sheet that reserved the store in advance) only that parent may hold the native lock.
    if (purchaseBusy() || auxiliary || (native !== null && !(parent && native.token === parent.token))) return 'busy';
    if (parent && native?.token !== parent.token) return 'busy';
    const owner = getCacheUser();
    if (parent && parent.owner !== owner) return 'busy';
    if (request.kind !== 'restore' && (request.accepted?.productId !== request.pkg?.product?.identifier
        || (request.kind === 'pack' && request.accepted.grant !== request.expectedCredits))) return 'unavailable';
    const generationPlan = request.kind === 'plan' && generationPlanFor(request.pkg.product.identifier) !== null;
    if (!owner || task.user !== owner || !task.current() || (request.kind === 'restore' ? !deps.billing.canRestore
        : !deps.billing.canPurchase || (generationPlan && !deps.billing.generationPurchaseReady))) return 'unavailable';
    const opId = ++serial;
    const ownsLease = !parent;
    const lease: NativeLease = parent ?? { token: Symbol(request.kind), owner, kind: request.kind === 'restore' ? 'restore' : 'purchase' };
    native = lease;
    const controller = new AbortController();
    cancellation = controller;
    current = { opId, owner, phase: 'preparing', kind: request.kind,
        productId: request.kind === 'restore' ? null : request.pkg.product.identifier, outcome: null };
    emit(); // Synchronous lock, before even the baseline read.
    const live = () => current.opId === opId && task.current() && owner === getCacheUser();
    const active = () => live() && current.phase !== 'done';
    const phase = (value: PurchasePhase) => {
        if (!active()) return false;
        current = { ...current, phase: value }; emit(); return true;
    };
    const withRetryTime = (outcome: PurchaseOutcome): PurchaseOutcome => {
        const retryAt = outcome.kind === 'pending' && request.kind === 'plan' ? planRetryAt(owner, request.pkg.product.identifier) : null;
        return retryAt === null ? outcome : { kind: 'pending', retryAt };
    };
    const finish = (outcome: PurchaseOutcome): PurchaseOutcome | null => {
        if (!live()) return null;
        if (current.phase === 'done') return current.outcome;
        controller.abort();
        const settled = withRetryTime(outcome);
        current = { ...current, phase: 'done', outcome: settled }; emit(); return settled;
    };
    const core: OperationCore = {
        opId, owner, origin: { owner, opId, gen: task.gen, epoch }, lease, ownsLease, controller, live, active, phase, finish,
        confirmPack: async (pack, before, balanceDeps) => {
            if (!phase('confirming')) return null;
            const productId = pack.pkg.product.identifier;
            // Read before the first wait: a check elsewhere may release the entry while this one is still asking.
            const charge = chargedPacks(owner).find(item => item.productId === productId && item.transactionKind === 'store');
            const stillActive = () => { if (!active()) { controller.abort(); throw new Error('account_changed'); } };
            let credited = false;
            let latest = before;
            const result = await waitForBalanceChange(async () => {
                stillActive();
                if (charge && !credited) credited = await readPackStatus(balanceDeps.api, owner, charge.transactionId, 'store') === 'credited';
                stillActive();
                const next = await balanceDeps.api.getBalance();
                stillActive();
                latest = next.balance;
                if (charge && !credited) throw new Error('not_credited_yet');
                return next.balance;
                // Once the server confirms the transaction any balance is the right one: spending may have hidden the rise.
            }, charge ? ANY_BALANCE : before, { minimumIncrease: charge ? 1 : pack.expectedCredits, deadlineMs: Date.now() + 40_000, signal: controller.signal });
            if (!active()) return current.opId === opId ? current.outcome : null;
            if (charge && credited) await settleCreditedPackDurably(owner, charge.transactionId, 'store');
            if (!active()) return current.opId === opId ? current.outcome : null;
            const confirmed = credited && result.changed;
            if (confirmed || latest >= before + pack.expectedCredits) publishBalance(owner, latest);
            if (!confirmed) return finish({ kind: 'pending' });
            return finish({ kind: 'credited', balance: latest, credits: pack.expectedCredits, price: pack.pkg.product.priceString });
        },
        finishRestore: async (verdict, balanceDeps) => {
            if (!phase('confirming')) return null;
            try { const next = await balanceDeps.api.getBalance(); if (active()) publishBalance(owner, next.balance); } catch { /* Store restore succeeded while balance refresh was offline. */ }
            // Success needs a verified entitlement and "nothing found" a definitive answer; anything else waits.
            const kind = verdict === true || verdict === 'restored' ? 'restored'
                : verdict === false || verdict === 'none' ? 'nothingToRestore' : 'pending';
            return finish({ kind });
        },
    };
    return core;
}

export function startPurchase(request: PurchaseRequest, deps: Dependencies): { opId: number; completion: Promise<void> } | 'busy' | 'unavailable' {
    const core = beginOperation(request, deps);
    if (typeof core === 'string') return core;
    const completion = (async () => {
        let purchased = false;
        try {
            const before = request.kind === 'pack' ? (await deps.api.getBalance()).balance : 0;
            if (!core.active()) return;
            // This phase includes BillingProvider's SDK preflight as well as the native sheet.
            core.phase('store');
            if (request.kind === 'restore') {
                const restored = await deps.billing.restore(core.lease);
                if (!core.active()) return;
                await core.finishRestore(restored, deps);
                return;
            }
            const result = await deps.billing.purchase(request.pkg, core.lease, request.accepted);
            releaseNative(core.lease); // Native work has settled; confirmation keeps the operation lock.
            if (!core.active()) return;
            if (result === 'cancelled') { core.finish({ kind: 'cancelled' }); return; }
            purchased = true;
            if (result === 'pending') { core.finish({ kind: 'pending' }); return; }
            if (request.kind === 'plan') { core.finish(subscriptionOutcome(request)); return; }
            await core.confirmPack(request, before, deps);
        } catch (error) {
            core.finish({ kind: purchased ? 'pending'
                : error instanceof Error && error.message === 'sales_closed' ? 'sales_closed' : 'error' });
        } finally {
            // Token-checked: an old operation can never release a replacement's lease.
            releaseNative(core.lease);
        }
    })();
    return { opId: core.opId, completion };
}

export const EXTERNAL_PREPARE_TIMEOUT_MS = 10_000;
// A store transaction names the product it charged. On Google Play a subscription transaction carries only the
// subscription id (its base plan is proven separately by the entitlement), so "sub" may stand for "sub:base"; nothing
// else is stripped, and a different product never matches.
export function transactionMatches(transactionProductId: string | null | undefined, requestedProductId: string): boolean {
    if (typeof transactionProductId !== 'string' || transactionProductId === '') return false;
    if (transactionProductId === requestedProductId) return true;
    const colon = requestedProductId.indexOf(':');
    return colon > 0 && !transactionProductId.includes(':') && transactionProductId === requestedProductId.slice(0, colon);
}

async function within<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); });
    try { return await Promise.race([promise, timeout]); }
    finally { clearTimeout(timer); }
}

/**
 * Joins a purchase executed by RevenueCat Paywalls to the same operation state used by the
 * app-owned Credits and contextual paywalls. RevenueCat still owns StoreKit; this controller
 * owns locking, identity fencing and server-side credit fulfilment confirmation.
 */
export function startExternalPurchase(request: PurchaseRequest, deps: Pick<Dependencies, 'api'> & GuardDependencies
    & { billing: Pick<Dependencies['billing'], 'prepareStoreHandoff'> }, parent?: NativeLease): ExternalPurchaseOperation | 'busy' | 'unavailable' {
    const core = beginOperation(request, deps, parent);
    if (typeof core === 'string') return core;
    let before = 0;
    let prepared = false;
    // The durable id of the attempt this operation recorded before its sheet opened; terminal events clear only it.
    let attemptId: string | null = null;
    let claiming = false;
    let claimUsed = false;
    const productId = request.kind === 'restore' ? null : request.pkg.product.identifier;
    const settleNative = () => { if (core.ownsLease) releaseNative(core.lease); };
    const live = () => core.live() && current.opId === core.opId;
    const dropAttempt = () => {
        const id = attemptId;
        attemptId = null;
        if (id) void clearPendingAttempt(core.owner, id);
    };
    const finish = (outcome: PurchaseOutcome, definitive = false, reportedFailure = false) => {
        const nothingCharged = outcome.kind === 'cancelled' || (outcome.kind === 'error' && definitive);
        // A sheet terminal event is bound to this live operation's open sheet; arriving in any other state (another
        // operation, still preparing, already claimed or done) its origin is ambiguous and it changes nothing.
        if (nothingCharged && (!live() || current.phase !== 'store' || claiming)) return live() && current.phase === 'done' ? current.outcome : null;
        settleNative();
        if (reportedFailure && !nothingCharged && live() && current.phase === 'store' && !claiming) void markAttemptFailed(core.owner, attemptId);
        const result = core.finish(outcome);
        // Cleared only when this very event ended the operation, for this operation's own uncharged attempt.
        if (nothingCharged && result === outcome) dropAttempt();
        return result;
    };
    const ready = (async () => {
        try {
            if (productId) {
                const readable = await within(loadPendingAttempts(), EXTERNAL_PREPARE_TIMEOUT_MS);
                if (!core.active()) return false;
                // An unreadable ledger, or an unreconciled attempt for this account, blocks a duplicate: no store sheet.
                const blocking = readable ? blockingAttempt(core.owner, productId) : 'unresolved';
                if (blocking === 'unresolved') { finish({ kind: 'error' }); return false; }
                // Past its retry time a plan goes on to the handoff, which reads the store record before any sheet opens.
                if (blocking && !planRetryDue(core.owner, productId)) { finish({ kind: 'pending' }); return false; }
            }
            if (request.kind === 'pack') before = (await within(deps.api.getBalance(), EXTERNAL_PREPARE_TIMEOUT_MS)).balance;
            prepared = core.active();
            return prepared;
        } catch {
            finish({ kind: 'error' });
            return false;
        }
    })();
    return {
        opId: core.opId,
        kind: request.kind,
        productId,
        origin: core.origin,
        ready,
        live: core.live,
        markStore: async () => {
            if (!prepared || !live() || current.phase !== 'preparing') return false;
            if (request.kind !== 'restore') {
                const handoff = deps.billing.prepareStoreHandoff;
                if (!handoff) { finish({ kind: 'error' }); return false; }
                let result: HandoffResult;
                try { result = await handoff(request.pkg, request.accepted, core.lease); }
                catch (error) {
                    finish({ kind: error instanceof Error && error.message === 'sales_closed' ? 'sales_closed' : 'error' });
                    return false;
                }
                if (result !== 'ok') {
                    if (result === 'pending') finish({ kind: 'pending' }); else { settleNative(); abortPreparing(core.opId); }
                    return false;
                }
                attemptId = pendingAttemptId(core.owner, request.pkg.product.identifier);
            }
            if (core.phase('store')) return true;
            // The operation went stale between the record and the sheet: nothing opened, so nothing was charged.
            dropAttempt();
            return false;
        },
        claim: async (evidence: CallbackEvidence) => {
            // A callback reaching an operation that is no longer live means its native sheet has closed: free the store
            // it held, and write nothing.
            if (!live()) { settleNative(); return 'ignored'; }
            if (claimUsed || claiming || !prepared || current.phase !== 'store' || !holdsNative(core.lease)
                || core.origin.epoch !== epoch) return 'ignored';
            if (request.kind !== 'restore') {
                const id = request.pkg.product.identifier;
                if (!transactionMatches(evidence.productId, id)) return 'ignored';
                // While the tie is saved no cancel, duplicate or second callback may act on this operation.
                claiming = true;
                let proven: boolean;
                try {
                    proven = request.kind === 'plan' ? planEntitled(evidence.info, id)
                        : await markPackCharged(core.owner, id, evidence.transactionId, 'store', transactionIdsFor(evidence.info, id));
                } finally { claiming = false; }
                if (!live() || current.phase !== 'store' || claimUsed) return 'ignored';
                if (!proven) return 'unproven';
            }
            if (!core.phase('confirming')) return 'ignored';
            claimUsed = true;
            const token = Symbol('claim');
            claimed = { token, opId: core.opId, origin: core.origin, used: false };
            return { token, opId: core.opId };
        },
        complete: async (claim: StoreClaim, verdict?: boolean | RestoreVerdict) => {
            // Only the claim this operation issued, already spent by the bound account's write.
            if (!claim || claim.opId !== core.opId || claimed?.token !== claim.token || !claimed.used) return null;
            settleNative();
            if (!core.live() || !prepared) return null;
            if (current.phase === 'done') return current.outcome;
            if (current.phase !== 'confirming') return null;
            if (request.kind === 'restore') return core.finishRestore(verdict, deps);
            if (request.kind === 'plan') {
                // The exact plan entitlement settled this operation's own attempt.
                dropAttempt();
                return core.finish(subscriptionOutcome(request));
            }
            // The pack's own transaction is tied to its attempt, which stays until its fulfilment is proven.
            attemptId = null;
            return core.confirmPack(request, before, deps);
        },
        finish,
        abort: () => {
            settleNative();
            if (current.opId === core.opId && current.phase === 'preparing') dropAttempt();
            abortPreparing(core.opId);
        },
    };
}
