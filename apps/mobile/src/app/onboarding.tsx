import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GoalPreviewStage } from '../components/GoalPreviewStage';
import { OnboardingQuestionProgress } from '../components/OnboardingQuestionProgress';
import { MENU_ICONS, type MenuIcon } from '../lib/menuIcons';
import { fonts } from '../theme';
import {
    readFirstRunOnboarding,
    writeFirstRunOnboarding,
    type FirstRunDestination,
    type FirstRunGoal,
    type FirstRunOnboardingState,
    type FirstRunRole,
} from '../lib/firstRunOnboarding';

type Stage = 'goal' | 'role' | 'destination';
type Choice<T extends string> = { value: T; label: string; icon: MenuIcon; color: string; border: string };

const GOALS: readonly Choice<FirstRunGoal>[] = [
    { value: 'image', label: 'Make an image', icon: 'image', color: '#397FD1', border: '#75AEF0' },
    { value: 'video', label: 'Make a video', icon: 'video', color: '#7855D8', border: '#A88EF0' },
    { value: 'music-video', label: 'Make an AI music video', icon: 'film', color: '#C54370', border: '#E77A9D' },
    { value: 'song', label: 'Make a song', icon: 'audio', color: '#D65369', border: '#EF8999' },
    { value: 'edit-video', label: 'Edit a video', icon: 'slate', color: '#168C68', border: '#5DC2A2' },
    { value: 'edit-music', label: 'Edit Music', icon: 'audio', color: '#B36B18', border: '#E5A95A' },
];
const ROLES: readonly Choice<FirstRunRole>[] = [
    { value: 'creator', label: 'Content creator', icon: 'video', color: '#397FD1', border: '#75AEF0' },
    { value: 'business', label: 'Business or brand', icon: 'slate', color: '#168C68', border: '#5DC2A2' },
    { value: 'professional', label: 'Creative professional', icon: 'palette', color: '#7855D8', border: '#A88EF0' },
    { value: 'hobbyist', label: 'Making for fun', icon: 'heart', color: '#C54370', border: '#E77A9D' },
    { value: 'beginner', label: 'Just getting started', icon: 'sparkle', color: '#B36B18', border: '#E5A95A' },
];
const DESTINATIONS: readonly Choice<FirstRunDestination>[] = [
    { value: 'tiktok', label: 'TikTok', icon: 'video', color: '#168C68', border: '#5DC2A2' },
    { value: 'reels', label: 'Instagram Reels', icon: 'image', color: '#C54370', border: '#E77A9D' },
    { value: 'youtube', label: 'YouTube', icon: 'play', color: '#C5443F', border: '#EB817C' },
    { value: 'private', label: 'Keep it private', icon: 'folder', color: '#397FD1', border: '#75AEF0' },
];
const EMPTY: FirstRunOnboardingState = { goal: null, role: null, destination: null, completed: false };

export default function Onboarding() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const [stage, setStage] = useState<Stage>('goal');
    const [state, setState] = useState<FirstRunOnboardingState>(EMPTY);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let alive = true;
        void readFirstRunOnboarding().then(saved => {
            if (!alive || saved.completed) return;
            setState(saved);
            if (!saved.goal) setStage('goal');
            else if (!saved.role) setStage('role');
            else setStage('destination');
        });
        return () => { alive = false; };
    }, []);

    const step = stage === 'goal' ? 1 : stage === 'role' ? 2 : 3;
    const title = stage === 'goal' ? 'What do you want to make?' : stage === 'role' ? 'Which sounds most like you?' : 'Where will your work live?';
    const choices = useMemo(() => stage === 'goal' ? GOALS : stage === 'role' ? ROLES : DESTINATIONS, [stage]);

    const choose = async (value: string) => {
        if (busy) return;
        setBusy(true);
        const next: FirstRunOnboardingState = stage === 'goal'
            ? { ...state, goal: value as FirstRunGoal }
            : stage === 'role'
                ? { ...state, role: value as FirstRunRole }
                : { ...state, destination: value as FirstRunDestination, completed: true };
        setState(next);
        await writeFirstRunOnboarding(next).catch(() => undefined);
        setBusy(false);
        if (stage === 'goal') setStage('role');
        else if (stage === 'role') setStage('destination');
        else router.replace({ pathname: '/sign-in', params: { from: 'onboarding' } });
    };

    return (
        <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
            <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
            <StatusBar style="dark" />
            <OnboardingQuestionProgress step={step} total={3} onBack={step > 1 ? () => setStage(step === 3 ? 'role' : 'goal') : undefined} />
            <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
                {stage === 'goal' ? <GoalPreviewStage /> : null}
                <Text accessibilityRole="header" style={styles.title}>{title}</Text>
                <View style={styles.choices} accessibilityRole="radiogroup">
                    {choices.map(choice => (
                        <Pressable key={choice.value} accessibilityRole="radio" accessibilityState={{ checked: false, disabled: busy }}
                            disabled={busy} onPress={() => void choose(choice.value)}
                            style={({ pressed }) => [styles.choice, { backgroundColor: choice.color, borderColor: choice.border }, pressed && styles.choicePressed]}>
                            <View style={styles.tileGlow} accessibilityElementsHidden pointerEvents="none" />
                            <View style={styles.iconBadge}><Image source={MENU_ICONS[choice.icon]} style={styles.icon} /></View>
                            <Text style={styles.choiceText}>{choice.label}</Text>
                            <Text style={styles.chevron}>›</Text>
                        </Pressable>
                    ))}
                </View>
                {stage === 'goal' ? (
                    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/sign-in', params: { from: 'existing' } })} style={styles.existing}>
                        <Text style={styles.existingText}>I already have an account</Text>
                    </Pressable>
                ) : null}
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: '#ffffff' },
    body: { flexGrow: 1, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 32, gap: 24 },
    title: { color: '#050505', fontFamily: fonts.displayHeavy, fontSize: 38, lineHeight: 42, textAlign: 'center', letterSpacing: -1.2, paddingHorizontal: 10 },
    choices: { gap: 12 },
    choice: { position: 'relative', overflow: 'hidden', minHeight: 72, borderRadius: 18, borderWidth: 1.5, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 14, shadowColor: '#111111', shadowOpacity: 0.1, shadowRadius: 7, shadowOffset: { width: 0, height: 3 } },
    choicePressed: { opacity: 0.86, transform: [{ scale: 0.99 }] },
    tileGlow: { position: 'absolute', width: 120, height: 120, borderRadius: 60, right: -58, top: -30, backgroundColor: 'rgba(255,255,255,0.13)' },
    iconBadge: { width: 46, height: 46, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
    icon: { width: 24, height: 24, tintColor: '#ffffff' },
    choiceText: { flex: 1, color: '#ffffff', fontSize: 18, lineHeight: 23, fontWeight: '800' },
    chevron: { color: 'rgba(255,255,255,0.92)', fontSize: 34, lineHeight: 36 },
    existing: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    existingText: { color: '#0b7a66', fontSize: 16, fontWeight: '700' },
});
