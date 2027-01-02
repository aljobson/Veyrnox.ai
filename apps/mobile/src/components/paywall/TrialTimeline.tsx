import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { reminderPossible, trialDate } from '../../billing/trialReminder';
import type { DisplayPackage, Interval } from '../../lib/billing';
import { formatNumber, t } from '../../lib/i18n';
import { CADENCE_COPY } from '../../lib/planCadence';
import { Text, themedStyles, useThemedStyles } from '../ui';
import { offerColors } from './offerPalette';

const DAY_MS = 86_400_000;

interface TrialTimelineProps {
    plan: Pick<DisplayPackage, 'trialCredits' | 'trialDays' | 'priceString'> & { readonly interval: Interval };
    /** What starts on the day of the charge, for a plan that grants credits. */
    grant?: string;
}

/** The free trial day by day, for a plan the store really offers one on. The reminder is named only if it can be sent. */
export function TrialTimeline({ plan, grant }: TrialTimelineProps) {
    const styles = useThemedStyles(sheets);
    const [reminds, setReminds] = useState(false);
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        let live = true;
        const read = () => { void reminderPossible().then(possible => { if (live) setReminds(possible); }); };
        read();
        // The page can stay open overnight, and notifications can be switched off meanwhile.
        const sub = AppState.addEventListener('change', state => { if (state === 'active') { setNow(Date.now()); read(); } });
        return () => { live = false; sub.remove(); };
    }, []);
    if (!plan.trialDays) return null;
    const price = t(CADENCE_COPY[plan.interval].offerPrice, { price: plan.priceString });
    const credits = plan.trialCredits ? t('credits.trial.starter', { count: formatNumber(plan.trialCredits) }) : null;
    const steps = [
        { id: 'today', day: t('paywallOffer.trialToday'), lines: [t('paywallOffer.trialTodayBody', { days: formatNumber(plan.trialDays) }), credits] },
        ...(reminds ? [{ id: 'reminder', day: t('paywallOffer.trialTomorrow'), lines: [t('paywallOffer.trialReminder')] }] : []),
        { id: 'charge', day: trialDate(now + plan.trialDays * DAY_MS), lines: [t('paywallOffer.trialCharge', { price }), grant] },
    ];
    return <View testID="trial-timeline" style={styles.list}>
        <Text maxFontSizeMultiplier={0} variant="bodyStrong" accessibilityRole="header" style={styles.fg}>{t('paywallOffer.trialTitle')}</Text>
        {steps.map((step, index) => <View key={step.id} testID={`trial-${step.id}`} accessible style={styles.step}>
            <View style={styles.rail}>
                <View style={[styles.dot, index === 0 && styles.dotOn]} />
                {index < steps.length - 1 ? <View style={styles.line} /> : null}
            </View>
            <View style={styles.copy}>
                <Text maxFontSizeMultiplier={0} variant="bodyStrong" style={styles.fg}>{step.day}</Text>
                {step.lines.map(line => line ? <Text maxFontSizeMultiplier={0} key={line} variant="callout" style={styles.secondary}>{line}</Text> : null)}
            </View>
        </View>)}
    </View>;
}

const sheets = themedStyles(p => {
    const c = offerColors(p);
    return {
        list: { gap: 4 },
        step: { flexDirection: 'row', gap: 12 },
        rail: { width: 14, alignItems: 'center', paddingTop: 5 },
        dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: c.accent },
        dotOn: { backgroundColor: c.accent },
        line: { flex: 1, width: 2, marginTop: 4, backgroundColor: c.outline },
        copy: { flex: 1, paddingBottom: 12 },
        fg: { color: c.fg },
        secondary: { color: c.secondary },
    };
});
