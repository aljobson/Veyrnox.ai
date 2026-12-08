import { useReleaseLaunchSplash } from '../lib/launchSplash';
import { isListenRoute } from '../lib/secretRoutes';
import { useGlobalSearchParams, usePathname, useRouter, useSegments } from 'expo-router';
import { directionReconciler, languageReturnPath, reconcileLanguageDirection } from '../lib/languageDirection';
import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { ACTIVE_LOCALES, type LocaleCode } from '../lib/i18n';
import { useAuth } from '../auth/AuthProvider';
import { needsLanguageChoice } from '../lib/languageTransition';
import { readLanguage, syncPendingAccountLanguage } from '../lib/languageStore';
import { captureIssue } from '../lib/crash';
import { restoreReturnRoute } from '../lib/restoreReturnRoute';
import { LanguageChoice } from './LanguageChoice';
import { BrandSplash } from './BrandSplash';

export function LanguageGate({ children, active = ACTIVE_LOCALES }: { children: ReactNode; active?: readonly LocaleCode[] }) {
    const { status, api, canReloadSession, generation, beginSessionTask } = useAuth();
    const pathname = usePathname();
    const listening = isListenRoute(pathname);
    const router = useRouter();
    const returnPath = languageReturnPath(pathname, useGlobalSearchParams(), useSegments());
    const [, refreshChoice] = useState(0);
    const [splash, setSplash] = useState(true);
    const [fading, setFading] = useState(false);
    const stored = readLanguage();
    const choosingLanguage = !listening && status === 'signedOut' && needsLanguageChoice(stored, active);
    useReleaseLaunchSplash(choosingLanguage);
    useEffect(() => {
        // Defer first-launch choice and direction reload until the secret link is left.
        if (listening) return;
        const task = beginSessionTask();
        if (task.gen !== generation || !task.current() || status === 'loading') return;
        let live = true;
        void reconcileLanguageDirection(returnPath, { signedIn: status === 'signedIn', canReloadSession }).then(ok => {
            if (!live || !task.current()) return;
            const next = directionReconciler.takeReturnPath();
            if (next && next !== returnPath) restoreReturnRoute(router, next);
            if (ok && !directionReconciler.handledRepair() && status === 'signedIn') {
                void syncPendingAccountLanguage({ request: (path, init) => api.request(path, init, { task }) }, active)
                    .catch(() => { if (task.current()) captureIssue('language_sync_failed', {}); });
            }
        }).catch(() => { if (task.current()) captureIssue('language_direction_failed', {}); });
        return () => { live = false; };
    }, [listening, status, api, generation, beginSessionTask, stored, active, canReloadSession, returnPath, router]);
    // The brand page sits over the language choice and fades away to reveal it, so the choice is mounted from the start and
    // hidden from screen readers until the page has gone.
    if (choosingLanguage) {
        return (
            <View style={{ flex: 1 }}>
                <View style={{ flex: 1 }} accessibilityElementsHidden={splash} importantForAccessibility={splash ? 'no-hide-descendants' : 'auto'}>
                    <LanguageChoice active={active} returnPath="/" brand reveal={fading || !splash} onComplete={() => refreshChoice(value => value + 1)} />
                </View>
                {splash ? <BrandSplash onFadeStart={() => setFading(true)} onFinish={() => setSplash(false)} /> : null}
            </View>
        );
    }
    return children;
}
