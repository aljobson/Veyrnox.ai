import { TrialPreviewBody } from '../billing/TrialPreview';
import { useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LegalSheetContent } from './legal/LegalSheet';
import { t } from '../lib/i18n';
import { rememberPendingLink } from '../lib/pendingLink';
import { GoalPreviewStage } from './GoalPreviewStage';
import { OfferButton } from './paywall/OfferButton';
import { offerColors } from './paywall/offerPalette';
import { Text, themedStyles, useThemedStyles } from './ui';

const SIDE_MARGIN = 20;

// Before authentication we can explain the plan, but only the signed-in
// store screen can quote a product, restore a purchase or take payment.
export function OnboardingOffer({ close, signIn, error }: { error?: string; close(): void; signIn(): void }) {
    const safe = useSafeAreaInsets(), styles = useThemedStyles(sheets);
    const [shown, setShown] = useState(false);
    const [doc, setDoc] = useState<'terms' | 'privacy' | null>(null);
    function review() {
        rememberPendingLink('/credits');
        signIn();
    }
    const back = doc ? () => setDoc(null) : close;
    return <Modal visible onRequestClose={back} onShow={() => setShown(true)}>
        {doc ? <LegalSheetContent doc={doc} onClose={back} /> : null}
        <View testID="onboarding-offer" accessibilityElementsHidden={!!doc} importantForAccessibility={doc ? 'no-hide-descendants' : 'auto'}
            style={[styles.screen, { display: doc ? 'none' : 'flex', paddingTop: safe.top + 8, paddingLeft: safe.left + SIDE_MARGIN, paddingRight: safe.right + SIDE_MARGIN }]}
            accessibilityViewIsModal={!doc} onAccessibilityEscape={close}>
            {error ? <Text accessibilityRole="alert" style={styles.fg}>{error}</Text> : null}
            <OfferButton variant="link" label={t('credits.paywall.later')} onPress={close} />
            <ScrollView contentContainerStyle={{ gap: 16, paddingBottom: safe.bottom + 20 }}>
                <Text accessibilityRole="header" variant="title1" style={styles.fg}>{t('paywallOffer.title')}</Text>
                <Text style={styles.fg}>{t('paywallOffer.body')}</Text>
                <GoalPreviewStage firstRun presented={shown && !doc} />
                <Text style={styles.fg}><TrialPreviewBody
                    trial={[t('credits.trial.line'), t('credits.trial.grant')].join('. ')}
                    fallback={t('credits.hardPaywall.paidBody')} /></Text>
                <OfferButton variant="primary" label={t('oauth.signIn')} onPress={review} />
                <OfferButton variant="link" label={t('credits.restore')} onPress={review} />
                <OfferButton variant="link" accessibilityRole="link" label={t('paywallOffer.terms')} onPress={() => setDoc('terms')} />
                <OfferButton variant="link" accessibilityRole="link" label={t('chrome.privacyPolicy')} onPress={() => setDoc('privacy')} />
            </ScrollView>
        </View>
    </Modal>;
}

const sheets = themedStyles(p => {
    const c = offerColors(p);
    return { screen: { flex: 1, backgroundColor: c.canvas }, fg: { color: c.fg } };
});
