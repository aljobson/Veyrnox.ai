import * as SecureStore from 'expo-secure-store';
import { entitlementKey, planEntitled } from './paidOffer';

// Purchases the store has not yet settled, kept per original account across dismissal and relaunch (CWE-841). A new
// purchase of the same family (or the same pack) is refused while an attempt is unresolved. An attempt is recorded,
// and the write confirmed, before any store sheet may open. It leaves the ledger only on:
//   - an explicit cancel or failure from the store for that attempt,
//   - a plan entitlement naming exactly that product, or
//   - for a pack, owner-bound server proof that its own store transaction (one this attempt had not already seen, and
//     never one used by another attempt) was fulfilled. No balance reading settles a pack: an unrelated grant could
//     reach any threshold while the pack's own credits are still undelivered. Until such a proof exists the pack stays
//     pending and keeps blocking a repeat of the same pack (other packs stay available).
// Restore never clears attempts wholesale. Unreadable storage is unresolved, never "nothing pending" (CWE-390), and so
// is a readable envelope holding even one malformed entry (CWE-20): nothing is silently dropped or coerced.
// Every attempt carries a durable attemptId. Terminal store events remove an attempt only by that id, only while it has
// no recorded charge, so a late or misrouted cancel can never clear a different or an already charged attempt (CWE-362).
// The record written before the sheet opens is the unresolved handoff: a pack's handoff never expires by the clock, so
// a lost charge save, a restart or stale store history cannot turn it back into "nothing pending" (CWE-390, CWE-841).

export interface PendingAttempt {
    /** Durable identity of this one store attempt; terminal events and clears are bound to it. */
    readonly attemptId: string;
    readonly owner: string;
    readonly productId: string;
    readonly kind: 'pack' | 'plan';
    readonly startedAt: number;
    /** Store transaction ids for this product that already existed when the attempt began (packs). */
    readonly baseline: readonly string[];
    /** The exact store transaction that charged this attempt, once proven (packs). */
    readonly transactionId: string | null;
    /** Credits the pack grants and the balance before it (packs; informational). */
    readonly credits: number | null;
    readonly balanceBefore: number | null;
}
export interface PendingStorage {
    get(): Promise<string | null | undefined>;
    set(value: string): Promise<void>;
}
export type BlockingResult = PendingAttempt | 'unresolved' | null;
type Consumed = { readonly owner: string; readonly transactionId: string };

const SLOT = 'veyrnox.billing.pending.v1';
const VERSION = 2;
// A plan handoff older than this is released only when a fresh store record for its account shows no entitlement in
// its family: a subscription charge always produces one, so that plan is known uncharged. Packs never expire: once a
// sheet may have opened, only a definitive store cancel or proof for their own transaction ends them.
export const PENDING_ATTEMPT_TTL_MS = 24 * 60 * 60 * 1000;
const CONSUMED_LIMIT = 200;
const SAVE_TRIES = 3;
const keychain: PendingStorage = {
    get: () => SecureStore.getItemAsync(SLOT),
    set: value => SecureStore.setItemAsync(SLOT, value),
};
let storage: PendingStorage = keychain;
let attempts: readonly PendingAttempt[] = [];
// Store transaction ids already used to settle an attempt, per account: one transaction proves one attempt only.
let consumed: readonly Consumed[] = [];
let loaded: Promise<boolean> | null = null;
let readable = false;
let writes: Promise<boolean> = Promise.resolve(true);
let now: () => number = Date.now;
let serial = 0;

