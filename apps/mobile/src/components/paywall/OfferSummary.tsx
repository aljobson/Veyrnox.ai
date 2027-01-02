import { Platform, ScrollView, View } from 'react-native';
import type { PaidPlan } from '../../billing/paidOffer';
import { LEGAL_LINKS } from '../../lib/account';
import { planName } from '../../lib/creditOffers';
import { isRtlLocale, t } from '../../lib/i18n';
import { CADENCE_COPY } from '../../lib/planCadence';
import { trialThenLine } from '../../lib/trialCopy';
import { Text, themedStyles, useThemedStyles } from '../ui';
import { OfferButton } from './OfferButton';
import { OFFER, offerColors } from './offerPalette';

interface OfferSummaryProps {
    children?: React.ReactNode;
    chosen: PaidPlan | null;
    terms: string | null;
    notice: string | null;
    status: string | null;
    canBuy: boolean;
    showCta: boolean;
    bottomInset: number;
    onBuy: () => void;
    /** Rendered in the page's scroll view for short screens or large text. */
    inline?: boolean;
}

interface OfferLinksProps {
    canRestore: boolean;
    onRestore: () => void;
    onLink: (route: (typeof LEGAL_LINKS)[number]['route']) => void;
}

/** The English renewal terms, isolated in Arabic so their price and words keep their order inside the right-to-left line. */
export function englishRun(text: string): string {
    return isRtlLocale() ? `\u2066${text}\u2069` : text;
}

/** A pinned footer would crowd out the plans or push its own buttons off screen: short viewports and AX text go inline. */
export function offerSummaryInline({ height, fontScale }: { height: number; fontScale: number }): boolean {
    return height < 520 || fontScale >= 1.6;
}

// The sticky footer: what renews and when, the one charging action, and Restore with the legal links. Pinned, its
// details scroll inside a capped height while the CTA and links stay visible; inline, everything scrolls with the page
// so nothing is ever out of reach.
export function OfferSummary({ children, chosen, terms, notice, status, canBuy, showCta, bottomInset, onBuy, inline = false }: OfferSummaryProps) {
    const styles = useThemedStyles(sheets);
    const label = chosen?.trialDays === 3 ? t('credits.hardPaywall.buyTrial', { days: '3' }) : chosen
        ? t(CADENCE_COPY[chosen.interval].cta, { plan: planName(chosen.generationPlan), price: chosen.priceString })
        : t('paywallOffer.subscribe');
    const trialThen = trialThenLine(chosen);
    const Details = inline ? View : ScrollView;
    const detailProps = inline ? { style: styles.body } : { style: styles.scroll, contentContainerStyle: styles.body, bounces: false };
    return <View nativeID="offer-footer" testID="offer-summary" style={inline ? styles.inline : [styles.footer, { paddingBottom: Math.max(OFFER.inset, bottomInset) }]}>
        <Details {...detailProps}>
            {trialThen ? <Text maxFontSizeMultiplier={0} variant="bodyStrong" style={styles.fg}>{trialThen}</Text> : null}
            {chosen && terms ? <Text maxFontSizeMultiplier={0} variant="caption" accessibilityLanguage="en" style={styles.secondary}>{englishRun(terms)}</Text> : null}
            {notice ? <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.fg}>{notice}</Text> : null}
            {status ? <Text maxFontSizeMultiplier={0} variant="callout" style={styles.accent} accessibilityLiveRegion="polite">{status}</Text> : null}
        </Details>
        {showCta ? <>
            <OfferButton testID="paywall-cta" variant="primary" label={label} disabled={!canBuy} onPress={onBuy} />
            <Text maxFontSizeMultiplier={0} variant="caption" style={styles.trust}>{t('paywallOffer.renewal')}</Text>
        </> : null}
        {children}
    </View>;
}

/** Notes that scroll under the plans, so the pinned panel holds only the price, renewal, how to cancel and the button. */
export function OfferNotes() {
    const styles = useThemedStyles(sheets);
    // Each store's review refuses a mention of the other one, so only this device's store is named.
    const secure = t('paywallOffer.secure', { store: Platform.OS === 'ios' ? 'Apple' : 'Google Play' });
    return <View style={styles.body}>
        <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.trust}>{t('paywallOffer.noRollover')}</Text>
        <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.trust} accessibilityLabel={secure}>{'🔒 '}{secure}</Text>
    </View>;
}

export function OfferLinks({ canRestore, onRestore, onLink }: OfferLinksProps) {
    const styles = useThemedStyles(sheets);
    return (<View style={styles.links}>
            <OfferButton variant="link" label={t('credits.restore')} disabled={!canRestore} onPress={onRestore} />
            {LEGAL_LINKS.slice(0, 2).map(item => <OfferButton key={item.route} variant="link" accessibilityRole="link" label={t(item.route === '/legal/terms' ? 'paywallOffer.terms' : 'chrome.privacyPolicy')} onPress={() => onLink(item.route)} />)}
        </View>);
}

const sheets = themedStyles(p => {
    const c = offerColors(p);
    return {
        footer: { gap: 6, paddingHorizontal: OFFER.inset, paddingTop: 8, backgroundColor: c.canvas, borderTopWidth: 1, borderTopColor: c.outline, maxHeight: '55%' },
        inline: { gap: 8, paddingTop: OFFER.gap, borderTopWidth: 1, borderTopColor: c.outline },
        scroll: { flexGrow: 0, flexShrink: 1 },
        body: { gap: 4 },
        trust: { textAlign: 'center', color: c.secondary },
        links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
        fg: { color: c.fg },
        secondary: { color: c.secondary },
        accent: { color: c.accent },
    };
});
