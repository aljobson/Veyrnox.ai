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
// Restore never clears attempts wholesale. Unreadable storage is unresolved, never "nothing pending" (CWE-390).

export interface PendingAttempt {
    readonly owner: string;
    readonly productId: string;
    readonly kind: 'pack' | 'plan';
    readonly startedAt: number;
    /** Store transaction ids for this product that already existed when the attempt began (packs). */
    readonly baseline: readonly string[];
    /** The exact store transaction that charged this attempt, once proven (packs). */
    readonly transactionId: string | null;
    /** Credits the pack grants and the balance before it, so delivery can release the block (packs). */
    readonly credits: number | null;
    readonly balanceBefore: number | null;
}
export interface PendingStorage {
    get(): Promise<string | null | undefined>;
    set(value: string): Promise<void>;
}
export type BlockingResult = PendingAttempt | 'unresolved' | null;

const SLOT = 'veyrnox.billing.pending.v1';
// An attempt with no store evidence stops blocking after this long, so a sheet lost to a crash cannot lock a product
// forever. A pack with a recorded charge never expires: its fulfilment is unresolved until proven.
export const PENDING_ATTEMPT_TTL_MS = 24 * 60 * 60 * 1000;
const CONSUMED_LIMIT = 200;
const keychain: PendingStorage = {
    get: () => SecureStore.getItemAsync(SLOT),
    set: value => SecureStore.setItemAsync(SLOT, value),
};
let storage: PendingStorage = keychain;
let attempts: readonly PendingAttempt[] = [];
// Store transaction ids already used to settle an attempt, per account: one transaction proves one attempt only.
let consumed: readonly { owner: string; transactionId: string }[] = [];
let loaded: Promise<boolean> | null = null;
let readable = false;
let writes: Promise<boolean> = Promise.resolve(true);
let now: () => number = Date.now;

const text = (value: unknown): value is string => typeof value === 'string' && value !== '';
const count = (value: unknown): number | null => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;

function parseAttempt(item: unknown): PendingAttempt[] {
    if (!item || typeof item !== 'object') return [];
    const { owner, productId, kind, startedAt, baseline, transactionId, credits, balanceBefore } = item as Record<string, unknown>;
    if (!text(owner) || !text(productId) || (kind !== 'pack' && kind !== 'plan') || typeof startedAt !== 'number' || !Number.isFinite(startedAt)) return [];
    return [{ owner, productId, kind, startedAt,
        baseline: Array.isArray(baseline) ? baseline.filter(text) : [],
        transactionId: text(transactionId) ? transactionId : null, credits: count(credits), balanceBefore: count(balanceBefore) }];
}

/** Null when the saved value cannot be read as a ledger: that is unresolved, not empty. */
function parse(raw: string | null | undefined): { attempts: PendingAttempt[]; consumed: { owner: string; transactionId: string }[] } | null {
    if (raw === null || raw === undefined || raw === '') return { attempts: [], consumed: [] };
    try {
        const value: unknown = JSON.parse(raw);
        // The first release saved a bare list of attempts.
        if (Array.isArray(value)) return { attempts: value.flatMap(parseAttempt), consumed: [] };
        if (!value || typeof value !== 'object') return null;
        const shape = value as { attempts?: unknown; consumed?: unknown };
        if (!Array.isArray(shape.attempts) || !Array.isArray(shape.consumed)) return null;
        return {
            attempts: shape.attempts.flatMap(parseAttempt),
            consumed: shape.consumed.flatMap((item: unknown) => {
                const { owner, transactionId } = (item ?? {}) as Record<string, unknown>;
                return text(owner) && text(transactionId) ? [{ owner, transactionId }] : [];
            }),
        };
    } catch { return null; }
}

