import { useCallback, useRef } from 'react';
import { RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { colors, LIST_END_PADDING } from '../theme';
import { UnlockCard, type LockedFeature } from './UnlockCard';

// The locked card as a page of its own. It is taller than a small phone, so it scrolls to keep Buy and Restore in reach,
// and pulling down asks the server again, as the card's "already active" text says it does. Asking again can replace the
// card, so a pull is ignored while a purchase or restore is running and its result is still to be shown.
export function UnlockScreen({ feature, onUnlocked }: { feature: LockedFeature; onUnlocked: () => void }) {
    const busy = useRef(false);
    const onBusy = useCallback((next: boolean) => { busy.current = next; }, []);
    return (
        <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={false} tintColor={colors.accent} onRefresh={() => { if (!busy.current) onUnlocked(); }} />}>
            <UnlockCard feature={feature} onUnlocked={onUnlocked} onBusy={onBusy} />
        </ScrollView>
    );
}

const styles = StyleSheet.create({ content: { paddingBottom: LIST_END_PADDING } });
