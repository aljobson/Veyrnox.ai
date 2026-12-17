import { ds } from '../../theme';
import type { ReactNode, Ref, ComponentRef } from 'react';
import { pageSheetOffset, type SheetFocus, SheetFocusContext } from '../KeyboardFocusContext';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, useWindowDimensions, Keyboard, Modal, View, ScrollView, type ScrollViewProps } from 'react-native';
import { Text, themedStyles, useThemedStyles } from '../ui';
import { SafeKeyboardFormScrollView } from '../SafeContentScrollView';
import { ComposerIconButton } from './OptionChip';
import { t } from '../../lib/i18n';

/** A panel over a form. `pinned` stays under the title while the rest scrolls, so a prompt is in view when the panel covers the form (MUSIC-VIDEO-FORM-01, A7). */
export function OptionSheet({ visible, title, onClose, children, keepMounted = false, scrollRef, onLayout, pinned }: {
    visible: boolean; title: string; onClose: () => void; children: ReactNode; keepMounted?: boolean; scrollRef?: Ref<ComponentRef<typeof ScrollView>>; onLayout?: ScrollViewProps['onLayout'];
    pinned?: ReactNode;
}) {
    const s = useThemedStyles(sheets);
    // Opening a panel closes the keyboard that the form had open, so the panel's own boxes are not hidden under it (A6).
    useEffect(() => { if (visible) Keyboard.dismiss(); }, [visible]);
    const { height } = useWindowDimensions();
    const [sheetHeight, setSheetHeight] = useState(0);
    const group = useRef<ComponentRef<typeof View>>(null);
    // iOS page sheets measure from their own origin. The keyboard reports screen coordinates.
    const offset = Platform.OS === 'ios' && !keepMounted ? pageSheetOffset(height, sheetHeight) : 0;
    const focus = useMemo<SheetFocus>(() => ({ offset, target: () => group.current, focus: target => { group.current = target; } }), [offset]);
    const content = <View style={s.sheet} onLayout={event => setSheetHeight(event.nativeEvent.layout.height)}>
        <View style={s.header}><Text variant="title3" accessibilityRole="header" style={s.title}>{title}</Text><ComposerIconButton icon="close" label={t('common.close')} onPress={onClose} /></View>
        {pinned ? <View style={s.pinned}>{pinned}</View> : null}
        <SheetFocusContext value={focus}>
            <SafeKeyboardFormScrollView ref={scrollRef} onLayout={onLayout} gutter={ds.space.gutter} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">{children}</SafeKeyboardFormScrollView>
        </SheetFocusContext>
    </View>;
    // Upload pickers must survive dismissal: a native Modal unmounts its descendants when hidden.
    if (keepMounted) return <View testID="create-attach-panel" style={[s.panel, !visible && s.hidden]} accessibilityViewIsModal={visible}
        accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>{content}</View>;
    return <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>{content}</Modal>;
}
const sheets = themedStyles(p => ({
    sheet: { flex: 1, backgroundColor: p.bg },
    header: { padding: ds.space.lg, flexDirection: 'row', alignItems: 'center', gap: ds.space.md }, title: { flex: 1 },
    content: { gap: ds.space.md },
    pinned: { marginHorizontal: ds.space.gutter, paddingBottom: ds.space.sm },
    panel: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 10, backgroundColor: p.bg },
    hidden: { display: 'none' },
}));