// Writes are serialised so an older ledger can never land after a newer one; each caller learns whether its own
// write reached storage.
function persist(nextAttempts: readonly PendingAttempt[], nextConsumed: readonly { owner: string; transactionId: string }[] = consumed): Promise<boolean> {
    attempts = nextAttempts;
    consumed = nextConsumed.slice(-CONSUMED_LIMIT);
    const raw = JSON.stringify({ attempts, consumed });
    writes = writes.then(() => storage.set(raw).then(() => true, () => false));
    return writes;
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

const keyOf = (item: Pick<PendingAttempt, 'owner' | 'productId'>) => `${item.owner}\u0000${item.productId}`;
const expired = (item: PendingAttempt) => item.transactionId === null && now() - item.startedAt > PENDING_ATTEMPT_TTL_MS;
// Plans block their whole family (two Generation plans would double-bill); packs block only the same pack.
const conflicts = (item: PendingAttempt, owner: string, productId: string) => item.owner === owner && !expired(item)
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

export interface AttemptEvidence {
    /** Transaction ids the bound account already had for this product before the sheet opened (packs). */
    readonly baseline?: readonly string[];
    readonly credits?: number | null;
    readonly balanceBefore?: number | null;
}

/**
 * Recorded before the store sheet may open. Resolves true only once the ledger write has reached storage; on false the
 * caller must not open the sheet (the in-memory record still blocks a duplicate for this launch).
 */
export async function recordPendingAttempt(owner: string, productId: string, kind: PendingAttempt['kind'], evidence: AttemptEvidence = {}): Promise<boolean> {
    if (!(await loadPendingAttempts())) return false;
    const next = attempts.filter(item => keyOf(item) !== keyOf({ owner, productId }));
    return persist([...next, { owner, productId, kind, startedAt: now(), baseline: (evidence.baseline ?? []).filter(text),
        transactionId: null, credits: count(evidence.credits), balanceBefore: count(evidence.balanceBefore) }]);
}

/** The store reported a definitive cancel or failure for this attempt, or this exact plan was confirmed. */
export function clearPendingAttempt(owner: string, productId: string) {
    if (!attempts.some(item => keyOf(item) === keyOf({ owner, productId }))) return;
    void persist(attempts.filter(item => keyOf(item) !== keyOf({ owner, productId })));
}

/**
 * Ties one pack attempt to the exact store transaction that charged it. Refused for a transaction the attempt had
 * already seen before it began, or one that already settled another attempt for this account. The attempt keeps
 * blocking a duplicate until its fulfilment is proven for that exact transaction.
 */
export function markPackCharged(owner: string, productId: string, transactionId: string | null | undefined): boolean {
    if (!text(transactionId)) return false;
    const attempt = attempts.find(item => keyOf(item) === keyOf({ owner, productId }) && item.kind === 'pack');
    if (!attempt) return false;
    if (attempt.transactionId === transactionId) return true;
    if (attempt.transactionId !== null || attempt.baseline.includes(transactionId)) return false;
    if (consumed.some(item => item.owner === owner && item.transactionId === transactionId)) return false;
    void persist(attempts.map(item => item === attempt ? { ...item, transactionId } : item), [...consumed, { owner, transactionId }]);
    return true;
}

/**
 * Owner-bound server proof that this exact store transaction was fulfilled releases the one pack it charged. No caller
 * has such proof yet (no fulfilment endpoint), so charged packs stay pending. A balance reading is never proof.
 */
export function settleFulfilledPack(owner: string, transactionId: string | null | undefined): boolean {
    if (!text(transactionId)) return false;
    const fulfilled = attempts.filter(item => item.owner === owner && item.kind === 'pack' && item.transactionId === transactionId);
    if (fulfilled.length === 0) return false;
    void persist(attempts.filter(item => !fulfilled.includes(item)));
    return true;
}

interface ReconcileInfo {
    readonly entitlements?: { readonly active?: Readonly<Record<string, unknown>> } | null;
    readonly nonSubscriptionTransactions?: readonly { readonly productIdentifier?: unknown; readonly transactionIdentifier?: unknown; readonly purchaseDate?: unknown }[] | null;
}

/**
 * Settles what this bound account's own fresh store record proves: an exact plan entitlement clears its attempt; a pack
 * transaction this attempt had not seen and no other attempt used is recorded as its charge (still pending delivery).
 */
export function reconcilePendingAttempts(owner: string, info: ReconcileInfo | null | undefined) {
    if (!info || !hasPendingAttempts(owner)) return;
    const plans = attempts.filter(item => item.owner === owner && item.kind === 'plan'
        && planEntitled(info as Parameters<typeof planEntitled>[0], item.productId));
    if (plans.length > 0) void persist(attempts.filter(item => !plans.includes(item)));
    const transactions = Array.isArray(info.nonSubscriptionTransactions) ? info.nonSubscriptionTransactions : [];
    for (const attempt of attempts.filter(item => item.owner === owner && item.kind === 'pack' && item.transactionId === null)) {
        const match = transactions.find(tx => tx.productIdentifier === attempt.productId && text(tx.transactionIdentifier)
            && !attempt.baseline.includes(tx.transactionIdentifier)
            && !consumed.some(item => item.owner === owner && item.transactionId === tx.transactionIdentifier)
            && typeof tx.purchaseDate === 'string' && Date.parse(tx.purchaseDate) >= attempt.startedAt - 60_000);
        if (match) markPackCharged(owner, attempt.productId, match.transactionIdentifier as string);
    }
}

/** Transaction ids the account's store record already holds for one product (the baseline for a new pack attempt). */
export function transactionIdsFor(info: ReconcileInfo | null | undefined, productId: string): string[] {
    const transactions = Array.isArray(info?.nonSubscriptionTransactions) ? info.nonSubscriptionTransactions : [];
    return transactions.flatMap(tx => tx.productIdentifier === productId && text(tx.transactionIdentifier) ? [tx.transactionIdentifier] : []);
}

/** For tests: a fresh ledger over the given storage and clock. */
export function resetPendingAttemptsForTests(next: PendingStorage = { get: async () => null, set: async () => undefined }, clock: () => number = Date.now) {
    storage = next; attempts = []; consumed = []; loaded = null; readable = false; writes = Promise.resolve(true); now = clock;
}
export const pendingAttemptsSnapshot = (): readonly PendingAttempt[] => attempts;
export const consumedTransactionsSnapshot = (): readonly { owner: string; transactionId: string }[] => consumed;
