import { useEffect, type RefObject } from 'react';
import { AppState, Platform } from 'react-native';
import Purchases from 'react-native-purchases';
import type { SessionTask } from '../auth/sessionTask';
import { getCacheUser } from '../lib/appCache';
import { applePurchases } from './applePurchases';
import { FAILED_PACK_RETRY_MAX_MS, releaseFailedPacks, type AppleRecord } from './failedPackRelease';
import { clearSettledPending, getPurchaseSnapshot, subscribePurchase } from './storePurchaseStore';

/** The bound account's store record, read from the server and not from a cache. */
export const freshRecord = async () => { await Purchases.invalidateCustomerInfoCache(); return Purchases.getCustomerInfo(); };
const apple: AppleRecord = { purchases: applePurchases, freshRecord };

/** Checks the account's failed packs when the store is ready, a pack purchase ends, the app returns, and each wait is over. */
export function useFailedPackRelease(ready: boolean, bound: RefObject<{ gen: number } | null>, beginSessionTask: () => SessionTask) {
    useEffect(() => {
        if (!ready || Platform.OS !== 'ios') return;
        let live = true;
        let latest = 0; // Checks can overlap; only the newest one sets the next wait.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const check = async () => {
            const task = beginSessionTask();
            const owner = getCacheUser();
            // The store must be signed in as this same account, or its record would be somebody else's.
            const current = () => live && task.current() && bound.current?.gen === task.gen && owner === getCacheUser();
            if (!owner || !current()) return;
            const run = ++latest;
            const { released, nextCheckMs } = await releaseFailedPacks(owner, apple, current)
                .catch(() => ({ released: 0, nextCheckMs: FAILED_PACK_RETRY_MAX_MS })); // Nothing was unlocked: ask again later.
            if (released > 0) clearSettledPending();
            if (!live || run !== latest) return;
            clearTimeout(timer);
            if (nextCheckMs !== null) timer = setTimeout(() => void check(), nextCheckMs);
        };
        void check();
        const app = AppState.addEventListener('change', state => { if (state === 'active') void check(); });
        const unsubscribe = subscribePurchase(() => {
            const { phase, kind } = getPurchaseSnapshot();
            if (phase === 'done' && kind === 'pack') void check();
        });
        return () => { live = false; clearTimeout(timer); app.remove(); unsubscribe(); };
    }, [ready, bound, beginSessionTask]);
}
