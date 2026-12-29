import { t } from '../../lib/i18n';
import { brandText } from '../BrandText';
import { Details, Text, type TextProps } from '../ui';

// ADR-0334: what a person must know before agreeing is always visible; the rest is behind Show details.
// Changing any of these facts or words needs a new BEST_CUT_CONSENT_VERSION.
export const BEST_CUT_CONSENT_VERSION = 'best-cut-2026-12-v2';

export function BestCutConsentText(props: Pick<TextProps, 'variant' | 'tone'>) {
    return (
        <>
            <Text {...props}>{brandText(t('bestCut.consent'))}</Text>
            <Text {...props}>{t('bestCut.consentKept')}</Text>
            <Text {...props}>{t('bestCut.metadata')}</Text>
            <Details>
                <Text {...props}>{t('bestCut.detailsSent')}</Text>
                <Text {...props}>{t('bestCut.detailsPhone')}</Text>
                <Text {...props}>{t('bestCut.detailsKept')}</Text>
                <Text {...props}>{t('bestCut.detailsCharge')}</Text>
            </Details>
        </>
    );
}
