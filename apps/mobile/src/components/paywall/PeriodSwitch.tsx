import { useLayoutEffect, useState } from 'react';
import { Animated, I18nManager, Pressable, View } from 'react-native';
import type { DisplayPackage, Interval } from '../../lib/billing';
import { cadenceLabel } from '../../lib/creditOffers';
import { playSelection } from '../../lib/haptics';
import { t } from '../../lib/i18n';
import { ds } from '../../theme';
import { FittedLines, Text, themedStyles, useThemedStyles } from '../ui';
import { useReducedMotion } from '../ui/useReducedMotion';
import { OFFER, offerColors } from './offerPalette';

const GAP = 8;
const PAD = 4;

interface PeriodSwitchProps {
    offered: readonly Interval[];
    value: Interval;
    chosenId: string | null;
    plans: readonly DisplayPackage[];
    stack: boolean;
    disabled: boolean;
    onChange: (next: Interval) => void;
}

/** Weekly / Monthly / Yearly. One pill slides to the chosen period; stacked for large text, each row fills in place. */
export function PeriodSwitch({ offered, value, chosenId, plans, stack, disabled, onChange }: PeriodSwitchProps) {
    const styles = useThemedStyles(sheets);
    const [width, setWidth] = useState(0);
    const chosen = offered.indexOf(value);
    // The light label waits for the pill: until then it would be light on the light background.
    const [arrived, setArrived] = useState(chosen);
    const segment = (width - 2 * (OFFER.border + PAD) - GAP * (offered.length - 1)) / offered.length;
    const slides = !stack && segment > 0;
    return <View accessibilityRole="radiogroup" accessibilityLabel={t('paywallOffer.billingPeriod')} onLayout={event => setWidth(event.nativeEvent.layout.width)}
        style={[styles.row, stack && { flexDirection: 'column' }]}>
        {slides ? <Pill index={chosen} width={segment} onArrive={setArrived} /> : null}
        {offered.map((option, index) => {
            const on = option === value;
            const label = cadenceLabel(option, chosenId, plans);
            const ink = on && (!slides || arrived === index) ? styles.inkOn : styles.ink;
            return <Pressable key={option} testID={`cadence-${option}`} accessibilityRole="radio" accessibilityLabel={label}
                accessibilityState={{ checked: on, disabled }} disabled={disabled} onPress={() => { if (!on) { void playSelection(); onChange(option); } }}
                style={[styles.segment, stack && { flex: 0 }, on && !slides && styles.pillFill]}>
                {stack ? <Text maxFontSizeMultiplier={0} variant="callout" style={[styles.label, ink]}>{label}</Text>
                    : <FittedLines label={cadenceLabel(option, chosenId, plans, '\n')} maxFontSizeMultiplier={0} variant="callout" style={ink} />}
            </Pressable>;
        })}
    </View>;
}

// Starts under the chosen period without moving; only a change of period slides it.
function Pill({ index, width, onArrive }: { index: number; width: number; onArrive: (index: number) => void }) {
    const styles = useThemedStyles(sheets);
    const reduced = useReducedMotion();
    const to = index * (width + GAP) * (I18nManager.isRTL ? -1 : 1);
    const [offset] = useState(() => new Animated.Value(to));
    useLayoutEffect(() => {
        if (reduced) { offset.setValue(to); onArrive(index); return; }
        const slide = Animated.timing(offset, { toValue: to, duration: ds.motion.state, useNativeDriver: true });
        slide.start(({ finished }) => { if (finished) onArrive(index); });
        return () => slide.stop();
    }, [index, offset, onArrive, reduced, to]);
    return <Animated.View pointerEvents="none" style={[styles.pill, styles.pillFill, { width, transform: [{ translateX: offset }] }]} />;
}

const sheets = themedStyles(p => {
    const c = offerColors(p);
    return {
        row: { flexDirection: 'row', gap: GAP, borderRadius: OFFER.radius, borderWidth: OFFER.border, borderColor: c.outline, padding: PAD },
        segment: { flex: 1, minHeight: OFFER.target, borderRadius: OFFER.radius - PAD, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 8 },
        pill: { position: 'absolute', top: PAD, bottom: PAD, start: PAD, borderRadius: OFFER.radius - PAD },
        pillFill: { backgroundColor: c.accent },
        label: { textAlign: 'center' },
        ink: { color: c.fg },
        inkOn: { color: c.ink, fontWeight: '700' },
    };
});
