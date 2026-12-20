import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Card, Text, themedStyles, useThemedStyles } from '../ui';
import { formatNumber, t } from '../../lib/i18n';
import {
    DAY_METRICS,
    barShare,
    dayMetrics,
    networkRows,
    openingDay,
    usageLevel,
    utcDate,
    winsDays,
    winsHighlights,
    winsModels,
    type DayMetricKey,
} from '../../lib/winsYear';
import type { WinsPeriod, YourWins } from '../../lib/yourWins';
import { ds } from '../../theme';

function formatMs(ms: number | null | undefined): string {
    if (typeof ms !== 'number' || !Number.isSafeInteger(ms) || ms < 0) return t('wins.notMeasured');
    const seconds = Math.round(ms / 1000);
    return t('wins.duration', { minutes: formatNumber(Math.floor(seconds / 60)), seconds: formatNumber(seconds % 60) });
}

function formatWhole(value: number | null | undefined): string {
    return typeof value === 'number' && Number.isSafeInteger(value) ? formatNumber(value) : t('wins.notMeasured');
}

export function WinsYearSections({ data, period, dateText }: {
    data: YourWins;
    period: WinsPeriod;
    dateText: (date: Date) => string;
}) {
    const styles = useThemedStyles(sheets);
    const highlights = winsHighlights(data);
    const days = winsDays(data.daily);
    const metrics = dayMetrics(days);
    const models = winsModels(period.by_model);
    const networks = networkRows(period.posts_by_network);
    const hasDetail = Boolean(period.editing || period.by_model || period.posts_by_network || data.daily);

    const [metricChoice, setMetricChoice] = useState<DayMetricKey>('creations');
    const activeMetric: DayMetricKey = metrics.includes(metricChoice) ? metricChoice : (metrics[0] ?? 'creations');
    const [pickedDay, setPickedDay] = useState<string | null>(null);
    const activeDate = pickedDay && days.some(d => d.date === pickedDay) ? pickedDay : openingDay(days);
    const selectedDay = days.find(d => d.date === activeDate) ?? null;

    const topSpend = Math.max(1, ...models.map(m => Math.max(0, m.credits_net)));
    const levelLabel = (level: 1 | 2 | 3) => t(level === 3 ? 'wins.mostUsed' : level === 2 ? 'wins.usedMore' : 'wins.usedLess');

    return <>
        {highlights.length > 0 ? <View testID="wins-highlights" style={styles.section}>
            <Text variant="title2" accessibilityRole="header">{t('wins.highlights')}</Text>
            <View style={styles.grid}>
                {highlights.map((item, idx) => {
                    const title = item.key === 'firstOn'
                        ? t('wins.firstOn', { network: item.network })
                        : t(`wins.${item.key}`);
                    const headline = item.key === 'favourite' || item.key === 'biggestSpend'
                        ? item.name
                        : item.key === 'biggestWeek'
                            ? t('wins.weekOf', { date: dateText(utcDate(item.week)) })
                            : dateText(utcDate(item.date));
                    const sub = 'count' in item
                        ? `${formatNumber(item.count)} · ${t(item.unit)} · ${t(item.span)}`
                        : null;
                    return <Card key={`${item.key}-${idx}`} style={styles.tile}>
                        <Text variant="caption" tone="secondary">{title}</Text>
                        <Text variant="bodyStrong">{headline}</Text>
                        {sub ? <Text variant="caption" style={styles.number}>{sub}</Text> : null}
                    </Card>;
                })}
            </View>
        </View> : null}

        {days.length > 0 && metrics.length > 0 ? <View testID="wins-timeline" style={styles.section}>
            <Text variant="title2" accessibilityRole="header">{t('wins.timeline')}</Text>
            <Text variant="caption" tone="secondary">{t('wins.timelineHint')}</Text>
            <View style={styles.rowWrap}>
                {metrics.map(key => {
                    const active = key === activeMetric;
                    return <Pressable key={key} testID={`wins-metric-${key}`} accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        onPress={() => setMetricChoice(key)}
                        style={[styles.pill, active && styles.pillSelected]}>
                        <Text variant="caption">{t(DAY_METRICS[key])}</Text>
                    </Pressable>;
                })}
            </View>
            <Card style={styles.card}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bars}>
                    {days.map(day => {
                        const share = barShare(days, activeMetric, day[activeMetric]);
                        const selected = day.date === activeDate;
                        const label = `${dateText(utcDate(day.date))}: ${formatWhole(day[activeMetric])}`;
                        return <Pressable key={day.date} testID={`wins-day-${day.date}`} accessibilityRole="button"
                            accessibilityLabel={label} accessibilityState={{ selected }}
                            onPress={() => setPickedDay(day.date)}
                            style={[styles.barSlot, selected && styles.barSlotSelected]}>
                            <View style={[styles.barFill, { height: Math.max(4, Math.round(share * 72)) }, selected && styles.barFillSelected]} />
                        </Pressable>;
                    })}
                </ScrollView>
                {selectedDay ? <View testID="wins-day-detail" style={styles.detailBox}>
                    <Text variant="bodyStrong">{dateText(utcDate(selectedDay.date))}</Text>
                    {selectedDay.creations === 0 && (selectedDay.credits_net ?? 0) === 0 && (selectedDay.posts ?? 0) === 0
                        ? <Text variant="caption" tone="secondary">{t('wins.noDay')}</Text>
                        : <View style={styles.detailRows}>
                            <MetricRow label={t('wins.creations')} value={formatWhole(selectedDay.creations)} />
                            <MetricRow label={t('wins.creditsSpent')} value={formatWhole(selectedDay.credits_net)} />
                            {Object.prototype.hasOwnProperty.call(selectedDay, 'posts')
                                ? <MetricRow label={t('wins.posts')} value={formatWhole(selectedDay.posts)} />
                                : null}
                        </View>}
                </View> : null}
            </Card>
        </View> : null}

        {models.length > 0 ? <View testID="wins-models" style={styles.section}>
            <Text variant="title2" accessibilityRole="header">{t('wins.models')}</Text>
            <Text variant="caption" tone="secondary">{t('wins.modelsHint')}</Text>
            <Card style={styles.card}>
                {models.map(model => {
                    const label = model.model_id === 'other' ? t('wins.otherModels') : model.name;
                    const level = usageLevel(model.creations, models);
                    const pct = Math.max(6, Math.round((Math.max(0, model.credits_net) / topSpend) * 100));
                    return <View key={model.model_id ?? model.name} style={styles.modelRow}>
                        <View style={styles.rowBetween}>
                            <Text variant="bodyStrong" style={styles.grow}>{label}</Text>
                            <Text variant="caption" tone="secondary">{levelLabel(level)}</Text>
                        </View>
                        <View style={styles.track}>
                            <View style={[styles.trackFill, level === 3 ? styles.level3 : level === 2 ? styles.level2 : styles.level1, { width: `${pct}%` }]} />
                        </View>
                        <Text variant="caption" tone="secondary" style={styles.number}>
                            {`${formatNumber(model.creations)} ${t('wins.creations')} · ${formatNumber(model.credits_net)} ${t('wins.creditsSpent')}`}
                        </Text>
                    </View>;
                })}
            </Card>
        </View> : null}

        {period.editing ? <View testID="wins-editing" style={styles.section}>
            <Text variant="title2" accessibilityRole="header">{t('wins.editing')}</Text>
            <Card style={styles.card}>
                <MetricRow label={t('wins.projectsEdited')} value={formatWhole(period.editing.projects_edited)} />
                <MetricRow label={t('wins.exports')} value={formatWhole(period.editing.exports_rendered)} />
                <MetricRow label={t('wins.exportedLength')} value={formatMs(period.editing.exported_ms)} />
                <MetricRow label={t('wins.pausesRemoved')} value={formatMs(period.editing.pauses_trimmed_ms)} />
                <MetricRow label={t('wins.timeEditing')} value={t('wins.notMeasuredYet')} />
            </Card>
        </View> : null}

        {hasDetail ? <View testID="wins-social" style={styles.section}>
            <Text variant="title2" accessibilityRole="header">{t('wins.social')}</Text>
            <Card style={styles.card}>
                {networks === null ? (
                    <Text variant="caption" tone="secondary">{t('wins.socialUnavailable')}</Text>
                ) : networks.length === 0 ? (
                    <Text variant="caption" tone="secondary">{t('wins.socialEmpty')}</Text>
                ) : <>
                    {networks.map(row => <View key={row.network} style={styles.networkRow}>
                        <View style={styles.rowBetween}>
                            <Text variant="bodyStrong" style={styles.grow}>{row.network}</Text>
                            <Text style={styles.number}>{formatNumber(row.posts)}</Text>
                        </View>
                        {row.last_at ? <Text variant="caption" tone="secondary">{t('wins.lastPost', { date: dateText(new Date(row.last_at)) })}</Text> : null}
                    </View>)}
                    <Text variant="caption" tone="secondary">{t('wins.socialNote')}</Text>
                </>}
            </Card>
        </View> : null}
    </>;
}

