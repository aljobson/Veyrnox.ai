import { useWindowDimensions, Pressable, View } from 'react-native';
import type { PaidPlan, PlanCadence } from '../../billing/paidOffer';
import { isRecommendedPlan } from '../../lib/billing';
import { cadenceSaving, cadenceSavingLine, creationExamples, planName, storePricePerMonth } from '../../lib/creditOffers';
import { playSelection } from '../../lib/haptics';
import { formatNumber, t } from '../../lib/i18n';
import { rawText } from '../../lib/i18n/translate';
import { CADENCE_COPY, offeredCadences } from '../../lib/planCadence';
import { trialGrantLine } from '../../lib/trialCopy';
import { Text, themedStyles, useThemedStyles } from '../ui';
import { OFFER, offerColors } from './offerPalette';
import { PeriodSwitch } from './PeriodSwitch';
import { PlanPrice } from './PlanPrice';
import { TrialTimeline } from './TrialTimeline';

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

// One big price for the chosen plan, the billing period above it and Lite / Starter / Plus as short rows below. What a
// plan makes and what it leaves out are said once, for the chosen plan. The price is the store's own string, the credits
// are the server's grant, and a saving is worked out from the store's own prices. Choosing a row never charges.
export function PaidPlanCards({ plans, examples, publish, cadence, chosenId, disabled, onCadence, onChoose }: PaidPlanCardsProps) {
    const styles = useThemedStyles(sheets);
    const stack = useWindowDimensions().fontScale >= 1.6;
    const offered = offeredCadences(plans);
    const shown = plans.filter(p => p.interval === cadence)
        .sort((a, b) => Number(b.generationPlan === 'starter') - Number(a.generationPlan === 'starter'));
    const chosen = shown.find(p => p.id === chosenId) ?? null;
    return <View style={styles.list}>
        {offered.length > 1 ? <PeriodSwitch offered={offered} value={cadence} chosenId={chosenId} plans={plans} stack={stack} disabled={disabled} onChange={onCadence} /> : null}
        {chosen ? <PlanPrice name={planName(chosen.generationPlan)} plan={chosen} plans={plans} /> : null}
        <View accessibilityRole="radiogroup" accessibilityLabel={t('paywallOffer.plans')} style={styles.rows}>
            {shown.map(plan => <PlanRow key={plan.id} saving={cadenceSavingLine(cadenceSaving(plan, plans))} plan={plan} selected={plan.id === chosenId} disabled={disabled} stack={stack} onChoose={onChoose} />)}
        </View>
        {chosen ? <TrialTimeline plan={chosen} grant={t('credits.trial.grant')} /> : null}
        {chosen ? <View testID="plan-details" style={styles.details}>
            {examples ? exampleLines(chosen, examples).map(line =>
                <Text maxFontSizeMultiplier={0} key={line} variant="footnote" style={styles.fg}>{line}</Text>) : null}
            {chosen.interval === 'year' ? <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary}>{t('paywallOffer.billedYearly')}</Text> : null}
            <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary}>{t('paywallOffer.publishSeparate')}{publish ? ' · ' + t('paywallOffer.perMonth', { price: publish }) : ''}</Text>
        </View> : null}
    </View>;
}

function PlanRow({ saving, plan, selected, disabled, stack, onChoose }: { saving: string | null; plan: PaidPlan; selected: boolean; disabled: boolean; stack: boolean; onChoose: (id: string) => void }) {
    const styles = useThemedStyles(sheets);
    const name = planName(plan.generationPlan);
    const recommended = isRecommendedPlan(plan);
    const price = t(CADENCE_COPY[plan.interval].offerPrice, { price: plan.priceString });
    const trial = plan.trialDays === 3 ? [t('credits.trial.line'), trialGrantLine(plan)].join('. ') : '';
    const grant = t(CADENCE_COPY[plan.interval].allowance, { count: formatNumber(plan.grant) });
    const perMonth = plan.interval === 'year' ? storePricePerMonth(plan) : null;
    const yearly = plan.interval === 'year' ? [t('paywallOffer.billedYearly'), perMonth && t('creditsPage.yearlyMonthly', { amount: perMonth })] : [];
    const label = rawText([name, recommended && t('paywallOffer.recommended'), price, trial, grant, ...yearly, saving].filter(Boolean).join(', '));
    return <Pressable testID={`plan-${plan.id}`} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected, disabled }}
        disabled={disabled} onPress={() => { if (!selected) void playSelection(); onChoose(plan.id); }} style={[styles.row, selected && styles.rowOn]}>
        <View style={[styles.radio, selected && styles.radioOn]}>{selected ? <View style={styles.dot} /> : null}</View>
        <View style={[styles.words, stack && styles.wordsStacked]}>
            <View style={styles.about}>
                <View style={styles.top}>
                    <Text maxFontSizeMultiplier={0} variant="bodyStrong" style={styles.fg}>{name}</Text>
                    {recommended ? <View style={styles.badge}><Text maxFontSizeMultiplier={0} variant="caption" style={styles.badgeInk}>{t('paywallOffer.recommended')}</Text></View> : null}
                </View>
                <Text maxFontSizeMultiplier={0} variant="footnote" style={styles.secondary}>{grant}</Text>
            </View>
            <Text maxFontSizeMultiplier={0} variant="callout" style={styles.price}>{price}</Text>
        </View>
    </Pressable>;
}

const sheets = themedStyles(p => {
    const c = offerColors(p);
    return {
        list: { gap: 16 },
        rows: { gap: 8 },
        details: { gap: 4 },
        row: { minHeight: OFFER.target, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: OFFER.radius, borderWidth: OFFER.border, borderColor: c.outline, backgroundColor: c.card },
        rowOn: { borderColor: c.accent, backgroundColor: c.selected },
        words: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
        wordsStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 4 },
        about: { flexShrink: 1, flexGrow: 1, gap: 2 },
        top: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
        radio: { width: 22, height: 22, borderRadius: 11, borderWidth: OFFER.border, borderColor: c.outline, alignItems: 'center', justifyContent: 'center' },
        radioOn: { borderColor: c.accent },
        dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: c.accent },
        badge: { borderRadius: 999, backgroundColor: c.accent, paddingHorizontal: 8, paddingVertical: 2 },
        badgeInk: { color: c.ink },
        price: { flexShrink: 1, color: c.fg, fontVariant: ['tabular-nums'] },
        fg: { color: c.fg },
        secondary: { color: c.secondary },
    };
});
