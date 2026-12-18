import { Pressable, StyleSheet } from 'react-native';
import { Text } from '../ui';
import { OFFER } from './offerPalette';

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

// A paywall control in the fixed dark palette: 52pt for the primary action, 48pt for every other target.
export function OfferButton({ label, onPress, variant = 'secondary', disabled = false, expanded, testID, accessibilityRole = 'button' }: OfferButtonProps) {
    const primary = variant === 'primary';
    return <Pressable testID={testID} accessibilityRole={accessibilityRole} accessibilityLabel={label} accessibilityState={{ disabled, expanded }}
        disabled={disabled} onPress={disabled ? undefined : onPress}
        style={({ pressed }) => [styles.base, styles[variant], disabled && primary && styles.primaryOff, pressed && !disabled && styles.pressed]}>
        <Text maxFontSizeMultiplier={0} variant={primary ? 'bodyStrong' : 'callout'} style={[styles.label, primary ? (disabled ? styles.offInk : styles.primaryInk) : styles.plainInk,
            variant === 'link' && styles.linkInk]}>{label}</Text>
    </Pressable>;
}

const styles = StyleSheet.create({
    base: { minHeight: OFFER.target, minWidth: OFFER.target, justifyContent: 'center', alignItems: 'center', paddingHorizontal: OFFER.inset, borderRadius: OFFER.radius },
    primary: { minHeight: OFFER.cta, backgroundColor: OFFER.amber, alignSelf: 'stretch' },
    primaryOff: { backgroundColor: OFFER.disabledFill },
    secondary: { borderWidth: OFFER.border, borderColor: OFFER.outline, alignSelf: 'flex-start' },
    link: { paddingHorizontal: 8 },
    pressed: { opacity: 0.8 },
    label: { textAlign: 'center' },
    primaryInk: { color: OFFER.ink },
    offInk: { color: OFFER.secondary },
    plainInk: { color: OFFER.fg },
    linkInk: { color: OFFER.secondary, textDecorationLine: 'underline' },
});
