import * as SecureStore from 'expo-secure-store';
import { entitlementKey, planEntitled } from './paidOffer';

// Purchases the store has not yet settled, kept per original account across dismissal and relaunch (CWE-841). A new
// purchase of the same family (or the same pack) is refused until each attempt is reconciled: a matched entitlement or
// store transaction for that exact product, an explicit cancel or failure, or a definitive Restore for that account.
// The keychain copy survives sign-out and relaunch; this module keeps the in-memory list authoritative for the session.

export interface PendingAttempt {
    readonly owner: string;
    readonly productId: string;
    readonly kind: 'pack' | 'plan';
    readonly startedAt: number;
}
export interface PendingStorage {
    get(): Promise<string | null | undefined>;
    set(value: string): Promise<void>;
}

const SLOT = 'veyrnox.billing.pending.v1';
const keychain: PendingStorage = {
    get: () => SecureStore.getItemAsync(SLOT),
    set: value => SecureStore.setItemAsync(SLOT, value),
};
let storage: PendingStorage = keychain;
let attempts: readonly PendingAttempt[] = [];
let loaded: Promise<void> | null = null;
let writes: Promise<void> = Promise.resolve();

function parse(raw: string | null | undefined): PendingAttempt[] {
    if (!raw) return [];
    try {
        const value: unknown = JSON.parse(raw);
        if (!Array.isArray(value)) return [];
        return value.flatMap((item: unknown): PendingAttempt[] => {
            if (!item || typeof item !== 'object') return [];
            const { owner, productId, kind, startedAt } = item as Record<string, unknown>;
            return typeof owner === 'string' && owner !== '' && typeof productId === 'string' && productId !== ''
                && (kind === 'pack' || kind === 'plan') && typeof startedAt === 'number' && Number.isFinite(startedAt)
                ? [{ owner, productId, kind, startedAt }] : [];
        });
    } catch { return []; }
}

function persist(next: readonly PendingAttempt[]) {
    attempts = next;
    const raw = JSON.stringify(next);
    // Writes are serialised so an older list can never land after a newer one.
    writes = writes.then(() => storage.set(raw)).catch(() => undefined);
}

/** Loads the saved attempts once per launch; later calls reuse the same read. A failed read keeps the in-memory list. */
export function loadPendingAttempts(): Promise<void> {
    if (!loaded) {
        loaded = storage.get().then(raw => {
            const saved = parse(raw);
            const seen = new Set(attempts.map(keyOf));
            attempts = [...attempts, ...saved.filter(item => !seen.has(keyOf(item)))];
        }, () => undefined);
    }
    return loaded;
}

const keyOf = (item: Pick<PendingAttempt, 'owner' | 'productId'>) => `${item.owner}\u0000${item.productId}`;
// Plans block their whole family (two Generation plans would double-bill); packs block only the same pack.
const conflicts = (item: PendingAttempt, owner: string, productId: string) => item.owner === owner
    && (item.productId === productId || (item.kind === 'plan' && entitlementKey(item.productId) !== null
        && entitlementKey(item.productId) === entitlementKey(productId)));

/** The unresolved attempt that blocks buying this product for this account, if any. Call after loadPendingAttempts. */
export function blockingAttempt(owner: string, productId: string): PendingAttempt | null {
    return attempts.find(item => conflicts(item, owner, productId)) ?? null;
}

export function hasPendingAttempts(owner: string): boolean {
    return attempts.some(item => item.owner === owner);
}

/** Recorded before the store sheet may open, so a relaunch mid-sheet still blocks a duplicate. */
export function recordPendingAttempt(owner: string, productId: string, kind: PendingAttempt['kind'], now = Date.now()) {
    const next = attempts.filter(item => keyOf(item) !== keyOf({ owner, productId }));
    persist([...next, { owner, productId, kind, startedAt: now }]);
}

/** The store reported a definitive cancel or failure, or this exact product was confirmed. */
export function clearPendingAttempt(owner: string, productId: string) {
    if (!attempts.some(item => keyOf(item) === keyOf({ owner, productId }))) return;
    persist(attempts.filter(item => keyOf(item) !== keyOf({ owner, productId })));
}

/** A definitive Restore for the owner's own bound account settles everything that account was waiting on. */
export function clearPendingForOwner(owner: string) {
    if (!hasPendingAttempts(owner)) return;
    persist(attempts.filter(item => item.owner !== owner));
}

interface ReconcileInfo {
    readonly entitlements?: { readonly active?: Readonly<Record<string, unknown>> } | null;
    readonly nonSubscriptionTransactions?: readonly { readonly productIdentifier?: unknown; readonly transactionIdentifier?: unknown; readonly purchaseDate?: unknown }[] | null;
}

/** Settles the owner's attempts that this bound account's own store record proves: an exact plan or a later pack transaction. */
export function reconcilePendingAttempts(owner: string, info: ReconcileInfo | null | undefined) {
    if (!info || !hasPendingAttempts(owner)) return;
    const transactions = Array.isArray(info.nonSubscriptionTransactions) ? info.nonSubscriptionTransactions : [];
    const settled = attempts.filter(item => item.owner === owner && (item.kind === 'plan'
        ? planEntitled(info as Parameters<typeof planEntitled>[0], item.productId)
        : transactions.some(tx => tx.productIdentifier === item.productId && typeof tx.transactionIdentifier === 'string'
            && tx.transactionIdentifier !== '' && typeof tx.purchaseDate === 'string' && Date.parse(tx.purchaseDate) >= item.startedAt - 60_000)));
    if (settled.length === 0) return;
    const gone = new Set(settled.map(keyOf));
    persist(attempts.filter(item => !gone.has(keyOf(item))));
}

/** For tests: a fresh ledger over the given storage. */
export function resetPendingAttemptsForTests(next: PendingStorage = { get: async () => null, set: async () => undefined }) {
    storage = next; attempts = []; loaded = null; writes = Promise.resolve();
}
export const pendingAttemptsSnapshot = (): readonly PendingAttempt[] => attempts;
