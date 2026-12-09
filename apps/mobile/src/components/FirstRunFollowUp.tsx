import { ScrollView, View } from 'react-native';
import { Stack } from 'expo-router';
import { choiceHue, followUpOptions, type FollowUpQuestion } from '../lib/firstRunChoices';
import { t } from '../lib/i18n';
import { rawText } from '../lib/i18n/translate';
import { useAnnouncement } from '../lib/useAnnouncement';
import { useOptionalSafeAreaInsets } from '../lib/safeArea';
import { ds } from '../theme';
import { Button, Text, themedStyles, useThemedStyles } from './ui';
import { OnboardingChoice } from './OnboardingChoice';
import { OnboardingQuestionProgress } from './OnboardingQuestionProgress';

interface Props {
    readonly question: FollowUpQuestion;
    readonly step: number;
    readonly total: number;
    readonly busy?: boolean;
    onAnswer(value: string): void;
    onBack(): void;
}

// The questions after the first-run goal: who the person is, then where their work will be posted. Each answer moves on
// at once; Skip records "skipped" so the flow never stalls on a question someone does not want to answer.
export function FirstRunFollowUp({ question, step, total, busy = false, onAnswer, onBack }: Props) {
    const styles = useThemedStyles(sheets);
    const insets = useOptionalSafeAreaInsets();
    const title = question === 'role' ? t('onboarding.role.title') : t('onboarding.destination.title');
    useAnnouncement(rawText(title), { everywhere: true });
    return <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
        <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
        <OnboardingQuestionProgress step={step} total={total} busy={busy} onBack={onBack} />
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <Text variant="title1" accessibilityRole="header">{title}</Text>
            <Text tone="secondary">{t('create.firstRun.personalise')}</Text>
            <View style={styles.list}>
                {followUpOptions(question).map((option, index) => <OnboardingChoice key={option.value} label={option.label} icon={option.icon}
                    tone={choiceHue(index)} index={index} layout="row" role="button" disabled={busy} onPress={() => onAnswer(option.value)} />)}
            </View>
            <Button variant="tertiary" label={t('create.firstGoal.skip')} disabled={busy} onPress={() => onAnswer('skipped')} />
        </ScrollView>
    </View>;
}

const sheets = themedStyles(p => ({
    screen: { flex: 1, backgroundColor: p.bg },
    body: { flexGrow: 1, width: '100%', maxWidth: 720, alignSelf: 'center', padding: ds.space.gutter, paddingTop: ds.space.xxxl, gap: ds.space.lg },
    list: { gap: ds.space.md },
}));
