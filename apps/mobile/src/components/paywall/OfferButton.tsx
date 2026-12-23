import { Pressable } from 'react-native';
import { Text, themedStyles, useThemedStyles } from '../ui';
import { OFFER, offerColors } from './offerPalette';

type Variant = 'primary' | 'secondary' | 'link';

interface OfferButtonProps {
    label: string;
    onPress: () => void;
    variant?: Variant;
    disabled?: boolean;
    expanded?: boolean;
    testID?: string;
    accessibilityRole?: 'button' | 'link';
}

// A paywall control: 52pt for the primary action, 48pt for every other target.
export function OfferButton({ label, onPress, variant = 'secondary', disabled = false, expanded, testID, accessibilityRole = 'button' }: OfferButtonProps) {
    const styles = useThemedStyles(sheets);
    const primary = variant === 'primary';
    return <Pressable testID={testID} accessibilityRole={accessibilityRole} accessibilityLabel={label} accessibilityState={{ disabled, expanded }}
        disabled={disabled} onPress={disabled ? undefined : onPress}
        style={({ pressed }) => [styles.base, styles[variant], disabled && primary && styles.primaryOff, pressed && !disabled && styles.pressed]}>
        <Text maxFontSizeMultiplier={0} variant={primary ? 'bodyStrong' : 'callout'} style={[styles.label, primary ? (disabled ? styles.offInk : styles.primaryInk) : styles.plainInk,
            variant === 'link' && styles.linkInk]}>{label}</Text>
    </Pressable>;
}

const sheets = themedStyles(p => {
    const c = offerColors(p);
    return {
        base: { minHeight: OFFER.target, minWidth: OFFER.target, justifyContent: 'center', alignItems: 'center', paddingHorizontal: OFFER.inset, borderRadius: OFFER.radius },
        primary: { minHeight: OFFER.cta, backgroundColor: c.accent, alignSelf: 'stretch' },
        primaryOff: { backgroundColor: c.disabledFill },
        secondary: { borderWidth: OFFER.border, borderColor: c.outline, alignSelf: 'flex-start' },
        link: { paddingHorizontal: 8 },
        pressed: { opacity: 0.8 },
        label: { textAlign: 'center' },
        primaryInk: { color: c.ink },
        offInk: { color: c.secondary },
        plainInk: { color: c.fg },
        linkInk: { color: c.secondary, textDecorationLine: 'underline' },
    };
});
