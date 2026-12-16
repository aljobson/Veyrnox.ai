import { Pressable, StyleSheet, View } from 'react-native';
import type { PaidPlan, PlanCadence } from '../../billing/paidOffer';
import { isRecommendedPlan } from '../../lib/billing';
import { planName, storePricePerMonth } from '../../lib/creditOffers';
import { formatNumber, t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { Text } from '../ui';
import { OFFER } from './offerPalette';

interface PaidPlanCardsProps {
    plans: readonly PaidPlan[];
    cadence: PlanCadence;
    chosenId: string | null;
    disabled: boolean;
    onCadence: (next: PlanCadence) => void;
    onChoose: (id: string) => void;
}

// Lite / Starter / Plus radio cards for one billing period. The price is the store's own string, the credits are the
// server's grant, and there are no savings badges or crossed-out prices. Choosing a card never charges.
export function PaidPlanCards({ plans, cadence, chosenId, disabled, onCadence, onChoose }: PaidPlanCardsProps) {
    const both = plans.some(p => p.interval === 'month') && plans.some(p => p.interval === 'year');
    const shown = plans.filter(p => p.interval === cadence);
    return <View style={styles.list}>
        {both ? <View accessibilityRole="radiogroup" accessibilityLabel={t('paywallOffer.billingPeriod')} style={styles.cadence}>
            {(['month', 'year'] as const).map(value => {
                const on = value === cadence;
                const label = t(value === 'month' ? 'creditsPage.monthly' : 'creditsPage.yearly');
                return <Pressable key={value} testID={`cadence-${value}`} accessibilityRole="radio" accessibilityLabel={label}
                    accessibilityState={{ checked: on, disabled }} disabled={disabled} onPress={() => { if (!on) onCadence(value); }}
                    style={[styles.segment, on && styles.segmentOn]}>
                    <Text variant="callout" style={on ? styles.segmentOnInk : styles.fg}>{label}</Text>
                </Pressable>;
            })}
        </View> : null}
        <View accessibilityRole="radiogroup" accessibilityLabel={t('paywallOffer.plans')} style={styles.list}>
            {shown.map(plan => <PlanCard key={plan.id} plan={plan} selected={plan.id === chosenId} disabled={disabled} onChoose={onChoose} />)}
        </View>
    </View>;
}

function PlanCard({ plan, selected, disabled, onChoose }: { plan: PaidPlan; selected: boolean; disabled: boolean; onChoose: (id: string) => void }) {
    const name = planName(plan.generationPlan);
    const recommended = isRecommendedPlan(plan);
    const price = t(plan.interval === 'year' ? 'paywallOffer.perYear' : 'paywallOffer.perMonth', { price: plan.priceString });
    const grant = t('credits.plan.allowance', { count: formatNumber(plan.grant) });
    const perMonth = plan.interval === 'year' ? storePricePerMonth(plan) : null;
    const yearly = plan.interval === 'year' ? [t('paywallOffer.billedYearly'), perMonth ? t('paywallOffer.aboutMonthly', { amount: perMonth }) : null] : [];
    const label = rawText([name, recommended && t('paywallOffer.recommended'), price, grant, ...yearly].filter(Boolean).join(', '));
    return <Pressable testID={`plan-${plan.id}`} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected, disabled }}
        disabled={disabled} onPress={() => onChoose(plan.id)} style={[styles.card, selected && styles.cardOn]}>
        <View style={styles.top}>
            <View style={[styles.radio, selected && styles.radioOn]}>{selected ? <View style={styles.dot} /> : null}</View>
            <Text variant="title3" style={[styles.fg, styles.name]}>{name}</Text>
            {recommended ? <View style={styles.pill}><Text variant="caption" style={styles.pillInk}>{t('paywallOffer.recommended')}</Text></View> : null}
        </View>
        <Text variant="bodyStrong" style={styles.fg}>{price}</Text>
        <Text variant="callout" style={styles.secondary}>{grant}</Text>
        {yearly.filter(Boolean).map(line => <Text key={line} variant="footnote" style={styles.secondary}>{line}</Text>)}
        {selected ? <Text variant="caption" style={styles.amber}>{t('paywallOffer.selected')}</Text> : null}
    </Pressable>;
}

const styles = StyleSheet.create({
    list: { gap: OFFER.gap },
    cadence: { flexDirection: 'row', gap: 8, borderRadius: OFFER.radius, borderWidth: OFFER.border, borderColor: OFFER.outline, padding: 4 },
    segment: { flex: 1, minHeight: OFFER.target, borderRadius: OFFER.radius - 4, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
    segmentOn: { backgroundColor: OFFER.amber },
    segmentOnInk: { color: OFFER.ink, fontWeight: '700' },
    card: { minHeight: OFFER.target, gap: 4, padding: OFFER.inset, borderRadius: OFFER.radius, borderWidth: OFFER.border, borderColor: OFFER.outline, backgroundColor: OFFER.card },
    cardOn: { borderColor: OFFER.amber, backgroundColor: OFFER.selected },
    top: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
    name: { flexShrink: 1 },
    radio: { width: 22, height: 22, borderRadius: 11, borderWidth: OFFER.border, borderColor: OFFER.outline, alignItems: 'center', justifyContent: 'center' },
    radioOn: { borderColor: OFFER.amber },
    dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: OFFER.amber },
    pill: { borderRadius: 999, backgroundColor: OFFER.amber, paddingHorizontal: 10, paddingVertical: 2 },
    pillInk: { color: OFFER.ink },
    fg: { color: OFFER.fg },
    secondary: { color: OFFER.secondary },
    amber: { color: OFFER.amber },
});
