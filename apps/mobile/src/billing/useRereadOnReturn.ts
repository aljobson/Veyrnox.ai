import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { pollUntil } from '../lib/music/actionPoll';

// Our server hears of a change made on the store's own page from RevenueCat: about 15 seconds later when measured.
const RETURN_CHECK_MS = 45_000;
type PlanRead = Readonly<{ shown: string; fromStore: boolean }>;

/**
 * Reads the plan again when the app comes back to the front while the screen is in view. A store plan can have been
 * changed on the store's own page, so it is read until the time is up; any other plan once. `onChanged` runs each time
 * what was read differs (a store change can reach the server in two steps), and again after a later read until it
 * answers true. Returns a function that asks for `onChanged` on the next return even if the plan is the same then.
 */
export function useRereadOnReturn({ shown, reread, onChanged }: {
    shown: string; reread: () => Promise<PlanRead>; onChanged: () => Promise<boolean>;
}) {
    const latest = useRef({ shown, reread, onChanged });
    useEffect(() => { latest.current = { shown, reread, onChanged }; });
    const behind = useRef(false), catchingUp = useRef(false);
    useFocusEffect(useCallback(() => {
        let poll: ReturnType<typeof pollUntil<PlanRead>> | undefined;
        const catchUp = async () => {
            if (!behind.current || catchingUp.current) return;
            catchingUp.current = true; behind.current = false;
            const done = await latest.current.onChanged().catch(() => false);
            catchingUp.current = false;
            if (!done) behind.current = true;
        };
        const front = AppState.addEventListener('change', state => {
            if (state !== 'active') return;
            poll?.dispose();
            let known = latest.current.shown;
            poll = pollUntil<PlanRead>({
                read: () => latest.current.reread(), terminal: plan => !plan.fromStore,
                onChange: ({ value }) => {
                    if (value === null) return;
                    if (value.shown !== known) { known = value.shown; behind.current = true; }
                    void catchUp();
                },
                ceilingMs: RETURN_CHECK_MS, initialAppState: 'active',
            });
            void poll.refresh();
        });
        return () => { front.remove(); poll?.dispose(); };
    }, []));
    return useCallback(() => { behind.current = true; }, []);
}
