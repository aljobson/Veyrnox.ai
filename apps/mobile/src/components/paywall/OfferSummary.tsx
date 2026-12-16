import { ScrollView, StyleSheet, View } from 'react-native';
import type { PaidPlan } from '../../billing/paidOffer';
import { LEGAL_LINKS } from '../../lib/account';
import { planName } from '../../lib/creditOffers';
import { t } from '../../lib/i18n';
import { Text } from '../ui';
import { OfferButton } from './OfferButton';
import { OFFER } from './offerPalette';

interface OfferSummaryProps {
    chosen: PaidPlan | null;
    terms: string | null;
    notice: string | null;
    status: string | null;
    canBuy: boolean;
    showCta: boolean;
    canRestore: boolean;
    bottomInset: number;
    onBuy: () => void;
    onRestore: () => void;
    onLink: (route: (typeof LEGAL_LINKS)[number]['route']) => void;
}

// The sticky footer: what renews and when, the one charging action, and Restore with the legal links. At large text
// sizes it scrolls inside a capped height so it never covers the plans.
export function OfferSummary({ chosen, terms, notice, status, canBuy, showCta, canRestore, bottomInset, onBuy, onRestore, onLink }: OfferSummaryProps) {
    const label = chosen
        ? t(chosen.interval === 'year' ? 'paywallOffer.ctaYearly' : 'paywallOffer.ctaMonthly', { plan: planName(chosen.generationPlan), price: chosen.priceString })
        : t('paywallOffer.subscribe');
    return <View testID="offer-summary" style={[styles.footer, { paddingBottom: Math.max(OFFER.inset, bottomInset) }]}>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.body} bounces={false}>
            {chosen ? <>
                <Text variant="footnote" style={styles.secondary}>{t(chosen.interval === 'year' ? 'paywallOffer.summaryYearly' : 'paywallOffer.summaryMonthly')}</Text>
                <Text variant="footnote" style={styles.secondary}>{t('paywallOffer.noRollover')}</Text>
                {terms ? <Text variant="caption" accessibilityLanguage="en" style={styles.secondary}>{terms}</Text> : null}
            </> : null}
            {notice ? <Text variant="footnote" style={styles.fg}>{notice}</Text> : null}
            {status ? <Text variant="callout" style={styles.amber} accessibilityLiveRegion="polite">{status}</Text> : null}
        </ScrollView>
        {showCta ? <OfferButton testID="paywall-cta" variant="primary" label={label} disabled={!canBuy} onPress={onBuy} /> : null}
        <View style={styles.links}>
            <OfferButton variant="link" label={t('credits.restore')} disabled={!canRestore} onPress={onRestore} />
            {LEGAL_LINKS.slice(0, 2).map(item => <OfferButton key={item.route} variant="link" accessibilityRole="link" label={t(item.labelKey)} onPress={() => onLink(item.route)} />)}
        </View>
    </View>;
}

const styles = StyleSheet.create({
    footer: { gap: 8, paddingHorizontal: OFFER.inset, paddingTop: OFFER.gap, backgroundColor: OFFER.canvas, borderTopWidth: 1, borderTopColor: OFFER.outline, maxHeight: '55%' },
    scroll: { flexGrow: 0 },
    body: { gap: 4 },
    links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
    fg: { color: OFFER.fg },
    secondary: { color: OFFER.secondary },
    amber: { color: OFFER.amber },
});
