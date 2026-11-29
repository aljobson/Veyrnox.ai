import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { rawText } from '../lib/i18n/translate';
import { ds } from '../theme';
import { Text, themedStyles, useThemedStyles } from './ui';

const ACTION = 88;

/**
 * iOS swipe-to-delete without a gesture library: the row and its Delete button sit in a horizontal
 * scroll view that snaps open or shut, so the drag has the system's own physics. VoiceOver cannot
 * swipe a row, so the screen must also give the row a "delete" accessibility action.
 */
export function SwipeToDelete({ label, name, disabled, busy, onDelete, children }: {
    label: string; name: string; disabled?: boolean; busy?: boolean; onDelete(): void; children: ReactNode;
}) {
    const s = useThemedStyles(sheets);
    const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
    const [width, setWidth] = useState(0);
    return <View onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        <ScrollView ref={scroller} testID="swipe-row" horizontal showsHorizontalScrollIndicator={false} snapToOffsets={[0, ACTION]}
            decelerationRate="fast" keyboardShouldPersistTaps="handled">
            <View style={width ? { width } : undefined}>{children}</View>
            <Pressable accessibilityRole="button" accessibilityLabel={rawText(`${label} ${name}`)} disabled={disabled}
                onPress={() => { scroller.current?.scrollTo({ x: 0, animated: true }); onDelete(); }} style={s.action}>
                <Text variant="bodyStrong" style={s.actionText}>{busy ? '…' : label}</Text>
            </Pressable>
        </ScrollView>
    </View>;
}

const sheets = themedStyles((p) => ({
    action: { width: ACTION - ds.space.sm, marginStart: ds.space.sm, alignItems: 'center', justifyContent: 'center', borderRadius: ds.radius.md, backgroundColor: p.danger },
    actionText: { color: p.bg },
}));
