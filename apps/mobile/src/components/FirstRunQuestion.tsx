import { ActivityIndicator, ScrollView, View } from 'react-native';
import { Stack } from 'expo-router';
import { ONE_QUESTION_GOALS, type OneQuestionGoal } from '../lib/firstProfile';
import { t } from '../lib/i18n';
import { rawText } from '../lib/i18n/translate';
import { useAnnouncement } from '../lib/useAnnouncement';
import { useOptionalSafeAreaInsets } from '../lib/safeArea';
import { ds } from '../theme';
import { Button, Text, themedStyles, useThemedStyles } from './ui';
import { OnboardingChoice } from './OnboardingChoice';
import { GoalPreviewStage } from './GoalPreviewStage';
import { OnboardingQuestionProgress } from './OnboardingQuestionProgress';

const LABEL = { image: () => t('create.firstGoal.image'), video: () => t('create.firstGoal.video'), audio: () => t('create.firstGoal.audio'), edit: () => t('create.firstGoal.edit') };
const ICON = { image: 'image', video: 'video', audio: 'audio', edit: 'scissors' } as const;
const HUE = { image: 'rose', video: 'iris', audio: 'sky', edit: 'mint' } as const;

export function FirstRunQuestion({ loading = false, busy = false, progress, onAnswer, onExisting }: {
    loading?: boolean; busy?: boolean; progress?: { step: number; total: number }; onAnswer: (goal: OneQuestionGoal) => void; onExisting?: () => void;
}) {
    const styles = useThemedStyles(sheets);
    const insets = useOptionalSafeAreaInsets();
    useAnnouncement(loading ? null : rawText(t('create.firstRun.makeTitle')), { everywhere: true });
    return <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
        <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
        {progress && !loading ? <OnboardingQuestionProgress step={progress.step} total={progress.total} busy={busy} /> : null}
        {loading ? <View style={styles.loading} accessible accessibilityRole="progressbar" accessibilityLabel={rawText(t('common.loading'))}>
            <ActivityIndicator /><Text tone="secondary">{t('common.loading')}</Text>
        </View> : <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            <GoalPreviewStage />
            <Text variant="title1" accessibilityRole="header" style={styles.title}>{t('create.firstRun.makeTitle')}</Text>
            <Text tone="secondary" style={styles.text}>{t('create.firstRun.personalise')}</Text>
            <View style={styles.list}>
                {ONE_QUESTION_GOALS.map((goal, index) => <OnboardingChoice key={goal} label={LABEL[goal]()} icon={ICON[goal]} tone={HUE[goal]} index={index}
                    layout="row" role="button" disabled={busy} onPress={() => onAnswer(goal)} />)}
            </View>
            <Button variant="tertiary" label={t('create.firstGoal.skip')} disabled={busy} onPress={() => onAnswer('skipped')} />
            {onExisting ? <Button variant="tertiary" label={t('onboarding.existing')} disabled={busy} onPress={onExisting} /> : null}
        </ScrollView>}
    </View>;
}
const sheets = themedStyles(p => ({
    screen: { flex: 1, backgroundColor: p.bg },
    loading: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: ds.space.md },
    body: { flexGrow: 1, justifyContent: 'center', width: '100%', maxWidth: 720, alignSelf: 'center', padding: ds.space.gutter, gap: ds.space.lg },
    text: { textAlign: 'center' },
    title: { textAlign: 'center' },
    list: { gap: ds.space.md },
}));