const text = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const newAttemptId = () => `${now().toString(36)}-${(++serial).toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

class Malformed extends Error { constructor() { super('pending_malformed'); } }

/** One saved attempt, validated field by field. Optional fields may be absent (older releases) but never malformed. */
function parseAttempt(item: unknown): PendingAttempt {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Malformed();
    const { attemptId, owner, productId, kind, startedAt, baseline, transactionId, credits, balanceBefore } = item as Record<string, unknown>;
    if (!text(owner) || !text(productId) || (kind !== 'pack' && kind !== 'plan') || typeof startedAt !== 'number' || !Number.isFinite(startedAt)) throw new Malformed();
    if (attemptId !== undefined && !text(attemptId)) throw new Malformed();
    if (baseline !== undefined && (!Array.isArray(baseline) || !baseline.every(text))) throw new Malformed();
    if (transactionId !== undefined && transactionId !== null && !text(transactionId)) throw new Malformed();
    if (credits !== undefined && credits !== null && !isCount(credits)) throw new Malformed();
    if (balanceBefore !== undefined && balanceBefore !== null && !isCount(balanceBefore)) throw new Malformed();
    if (kind === 'plan' && text(transactionId)) throw new Malformed(); // Only packs are tied to a transaction.
    return { attemptId: text(attemptId) ? attemptId : `legacy:${owner}:${productId}:${startedAt}`, owner, productId, kind, startedAt,
        baseline: Array.isArray(baseline) ? [...baseline] as string[] : [], transactionId: text(transactionId) ? transactionId : null,
        credits: isCount(credits) ? credits : null, balanceBefore: isCount(balanceBefore) ? balanceBefore : null };
}
function parseConsumed(item: unknown): Consumed {
    const { owner, transactionId } = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    if (!text(owner) || !text(transactionId)) throw new Malformed();
    return { owner, transactionId };
}

/** Null when the saved value is not wholly a valid ledger: that is unresolved, not empty. */
function parse(raw: string | null | undefined): { attempts: PendingAttempt[]; consumed: Consumed[] } | null {
    if (raw === null || raw === undefined || raw === '') return { attempts: [], consumed: [] };
    try {
        const value: unknown = JSON.parse(raw);
        // The first release saved a bare list of attempts; each entry is still validated in full.
        if (Array.isArray(value)) return { attempts: value.map(parseAttempt), consumed: [] };
        if (!value || typeof value !== 'object') return null;
        const shape = value as { v?: unknown; attempts?: unknown; consumed?: unknown };
        if (shape.v !== undefined && shape.v !== VERSION) return null;
        if (!Array.isArray(shape.attempts) || !Array.isArray(shape.consumed)) return null;
        const parsed = { attempts: shape.attempts.map(parseAttempt), consumed: shape.consumed.map(parseConsumed) };
        // Two entries with one identity, or one transaction tying two attempts, is an inconsistent ledger.
        if (new Set(parsed.attempts.map(item => item.attemptId)).size !== parsed.attempts.length) return null;
        if (new Set(parsed.attempts.map(keyOf)).size !== parsed.attempts.length) return null;
        const ties = parsed.attempts.flatMap(item => item.transactionId ? [`${item.owner}\u0000${item.transactionId}`] : []);
        if (new Set(ties).size !== ties.length) return null;
        return parsed;
    } catch { return null; }
}

// Writes are serialised so an older ledger can never land after a newer one; each caller learns whether its own
// write reached storage.
function persist(nextAttempts: readonly PendingAttempt[], nextConsumed: readonly Consumed[] = consumed): Promise<boolean> {
    attempts = nextAttempts;
    consumed = nextConsumed.slice(-CONSUMED_LIMIT);
    const raw = JSON.stringify({ v: VERSION, attempts, consumed });
    writes = writes.then(() => storage.set(raw).then(() => true, () => false));
    return writes;
}
/** Persists the current in-memory ledger, retrying a failed write; true only once storage has it. */
async function persistDurably(nextAttempts: readonly PendingAttempt[], nextConsumed: readonly Consumed[] = consumed): Promise<boolean> {
    if (await persist(nextAttempts, nextConsumed)) return true;
    for (let tries = 1; tries < SAVE_TRIES; tries++) if (await persist(attempts, consumed)) return true;
    return false;
}

/**
 * Loads the saved ledger once per launch and reports whether it could be read. A failed or unreadable read is not
 * remembered as loaded: the next call reads again, and until one succeeds every purchase is refused.
 */
export function loadPendingAttempts(): Promise<boolean> {
    if (!loaded) {
        const read: Promise<boolean> = storage.get().then(raw => {
            const saved = parse(raw);
            if (!saved) throw new Error('pending_unreadable');
            const seen = new Set(attempts.map(keyOf));
            attempts = [...attempts, ...saved.attempts.filter(item => !seen.has(keyOf(item)))];
            const ids = new Set(consumed.map(item => `${item.owner}\u0000${item.transactionId}`));
            consumed = [...consumed, ...saved.consumed.filter(item => !ids.has(`${item.owner}\u0000${item.transactionId}`))];
            readable = true;
            return true;
        });
        const attempt: Promise<boolean> = read.catch(() => { if (loaded === attempt) loaded = null; return false; });
        loaded = attempt;
    }
    return loaded;
}

function keyOf(item: Pick<PendingAttempt, 'owner' | 'productId'>) { return `${item.owner}\u0000${item.productId}`; }
// Plans block their whole family (two Generation plans would double-bill); packs block only the same pack. No attempt
// stops blocking by the clock alone.
const conflicts = (item: PendingAttempt, owner: string, productId: string) => item.owner === owner
    && (item.productId === productId || (item.kind === 'plan' && entitlementKey(item.productId) !== null
        && entitlementKey(item.productId) === entitlementKey(productId)));

/**
 * The unresolved attempt that blocks buying this product for this account; 'unresolved' when the saved ledger could
 * not be read. Call after loadPendingAttempts.
 */
export function blockingAttempt(owner: string, productId: string): BlockingResult {
    if (!readable) return 'unresolved';
    return attempts.find(item => conflicts(item, owner, productId)) ?? null;
}

export function hasPendingAttempts(owner: string): boolean {
    return attempts.some(item => item.owner === owner);
}

/** The durable id of this account's attempt for one product, if one is recorded. */
export function pendingAttemptId(owner: string, productId: string): string | null {
    return attempts.find(item => keyOf(item) === keyOf({ owner, productId }))?.attemptId ?? null;
}

export interface AttemptEvidence {
    /** Transaction ids the bound account already had for this product before the sheet opened (packs). */
    readonly baseline?: readonly string[];
    readonly credits?: number | null;
    readonly balanceBefore?: number | null;
}

/**
 * The unresolved handoff, recorded before the store sheet may open. Resolves to the new attempt's durable id only once
 * the write has reached storage; null when it could not be saved or when any attempt already blocks this product (an
 * existing attempt is never replaced). On null the caller must not open the sheet.
 */
export async function recordPendingAttempt(owner: string, productId: string, kind: PendingAttempt['kind'], evidence: AttemptEvidence = {}): Promise<string | null> {
    if (!(await loadPendingAttempts())) return null;
    if (blockingAttempt(owner, productId) !== null) return null;
    const attemptId = newAttemptId();
    const saved = await persist([...attempts, { attemptId, owner, productId, kind, startedAt: now(), baseline: (evidence.baseline ?? []).filter(text),
        transactionId: null, credits: isCount(evidence.credits) ? evidence.credits : null,
        balanceBefore: isCount(evidence.balanceBefore) ? evidence.balanceBefore : null }]);
    return saved ? attemptId : null;
}

/**
 * The store reported a definitive cancel or failure for exactly this attempt, or this exact plan was confirmed. Removes
 * only the attempt with this durable id for this account, and only while it has no recorded charge.
 */
export async function clearPendingAttempt(owner: string, attemptId: string | null | undefined): Promise<boolean> {
    if (!text(attemptId)) return false;
    const target = attempts.find(item => item.attemptId === attemptId && item.owner === owner && item.transactionId === null);
    if (!target) return false;
    return persistDurably(attempts.filter(item => item !== target));
}

/**
 * Ties one pack attempt to the exact store transaction that charged it. Refused for a transaction the attempt had
 * already seen before it began, or one that already settled another attempt for this account. True only once the tie
 * has reached storage (retried); on false the in-memory tie still blocks, and the saved handoff never expires.
 */
export async function markPackCharged(owner: string, productId: string, transactionId: string | null | undefined): Promise<boolean> {
    if (!text(transactionId)) return false;
    const attempt = attempts.find(item => keyOf(item) === keyOf({ owner, productId }) && item.kind === 'pack');
    if (!attempt) return false;
    if (attempt.transactionId === transactionId) return persistDurably(attempts, consumed);
    if (attempt.transactionId !== null || attempt.baseline.includes(transactionId)) return false;
    if (consumed.some(item => item.owner === owner && item.transactionId === transactionId)) return false;
    return persistDurably(attempts.map(item => item === attempt ? { ...item, transactionId } : item), [...consumed, { owner, transactionId }]);
}

/**
 * Owner-bound server proof that this exact store transaction was fulfilled releases the one pack it charged. No caller
 * has such proof yet (no fulfilment endpoint), so charged packs stay pending. A balance reading is never proof.
 */
export function settleFulfilledPack(owner: string, transactionId: string | null | undefined): boolean {
    if (!text(transactionId)) return false;
    const fulfilled = attempts.filter(item => item.owner === owner && item.kind === 'pack' && item.transactionId === transactionId);
    if (fulfilled.length === 0) return false;
    void persistDurably(attempts.filter(item => !fulfilled.includes(item)));
    return true;
}

interface ReconcileInfo {
    readonly entitlements?: { readonly active?: Readonly<Record<string, unknown>> } | null;
    readonly nonSubscriptionTransactions?: readonly { readonly productIdentifier?: unknown; readonly transactionIdentifier?: unknown; readonly purchaseDate?: unknown }[] | null;
}

const familyEntitled = (info: ReconcileInfo, productId: string): boolean => {
    const key = entitlementKey(productId);
    const active = info.entitlements?.active;
    return key === null || !active || typeof active !== 'object' || Object.prototype.hasOwnProperty.call(active, key);
};

/**
 * Settles what this bound account's own fresh store record proves: an exact plan entitlement clears its attempt; a plan
 * handoff past its time limit with no entitlement in its family is known uncharged; a pack transaction this attempt had
 * not seen and no other attempt used is recorded as its charge (still pending delivery). Packs never expire here.
 */
export async function reconcilePendingAttempts(owner: string, info: ReconcileInfo | null | undefined): Promise<void> {
    if (!info || !hasPendingAttempts(owner)) return;
    const plans = attempts.filter(item => item.owner === owner && item.kind === 'plan'
        && (planEntitled(info as Parameters<typeof planEntitled>[0], item.productId)
            || (now() - item.startedAt > PENDING_ATTEMPT_TTL_MS && !familyEntitled(info, item.productId))));
    if (plans.length > 0) await persistDurably(attempts.filter(item => !plans.includes(item)));
    const transactions = Array.isArray(info.nonSubscriptionTransactions) ? info.nonSubscriptionTransactions : [];
    for (const attempt of attempts.filter(item => item.owner === owner && item.kind === 'pack' && item.transactionId === null)) {
        const match = transactions.find(tx => tx.productIdentifier === attempt.productId && text(tx.transactionIdentifier)
            && !attempt.baseline.includes(tx.transactionIdentifier)
            && !consumed.some(item => item.owner === owner && item.transactionId === tx.transactionIdentifier)
            && typeof tx.purchaseDate === 'string' && Date.parse(tx.purchaseDate) >= attempt.startedAt - 60_000);
        if (match) await markPackCharged(owner, attempt.productId, match.transactionIdentifier as string);
    }
}

/** Transaction ids the account's store record already holds for one product (the baseline for a new pack attempt). */
export function transactionIdsFor(info: ReconcileInfo | null | undefined, productId: string): string[] {
    const transactions = Array.isArray(info?.nonSubscriptionTransactions) ? info.nonSubscriptionTransactions : [];
    return transactions.flatMap(tx => tx.productIdentifier === productId && text(tx.transactionIdentifier) ? [tx.transactionIdentifier] : []);
}

/** For tests: a fresh ledger over the given storage and clock. */
export function resetPendingAttemptsForTests(next: PendingStorage = { get: async () => null, set: async () => undefined }, clock: () => number = Date.now) {
    storage = next; attempts = []; consumed = []; loaded = null; readable = false; writes = Promise.resolve(true); now = clock; serial = 0;
}
export const pendingAttemptsSnapshot = (): readonly PendingAttempt[] => attempts;
export const consumedTransactionsSnapshot = (): readonly Consumed[] => consumed;
