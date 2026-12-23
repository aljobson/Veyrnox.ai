import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BarChart } from '../BarChart';
import { NetworkLogo } from './NetworkLogo';
import { Card, Text, themedStyles, useThemedStyles } from '../ui';
import { useYourWins } from '../../lib/useYourWins';
import { networkName } from '../../lib/networkLogos';
import { t, formatNumber } from '../../lib/i18n';
import { ds } from '../../theme';

const DAYS = 30;

// Publishing wins: posts published, by network and per day. It reads the same Wins data as the Your wins card,
// so it shows nothing when Your wins is off, signed out or unavailable.
export function PublishingWins() {
    const { data } = useYourWins(false, true);
    const router = useRouter();
    const styles = useThemedStyles(sheets);
    if (!data) return null;

    const days = (data.daily ?? []).slice(-DAYS);
    const perDay = days.map((day) => day.posts ?? 0);
    const networks = (data.all.posts_by_network ?? []).filter((row) => (row.posts ?? 0) > 0);
    const summary = t('publishHome.wins.chartSummary', { count: formatNumber(perDay.reduce((sum, n) => sum + n, 0)), days: DAYS });

    return (
        <Card style={styles.card} accessibilityRole="none">
            <Text variant="title2" accessibilityRole="header">{t('publishHome.wins.title')}</Text>
            <View style={styles.stats}>
                <Stat value={data.all.posts} label={t('wins.all')} />
                <Stat value={data.week.posts} label={t('wins.week')} />
            </View>
            {networks.map((row) => (
                <View key={row.network ?? 'unknown'} style={styles.row}>
                    <NetworkLogo network={row.network ?? ''} />
                    <Text style={styles.rowText}>{networkName(row.network ?? '')}</Text>
                    <Text variant="bodyStrong">{formatNumber(row.posts ?? 0)}</Text>
                </View>
            ))}
            {perDay.length > 0 ? <BarChart values={perDay} label={t('wins.posts')} summary={summary} /> : null}
            <Pressable onPress={() => router.push('/wins' as never)} accessibilityRole="link" style={styles.more}>
                <Text variant="bodyStrong" style={styles.moreText}>{t('wins.see')}</Text>
            </Pressable>
        </Card>
    );
}

function Stat({ value, label }: { readonly value: number; readonly label: string }) {
    const styles = useThemedStyles(sheets);
    return (
        <View style={styles.stat}>
            <Text variant="title1">{formatNumber(value)}</Text>
            <Text variant="caption">{label}</Text>
        </View>
    );
}

const sheets = themedStyles((p) => ({
    card: { marginTop: ds.space.lg, marginBottom: ds.space.lg, padding: ds.space.lg, gap: ds.space.md },
    stats: { flexDirection: 'row', gap: ds.space.lg },
    stat: { flex: 1 },
    row: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm },
    rowText: { flex: 1 },
    more: { minHeight: 44, justifyContent: 'center' },
    moreText: { color: p.accent },
}));
