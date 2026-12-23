import { scheduleIntroFocus } from './introFocus';
import { type ComponentRef, useEffect, useRef } from 'react';
import { BackHandler, ScrollView, View } from 'react-native';
import { Stack } from 'expo-router';
import { defaultAspectFor, FIRST_DESTINATIONS, FIRST_ROLES } from '../lib/firstProfile';
import { choiceHue, DESTINATION_LABEL } from '../lib/firstRunChoices';
import { FIRST_RUN_CLOSING_SHOWCASE_CLIP } from '../lib/firstRunShowcaseClips';
import { presets, type IntroDraft } from '../lib/introDraft';
import { t } from '../lib/i18n';
import { rawText } from '../lib/i18n/translate';
import { useAnnouncement } from '../lib/useAnnouncement';
import { OnboardingQuestionProgress } from './OnboardingQuestionProgress';
import { GoalPreviewStage } from './GoalPreviewStage';
import { Button, Text } from './ui';
import { OnboardingChoice } from './OnboardingChoice';

const optionLabels = {
    creator: () => t('onboarding.intro.creator'),
    business: () => t('onboarding.intro.business'),
    pro: () => t('onboarding.intro.pro'),
    hobbyist: () => t('onboarding.intro.hobbyist'),
    beginner: () => t('onboarding.intro.beginner'),
    story: () => t('onboarding.intro.story'),
    product: () => t('onboarding.intro.product'),
    how: () => t('onboarding.intro.how'),
    other: () => t('onboarding.intro.other'),
};

export function IntroSteps({ draft, busy, error, change, finish, skip }: {
    draft: IntroDraft; busy: boolean; error?: string; change(next: IntroDraft): void; finish(): void; skip(): void;
}) {
    const { step, choice } = draft;
    const total = choice === 'video' ? 3 : 2;
    const title = step === 1 ? t('onboarding.role.title') : step === 2 ? t('onboarding.intro.where') : t('onboarding.intro.video');
    const field = step === 1 ? 'role' : step === 2 ? 'destination' : 'preset';
    const options = step === 1 ? FIRST_ROLES : step === 2 ? FIRST_DESTINATIONS : presets;
    const heading = useRef<ComponentRef<typeof View>>(null);
    const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
    useAnnouncement(rawText(t('onboarding.intro.step', { current: step, total }) + '. ' + title), { everywhere: true, onMount: true });
    const back = () => { if (!busy) change({ ...draft, step: step - 1 }); };
    useEffect(() => {
        const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
        return () => listener.remove();
    });
    useEffect(() => { scroll.current?.scrollTo?.({ y: 0, animated: false }); }, [step]);
    const selected = draft[field];
    useEffect(() => {
        if (!selected) return scheduleIntroFocus(heading);
    }, [step, selected]);
    return <View style={{ flex: 1 }} onAccessibilityEscape={back}>
        <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
        <OnboardingQuestionProgress step={step} total={total} busy={busy} onBack={back} intro />
        <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, gap: 12, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
            <GoalPreviewStage firstRun selectedChoice={choice === 'publish' ? null : choice} hideCredits={choice === 'audio'}
                lockedClipId={choice === 'publish' ? FIRST_RUN_CLOSING_SHOWCASE_CLIP.id : undefined} />
            <View key={step} ref={heading} accessible accessibilityRole="header" accessibilityLabel={title}>
                <Text variant="title1">{title}</Text>
            </View>
            <View accessibilityRole="radiogroup" accessibilityLabel={title} style={{ gap: 8 }}>
                {options.map((value, index) => {
                    const aspect = defaultAspectFor(value);
                    const label = value in DESTINATION_LABEL ? DESTINATION_LABEL[value as keyof typeof DESTINATION_LABEL]() + (aspect ? ' · ' + aspect : '')
                        : optionLabels[value as typeof FIRST_ROLES[number] | typeof presets[number]]();
                    return <OnboardingChoice key={value} index={index} label={label} selected={draft[field] === value} layout="row" tone={choiceHue(index)} icon="sparkle"
                        restoreFocus={draft[field] === value} intro disabled={busy} onPress={() => change({ ...draft, [field]: value })} />;
                })}
            </View>
            {error ? <Text accessibilityRole="alert">{error}</Text> : null}
            <Button disabled={busy || !draft[field]} label={error ? t('recovery.retry') : t('vibe.language.continue')}
                onPress={() => { if (busy || !draft[field]) return; if (step === total) finish(); else change({ ...draft, step: step + 1 }); }} />
            <Button variant="tertiary" label={t('create.firstGoal.skip')} disabled={busy} onPress={skip} />
        </ScrollView>
    </View>;
}
