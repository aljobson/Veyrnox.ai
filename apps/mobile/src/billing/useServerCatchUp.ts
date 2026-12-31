import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { pollUntil } from '../lib/music/actionPoll';

// Our server hears about a store plan from RevenueCat, seconds after the phone does. Bounded: after this it is
// asked once each time the app comes back to the front.
const CATCH_UP_MS = 120_000;

/**
 * While the store says a plan is on and the server does not have it, asks the server again until it does.
 * `onCaughtUp` runs once, only when the server was behind.
 */
export function useServerCatchUp(storeActive: boolean, serverActive: boolean, refresh: () => Promise<boolean>, onCaughtUp?: () => void) {
    const behind = storeActive && !serverActive;
    const wasBehind = useRef(false);
    const caughtUp = useRef(onCaughtUp);
    useEffect(() => { caughtUp.current = onCaughtUp; });
    useEffect(() => {
        if (!behind) return;
        wasBehind.current = true;
        const poll = pollUntil({ read: () => refresh(), terminal: on => on, onChange: () => undefined, ceilingMs: CATCH_UP_MS });
        const front = AppState.addEventListener('change', state => { if (state === 'active') void poll.refresh(); });
        return () => { front.remove(); poll.dispose(); };
    }, [behind, refresh]);
    useEffect(() => {
        if (!serverActive || !wasBehind.current) return;
        wasBehind.current = false;
        caughtUp.current?.();
    }, [serverActive]);
}

/** Runs `run` each time a plan becomes confirmed by the server while the screen is open, not when it opens confirmed. */
export function useOnPlanConfirmed(confirmed: boolean, run: () => void) {
    const before = useRef(confirmed);
    const latest = useRef(run);
    useEffect(() => { latest.current = run; });
    useEffect(() => {
        const turnedOn = confirmed && !before.current;
        before.current = confirmed;
        if (turnedOn) latest.current();
    }, [confirmed]);
}
