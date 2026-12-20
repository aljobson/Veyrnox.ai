import { type ComponentRef, useEffect, useRef } from 'react';
import { BackHandler, ScrollView, View } from 'react-native';
import { Stack } from 'expo-router';
import { defaultAspectFor, FIRST_DESTINATIONS, FIRST_ROLES } from '../lib/firstProfile';
import { DESTINATION_LABEL } from '../lib/firstRunChoices';
import { FIRST_RUN_CLOSING_SHOWCASE_CLIP } from '../lib/firstRunShowcaseClips';
import { presets, type IntroDraft } from '../lib/introDraft';
import { t } from '../lib/i18n';
import { rawText } from '../lib/i18n/translate';
import { useAnnouncement } from '../lib/useAnnouncement';
import { OnboardingQuestionProgress } from './OnboardingQuestionProgress';
import { GoalPreviewStage } from './GoalPreviewStage';
import { Button, Text } from './ui';
import { OnboardingChoice } from './OnboardingChoice';

export function IntroSteps({ draft, busy, error, change, finish, skip }: {
    draft: IntroDraft; busy: boolean; error?: string; change(next: IntroDraft): void; finish(): void; skip(): void;
}) {
    const { step, choice } = draft;
    const total = choice === 'video' ? 3 : 2;
    const title = step === 1 ? t('onboarding.role.title') : step === 2 ? t('intro.where') : t('intro.video');
    const field = step === 1 ? 'role' : step === 2 ? 'destination' : 'preset';
    const options = step === 1 ? FIRST_ROLES : step === 2 ? FIRST_DESTINATIONS : presets;
    const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
    useAnnouncement(rawText(t('intro.step', { current: step, total }) + '. ' + title), { everywhere: true, onMount: true });
    const back = () => { if (!busy) change({ ...draft, step: step - 1 }); };
    useEffect(() => {
        const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
        return () => listener.remove();
    });
    useEffect(() => { scroll.current?.scrollTo?.({ y: 0, animated: false }); }, [step]);
    return <View style={{ flex: 1 }} onAccessibilityEscape={back}>
        <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
        <OnboardingQuestionProgress step={step} total={total} busy={busy} onBack={back} intro />
        <ScrollView ref={scroll} contentContainerStyle={{ padding: 16, gap: 12, width: '100%', maxWidth: 720, alignSelf: 'center' }}>
            <GoalPreviewStage firstRun selectedChoice={choice === 'publish' ? null : choice} hideCredits={choice === 'audio'}
                lockedClipId={choice === 'publish' ? FIRST_RUN_CLOSING_SHOWCASE_CLIP.id : undefined} />
            <Text variant="title1" accessibilityRole="header">{title}</Text>
            <View accessibilityRole="radiogroup" accessibilityLabel={title} style={{ gap: 8 }}>
                {options.map((value, index) => {
                    const aspect = defaultAspectFor(value);
                    const label = value in DESTINATION_LABEL ? DESTINATION_LABEL[value as keyof typeof DESTINATION_LABEL]() + (aspect ? ' · ' + aspect : '')
                        : t(`intro.${value as typeof FIRST_ROLES[number] | typeof presets[number]}`);
                    return <OnboardingChoice key={value} index={index} label={label} selected={draft[field] === value} layout="row" tone="mint" icon="sparkle"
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
