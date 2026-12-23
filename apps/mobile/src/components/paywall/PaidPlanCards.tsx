import { useWindowDimensions, Pressable, StyleSheet, View } from 'react-native';
import type { PaidPlan, PlanCadence } from '../../billing/paidOffer';
import { isRecommendedPlan } from '../../lib/billing';
import { annualDifference, creationExamples, planName, storePricePerMonth } from '../../lib/creditOffers';
import { formatLocale, formatNumber, t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { Text } from '../ui';
import { OFFER } from './offerPalette';

interface PaidPlanCardsProps {
    examples?: ReturnType<typeof creationExamples>;
    publish?: string;
    plans: readonly PaidPlan[];
    cadence: PlanCadence;
    chosenId: string | null;
    disabled: boolean;
    onCadence: (next: PlanCadence) => void;
    onChoose: (id: string) => void;
}

// Lite / Starter / Plus radio cards for one billing period. The price is the store's own string, the credits are the
// server's grant, and there are no savings badges or crossed-out prices. Choosing a card never charges.
export function PaidPlanCards({ plans, examples, publish, cadence, chosenId, disabled, onCadence, onChoose }: PaidPlanCardsProps) {
    const stack = useWindowDimensions().fontScale >= 1.6;
    const both = plans.some(p => p.interval === 'month') && plans.some(p => p.interval === 'year');
    const shown = plans.filter(p => p.interval === cadence)
        .sort((a, b) => Number(b.generationPlan === 'starter') - Number(a.generationPlan === 'starter'));
    return <View style={styles.list}>
        {both ? <View accessibilityRole="radiogroup" accessibilityLabel={t('paywallOffer.billingPeriod')} style={[styles.cadence, stack && { flexDirection: 'column' }]}>
            {(['month', 'year'] as const).map(value => {
                const on = value === cadence;
                const label = t(value === 'month' ? 'creditsPage.monthly' : 'creditsPage.yearly');
                return <Pressable key={value} testID={`cadence-${value}`} accessibilityRole="radio" accessibilityLabel={label}
                    accessibilityState={{ checked: on, disabled }} disabled={disabled} onPress={() => { if (!on) onCadence(value); }}
                    style={[styles.segment, stack && { flex: 0 }, on && styles.segmentOn]}>
                    <Text maxFontSizeMultiplier={0} variant="callout" style={on ? styles.segmentOnInk : styles.fg}>{label}</Text>
                </Pressable>;
            })}
        </View> : null}
        <View accessibilityRole="radiogroup" accessibilityLabel={t('paywallOffer.plans')} style={styles.list}>
            {shown.map(plan => {
                const amount = annualDifference(plan, plans, formatLocale());
                return <View key={plan.id} style={styles.group}>
                    <PlanCard saving={amount} plan={plan} selected={plan.id === chosenId} disabled={disabled} onChoose={onChoose} />
                    {examples ? (['image', 'video', 'song'] as const).map(key =>
                        <Text maxFontSizeMultiplier={0} key={key} variant="footnote" style={styles.fg}>{t(key === 'image' ? 'paywallOffer.image' : key === 'video' ? 'paywallOffer.video' : 'paywallOffer.song', { n: formatNumber(Math.floor(plan.grant / examples[key])), c: formatNumber(examples[key]) })}</Text>) : null}
                    {examples && plan.interval === 'year' ? (
                        <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.fg}>
                            {t('paywallOffer.annualCounts', {
                                i: formatNumber(Math.floor(plan.grant / examples.image) * 12),
                                v: formatNumber(Math.floor(plan.grant / examples.video) * 12),
                                s: formatNumber(Math.floor(plan.grant / examples.song) * 12),
                            })}
                        </Text>
                    ) : null}
                    <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary}>{t('paywallOffer.excluded')}</Text>
                    <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary}>{t('paywallOffer.publishSeparate')}{publish ? ' · ' + t('paywallOffer.perMonth', { price: publish }) : ''}</Text>
                </View>;
            })}
        </View>
    </View>;
}

