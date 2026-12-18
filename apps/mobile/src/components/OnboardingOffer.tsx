import { useState } from 'react';
import { Linking, Modal, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WEB_ORIGIN } from '../lib/cinemaBrowse';
import { t } from '../lib/i18n';
import { rememberPendingLink } from '../lib/pendingLink';
import { GoalPreviewStage } from './GoalPreviewStage';
import { OfferButton } from './paywall/OfferButton';
import { OFFER } from './paywall/offerPalette';
import { Text } from './ui';

// Before authentication we can explain the plan, but only the signed-in
// store screen can quote a product, restore a purchase or take payment.
export function OnboardingOffer({ close, signIn }: { close(): void; signIn(): void }) {
    const safe = useSafeAreaInsets();
    const [shown, setShown] = useState(false);
    const [failed, setFailed] = useState(false);
    function review() {
        rememberPendingLink('/credits');
        signIn();
    }
    function legal(path: '/legal/terms' | '/legal/privacy') {
        void Linking.openURL(WEB_ORIGIN + path).catch(() => setFailed(true));
    }
    return <Modal visible onRequestClose={close} onShow={() => setShown(true)}>
        <View style={{ flex: 1, backgroundColor: OFFER.canvas, paddingTop: safe.top + 8, paddingHorizontal: 20 }}
            accessibilityViewIsModal onAccessibilityEscape={close}>
            <OfferButton variant="link" label={t('credits.paywall.later')} onPress={close} />
            <ScrollView contentContainerStyle={{ gap: 16, paddingBottom: safe.bottom + 20 }}>
                <Text accessibilityRole="header" variant="title1" style={{ color: OFFER.fg }}>{t('paywallOffer.title')}</Text>
                <Text style={{ color: OFFER.fg }}>{t('paywallOffer.body')}</Text>
                <GoalPreviewStage firstRun presented={shown} />
                <Text style={{ color: OFFER.fg }}>{t('credits.hardPaywall.paidBody')}</Text>
                <OfferButton variant="primary" label={t('oauth.signIn')} onPress={review} />
                <OfferButton variant="link" label={t('credits.restore')} onPress={review} />
                <OfferButton variant="link" accessibilityRole="link" label={t('paywallOffer.terms')} onPress={() => legal('/legal/terms')} />
                <OfferButton variant="link" accessibilityRole="link" label={t('chrome.privacyPolicy')} onPress={() => legal('/legal/privacy')} />
                {failed && <Text accessibilityRole="alert" style={{ color: OFFER.fg }}>{t('paywallOffer.loadFailed')}</Text>}
            </ScrollView>
        </View>
    </Modal>;
}
