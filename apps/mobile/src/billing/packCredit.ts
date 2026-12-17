import type { CallOptions } from '../lib/api';
import { publishBalance } from '../lib/balanceEvents';
import { chargedPacks, loadPendingAttempts, settleCreditedPackDurably, type IdKind } from './pendingAttempts';

// A charged credit pack is released only when the server says its credits are granted (`credited`). Every other answer
// (pending, unknown, a missing or malformed status, 400/401/404/429/503, a timeout, offline) leaves the entry in place:
// the pack keeps blocking a repeat purchase and the next check asks again. Nothing here guesses from a balance.
// The status route takes only a store transaction id. A RevenueCat id (kind 'rc') is never sent: that charge stays
// pending and blocking, with no request, because no client-side route can end it safely (see the F1 repair report).

// The server's rule for a store transaction id (status endpoint contract, PR #3284).
const TRANSACTION_ID = /^[A-Za-z0-9._-]{1,200}$/;
export const PACK_STATUS_TIMEOUT_MS = 8_000;
// Checks after a purchase: at once, then 5 s, 15 s and 45 s later. Bounded; app start and foreground checks continue later.
export const PACK_CREDIT_POLL_DELAYS_MS: readonly number[] = [0, 5_000, 15_000, 45_000];

export interface PackStatusClient {
    request<T>(path: string, init?: RequestInit, options?: CallOptions): Promise<T>;
}

export type PackStatus = 'credited' | 'unresolved';

const defaultSleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
// One check per account at a time: a foreground check and a poll never race for the same entries.
const inFlight = new Set<string>();

/** Asks the server about one store charge. Only an explicit `credited` answer is 'credited'; everything else is 'unresolved'. */
export async function readPackStatus(api: PackStatusClient, owner: string, transactionId: string, kind: IdKind): Promise<PackStatus> {
    if (kind !== 'store' || !TRANSACTION_ID.test(transactionId)) return 'unresolved'; // Never sent: not a store id, or refused anyway.
    try {
        const answer = await api.request<{ status?: unknown } | null>(
            `/api/v1/store-purchases/status?transactionId=${encodeURIComponent(transactionId)}`,
            { cache: 'no-store' },
            { owner, timeoutMs: PACK_STATUS_TIMEOUT_MS },
        );
        return answer?.status === 'credited' ? 'credited' : 'unresolved';
    } catch {
        // The failure is a state to retry, not a reason to release the pack or to show a different error.
        return 'unresolved';
    }
}

/** Releases this account's charged pack only when the server confirms it is credited. True only once storage has it. */
export async function settleCreditedPack(api: PackStatusClient, owner: string, transactionId: string, kind: IdKind): Promise<boolean> {
    if (await readPackStatus(api, owner, transactionId, kind) !== 'credited') return false;
    return settleCreditedPackDurably(owner, transactionId, kind);
}

/**
 * Polls one charged store transaction on the bounded schedule. Stops at the first credited answer, or at once when the
 * account has changed (no request is made for an account that is no longer signed in). False means the pack is still
 * pending. A non-store id is never polled: it returns false at once, with no request and no wait.
 */
export async function awaitPackCredit(api: PackStatusClient, owner: string, transactionId: string, kind: IdKind,
    options: { sleep?: (ms: number) => Promise<void>; stillOwner?: () => boolean } = {}): Promise<boolean> {
    if (kind !== 'store') return false;
    const sleep = options.sleep ?? defaultSleep;
    const stillOwner = options.stillOwner ?? (() => true);
    for (const delay of PACK_CREDIT_POLL_DELAYS_MS) {
        if (!stillOwner()) return false;
        await sleep(delay);
        if (!stillOwner()) return false;
        if (await settleCreditedPack(api, owner, transactionId, kind)) return true;
    }
    return false;
}

/**
 * Checks every charged store-kind pack of this account once (app start, foreground, or the Check again control).
 * RevenueCat-kind charges are skipped: they stay pending and blocking, with no request. Returns how many packs this
 * check released, so the caller can refresh the balance when credits arrived.
 */
export async function checkChargedPacks(api: PackStatusClient, owner: string): Promise<number> {
    if (inFlight.has(owner)) return 0;
    inFlight.add(owner);
    let released = 0;
    try {
        if (!(await loadPendingAttempts())) return 0; // An unreadable ledger is checked again later, never guessed at.
        for (const pack of chargedPacks(owner)) {
            if (pack.transactionKind === 'store' && await settleCreditedPack(api, owner, pack.transactionId, 'store')) released += 1;
        }
        return released;
    } finally {
        inFlight.delete(owner);
    }
}

export interface BalanceClient {
    getBalance(): Promise<{ balance: number }>;
}

/**
 * Re-reads the server balance after a pack was released, so mounted balance views (the Credits screen included) show the
 * new credits at once, without a visit elsewhere. Nothing is read when nothing was released. A failed read is not an
 * error: the next balance read corrects the figure.
 */
export async function publishBalanceAfterCredit(api: BalanceClient, owner: string, released: number): Promise<void> {
    if (released <= 0) return;
    try {
        publishBalance(owner, (await api.getBalance()).balance);
    } catch {
        // Offline or refused: the balance views keep their last figure until the next read.
    }
}
