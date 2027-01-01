import { ApiError, type ApiClient, type Balance } from './api';
import { appCache, getCacheUser } from './appCache';
import { POLICIES } from './cache';
import { publishBalance } from './balanceEvents';
import { invalidateYourWins } from './yourWins';
import { isBalance, isCheckinStatus, isCheckinClaim } from './responseShapes';

export type CheckinStatus = {
    ok: true; claimed_today: boolean; streak: number; next_day: number;
    next_credits: number; rewards: number[];
};
export type CheckinClaim = {
    ok: true; already_claimed: boolean; streak: number; day: number; credits: number; balance_after: number;
};
// A person without a paid plan has no check-in: the same as the feature being off.
const isNotEligible = (value: unknown): boolean => typeof value === 'object' && value !== null && (value as { eligible?: unknown }).eligible === false;
/** A claim refused for the account itself (frozen, held, or no paid plan any more): the check-in goes away, with nothing to retry. */
export const isCheckinRefusal = (err: unknown): boolean =>
    err instanceof ApiError && err.status === 403 && (err.code === 'account_unavailable' || err.code === 'membership_required');
export async function getCheckinStatus(api: ApiClient): Promise<CheckinStatus | null> {
    try {
        const result = await api.request<unknown>('/api/v1/checkin');
        if (isNotEligible(result)) return null;
        if (!isCheckinStatus(result)) throw new ApiError(200, 'bad_response');
        return result;
    }
    catch (err) { if (err instanceof ApiError && err.status === 404) return null; throw err; }
}
export async function claimCheckin(api: ApiClient): Promise<CheckinClaim | null> {
    const owner = getCacheUser();
    let result: CheckinClaim;
    try { result = await api.request<CheckinClaim>('/api/v1/checkin', { method: 'POST' }); }
    catch (err) { if (err instanceof ApiError && err.status === 404) return null; throw err; }
    if (!isCheckinClaim(result)) throw new ApiError(200, 'bad_response');
    // The Explore wins card's streak comes from the server, not from this response: drop the 5-minute copy.
    if (owner && owner === getCacheUser()) invalidateYourWins(owner);
    if (owner && owner === getCacheUser()) {
        // Refresh the spendable projection: ledger balance_after can include
        // expired Free/Subscription credits that the balance endpoint excludes.
        const value = await api.getBalance().catch(() => null);
        const fresh = isBalance(value) ? value : null;
        const previous = fresh ? null : await appCache.read<Balance>(POLICIES.balance, owner);
        const projection = fresh ?? (isBalance(previous?.value) ? { ...previous.value, balance: result.balance_after } : null);
        if (owner === getCacheUser()) {
            publishBalance(owner, projection?.balance ?? result.balance_after);
            if (projection) await appCache.write(POLICIES.balance, projection, owner);
        }
    }
    return result;
}
export const checkinErrorKey = (err: unknown): string =>
    err instanceof ApiError && err.code === 'checkin_busy' ? 'checkin.busy' : 'checkin.error';
