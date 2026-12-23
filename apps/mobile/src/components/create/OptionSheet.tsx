import { BottomBarHeight } from '../../lib/bottomBar';
import { ds } from '../../theme';
import type { ReactNode, Ref, ComponentRef } from 'react';
import { pageSheetOffset, type SheetFocus, SheetFocusContext } from '../KeyboardFocusContext';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, useWindowDimensions, Keyboard, Modal, View, ScrollView, type ScrollViewProps } from 'react-native';
import { Text, themedStyles, useThemedStyles } from '../ui';
import { SafeKeyboardFormScrollView } from '../SafeContentScrollView';
import { ComposerIconButton } from './OptionChip';
import { t } from '../../lib/i18n';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { modalAnimationType } from '../ui/modalMotion';

/** A panel over a form. `pinned` stays under the title while the rest scrolls, so a prompt is in view when the panel covers the form (MUSIC-VIDEO-FORM-01, A7). */
export function OptionSheet({ visible, title, onClose, children, keepMounted = false, scrollRef, onLayout, pinned, compactPrompt }: {
    visible: boolean; title: string; onClose: () => void; children: ReactNode; keepMounted?: boolean; scrollRef?: Ref<ComponentRef<typeof ScrollView>>; onLayout?: ScrollViewProps['onLayout'];
    pinned?: ReactNode; compactPrompt?: string;
}) {
    const reducedMotion = useReducedMotionResolved();
    const s = useThemedStyles(sheets);
    // Opening a panel closes the keyboard that the form had open, so the panel's own boxes are not hidden under it (A6).
    useEffect(() => { if (visible) Keyboard.dismiss(); }, [visible]);
    const { height } = useWindowDimensions();
    const [sheetHeight, setSheetHeight] = useState(0);
    const group = useRef<ComponentRef<typeof View>>(null);
    // iOS page sheets measure from their own origin. The keyboard reports screen coordinates.
    const offset = Platform.OS === 'ios' && !keepMounted ? pageSheetOffset(height, sheetHeight) : 0;
    const [editing, setEditing] = useState(false);
    const [keyboard, setKeyboard] = useState(false);
    const adaptive = compactPrompt !== undefined;
    useEffect(() => {
        if (!visible || !adaptive) return;
        const show = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
        const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
        return () => { show.remove(); hide.remove(); setEditing(false); setKeyboard(false); };
    }, [visible, adaptive]);
    const compact = adaptive && editing && keyboard;
    const focus = useMemo<SheetFocus>(() => ({ offset, target: () => group.current, focus: (target, active) => {
        group.current = target;
        if (adaptive) setEditing(active ?? !!target);
    }, adaptive }), [offset, adaptive]);
    const content = <View style={s.sheet} onLayout={event => setSheetHeight(event.nativeEvent.layout.height)}>
        <View style={s.header}><Text variant="title3" accessibilityRole="header" style={s.title}>{title}</Text><ComposerIconButton icon="close" label={t('common.close')} onPress={onClose} /></View>
        {pinned ? <View style={s.pinned}>
            <View style={compact ? s.hidden : undefined}>{pinned}</View>
            {compact && compactPrompt ? <Text testID="video-compact-prompt" variant="footnote" numberOfLines={1}>{compactPrompt}</Text> : null}
        </View> : null}
        <SheetFocusContext value={focus}>
            <SafeKeyboardFormScrollView ref={scrollRef} onLayout={onLayout} gutter={ds.space.gutter} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">{children}</SafeKeyboardFormScrollView>
        </SheetFocusContext>
    </View>;
    // Upload pickers must survive dismissal: a native Modal unmounts its descendants when hidden.
    if (keepMounted) return <View testID="create-attach-panel" style={[s.panel, !visible && s.hidden]} accessibilityViewIsModal={visible}
        accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>{content}</View>;
    return <Modal visible={visible} animationType={modalAnimationType(reducedMotion, 'slide')} presentationStyle="pageSheet" onRequestClose={onClose}><BottomBarHeight.Provider value={0}>{content}</BottomBarHeight.Provider></Modal>;
}
const sheets = themedStyles(p => ({
    sheet: { flex: 1, backgroundColor: p.bg },
    header: { padding: ds.space.lg, flexDirection: 'row', alignItems: 'center', gap: ds.space.md }, title: { flex: 1 },
    content: { gap: ds.space.md },
    pinned: { marginHorizontal: ds.space.gutter, paddingBottom: ds.space.sm },
    panel: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 10, backgroundColor: p.bg },
    hidden: { display: 'none' },
}));
