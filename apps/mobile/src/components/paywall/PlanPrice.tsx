import { useLayoutEffect, useRef, useState } from 'react';
import { Animated, useWindowDimensions, View, type ColorValue } from 'react-native';
import type { DisplayPackage, Interval } from '../../lib/billing';
import { cadenceSaving, cadenceSavingLine, storePricePerMonth } from '../../lib/creditOffers';
import { isRtlLocale, t } from '../../lib/i18n';
import { CADENCE_COPY } from '../../lib/planCadence';
import { ds } from '../../theme';
import { Text, themedStyles, useThemedStyles } from '../ui';
import { useReducedMotion } from '../ui/useReducedMotion';
import { offerColors } from './offerPalette';

const ROLL_PT = 14;
const SMALLEST_PRICE_SCALE = 0.4;
const LARGE_TEXT = 1.6;

/** The store's price as the biggest words, with its renewal period small beside it in the order each language uses.
 *  At large text sizes each part has a line of its own, because a shared line would split the amount between digits. */
export function StorePrice({ price, interval, size = 'display', ink }: { price: string; interval: Interval; size?: 'display' | 'title1' | 'title2'; ink?: ColorValue }) {
    const styles = useThemedStyles(sheets);
    const stack = useWindowDimensions().fontScale >= LARGE_TEXT;
    const whole = t(CADENCE_COPY[interval].offerPrice, { price });
    // Right-to-left text holds the price between two invisible marks. They stay with the big price, because an iPhone
    // gives the whole line the height of its first run: a small mark there cuts the top off the price.
    const amountText = isRtlLocale() ? `\u2068${price}\u2069` : price;
    const at = whole.indexOf(amountText);
    const parts = at < 0 ? ['', whole, ''] : [whole.slice(0, at), amountText, whole.slice(at + amountText.length)];
    const period = [styles.period, ink ? { color: ink } : null], amount = [styles.price, ink ? { color: ink } : null];
    const fitted = { maxFontSizeMultiplier: 0, numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: SMALLEST_PRICE_SCALE } as const;
    if (stack) return <View accessible accessibilityRole="text" accessibilityLabel={whole}>
        {parts.map((part, index) => part.trim() ? <Text key={index} {...fitted} variant={index === 1 ? size : 'callout'} style={index === 1 ? amount : period}>{part.trim()}</Text> : null)}
    </View>;
    return <Text variant={size} accessibilityRole="text" {...fitted} style={amount}>
        {parts[0] ? <Text maxFontSizeMultiplier={0} variant="callout" style={period}>{parts[0]}</Text> : null}
        {parts[1]}
        {parts[2] ? <Text maxFontSizeMultiplier={0} variant="callout" style={period}>{parts[2]}</Text> : null}
    </Text>;
}

// A new price rolls into place once. The first price, and every price with Reduce Motion on, is simply there.
function useRoll(price: string): Animated.Value {
    const [progress] = useState(() => new Animated.Value(1));
    const reduced = useReducedMotion();
    const shown = useRef(price);
    useLayoutEffect(() => {
        if (shown.current === price) return;
        shown.current = price;
        if (reduced) { progress.setValue(1); return; }
        progress.setValue(0);
        const roll = Animated.timing(progress, { toValue: 1, duration: ds.motion.state, useNativeDriver: true });
        roll.start();
        return () => roll.stop();
    }, [price, reduced, progress]);
    return progress;
}

/** The one big thing on a plan screen: what the chosen plan costs, when it renews, and what a longer period saves. */
export function PlanPrice({ name, plan, plans }: { name?: string; plan: DisplayPackage & { readonly interval: Interval }; plans: readonly DisplayPackage[] }) {
    const styles = useThemedStyles(sheets);
    const progress = useRoll(plan.priceString);
    const perMonth = plan.interval === 'year' ? storePricePerMonth(plan) : null;
    const saving = cadenceSavingLine(cadenceSaving(plan, plans));
    return <View testID="plan-price" style={styles.block}>
        {name ? <Text maxFontSizeMultiplier={0} variant="bodyStrong" style={styles.fg}>{name}</Text> : null}
        <Animated.View style={{ opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [ROLL_PT, 0] }) }] }}>
            <StorePrice price={plan.priceString} interval={plan.interval} />
        </Animated.View>
        {perMonth ? <Text maxFontSizeMultiplier={0} variant="callout" style={styles.period}>{t('creditsPage.yearlyMonthly', { amount: perMonth })}</Text> : null}
        {saving ? <Text maxFontSizeMultiplier={0} variant="callout" style={styles.accent}>{saving}</Text> : null}
    </View>;
}

/** Holds the price's place while the store answers, so the page does not jump when it does. */
export function PricePlaceholder() {
    const styles = useThemedStyles(sheets);
    return <View testID="price-placeholder" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.placeholder} />;
}

const sheets = themedStyles(p => {
    const c = offerColors(p);
    return {
        block: { gap: 2 },
        price: { color: c.fg, fontVariant: ['tabular-nums'] },
        period: { color: c.secondary },
        fg: { color: c.fg },
        accent: { color: c.accent },
        placeholder: { height: 40, width: '60%', borderRadius: ds.radius.sm, backgroundColor: c.disabledFill },
    };
});
