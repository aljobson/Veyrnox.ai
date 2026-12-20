import { TrialPreviewBody } from '../billing/TrialPreview';
import { useState } from 'react';
import { Modal, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LegalSheetContent } from './legal/LegalSheet';
import { t } from '../lib/i18n';
import { rememberPendingLink } from '../lib/pendingLink';
import { GoalPreviewStage } from './GoalPreviewStage';
import { OfferButton } from './paywall/OfferButton';
import { OFFER } from './paywall/offerPalette';
import { Text } from './ui';

// Before authentication we can explain the plan, but only the signed-in
// store screen can quote a product, restore a purchase or take payment.
export function OnboardingOffer({ close, signIn, error }: { error?: string; close(): void; signIn(): void }) {
    const safe = useSafeAreaInsets();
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
            style={{ display: doc ? 'none' : 'flex', flex: 1, backgroundColor: OFFER.canvas, paddingTop: safe.top + 8, paddingHorizontal: 20 }}
            accessibilityViewIsModal={!doc} onAccessibilityEscape={close}>
            {error ? <Text accessibilityRole="alert" style={{ color: OFFER.fg }}>{error}</Text> : null}
            <OfferButton variant="link" label={t('credits.paywall.later')} onPress={close} />
            <ScrollView contentContainerStyle={{ gap: 16, paddingBottom: safe.bottom + 20 }}>
                <Text accessibilityRole="header" variant="title1" style={{ color: OFFER.fg }}>{t('paywallOffer.title')}</Text>
                <Text style={{ color: OFFER.fg }}>{t('paywallOffer.body')}</Text>
                <GoalPreviewStage firstRun presented={shown && !doc} />
                <Text style={{ color: OFFER.fg }}><TrialPreviewBody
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
