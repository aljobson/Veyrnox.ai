import type { PurchasesPackage } from 'react-native-purchases';
import type { SessionTask } from '../auth/sessionTask';
import type { PurchaseResult } from './BillingProvider';
import { getCacheUser, subscribeCacheUser } from '../lib/appCache';
import { publishBalance } from '../lib/balanceEvents';
import { generationPlanFor, waitForBalanceChange } from '../lib/billing';
import type { RestoreVerdict } from './paidOffer';
import { blockingAttempt, clearPendingAttempt, loadPendingAttempts, recordPendingAttempt } from './pendingAttempts';

// `credits` and `price` describe the pack bought, for the receipt; `price` is the store's own localized string.
export type PurchaseOutcome = { kind: 'credited'; balance: number; credits: number; price: string }
    | { kind: 'subscribed' | 'restored' | 'nothingToRestore' | 'cancelled' | 'pending' | 'error' | 'sales_closed' };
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
    api: { getBalance(): Promise<{ balance: number }> };
    billing: { canPurchase: boolean; canRestore: boolean; generationPurchaseReady: boolean;
        purchase(pkg: PurchasesPackage, lease?: NativeLease): Promise<PurchaseResult>; restore(lease?: NativeLease): Promise<boolean | RestoreVerdict> };
}
type GuardDependencies = Pick<Dependencies, 'beginSessionTask'> & {
    billing: Pick<Dependencies['billing'], 'canPurchase' | 'canRestore' | 'generationPurchaseReady'>;
};
export type PurchaseRequest = { kind: 'pack'; pkg: PurchasesPackage; expectedCredits: number }
    | { kind: 'plan'; pkg: PurchasesPackage } | { kind: 'restore' };
export interface ExternalPurchaseOperation {
    readonly opId: number;
    readonly kind: PurchaseRequest['kind'];
    /** The exact store product this operation may complete (null for a restore). */
    readonly productId: string | null;
    /** Captures the pre-purchase balance for packs before RevenueCat is allowed to open StoreKit. */
    readonly ready: Promise<boolean>;
    markStore(): boolean;
    /** Who started this operation, so a callback can be fenced to the account and session it began in. */
    readonly origin: PurchaseOrigin;
    /**
     * `confirmed` is the caller's check of the bound account's refreshed entitlement. A plan reports
     * success only when it is exactly `true`; a restore takes a verdict (or the legacy boolean). A pack needs the
     * store's transaction id for exactly the product bought.
     */
    complete(productId?: string, confirmed?: boolean | RestoreVerdict, transactionId?: string | null): Promise<PurchaseOutcome | null>;
    /** True while this operation is still the live one for its original account and session. */
    live(): boolean;
    finish(outcome: { kind: 'cancelled' | 'pending' | 'error' | 'sales_closed' }): PurchaseOutcome | null;
    abort(): void;
}
let serial = 0;
let current: PurchaseOperation = empty();
let session: SessionTask | null = null;
let cancellation: AbortController | null = null;
let auxiliary: symbol | null = null;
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
function reset() { cancellation?.abort(); cancellation = null; current = empty(); session = null; auxiliary = null; epoch++; emit(); }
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
export function abortPreparing(opId: number) {
    if (current.opId === opId && current.phase === 'preparing') reset();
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
    const finish = (outcome: PurchaseOutcome): PurchaseOutcome | null => {
        if (!live()) return null;
        if (current.phase === 'done') return current.outcome;
        controller.abort();
        current = { ...current, phase: 'done', outcome }; emit(); return outcome;
    };
    const core: OperationCore = {
        opId, owner, origin: { owner, opId, gen: task.gen, epoch }, lease, ownsLease, controller, live, active, phase, finish,
        confirmPack: async (pack, before, balanceDeps) => {
            if (!phase('confirming')) return null;
            const resultBalance = await waitForBalanceChange(async () => {
                if (!active()) { controller.abort(); throw new Error('account_changed'); }
                const next = await balanceDeps.api.getBalance();
                if (!active()) { controller.abort(); throw new Error('account_changed'); }
                return next.balance;
            }, before, { minimumIncrease: pack.expectedCredits, deadlineMs: Date.now() + 40_000, signal: controller.signal });
            if (!active()) return current.opId === opId ? current.outcome : null;
            if (resultBalance.changed) publishBalance(owner, resultBalance.balance);
            return finish(resultBalance.changed
                ? { kind: 'credited', balance: resultBalance.balance, credits: pack.expectedCredits, price: pack.pkg.product.priceString }
                : { kind: 'pending' });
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
            const result = await deps.billing.purchase(request.pkg, core.lease);
            releaseNative(core.lease); // Native work has settled; confirmation keeps the operation lock.
            if (!core.active()) return;
            if (result === 'cancelled') { core.finish({ kind: 'cancelled' }); return; }
            purchased = true;
            if (result === 'pending') { core.finish({ kind: 'pending' }); return; }
            if (request.kind === 'plan') { core.finish({ kind: 'subscribed' }); return; }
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
export function startExternalPurchase(request: PurchaseRequest, deps: Pick<Dependencies, 'api'> & GuardDependencies, parent?: NativeLease): ExternalPurchaseOperation | 'busy' | 'unavailable' {
    const core = beginOperation(request, deps, parent);
    if (typeof core === 'string') return core;
    let before = 0;
    let prepared = false;
    const productId = request.kind === 'restore' ? null : request.pkg.product.identifier;
    const settleNative = () => { if (core.ownsLease) releaseNative(core.lease); };
    const finish = (outcome: PurchaseOutcome) => {
        settleNative();
        // The store's own cancel or failure settles the attempt; 'pending' keeps it until reconciled.
        if (productId && (outcome.kind === 'cancelled' || outcome.kind === 'error')) clearPendingAttempt(core.owner, productId);
        return core.finish(outcome);
    };
    const ready = (async () => {
        try {
            if (productId) {
                await within(loadPendingAttempts(), EXTERNAL_PREPARE_TIMEOUT_MS);
                if (!core.active()) return false;
                // An unreconciled attempt for this account blocks a duplicate: no store sheet, the person is told to wait.
                if (blockingAttempt(core.owner, productId)) { finish({ kind: 'pending' }); return false; }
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
        markStore: () => {
            if (!prepared || !core.phase('store')) return false;
            if (productId && request.kind !== 'restore') recordPendingAttempt(core.owner, productId, request.kind);
            return true;
        },
        complete: async (completedId?: string, confirmed?: boolean | RestoreVerdict, transactionId?: string | null) => {
            settleNative();
            if (!core.live() || !prepared) return null;
            if (current.phase === 'done') return current.outcome;
            if (current.phase !== 'store') return null;
            if (request.kind === 'restore') return core.finishRestore(confirmed, deps);
            if (!transactionMatches(completedId, request.pkg.product.identifier)) return finish({ kind: 'pending' });
            // The store said the sheet finished; only the account's refreshed entitlement proves the plan is active.
            if (request.kind === 'plan') {
                if (confirmed !== true) return finish({ kind: 'pending' });
                clearPendingAttempt(core.owner, request.pkg.product.identifier);
                return finish({ kind: 'subscribed' });
            }
            // A pack is confirmed by the store's own transaction for exactly this product, never by a balance rise alone.
            if (typeof transactionId !== 'string' || transactionId === '') return finish({ kind: 'pending' });
            clearPendingAttempt(core.owner, request.pkg.product.identifier);
            return core.confirmPack(request, before, deps);
        },
        finish,
        abort: () => { settleNative(); abortPreparing(core.opId); },
    };
}
