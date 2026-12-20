import { useState } from 'react';
import { GoalImageExample } from './GoalImageExample';
import { ActivityIndicator, I18nManager, ScrollView, View } from 'react-native';
import { Stack } from 'expo-router';
import { JOURNEY_STEPS, ONE_QUESTION_CHOICES, type OneQuestionChoice, type OneQuestionGoal } from '../lib/firstProfile';
import { FIRST_RUN_CLOSING_SHOWCASE_CLIP } from '../lib/firstRunShowcaseClips';
import { t } from '../lib/i18n';
import { rawText } from '../lib/i18n/translate';
import { useAnnouncement } from '../lib/useAnnouncement';
import { useOptionalSafeAreaInsets } from '../lib/safeArea';
import type { MenuIcon } from '../lib/menuIcons';
import { ds } from '../theme';
import { Button, Icon, Text, themedStyles, useThemedStyles } from './ui';
import { OnboardingChoice } from './OnboardingChoice';
import { GoalPreviewStage } from './GoalPreviewStage';
import { OnboardingQuestionProgress } from './OnboardingQuestionProgress';

const LABEL: Record<OneQuestionChoice | 'publish', () => string> = {
    publish: () => t('create.firstGoal.publish'),
    image: () => t('create.firstGoal.image'), video: () => t('create.firstGoal.video'), audio: () => t('create.firstGoal.audio'),
    'edit-video': () => t('create.firstGoal.editVideo'), 'edit-music': () => t('create.firstGoal.editMusic'),
};
// Owner-accepted release palette. Keep these five coloured choices stable unless the owner approves a redesign.
const GOAL_CHOICE_HUE = { image: 'rose', video: 'iris', audio: 'sky', 'edit-video': 'mint', 'edit-music': 'amber' } as const;
export const GOAL_CHOICE_ICON = { image: 'image', video: 'video', audio: 'audio', 'edit-video': 'film', 'edit-music': 'waveform' } as const satisfies Record<OneQuestionChoice, MenuIcon>;
const STEP = { make: () => t('create.firstRun.journey.make'), edit: () => t('create.firstRun.journey.edit'), share: () => t('create.firstRun.journey.share') };

export function FirstRunQuestion({ loading = false, busy = false, progress, onAnswer, onBrowse, onExisting }: {
    loading?: boolean; busy?: boolean; progress?: { step: number; total: number }; onAnswer: (goal: OneQuestionGoal, choice?: OneQuestionChoice) => void; onBrowse?: () => void; onExisting?: () => void;
}) {
    const styles = useThemedStyles(sheets);
    const insets = useOptionalSafeAreaInsets();
    useAnnouncement(loading ? null : rawText(t('create.firstRun.makeTitle')), { everywhere: true });
    const [selection, select] = useState<{goal: OneQuestionGoal; choice: OneQuestionChoice | 'publish'} | null>(null);
    const [focusedChoice, setFocusedChoice] = useState<OneQuestionChoice | null>(null);
    if (!loading && selection) {
        const { goal, choice } = selection;
        return <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
            <OnboardingQuestionProgress step={2} total={3} busy={busy} />
            <ScrollView contentContainerStyle={styles.body}>
                <Text maxFontSizeMultiplier={0} variant="title1" accessibilityRole="header">{LABEL[choice]()}</Text>
                <GoalPreviewStage firstRun hideCredits={choice === 'audio'} selectedChoice={choice === 'publish' ? null : choice} lockedClipId={choice === 'publish' ? FIRST_RUN_CLOSING_SHOWCASE_CLIP.id : undefined} />
                {goal === 'image' ? <GoalImageExample /> : null}
                <Text maxFontSizeMultiplier={0}>{goal === 'publish' ? t('paywallOffer.publishSeparate') : goal === 'edit' ? t('create.firstGoal.edit') : onExisting ? t('tryCreate.next') : t('create.firstRun.journey.title')}</Text>
                <Button label={LABEL[choice]()} disabled={busy} onPress={() => onAnswer(goal, choice === 'publish' ? undefined : choice)} />
                <Button variant="tertiary" label={t('preview.back')} disabled={busy} onPress={() => select(null)} />
            </ScrollView>
        </View>;
    }
    return <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
        <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
        {progress && !loading ? <OnboardingQuestionProgress step={progress.step} total={progress.total} busy={busy} /> : null}
        {loading ? <View style={styles.loading} accessible accessibilityRole="progressbar" accessibilityLabel={rawText(t('common.loading'))}>
            <ActivityIndicator /><Text maxFontSizeMultiplier={0} tone="secondary">{t('common.loading')}</Text>
        </View> : <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {/* Restored from e321076f9: show real AI showcase examples on the first question screen. */}
            <GoalPreviewStage firstRun selectedChoice={focusedChoice} />
            <Text maxFontSizeMultiplier={0} variant="title1" accessibilityRole="header" style={styles.title}>{t('create.firstRun.makeTitle')}</Text>
            <Text maxFontSizeMultiplier={0} tone="secondary" style={styles.text}>{t('create.firstRun.personalise')}</Text>
            <View testID="first-run-journey" accessible accessibilityLabel={[t('create.firstRun.journey.title'), ...JOURNEY_STEPS.map(step => STEP[step]())].map(rawText).join(', ')} style={styles.journey}>
                <Text maxFontSizeMultiplier={0} variant="footnote" tone="secondary">{t('create.firstRun.journey.title')}</Text>
                <View style={styles.steps}>
                    {JOURNEY_STEPS.map((step, index) => <View key={step} style={styles.step}>
                        {index > 0 ? <View style={styles.arrow}><Icon name="arrowRight" size={16} tone="tertiary" /></View> : null}
                        <View style={styles.pill}><Text maxFontSizeMultiplier={0} variant="footnote" tone="primary">{STEP[step]()}</Text></View>
                    </View>)}
                </View>
            </View>
            <View style={styles.list}>
                {ONE_QUESTION_CHOICES.map((choice, index) => <OnboardingChoice key={choice.id} label={LABEL[choice.id]()} icon={GOAL_CHOICE_ICON[choice.id]} tone={GOAL_CHOICE_HUE[choice.id]} index={index}
                    layout="row" role="button" disabled={busy} onFocus={() => setFocusedChoice(choice.id)} onBlur={() => setFocusedChoice(current => (current === choice.id ? null : current))}
                    onPress={() => select({ goal: choice.goal, choice: choice.id })} />)}
                <OnboardingChoice label={LABEL.publish()} icon="shareNetwork" tone="sky" index={5} layout="row" role="button" disabled={busy}
                    onPress={() => select({ goal: 'publish', choice: 'publish' })} />
            </View>
            <Button variant="tertiary" label={t('create.firstGoal.skip')} disabled={busy} onPress={() => onAnswer('skipped')} />
            {onBrowse ? <Button variant="secondary" label={t('onboarding.preview')} accessibilityHint={rawText(t('preview.browseHint'))} disabled={busy} onPress={onBrowse} /> : null}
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
    journey: { alignItems: 'center', gap: ds.space.sm },
    steps: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: ds.space.sm },
    step: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm },
    arrow: { transform: [{ scaleX: I18nManager.isRTL ? -1 : 1 }] },
    pill: { borderWidth: 1, borderColor: p.borderStrong, borderRadius: ds.radius.pill, paddingHorizontal: ds.space.md, paddingVertical: ds.space.xs },
}));
