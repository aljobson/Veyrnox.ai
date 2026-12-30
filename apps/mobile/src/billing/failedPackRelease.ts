import type { CustomerInfo } from 'react-native-purchases';
import type { ListedPurchases } from './applePurchases';
import { clearPendingAttempt, failedPacks, hasNewApplePurchase, hasUnknownTransaction, loadPendingAttempts, pendingAttemptId, reconcilePendingAttempts, type FailedPack } from './pendingAttempts';

// The App Store reports a clear refusal and a payment it lost track of with the same "unknown" error, so the error alone
// never unlocks a pack. A failed pack unlocks only when its wait has passed and Apple then shows no payment for it that was
// not there before the sheet opened. The phone's own list decides: it keeps finished payments, including one RevenueCat
// finished without recording because its server refused it. The account's store record is a second look, for a payment made
// on another device. Anything that cannot be read, or was worked out offline, keeps the pack locked.
export const FAILED_PACK_WAIT_MS = 10 * 60_000;
// A pack that stays locked is asked about again after as long as it is already overdue, within these two limits.
export const FAILED_PACK_RETRY_MS = 60_000;
export const FAILED_PACK_RETRY_MAX_MS = 15 * 60_000;
const retryAfter = (overdueMs: number) => Math.min(Math.max(overdueMs, FAILED_PACK_RETRY_MS), FAILED_PACK_RETRY_MAX_MS);

export interface AppleRecord {
    purchases(productId: string): Promise<ListedPurchases>;
    /** The bound account's store record, read from the server and not from a cache. */
    freshRecord(): Promise<CustomerInfo>;
}
export interface FailedPackCheck { readonly released: number; readonly nextCheckMs: number | null }

const LIVE_RECORD = new Set<unknown>(['NOT_REQUESTED', 'VERIFIED']);
export const isLiveRecord = (info: CustomerInfo) => LIVE_RECORD.has(info?.entitlements?.verification) && Array.isArray(info.nonSubscriptionTransactions);

async function releaseDue(owner: string, due: readonly FailedPack[], apple: AppleRecord, stillCurrent: () => boolean): Promise<void> {
    const unpaid = async (pack: FailedPack) => !hasNewApplePurchase(owner, pack.attemptId, await apple.purchases(pack.productId));
    const open: FailedPack[] = [];
    for (const pack of due) if (await unpaid(pack)) open.push(pack);
    if (open.length === 0 || !stillCurrent()) return;
    const info = await apple.freshRecord();
    if (!stillCurrent() || !isLiveRecord(info)) return;
    await reconcilePendingAttempts(owner, info);
    for (const pack of open) {
        // The phone is read again last: a payment that arrived during the record read is on its list by now.
        if (hasUnknownTransaction(owner, pack.attemptId, info) || !(await unpaid(pack))) continue;
        if (!stillCurrent()) return;
        await clearPendingAttempt(owner, pack.attemptId);
    }
}

export async function releaseFailedPacks(owner: string, apple: AppleRecord, stillCurrent: () => boolean, now: () => number = Date.now): Promise<FailedPackCheck> {
    if (!(await loadPendingAttempts()) || !stillCurrent()) return { released: 0, nextCheckMs: null };
    const at = now();
    const before = failedPacks(owner);
    const waits = before.map(pack => ({ pack, left: pack.failedAt + FAILED_PACK_WAIT_MS - at }));
    const due = waits.filter(({ left }) => left <= 0).map(({ pack }) => pack);
    const later = waits.filter(({ left }) => left > 0).map(({ left }) => left);
    // Not readable now: what is still locked is asked about again.
    if (due.length > 0) await releaseDue(owner, due, apple, stillCurrent).catch(() => undefined);
    const locked = new Set(failedPacks(owner).map(pack => pack.attemptId));
    // A pack that turned out to be paid also leaves the failed list, but it is still pending: only one that is gone unlocked.
    const released = due.filter(pack => pendingAttemptId(owner, pack.productId) !== pack.attemptId).length;
    if (!stillCurrent()) return { released, nextCheckMs: null };
    const retries = waits.filter(({ pack, left }) => left <= 0 && locked.has(pack.attemptId)).map(({ left }) => retryAfter(-left));
    const next = [...later, ...retries];
    return { released, nextCheckMs: next.length > 0 ? Math.min(...next) : null };
}
