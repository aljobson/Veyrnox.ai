import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { generationCatalogId, isRecommendedPlan, recommendedFirst, type DisplayPackage, type Interval } from '../../lib/billing';
import { cadenceLabel, cadenceSaving, cadenceSavingLine, planName, storePricePerMonth, subscriptionSavingPercent } from '../../lib/creditOffers';
import { formatNumber, t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { CADENCE_COPY, defaultCadence, offeredCadences } from '../../lib/planCadence';
import { trialGrantLine } from '../../lib/trialCopy';
import { ds } from '../../theme';
import { StorePrice } from '../paywall/PlanPrice';
import { TrialTimeline } from '../paywall/TrialTimeline';
import { Card, Chip, FittedLines, Icon, SegmentedControl, Text, themedStyles, useThemedStyles } from '../ui';
export function PlanCards({ plans, packs, credits, cadence, onCadence, chosenId, onChoose, readOnly = false, disabled = false }: {
    plans: readonly DisplayPackage[]; packs: readonly DisplayPackage[]; credits: ReadonlyMap<string, number>;
    cadence?: Interval; onCadence?: (cadence: Interval) => void; chosenId?: string | null; onChoose?: (id: string) => void; readOnly?: boolean; disabled?: boolean;
}) {
    const s = useThemedStyles(sheets);
    const [localCadence, setLocalCadence] = useState<Interval | null>(null);
    const active = cadence ?? localCadence ?? defaultCadence(plans);
    const offered = offeredCadences(plans), switchable = offered.length > 1;
    const chosen = readOnly ? undefined : plans.find(p => p.id === chosenId && p.interval === active);
    return <View style={s.list}>
        {switchable && !disabled ? <SegmentedControl fit options={offered.map(value => ({ value, label: cadenceLabel(value, chosenId, plans, '\n'), accessibilityLabel: cadenceLabel(value, chosenId, plans) }))} value={active} onChange={next => { if (next === active) return; setLocalCadence(next); onCadence?.(next); }} /> : switchable ? <View accessibilityRole="tablist" style={s.cadence}>
            {offered.map(value => <Pressable key={value} accessibilityRole="tab" accessibilityLabel={cadenceLabel(value, chosenId, plans)} disabled
                accessibilityState={{ selected: active === value, disabled: true }} style={s.cadenceItem}>
                <FittedLines label={cadenceLabel(value, chosenId, plans, '\n')} />
            </Pressable>)}
        </View> : null}
        <View accessibilityRole={readOnly ? undefined : 'radiogroup'} accessibilityLabel={t('credits.subscriptions.title')} style={s.planList}>
            {recommendedFirst(plans.filter(p => p.interval === active)).map(plan => {
                const count = credits.get(generationCatalogId(plan.productId) ?? '');
                const saving = subscriptionSavingPercent(plan, count, packs), copy = CADENCE_COPY[active];
                const recommended = isRecommendedPlan(plan), selected = !readOnly && chosenId === plan.id;
                const trial = plan.trialDays === 3 ? [t('credits.trial.line'), trialGrantLine(plan)].join('. ') : '';
                const allowance = count ? t(copy.allowance, { count: formatNumber(count) }) : t('credits.plan.creationCredits');
                const price = t(copy.price, { price: plan.priceString });
                const perMonth = plan.interval === 'year' ? storePricePerMonth(plan) : null;
                const monthly = perMonth ? t('creditsPage.yearlyMonthly', { amount: perMonth }) : null;
                const packSaving = saving != null && saving >= 1 ? t('creditsPage.vsPack', { pct: saving }) : null;
                const periodSaving = cadenceSavingLine(cadenceSaving(plan, plans));
                const expiry = t(copy.expiry);
                return <Card key={plan.id} style={[s.card, selected && s.selected]} accessibilityRole={readOnly ? undefined : 'radio'} selected={selected}
                    accessibilityLabel={rawText([planName(plan.generationPlan ?? ''), recommended && t('creditsPage.recommended'), trial, allowance, price, monthly, packSaving, periodSaving, expiry].filter(Boolean).join(', '))}
                    disabled={disabled} accessibilityState={{ disabled, ...(!readOnly ? { checked: chosenId === plan.id } : {}) }} onPress={readOnly ? undefined : () => { if (!disabled) onChoose?.(plan.id); }}>
                    <View style={s.header}>
                        <Text variant="title3" style={s.name}>{planName(plan.generationPlan ?? '')}</Text>
                        <View style={s.badges}>
                            {recommended ? <Chip icon="sparkle" label={t('creditsPage.recommended')} /> : null}
                            {selected ? <View testID="plan-selected-indicator" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={s.selectedMark}>
                                <Icon name="check" size={16} tint={s.selectedInk.color} />
                            </View> : null}
                        </View>
                    </View>
                    <StorePrice price={plan.priceString} interval={active} size="title1" />
                    {/* The day by day steps below the cards explain the trial credits once a plan with a trial is chosen. */}
                    {trial ? <Text variant="footnote">{chosen?.trialDays ? t('credits.trial.line') : trial}</Text> : null}
                    {monthly ? <Text variant="footnote" tone="secondary">{monthly}</Text> : null}
                    {periodSaving ? <Text variant="footnote" tone="secondary">{periodSaving}</Text> : null}
                    <View style={s.valueBand}><Icon name="sparkleFill" size={16} tint={s.value.color} /><Text variant="callout" tone="primary" style={s.value}>{allowance}</Text></View>
                    {packSaving ? <Text variant="footnote" tone="secondary">{packSaving}</Text> : null}
                    <Text variant="footnote" tone="tertiary">{expiry}</Text>
                </Card>;
            })}
        </View>
        {chosen?.interval ? <TrialTimeline plan={{ ...chosen, interval: chosen.interval }} grant={t('credits.trial.grant')} /> : null}
    </View>;
}
const sheets = themedStyles(p => ({
    cadence: { flexDirection: 'row' }, cadenceItem: { flex: 1, minHeight: 44, paddingVertical: ds.space.sm, justifyContent: 'center', alignItems: 'center' }, list: { gap: ds.space.md }, planList: { gap: ds.space.md },
    card: { gap: ds.space.md }, selected: { borderWidth: 2, borderColor: p.accent, backgroundColor: p.bgElevated2 },
    header: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ds.space.sm }, name: { flex: 1 },
    badges: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: ds.space.xs, flexWrap: 'wrap' },
    selectedMark: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: p.accent }, selectedInk: { color: p.onAccent },
    valueBand: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm, padding: ds.space.md, borderRadius: ds.radius.md, backgroundColor: p.bgElevated2 }, value: { color: p.textPrimary, flex: 1 },
}));
