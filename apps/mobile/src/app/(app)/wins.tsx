import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Stack } from 'expo-router';
import { Card, Text, themedStyles, useThemedStyles } from '../../components/ui';
import { LoadingSkeleton } from '../../components/LoadingSkeleton';
import { WinsHero } from '../../components/wins/WinsHero';
import { WinsYearSections } from '../../components/wins/WinsYearSections';
import { useYourWins } from '../../lib/useYourWins';
import { t, plural, formatNumber, getLocale } from '../../lib/i18n';
import { ds } from '../../theme';
export default function YourWinsScreen() {
    const { data, loading } = useYourWins(true, true);
    const [range, setRange] = useState<'week' | 'all'>('week');
    const styles = useThemedStyles(sheets);
    const value = data?.[range];
    const dateText = (date: Date) => new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
    return <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Stack.Screen options={{ title: t('wins.title') }} />
        <Text variant="title1" accessibilityRole="header">{t('wins.title')}</Text>
        {loading ? <LoadingSkeleton variant="dashboard" /> : !value ? <Text>{t('wins.unavailable')}</Text> : <>
            <View style={styles.switch}>{(['week', 'all'] as const).map(key => <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: range === key }} onPress={() => setRange(key)} style={[styles.choice, range === key && styles.selected]}><Text>{t(`wins.${key}`)}</Text></Pressable>)}</View>
            <WinsHero value={value} />
            <WinsYearSections data={data} period={value} dateText={dateText} />
            {data.streak && <View style={styles.section}>
                <Text variant="title2" accessibilityRole="header">{t('wins.streak')}</Text>
                <Row label={t('wins.current')} value={plural('wins.days', data.streak.current, { count: formatNumber(data.streak.current) })} />
                <Row label={t('wins.best')} value={plural('wins.days', data.streak.best, { count: formatNumber(data.streak.best) })} />
                <View style={styles.days}>{data.streak.last7.map((checked, i) => {
                    const date = new Date(); date.setUTCDate(date.getUTCDate() - 6 + i);
                    return <View key={i} accessible accessibilityRole="image" accessibilityLabel={`${dateText(date)}: ${t(checked ? 'wins.checked' : 'wins.empty')}`} style={[styles.day, checked && styles.checked]} />;
                })}</View>
            </View>}
            <Text variant="title2" accessibilityRole="header">{t('wins.milestones')}</Text>
            <View style={styles.grid}>{data.milestones.map(m => <Card style={styles.milestone} key={m.key}><Text variant="bodyStrong">{t(`wins.${m.key}`)}</Text><Text style={styles.number}>{m.reached_at ? t('wins.reached', { date: dateText(new Date(m.reached_at)) }) : t('wins.locked', { progress: formatNumber(m.progress), target: formatNumber(m.target) })}</Text></Card>)}</View>
            <Text variant="caption">{t('wins.footer')}</Text>
        </>}
    </ScrollView>;
}
function Row({ label, value }: { label: string; value: string }) {
    const styles = useThemedStyles(sheets);
    return <View style={styles.row}><Text style={styles.label}>{label}</Text><Text style={styles.number}>{value}</Text></View>;
}
const sheets = themedStyles(p => ({
    screen: { flex: 1, backgroundColor: p.bg },
    content: { padding: ds.space.gutter, paddingBottom: 48, gap: ds.space.lg },
    switch: { flexDirection: 'row', gap: ds.space.sm },
    choice: { minHeight: 44, paddingHorizontal: ds.space.lg, justifyContent: 'center', borderRadius: ds.radius.pill, borderWidth: 1, borderColor: p.borderSubtle },
    selected: { borderColor: p.accent, backgroundColor: p.accentSubtle },
    number: { fontVariant: ['tabular-nums'] },
    row: { flexDirection: 'row', justifyContent: 'space-between', gap: ds.space.md },
    label: { flex: 1 }, section: { gap: ds.space.md },
    days: { flexDirection: 'row', gap: ds.space.sm },
    day: { flex: 1, maxWidth: 36, height: 32, borderRadius: 6, borderWidth: 1, borderColor: p.borderSubtle },
    checked: { backgroundColor: p.accent },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    milestone: { flexGrow: 1, flexBasis: '45%', padding: ds.space.md, gap: ds.space.sm },
}));
