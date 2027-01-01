import { scheduleIntroFocus } from './introFocus';
import { type ComponentRef, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { BackHandler, ScrollView, View } from 'react-native';
import { Stack, useFocusEffect } from 'expo-router';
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

// Long enough to see the tick.
const ANSWER_HOLD_MS = 220;
// A question takes taps this long after it opens, so the second half of a double tap on the page before is not its answer.
const QUESTION_SETTLE_MS = 300;

// The questions after the goal. Tapping an answer saves it, shows its tick for a moment and moves on; the last one finishes.
export function IntroSteps({ draft, busy, error, change, finish, skip }: {
    draft: IntroDraft; busy: boolean; error?: string; change(next: IntroDraft): void; finish(answers: IntroDraft): void; skip(): void;
}) {
    const { step, choice } = draft;
    const total = choice === 'video' ? 3 : 2;
    const title = step === 1 ? t('onboarding.role.title') : step === 2 ? t('onboarding.intro.where') : t('onboarding.intro.video');
    const field = step === 1 ? 'role' : step === 2 ? 'destination' : 'preset';
    const options = step === 1 ? FIRST_ROLES : step === 2 ? FIRST_DESTINATIONS : presets;
    const heading = useRef<ComponentRef<typeof View>>(null);
    const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
    useAnnouncement(rawText(t('onboarding.intro.step', { current: step, total }) + '. ' + title), { everywhere: true, onMount: true });
    const hop = useRef<ReturnType<typeof setTimeout> | null>(null);
    const cancelHop = () => { if (hop.current) clearTimeout(hop.current); hop.current = null; };
    // Runs on leaving and when another screen opens on top, so a late move never replaces that screen.
    useFocusEffect(useCallback(() => () => { if (hop.current) clearTimeout(hop.current); hop.current = null; }, []));
    const settled = useRef(false);
    useLayoutEffect(() => {
        settled.current = false;
        const timer = setTimeout(() => { settled.current = true; }, QUESTION_SETTLE_MS);
        return () => clearTimeout(timer);
    }, [step]);
    const advance = (answers: IntroDraft) => { cancelHop(); if (step === total) finish(answers); else change({ ...answers, step: step + 1 }); };
    const choose = (value: typeof options[number]) => {
        if (busy || hop.current || !settled.current) return;
        const answers: IntroDraft = { ...draft, [field]: value };
        change(answers);
        hop.current = setTimeout(() => advance(answers), ANSWER_HOLD_MS);
    };
    const back = () => { if (busy) return; cancelHop(); change({ ...draft, step: step - 1 }); };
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
            <View style={{ gap: 8 }}>
                {options.map((value, index) => {
                    const aspect = defaultAspectFor(value);
                    const label = value in DESTINATION_LABEL ? DESTINATION_LABEL[value as keyof typeof DESTINATION_LABEL]() + (aspect ? ' · ' + aspect : '')
                        : optionLabels[value as typeof FIRST_ROLES[number] | typeof presets[number]]();
                    return <OnboardingChoice key={value} index={index} label={label} selected={draft[field] === value} layout="row" tone={choiceHue(index)} icon="sparkle"
                        role="button" restoreFocus={draft[field] === value} intro disabled={busy} onPress={() => choose(value)} />;
                })}
            </View>
            {error ? <Text accessibilityRole="alert">{error}</Text> : null}
            {error && selected ? <Button disabled={busy} label={t('recovery.retry')} onPress={() => advance(draft)} /> : null}
            <Button variant="tertiary" label={t('create.firstGoal.skip')} disabled={busy} onPress={() => { if (!settled.current) return; cancelHop(); skip(); }} />
        </ScrollView>
    </View>;
}
