import { View } from 'react-native';
import { t } from '../lib/i18n';
import { ds } from '../theme';
import { Button, Text, themedStyles, useThemedStyles } from './ui';

interface Props {
    readonly intro?: boolean;
    readonly step: number;
    readonly total: number;
    readonly busy?: boolean;
    readonly onBack?: () => void;
}

// The row above every pre-sign-in question: Back (when there is somewhere to go back to), "Question n of total" and one bar segment per question.
export function OnboardingQuestionProgress({ step, total, intro, busy = false, onBack }: Props) {
    const styles = useThemedStyles(sheets);
    return <View testID="onboarding-progress-header" style={styles.header}>
        <View style={styles.top}>
            {onBack ? <Button variant="tertiary" size="sm" icon="arrowLeft" label={t('onboarding.back')} disabled={busy} onPress={onBack} /> : <View />}
            <Text testID="onboarding-progress-label" variant="footnote" tone="secondary" numberOfLines={2} style={styles.label}>{t(intro ? 'onboarding.intro.step' : 'onboarding.progress', { current: step, total })}</Text>
        </View>
        <View style={styles.progress} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {Array.from({ length: total }, (_, index) => index < step
                ? <View key={index} testID="onboarding-progress-on" style={[styles.bar, styles.barOn]} />
                : <View key={index} testID="onboarding-progress-off" style={styles.bar} />)}
        </View>
    </View>;
}

const sheets = themedStyles(p => ({
    header: { backgroundColor: p.bg, zIndex: 1, paddingBottom: ds.space.sm, paddingHorizontal: ds.space.gutter },
    top: { minHeight: 52, alignSelf: 'stretch', gap: ds.space.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    label: { flexShrink: 1, textAlign: 'right' },
    progress: { flexDirection: 'row', gap: ds.space.sm },
    bar: { flex: 1, height: 4, borderRadius: ds.radius.pill, backgroundColor: p.borderSubtle },
    barOn: { backgroundColor: p.accent },
}));
