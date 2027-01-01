import { flushInstallResetIssue } from '../lib/installReset';
import { holdLaunchSplash, useReleaseLaunchSplash } from '../lib/launchSplash';
import { isPublicRoute } from '../lib/publicRoute';
import { isListenRoute } from '../lib/secretRoutes';
import { revokeDiscardedSession } from '../lib/auth/discardedSession';
export { RootErrorBoundary as ErrorBoundary } from '../components/ErrorFallback';
import { AnalyticsHost } from '../components/AnalyticsHost';
import { FontStatus } from '../components/ui/FontStatus';
import { typefaceFonts } from '../components/ui/FontCatalog';
import { useFonts } from 'expo-font';
import { Slot, usePathname, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef } from 'react';
import { AuthProvider, useAuth } from '../auth/AuthProvider';
import { BillingProvider } from '../billing/BillingProvider';
import { PushProvider } from '../push/PushProvider';
import { captureIssue, initCrashReporting, withCrashReporting } from '../lib/crash';
import { LanguageGate } from '../components/LanguageGate';
import { LaunchOfflineGate } from '../components/LaunchOfflineGate';
import { setIssueReporter } from '../lib/requestGuard';
import { getAppearance, takeThemeReturnPath } from '../theme';
import { useAppearance } from '../components/ui/AppearanceContext';
import { ReducedMotionWatch } from '../components/ui/useReducedMotion';
import { restoreReturnRoute } from '../lib/restoreReturnRoute';
import { rememberAppRoute } from '../lib/lastAppRoute';

holdLaunchSplash();

if (initCrashReporting()) flushInstallResetIssue(captureIssue);
setIssueReporter(captureIssue);

function RootLayout() {
    useEffect(() => { void revokeDiscardedSession(); }, []);
    // The headings use Archivo; a failed load (error) falls back to the system font rather than blocking the app.
    const [loaded, error] = useFonts(typefaceFonts[getAppearance().typeface]);
    const loadedFonts = useMemo(() => new Set(loaded ? Object.keys(typefaceFonts[getAppearance().typeface]) : []), [loaded]);
    const dark = useAppearance().scheme === 'dark';
    // Font failure or a slow load never blocks startup. Text checks the loaded-font context before using a face.
    void loaded;
    void error;
    return (
        <FontStatus.Provider value={loadedFonts}>
            <ReducedMotionWatch />
            <AuthProvider>
                <BillingProvider>
                    <PushProvider>
                        <ThemeRouteRestorer />
                        <StatusBar style={dark ? 'light' : 'dark'} />
                        <LanguageGate><PublicLaunchSplash /><AnalyticsHost /><LaunchOfflineGate><Slot /></LaunchOfflineGate></LanguageGate>
                    </PushProvider>
                </BillingProvider>
            </AuthProvider>
        </FontStatus.Provider>
    );
}

function PublicLaunchSplash() {
    const { status, launchBlocked } = useAuth();
    const publicContent = isPublicRoute(useSegments(), usePathname());
    useReleaseLaunchSplash((status !== 'loading' || launchBlocked) && publicContent);
    return null;
}

function ThemeRouteRestorer() {
    const router = useRouter();
    const pathname = usePathname();
    useEffect(() => { rememberAppRoute(pathname); }, [pathname]);
    const pending = useRef<string | null>(null);
    const taking = useRef<Promise<void> | null>(null);
    useEffect(() => {
        if (isListenRoute(pathname)) return;
        let live = true;
        function restore() {
            if (!live || !pending.current) return;
            const next = pending.current;
            pending.current = null;
            if (next !== pathname) restoreReturnRoute(router, next);
        }
        if (pending.current) restore();
        else {
            // Keep a taken path in memory if navigation changes while storage resolves.
            taking.current ??= takeThemeReturnPath().then(next => { pending.current = next; })
                .finally(() => { taking.current = null; });
            void taking.current.then(restore).catch(() => captureIssue('theme_return_failed', {}));
        }
        return () => { live = false; };
    }, [pathname, router]);
    return null;
}

export default withCrashReporting(RootLayout);
