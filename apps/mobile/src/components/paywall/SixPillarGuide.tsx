import { StyleSheet, View } from 'react-native';
import { t } from '../../lib/i18n';
import { Text } from '../ui';
import { OFFER } from './offerPalette';

type Key = Parameters<typeof t>[0];
const GROUPS: readonly { title: Key; note?: Key; tools: readonly (readonly [Key, Key])[] }[] = [
    { title: 'paywallOffer.guide.credits', tools: [
        ['paywallOffer.guide.video', 'paywallOffer.guide.videoBody'],
        ['paywallOffer.guide.audio', 'paywallOffer.guide.audioBody'],
        ['paywallOffer.guide.image', 'paywallOffer.guide.imageBody'],
    ] },
    { title: 'paywallOffer.guide.tools', note: 'paywallOffer.guide.toolsNote', tools: [
        ['paywallOffer.guide.editing', 'paywallOffer.guide.editingBody'],
        ['paywallOffer.guide.studio', 'paywallOffer.guide.studioBody'],
    ] },
    { title: 'paywallOffer.guide.discover', tools: [
        ['paywallOffer.guide.streaming', 'paywallOffer.guide.streamingBody'],
    ] },
];

// The six tools a plan's credits reach, in words only: no media, no bare type icons.
export function SixPillarGuide() {
    return <View testID="six-pillar-guide" style={styles.guide}>
        <Text variant="title3" accessibilityRole="header" style={styles.fg}>{t('paywallOffer.guide.title')}</Text>
        {GROUPS.map(group => <View key={group.title} style={styles.group}>
            <Text variant="caption" accessibilityRole="header" style={styles.amber}>{t(group.title)}</Text>
            {group.note ? <Text variant="footnote" style={styles.secondary}>{t(group.note)}</Text> : null}
            {group.tools.map(([name, body]) => <View key={name} style={styles.tool} accessible accessibilityLabel={`${t(name)}. ${t(body)}`}>
                <Text variant="bodyStrong" style={styles.fg}>{t(name)}</Text>
                <Text variant="footnote" style={styles.secondary}>{t(body)}</Text>
            </View>)}
        </View>)}
    </View>;
}

const styles = StyleSheet.create({
    guide: { gap: OFFER.gap, backgroundColor: OFFER.card, borderRadius: OFFER.radius, padding: OFFER.inset },
    group: { gap: 8, borderLeftWidth: OFFER.border, borderLeftColor: OFFER.amber, paddingLeft: OFFER.gap },
    tool: { gap: 2 },
    fg: { color: OFFER.fg },
    secondary: { color: OFFER.secondary },
    amber: { color: OFFER.amber, textTransform: 'uppercase' },
});
