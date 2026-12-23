import { useEffect } from 'react';
import { AppState } from 'react-native';
import { getPurchaseSnapshot, subscribePurchase } from '../billing/storePurchaseStore';
import { PURCHASED_HOLD_MS } from '../billing/paywallVey';
import type { ApiClient } from '../lib/api';
import { getCacheUser } from '../lib/appCache';
import { createCompletionWatch, WATCH_TICK_MS } from '../lib/completionWatch';
import { celebrateMoment } from '../lib/veyMotion';
import { purchaseOutcomeText } from './credits/PurchaseOutcomeState';

// The paywall holds its own thank-you first and then closes. The card shows once that is out of the way.
export const PURCHASE_WIN_DELAY_MS = PURCHASED_HOLD_MS + 500;

/** Watches for wins from any screen: results that finish, and purchases that go through. Draws nothing itself. */
export function WinWatcher({ api }: { api: ApiClient }) {
    useEffect(() => {
        const watch = createCompletionWatch(api);
        const tick = () => { if (AppState.currentState === 'active') void watch.tick(); };
        const timer = setInterval(tick, WATCH_TICK_MS);
        const sub = AppState.addEventListener('change', state => { if (state === 'active') { watch.wake(); void watch.tick(); } });
        tick();
        return () => { watch.stop(); clearInterval(timer); sub.remove(); };
    }, [api]);
    useEffect(() => {
        let told = getPurchaseSnapshot().opId;
        if (getPurchaseSnapshot().phase !== 'done') told = -1;
        const timers = new Set<ReturnType<typeof setTimeout>>();
        const off = subscribePurchase(() => {
            const { opId, phase, outcome } = getPurchaseSnapshot();
            if (phase !== 'done' || opId === told) return;
            told = opId;
            if (outcome?.kind !== 'credited' && outcome?.kind !== 'subscribed') return;
            const owner = getCacheUser(), title = purchaseOutcomeText(outcome);
            const timer = setTimeout(() => { timers.delete(timer); if (title && owner === getCacheUser()) celebrateMoment(title); }, PURCHASE_WIN_DELAY_MS);
            timers.add(timer);
        });
        return () => { off(); timers.forEach(clearTimeout); };
    }, []);
    return null;
}
