import { View } from 'react-native';
import { Card, Text, themedStyles, useThemedStyles } from '../ui';
import { formatNumber, t } from '../../lib/i18n';
import type { WinsPeriod } from '../../lib/yourWins';
import { ds } from '../../theme';
import { LatestCreations } from './LatestCreations';

/** The two big totals of the chosen period, then video length, posts and views, then the newest creations as pictures. */
export function WinsHero({ value }: { value: WinsPeriod }) {
    const styles = useThemedStyles(sheets);
    const kinds = Object.entries(value.creations.by_type) as [Kind, number][];
    const small = [
        [t('wins.video'), t('wins.duration', { minutes: formatNumber(Math.floor(value.video_seconds / 60)), seconds: formatNumber(value.video_seconds % 60) })],
        [t('wins.posts'), formatNumber(value.posts)],
        ...(value.views ? [[t('wins.views'), formatNumber(value.views.total)]] : []),
    ];
    return <Card testID="wins-hero" style={styles.hero}>
        <View>
            <Text accessibilityRole="header">{t('wins.creations')}</Text>
            <Text style={[styles.number, styles.total]}>{formatNumber(value.creations.total)}</Text>
        </View>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.bar}>{kinds.map(([kind, n]) => n > 0 && <View key={kind} style={[styles[kind], { flex: n }]} />)}</View>
        <View style={styles.wrap}>{kinds.map(([kind, n]) => (kind !== 'other' || n > 0) && <View style={styles.legendItem} key={kind}><View style={[styles.dot, styles[kind]]} /><Text style={styles.number}>{t(`wins.${kind === 'video' ? 'videoType' : kind}`)}: {formatNumber(n)}</Text></View>)}</View>
        <View>
            <Text>{t('wins.credits')}</Text>
            <Text style={[styles.number, styles.total]}>{formatNumber(value.credits_used)}</Text>
        </View>
        <View style={[styles.wrap, styles.small]}>{small.map(([label, figure]) => <View key={label}>
            <Text variant="caption" tone="secondary">{label}</Text>
            <Text variant="bodyStrong" style={styles.number}>{figure}</Text>
        </View>)}</View>
        {value.views ? <Text variant="caption">{t('wins.reported', { networks: value.views.networks.join(', ') })}</Text> : null}
        <LatestCreations />
    </Card>;
}

type Kind = 'image' | 'video' | 'audio' | 'other';
const sheets = themedStyles(p => ({
    hero: { padding: ds.space.lg, gap: ds.space.md, backgroundColor: p.accentSubtle },
    total: { fontSize: 56, lineHeight: 64 },
    number: { fontVariant: ['tabular-nums'] },
    bar: { height: 12, flexDirection: 'row', borderRadius: 6, overflow: 'hidden', backgroundColor: p.borderSubtle },
    image: { backgroundColor: p.accent }, video: { backgroundColor: p.iris }, audio: { backgroundColor: p.warning }, other: { backgroundColor: p.textSecondary },
    wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.md },
    small: { borderTopWidth: 1, borderTopColor: p.borderSubtle, paddingTop: ds.space.md, columnGap: ds.space.xl },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm },
    dot: { width: 8, height: 8, borderRadius: 4 },
}));
