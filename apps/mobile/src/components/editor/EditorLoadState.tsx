import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { t } from '../../lib/i18n';
import { useAnnouncement } from '../../lib/useAnnouncement';
import { Button } from '../ui/Button';
import { Text } from '../ui/Text';
import { LoadingSkeleton } from '../LoadingSkeleton';
import { styles } from './fullEditorStyles';

/** Full-screen state before the document is in: the spinner while loading, or the message with Retry and Back. Never both. */
export function EditorLoadState({ problem, onRetry, onBack }: { problem: string | null; onRetry: () => void; onBack: () => void }) {
    useAnnouncement(problem);
    return <View style={styles.loading}>
        <Stack.Screen options={{ title: t('editor.title') }} />
        {problem === null ? <View style={{ alignSelf: 'stretch', paddingHorizontal: 20 }}><LoadingSkeleton label={t('editor.fullLoading')} variant="dashboard" /></View> : <Text variant="inherit" style={styles.muted}>{problem}</Text>}
        {problem !== null ? <View style={styles.loadingActions}><Button label={t('editor.retryNow')} onPress={onRetry} /><Button label={t('common.back')} variant="tertiary" onPress={onBack} /></View> : null}
    </View>;
}

/** The save choice is read just after the document. Waiting for it keeps the picture in one place; a read that hangs never keeps the editor away. */
export function useOpening(waiting: boolean): boolean {
    const [late, setLate] = useState(false);
    useEffect(() => {
        if (!waiting) return;
        const timer = setTimeout(() => setLate(true), 2000);
        return () => clearTimeout(timer);
    }, [waiting]);
    return waiting && !late;
}
