import { needsOneQuestion } from '../lib/firstProfile';
import { usePathname, useRootNavigationState, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { takeIntroRoute, firstRunDestination, isFirstRunPending, useFirstRunUser, useFirstRunPending, takeFirstRunMusic, discardFirstRunMusic } from '../lib/firstRunPending';
import { loadFirstOnboarding } from '../lib/firstProfileStore';
import { markWelcomeSeen, persistWelcomeSeen } from '../lib/markWelcomeSeen';
import { applyPendingPreAuthOnboarding } from '../lib/preAuthOnboarding';
import { decideSignupDraft } from '../lib/signupDraftDecision';
import { claimSignupDraft } from '../lib/signupClaim';
import { firstRunEnabled, signupArrival, signupArrived } from '../lib/signupDraft';

const OWNED_FIRST_RUN_ROUTES = new Set(['/analytics-consent', '/welcome', '/first-run']);

// Inside the two-factor gate. firstRunDestination owns the launch-wide claim,
// consent-before-welcome order and SecureStore/appStorage fallback.
export function FirstRunGate() {
    const router = useRouter();
    const pathname = usePathname();
    const ready = !!useRootNavigationState()?.key;
    const user = useFirstRunUser();
    const pending = useFirstRunPending();
    const pendingPhase = firstRunEnabled() ? pending : null;
    const { api, beginSessionTask } = useAuth();
    const [retry, setRetry] = useState(0);
    useEffect(() => {
        // These screens own their own transition. A foreground event must not let the background account gate replace
        // consent, welcome, or the active first-run journey.
        if (!ready || user === null || OWNED_FIRST_RUN_ROUTES.has(pathname)) return;
        let alive = true;
        let retryTimer: ReturnType<typeof setTimeout> | undefined;
        const task = beginSessionTask();
        void (async () => {
            // ADR-0380: words kept before sign-up go to this account. It skips the welcome, never consent.
            await claimSignupDraft(user, task.current);
            if (signupArrival(user) && task.current()) await persistWelcomeSeen();
            if (!alive || !task.current()) return;
            if (await applyPendingPreAuthOnboarding(api, task)) {
                if (!alive || !task.current()) return;
                if (firstRunEnabled() || signupArrival(user)) await persistWelcomeSeen();
                else await markWelcomeSeen();
                const consentDestination = await firstRunDestination();
                if (!alive || !task.current()) return;
                if (consentDestination) { router.replace(consentDestination); return; }
                if (!firstRunEnabled() && !signupArrival(user)) {
                    const route = takeIntroRoute(user);
                    if (route) { router.replace(route); return; }
                    if (takeFirstRunMusic(user)) router.replace('/music/create');
                    else router.replace('/');
                    return;
                }
            }
            const destination = await firstRunDestination();
            if (!alive || !task.current()) return;
            if (destination) { router.replace(destination); return; }
            // A checked consent/welcome phase returns null on later foreground passes but remains pending until its
            // owning screen finishes. Do not let account onboarding replace that screen or one of its legal routes.
            if (isFirstRunPending()) return;
            const route = takeIntroRoute(user);
            if (route) { router.replace(route); return; }
            const kept = signupArrival(user);
            if (kept) {
                discardFirstRunMusic();
                await decideSignupDraft(user, api, task.current, modelId => modelId === 'ace-step-1.5' ? router.push('/music/create') : router.push({ pathname: '/create/[modelId]', params: { modelId } }));
                return;
            }
            // They came to make this one thing: the account questions wait until a later launch.
            if (signupArrived(user)) { discardFirstRunMusic(); return; }
            if (takeFirstRunMusic(user)) { router.replace('/music/create'); return; }
            const onboarding = await loadFirstOnboarding(api, task);
            if (!alive || !task.current()) return;
            if (onboarding && (firstRunEnabled() ? needsOneQuestion(onboarding) : !onboarding.completed) && !onboarding.completeRequested) router.replace('/first-run');
            // A broken/offline account read must not leave launch in a permanent retry loop. Three bounded
            // attempts are enough for the ordinary token-refresh window; the next foreground event tries again.
            else if (!onboarding && retry < 3) retryTimer = setTimeout(() => setRetry(value => value + 1), Math.min(15000, 2000 * (retry + 1)));
        })();
        return () => { alive = false; clearTimeout(retryTimer); };
    }, [api, beginSessionTask, pathname, pendingPhase, ready, retry, router, user]);
    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'active') setRetry(value => value + 1);
        });
        return () => subscription.remove();
    }, []);
    return null;
}