function MetricRow({ label, value }: { label: string; value: string }) {
    const styles = useThemedStyles(sheets);
    return <View style={styles.rowBetween}>
        <Text style={styles.grow}>{label}</Text>
        <Text style={styles.number}>{value}</Text>
    </View>;
}

const sheets = themedStyles(p => ({
    section: { gap: ds.space.sm },
    card: { padding: ds.space.md, gap: ds.space.md },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    tile: { flexGrow: 1, flexBasis: '45%', padding: ds.space.md, gap: ds.space.xs },
    rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.xs },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: ds.space.md },
    grow: { flex: 1 },
    number: { fontVariant: ['tabular-nums'] },
    pill: {
        minHeight: 44,
        paddingHorizontal: ds.space.md,
        justifyContent: 'center',
        borderRadius: ds.radius.pill,
        borderWidth: 1,
        borderColor: p.borderSubtle,
    },
    pillSelected: { borderColor: p.accent, backgroundColor: p.accentSubtle },
    bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, minHeight: 84, paddingVertical: 4 },
    barSlot: { minWidth: 20, minHeight: 80, justifyContent: 'flex-end', alignItems: 'center', borderRadius: 4, padding: 2 },
    barSlotSelected: { backgroundColor: p.accentSubtle },
    barFill: { width: 12, borderRadius: 4, backgroundColor: p.borderStrong },
    barFillSelected: { backgroundColor: p.accent },
    detailBox: { gap: ds.space.xs, borderTopWidth: 1, borderTopColor: p.borderSubtle, paddingTop: ds.space.sm },
    detailRows: { gap: ds.space.xs },
    modelRow: { gap: ds.space.xs },
    track: { height: 8, borderRadius: 4, backgroundColor: p.borderSubtle, overflow: 'hidden' },
    trackFill: { height: 8, borderRadius: 4 },
    level1: { backgroundColor: p.textSecondary },
    level2: { backgroundColor: p.iris },
    level3: { backgroundColor: p.accent },
    networkRow: { gap: 2 },
}));