function PlanCard({ saving, plan, selected, disabled, onChoose }: { saving: string | null; plan: PaidPlan; selected: boolean; disabled: boolean; onChoose: (id: string) => void }) {
    const name = planName(plan.generationPlan);
    const enlarged = useWindowDimensions().fontScale >= 1.6;
    const recommended = isRecommendedPlan(plan);
    const price = t(plan.interval === 'year' ? 'paywallOffer.perYear' : 'paywallOffer.perMonth', { price: plan.priceString });
    const trial = plan.trialDays === 3 ? [t('credits.trial.line'), t('credits.trial.grant')].join('. ') : '';
    const grant = t('credits.plan.allowance', { count: formatNumber(plan.grant) });
    const perMonth = plan.interval === 'year' ? storePricePerMonth(plan) : null;
    const yearly = plan.interval === 'year' ? [t('paywallOffer.billedYearly'), perMonth ? t('paywallOffer.aboutMonthly', { amount: perMonth }) : null] : [];
    const savingLine = saving ? t('paywallOffer.saving', { amount: saving }) : null;
    const label = rawText([name, recommended && t('paywallOffer.recommended'), price, trial, grant, ...yearly, savingLine].filter(Boolean).join(', '));
    return <Pressable testID={`plan-${plan.id}`} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected, disabled }}
        disabled={disabled} onPress={() => onChoose(plan.id)} style={[styles.card, selected && styles.cardOn]}>
        <View style={styles.top}>
            <View style={[styles.radio, selected && styles.radioOn]}>{selected ? <View style={styles.dot} /> : null}</View>
            <Text maxFontSizeMultiplier={0} variant="title3" style={[styles.fg, styles.name]}>{name}</Text>
            {recommended && !enlarged ? <View style={styles.pill}><Text maxFontSizeMultiplier={0} variant="caption" style={styles.pillInk}>{t('paywallOffer.recommended')}</Text></View> : null}
        </View>
        {recommended && enlarged ? <Text maxFontSizeMultiplier={0} variant="caption" style={styles.accent}>{t('paywallOffer.recommended')}</Text> : null}
        <Text maxFontSizeMultiplier={0} variant="title2"  style={styles.fg}>{price}</Text>
        {trial ? <Text maxFontSizeMultiplier={0} variant="callout" style={styles.fg}>{trial}</Text> : null}
        <Text maxFontSizeMultiplier={0} variant="callout" style={styles.secondary}>{grant}</Text>
        {yearly.filter(Boolean).map(line => <Text maxFontSizeMultiplier={0} key={line} variant="footnote" style={styles.secondary}>{line}</Text>)}
        {savingLine ? <Text maxFontSizeMultiplier={0} style={styles.accent}>{savingLine}</Text> : null}
        {selected ? <Text maxFontSizeMultiplier={0} variant="caption" style={styles.accent}>{t('paywallOffer.selected')}</Text> : null}
    </Pressable>;
}

const styles = StyleSheet.create({
    group: { gap: 4 },
    list: { gap: OFFER.gap },
    cadence: { flexDirection: 'row', gap: 8, borderRadius: OFFER.radius, borderWidth: OFFER.border, borderColor: OFFER.outline, padding: 4 },
    segment: { flex: 1, minHeight: OFFER.target, borderRadius: OFFER.radius - 4, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
    segmentOn: { backgroundColor: OFFER.accent },
    segmentOnInk: { color: OFFER.ink, fontWeight: '700' },
    card: { minHeight: OFFER.target, gap: 4, padding: OFFER.inset, borderRadius: OFFER.radius, borderWidth: OFFER.border, borderColor: OFFER.outline, backgroundColor: OFFER.card },
    cardOn: { borderColor: OFFER.accent, backgroundColor: OFFER.selected },
    top: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
    name: { flexShrink: 1 },
    radio: { width: 22, height: 22, borderRadius: 11, borderWidth: OFFER.border, borderColor: OFFER.outline, alignItems: 'center', justifyContent: 'center' },
    radioOn: { borderColor: OFFER.accent },
    dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: OFFER.accent },
    pill: { borderRadius: 999, backgroundColor: OFFER.accent, paddingHorizontal: 10, paddingVertical: 2 },
    pillInk: { color: OFFER.ink },
    fg: { color: OFFER.fg },
    secondary: { color: OFFER.secondary },
    accent: { color: OFFER.accent },
});
