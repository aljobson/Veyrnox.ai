import { useWindowDimensions, Pressable, View } from 'react-native';
import type { PaidPlan, PlanCadence } from '../../billing/paidOffer';
import { isRecommendedPlan } from '../../lib/billing';
import { cadenceLabel, cadenceSaving, cadenceSavingLine, creationExamples, planName, storePricePerMonth } from '../../lib/creditOffers';
import { formatNumber, t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { CADENCE_COPY, offeredCadences } from '../../lib/planCadence';
import { trialGrantLine } from '../../lib/trialCopy';
import { FittedLines, Text, themedStyles, useThemedStyles } from '../ui';
import { OFFER, offerColors } from './offerPalette';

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

type Examples = NonNullable<ReturnType<typeof creationExamples>>;

function exampleLines(plan: PaidPlan, { image, video, song, finished }: Examples): string[] {
    const count = (credits: number) => Math.floor(plan.grant / credits);
    const weekly = plan.interval === 'week';
    const lines = [
        t(weekly ? 'paywallOffer.imageWeekly' : 'paywallOffer.image', { n: formatNumber(count(image)), c: formatNumber(image) }),
        t(weekly ? 'paywallOffer.videoWeekly' : 'paywallOffer.video', { n: formatNumber(count(video.credits)), d: formatNumber(video.seconds), m: video.model, c: formatNumber(video.credits) }),
        t('paywallOffer.finished', { d: formatNumber(finished.seconds), k: formatNumber(finished.clips), c: formatNumber(finished.credits) }),
        t(weekly ? 'paywallOffer.songWeekly' : 'paywallOffer.song', { n: formatNumber(count(song)), c: formatNumber(song) }),
    ];
    return plan.interval !== 'year' ? lines : [...lines, t('paywallOffer.annualCounts', {
        i: formatNumber(count(image) * 12), v: formatNumber(count(video.credits) * 12), d: formatNumber(video.seconds), s: formatNumber(count(song) * 12),
    })];
}

// Lite / Starter / Plus radio cards for one billing period. The price is the store's own string, the credits are the
// server's grant, and a saving is worked out from the store's own prices. Choosing a card never charges.
export function PaidPlanCards({ plans, examples, publish, cadence, chosenId, disabled, onCadence, onChoose }: PaidPlanCardsProps) {
    const styles = useThemedStyles(sheets);
    const stack = useWindowDimensions().fontScale >= 1.6;
    const offered = offeredCadences(plans);
    const shown = plans.filter(p => p.interval === cadence)
        .sort((a, b) => Number(b.generationPlan === 'starter') - Number(a.generationPlan === 'starter'));
    return <View style={styles.list}>
        {offered.length > 1 ? <View accessibilityRole="radiogroup" accessibilityLabel={t('paywallOffer.billingPeriod')} style={[styles.cadence, stack && { flexDirection: 'column' }]}>
            {offered.map(value => {
                const on = value === cadence;
                const label = cadenceLabel(value, chosenId, plans);
                const ink = on ? styles.segmentOnInk : styles.fg;
                return <Pressable key={value} testID={`cadence-${value}`} accessibilityRole="radio" accessibilityLabel={label}
                    accessibilityState={{ checked: on, disabled }} disabled={disabled} onPress={() => { if (!on) onCadence(value); }}
                    style={[styles.segment, stack && { flex: 0 }, on && styles.segmentOn]}>
                    {stack ? <Text maxFontSizeMultiplier={0} variant="callout" style={[styles.segmentLabel, ink]}>{label}</Text>
                        : <FittedLines label={cadenceLabel(value, chosenId, plans, '\n')} maxFontSizeMultiplier={0} variant="callout" style={ink} />}
                </Pressable>;
            })}
        </View> : null}
        <View accessibilityRole="radiogroup" accessibilityLabel={t('paywallOffer.plans')} style={styles.list}>
            {shown.map(plan => <View key={plan.id} style={styles.group}>
                    <PlanCard saving={cadenceSavingLine(cadenceSaving(plan, plans))} plan={plan} selected={plan.id === chosenId} disabled={disabled} onChoose={onChoose} />
                    {examples ? exampleLines(plan, examples).map(line =>
                        <Text maxFontSizeMultiplier={0} key={line} variant="footnote" style={styles.fg}>{line}</Text>) : null}
                    <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary}>{t('paywallOffer.excluded')}</Text>
                    <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary}>{t('paywallOffer.publishSeparate')}{publish ? ' · ' + t('paywallOffer.perMonth', { price: publish }) : ''}</Text>
                </View>)}
        </View>
    </View>;
}

function PlanCard({ saving, plan, selected, disabled, onChoose }: { saving: string | null; plan: PaidPlan; selected: boolean; disabled: boolean; onChoose: (id: string) => void }) {
    const styles = useThemedStyles(sheets);
    const name = planName(plan.generationPlan);
    const enlarged = useWindowDimensions().fontScale >= 1.6;
    const recommended = isRecommendedPlan(plan);
    const price = t(CADENCE_COPY[plan.interval].offerPrice, { price: plan.priceString });
    const trial = plan.trialDays === 3 ? [t('credits.trial.line'), trialGrantLine(plan)].join('. ') : '';
    const grant = t(CADENCE_COPY[plan.interval].allowance, { count: formatNumber(plan.grant) });
    const perMonth = plan.interval === 'year' ? storePricePerMonth(plan) : null;
    const yearly = plan.interval === 'year' ? [t('paywallOffer.billedYearly'), perMonth ? t('paywallOffer.aboutMonthly', { amount: perMonth }) : null] : [];
    const label = rawText([name, recommended && t('paywallOffer.recommended'), price, trial, grant, ...yearly, saving].filter(Boolean).join(', '));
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
        {saving ? <Text maxFontSizeMultiplier={0} style={styles.accent}>{saving}</Text> : null}
        {selected ? <Text maxFontSizeMultiplier={0} variant="caption" style={styles.accent}>{t('paywallOffer.selected')}</Text> : null}
    </Pressable>;
}

const sheets = themedStyles(p => {
    const c = offerColors(p);
    return {
        group: { gap: 4 },
        list: { gap: OFFER.gap },
        cadence: { flexDirection: 'row', gap: 8, borderRadius: OFFER.radius, borderWidth: OFFER.border, borderColor: c.outline, padding: 4 },
        segment: { flex: 1, minHeight: OFFER.target, borderRadius: OFFER.radius - 4, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
        segmentLabel: { textAlign: 'center' },
        segmentOn: { backgroundColor: c.accent },
        segmentOnInk: { color: c.ink, fontWeight: '700' },
        card: { minHeight: OFFER.target, gap: 4, padding: OFFER.inset, borderRadius: OFFER.radius, borderWidth: OFFER.border, borderColor: c.outline, backgroundColor: c.card },
        cardOn: { borderColor: c.accent, backgroundColor: c.selected },
        top: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
        name: { flexShrink: 1 },
        radio: { width: 22, height: 22, borderRadius: 11, borderWidth: OFFER.border, borderColor: c.outline, alignItems: 'center', justifyContent: 'center' },
        radioOn: { borderColor: c.accent },
        dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: c.accent },
        pill: { borderRadius: 999, backgroundColor: c.accent, paddingHorizontal: 10, paddingVertical: 2 },
        pillInk: { color: c.ink },
        fg: { color: c.fg },
        secondary: { color: c.secondary },
        accent: { color: c.accent },
    };
});
