import { usePathname, useSegments } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { confirmSignOut } from '../lib/confirmSignOut';
import { t } from '../lib/i18n';
import { useReleaseLaunchSplash } from '../lib/launchSplash';
import { isPublicRoute } from '../lib/publicRoute';
import { useAnnouncement } from '../lib/useAnnouncement';
import { ds } from '../theme';
import { Button, Text, themedStyles, useThemedStyles } from './ui';

export const LAUNCH_RETRY_MS = 15_000;
// With no signal a retry fails at once. The button stays busy this long, so a press is seen to have done something.
export const RETRY_FEEDBACK_MS = 600;

/**
 * Covers the app while a saved sign-in waits for a connection, so an offline launch is never the sign-in page. The route
 * underneath stays mounted: a link that opened the app still leads to its screen once the session is back.
 */
export function LaunchOfflineGate({ children }: { children: ReactNode }) {
    const { launchBlocked } = useAuth();
    const isPublic = isPublicRoute(useSegments(), usePathname());
    const covered = launchBlocked && !isPublic;
    return (
        <View style={styles.fill}>
            <View style={styles.fill} accessibilityElementsHidden={covered} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>{children}</View>
            {covered ? <LaunchOffline /> : null}
        </View>
    );
}

function LaunchOffline() {
    const themed = useThemedStyles(sheets);
    const { resumeSession, signOut } = useAuth();
    const [busy, setBusy] = useState(false);
    const [failedTries, setFailedTries] = useState(0);
    useAnnouncement(failedTries ? t('net.launchTitle') : null, { everywhere: true, eventKey: failedTries });
    useReleaseLaunchSplash(true);
    useEffect(() => {
        const timer = setInterval(() => void resumeSession(), LAUNCH_RETRY_MS);
        const subscription = AppState.addEventListener('change', state => { if (state === 'active') void resumeSession(); });
        return () => { clearInterval(timer); subscription.remove(); };
    }, [resumeSession]);

    async function retry() {
        setBusy(true);
        // When it works this screen is already gone, and the two updates below do nothing.
        await Promise.all([resumeSession(), new Promise(resolve => setTimeout(resolve, RETRY_FEEDBACK_MS))]).catch(() => undefined);
        setBusy(false);
        setFailedTries(count => count + 1);
    }

    return (
        <View style={[StyleSheet.absoluteFill, themed.screen]} accessibilityViewIsModal>
            <Text variant="title2" accessibilityRole="header">{t('net.launchTitle')}</Text>
            <Text variant="body" tone="secondary">{t('net.launchBody')}</Text>
            <Button variant="primary" label={t(busy ? 'common.loading' : 'acct.mfa.retry')} disabled={busy} accessibilityState={{ busy, disabled: busy }} onPress={() => void retry()} />
            <Button variant="tertiary" tone="secondary" accessibilityRole="button" label={t('public.account.signOut')} onPress={() => void confirmSignOut(signOut)} />
        </View>
    );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
const sheets = themedStyles((p) => ({
    screen: { backgroundColor: p.bg, padding: ds.space.gutter, gap: ds.space.lg, justifyContent: 'center' },
}));
