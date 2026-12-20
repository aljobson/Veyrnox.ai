import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import {
    appRatingPromptEnabled,
    loadAppRated,
    onWinCompleted,
    shouldShowAppRatingPrompt,
} from '../lib/appRatingPrompt';

// Separate host for the post-Win App Store rating prompt. Never renders inside
// the win card, win copy, or celebration modal: waits until a `winsMilestone`
// celebration finishes, checks the runtime flag (OFF by default), iOS platform,
// route exclusions (onboarding/paywall), and local "rated" state, then opens
// the standalone `/rate` prompt.
export function AppRatingPromptHost() {
    const router = useRouter();
    const pathname = usePathname();
    const latest = useRef({ router, pathname });
    useEffect(() => { latest.current = { router, pathname }; }, [router, pathname]);

    useEffect(() => {
        let alive = true;
        return onWinCompleted(() => {
            if (!appRatingPromptEnabled()) return;
            void (async () => {
                const rated = await loadAppRated();
                if (!alive) return;
                const { router: currentRouter, pathname: currentPath } = latest.current;
                if (!shouldShowAppRatingPrompt({
                    enabled: appRatingPromptEnabled(),
                    platform: Platform.OS,
                    rated,
                    outcome: 'win',
                    pathname: currentPath,
                })) return;
                setTimeout(() => currentRouter.push('/rate'), 0);
            })();
        });
    }, []);

    return null;
}
