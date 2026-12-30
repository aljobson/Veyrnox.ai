import { Platform } from 'react-native';
import type { CustomerInfo } from 'react-native-purchases';
import { isLiveRecord } from './failedPackRelease';
import { blockingAttempt, familyEntitled, PENDING_ATTEMPT_TTL_MS, pendingNow, reconcilePendingAttempts } from './pendingAttempts';

// A plan purchase cut off while the App Store sheet was open has no early release. An Ask to Buy request can still be
// approved, yet neither the phone's App Store list nor the account's store record shows it, so "no payment listed" never
// proves that none is coming (ADR-0108 amendment 17). The plan waits out the request's own day, and the buyer is told
// when it ends. Android keeps its own wording and rules.

/** When a plan purchase held by an unresolved plan attempt can be tried again (iOS), or null when no time is known. */
export function planRetryAt(owner: string, productId: string): number | null {
    if (Platform.OS !== 'ios') return null;
    const blocking = blockingAttempt(owner, productId);
    return blocking && blocking !== 'unresolved' && blocking.kind === 'plan' ? blocking.startedAt + PENDING_ATTEMPT_TTL_MS : null;
}

export function planRetryDue(owner: string, productId: string): boolean {
    const at = planRetryAt(owner, productId);
    return at !== null && pendingNow() > at;
}

export interface PlanRecheck { readonly free: boolean; readonly info: CustomerInfo | null }
const LOCKED: PlanRecheck = { free: false, info: null };

/**
 * Past the retry time, reads the account's store record from the server and frees the plan only when that record is live
 * and shows no plan in its family. `info` is that record, for the caller to show a plan it found.
 */
export async function recheckPlan(owner: string, productId: string, freshRecord: () => Promise<CustomerInfo>, stillCurrent: () => boolean): Promise<PlanRecheck> {
    if (!planRetryDue(owner, productId)) return LOCKED;
    let info: CustomerInfo;
    try { info = await freshRecord(); } catch { return LOCKED; } // Unread is unknown: the attempt stays.
    if (!stillCurrent() || !isLiveRecord(info)) return LOCKED;
    const subscribed = familyEntitled(info, productId);
    await reconcilePendingAttempts(owner, info);
    return { free: !subscribed && blockingAttempt(owner, productId) === null, info };
}
