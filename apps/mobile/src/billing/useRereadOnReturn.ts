import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { pollUntil } from '../lib/music/actionPoll';

// Our server hears of a change made on the store's own page from RevenueCat: about 15 seconds later when measured.
const RETURN_CHECK_MS = 45_000;

/**
 * Reads the plan again when the app comes back to the front while the screen is in view. A store plan can have been
 * changed on the store's own page, so it is read until the time is up; any other plan once. `onChanged` runs each time
 * what was read differs: a store change can reach the server in two steps.
 */
export function useRereadOnReturn({ shown, fromStore, reread, onChanged }: {
    shown: string; fromStore: boolean; reread: () => Promise<string>; onChanged: () => void;
}) {
    const latest = useRef({ shown, fromStore, reread, onChanged });
    useEffect(() => { latest.current = { shown, fromStore, reread, onChanged }; });
    useFocusEffect(useCallback(() => {
        let poll: ReturnType<typeof pollUntil<string>> | undefined;
        const front = AppState.addEventListener('change', state => {
            if (state !== 'active') return;
            poll?.dispose();
            const { fromStore } = latest.current;
            let known = latest.current.shown;
            poll = pollUntil<string>({
                read: () => latest.current.reread(), terminal: () => !fromStore,
                onChange: ({ value }) => {
                    if (value === null || value === known) return;
                    known = value; latest.current.onChanged();
                },
                ceilingMs: RETURN_CHECK_MS, initialAppState: 'active',
            });
            void poll.refresh();
        });
        return () => { front.remove(); poll?.dispose(); };
    }, []));
}
