import { View } from 'react-native';
import { t } from '../../lib/i18n';
import { Text, themedStyles, useThemedStyles } from '../ui';
import { OFFER, offerColors } from './offerPalette';

type Key = Parameters<typeof t>[0];
// Catalog keys only, as [title, note, tools] tuples; every visible word comes from t().
const GROUPS: readonly (readonly [Key, Key | null, readonly (readonly [Key, Key])[]])[] = [
    ['paywallOffer.guide.credits', null, [
        ['paywallOffer.guide.video', 'paywallOffer.guide.videoBody'],
        ['paywallOffer.guide.audio', 'paywallOffer.guide.audioBody'],
        ['paywallOffer.guide.image', 'paywallOffer.guide.imageBody'],
    ]],
    ['paywallOffer.guide.tools', 'paywallOffer.guide.toolsNote', [
        ['paywallOffer.guide.editing', 'paywallOffer.guide.editingBody'],
        ['paywallOffer.guide.studio', 'paywallOffer.guide.studioBody'],
    ]],
    ['paywallOffer.guide.discover', null, [
        ['paywallOffer.guide.streaming', 'paywallOffer.guide.streamingBody'],
    ]],
];

// The six tools a plan's credits reach, in words only: no media, no bare type icons.
export function SixPillarGuide() {
    const styles = useThemedStyles(sheets);
    return <View testID="six-pillar-guide" style={styles.guide}>
        <Text maxFontSizeMultiplier={0} variant="title3" accessibilityRole="header" style={styles.fg}>{t('paywallOffer.guide.title')}</Text>
        {GROUPS.map(([title, note, tools]) => <View key={title} style={styles.group}>
            <Text maxFontSizeMultiplier={0} variant="caption" accessibilityRole="header" style={styles.accent}>{t(title)}</Text>
            {note ? <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary}>{t(note)}</Text> : null}
            {tools.map(([name, body]) => <View key={name} style={styles.tool} accessible accessibilityLabel={`${t(name)}. ${t(body)}`}>
                <Text maxFontSizeMultiplier={0} variant="bodyStrong" style={styles.fg}>{t(name)}</Text>
                <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary}>{t(body)}</Text>
            </View>)}
        </View>)}
    </View>;
}

const sheets = themedStyles(p => {
    const c = offerColors(p);
    return {
        guide: { gap: OFFER.gap, backgroundColor: c.card, borderRadius: OFFER.radius, padding: OFFER.inset },
        group: { gap: 8, borderStartWidth: OFFER.border, borderStartColor: c.accent, paddingStart: OFFER.gap },
        tool: { gap: 2 },
        fg: { color: c.fg },
        secondary: { color: c.secondary },
        accent: { color: c.accent, textTransform: 'uppercase' },
    };
});
