import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useState } from 'react';
import { Text as UiText, Button as UiButton } from '../ui';
import { t } from '../../lib/i18n';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { studioColors as colors } from '../../theme';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { modalAnimationType } from '../ui/modalMotion';

const STEPS = [
    { title: () => t('editorTour.step1.title'), body: () => t('editorTour.step1.body') },
    { title: () => t('editorTour.step2.title'), body: () => t('editorTour.step2.body') },
    { title: () => t('editorTour.step3.title'), body: () => t('editorTour.step3.body') },
] as const;

// Three short steps shown once, the first time the simple editor opens. Finishing or skipping both close it.
export function EditorTour({ onDone }: { onDone(): void }) {
    const reducedMotion = useReducedMotionResolved();
    const [index, setIndex] = useState(0);
    const step = STEPS[index];
    const last = index === STEPS.length - 1;
    useAnnouncement(`${t('editorTour.title')} ${index + 1}/${STEPS.length}. ${step.title()}. ${step.body()}`, {
        everywhere: true,
        eventKey: index,
        onMount: true,
    });
    return <Modal visible transparent animationType={modalAnimationType(reducedMotion, 'fade')} onRequestClose={onDone} accessibilityViewIsModal>
        <View style={styles.backdrop}>
            <View style={styles.card}>
                <UiText variant="caption" tone="secondary">{t('editorTour.title')} {index + 1}/{STEPS.length}</UiText>
                <UiText variant="title2">{step.title()}</UiText>
                <UiText variant="body">{step.body()}</UiText>
                <UiButton label={last ? t('editorTour.done') : t('editorTour.next')} onPress={() => last ? onDone() : setIndex(index + 1)} />
                <Pressable accessibilityRole="button" onPress={onDone} style={styles.skip}>
                    <UiText variant="footnote" tone="secondary">{t('editorTour.skip')}</UiText>
                </Pressable>
            </View>
        </View>
    </Modal>;
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)', padding: 16 },
    card: { backgroundColor: colors.surface ?? '#1c1c1f', borderRadius: 16, padding: 20, gap: 12 },
    skip: { alignSelf: 'center', paddingVertical: 8 },
});
