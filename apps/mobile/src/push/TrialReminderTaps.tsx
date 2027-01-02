import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { PUSH_ENABLED, trialReminderRouteFromPush } from '../lib/push';

// The phone can report one tap twice at launch: as the last response and to the listener.
let followed: string | null = null;

/**
 * Opens Credits when the trial reminder is tapped. Rendered inside the signed-in layout: at launch the index screen still
 * replaces anything opened before it with Home. The phone sets this reminder itself, so it also has to show while the app
 * is open in a build with push switched off; other notifications stay hidden there, and a push build shows them all.
 */
export function TrialReminderTaps() {
    const router = useRouter();
    useEffect(() => {
        let live = true;
        let sub: { remove(): void } | null = null;
        try {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const port = require('expo-notifications') as typeof import('expo-notifications');
            if (!PUSH_ENABLED) port.setNotificationHandler({
                handleNotification: async ({ request }) => {
                    const show = trialReminderRouteFromPush(request.content.data) !== null;
                    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: show, shouldSetBadge: false };
                },
            });
            const open = (response: import('expo-notifications').NotificationResponse | null) => {
                if (!live || !response) return;
                const { date, request } = response.notification;
                const route = trialReminderRouteFromPush(request.content.data), tap = `${request.identifier}:${date}`;
                if (!route || followed === tap) return;
                followed = tap;
                // Otherwise the phone hands the same tap over again after the app reloads itself.
                try { port.clearLastNotificationResponse(); } catch { /* An older client keeps it until the next tap. */ }
                router.push(route as never);
            };
            void port.getLastNotificationResponseAsync().then(open, () => undefined);
            sub = port.addNotificationResponseReceivedListener(open);
        } catch { /* A client without the native module has no reminder to open. */ }
        return () => { live = false; sub?.remove(); };
    }, [router]);
    return null;
}
