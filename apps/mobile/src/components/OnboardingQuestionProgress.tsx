import { Pressable, StyleSheet, Text, View } from 'react-native';

interface Props {
    step: number;
    total: number;
    onBack?: () => void;
}

export function OnboardingQuestionProgress({ step, total, onBack }: Props) {
    return (
        <View testID="onboarding-progress-header" style={styles.header}>
            <View style={styles.top}>
                {onBack ? (
                    <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} onPress={onBack} style={styles.back}>
                        <Text style={styles.backGlyph}>‹</Text>
                    </Pressable>
                ) : <View style={styles.backSlot} />}
                <Text testID="onboarding-progress-label" style={styles.label}>Question {step} of {total}</Text>
            </View>
            <View style={styles.progress} accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: total, now: step }}>
                {Array.from({ length: total }, (_, index) => (
                    <View key={index} testID={index < step ? 'onboarding-progress-on' : 'onboarding-progress-off'}
                        style={[styles.bar, index < step && styles.barOn]} />
                ))}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    header: { backgroundColor: '#ffffff', paddingHorizontal: 20, paddingBottom: 18 },
    top: { minHeight: 62, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    backSlot: { width: 48, height: 48 },
    back: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#d4d5d7', alignItems: 'center', justifyContent: 'center' },
    backGlyph: { color: '#050505', fontSize: 46, lineHeight: 46, marginTop: -6 },
    label: { color: '#4c4c52', fontSize: 17, lineHeight: 22 },
    progress: { flexDirection: 'row', gap: 10 },
    bar: { flex: 1, height: 5, borderRadius: 3, backgroundColor: '#e1e2e4' },
    barOn: { backgroundColor: '#0b7a66' },
});
