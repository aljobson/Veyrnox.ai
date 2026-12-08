import { ds } from '../../theme';
import type { ReactNode, Ref, ComponentRef } from 'react';
import { Modal, View, ScrollView, type ScrollViewProps } from 'react-native';
import { Text, themedStyles, useThemedStyles } from '../ui';
import { SafeKeyboardFormScrollView } from '../SafeContentScrollView';
import { ComposerIconButton } from './OptionChip';
import { t } from '../../lib/i18n';

export function OptionSheet({ visible, title, onClose, children, keepMounted = false, scrollRef, onLayout }: {
    visible: boolean; title: string; onClose: () => void; children: ReactNode; keepMounted?: boolean; scrollRef?: Ref<ComponentRef<typeof ScrollView>>; onLayout?: ScrollViewProps['onLayout'];
}) {
    const s = useThemedStyles(sheets);
    const content = <View style={s.sheet}>
        <View style={s.header}><Text variant="title3" accessibilityRole="header" style={s.title}>{title}</Text><ComposerIconButton icon="close" label={t('common.close')} onPress={onClose} /></View>
        <SafeKeyboardFormScrollView ref={scrollRef} onLayout={onLayout} gutter={ds.space.gutter} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">{children}</SafeKeyboardFormScrollView>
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
    panel: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, zIndex: 10, backgroundColor: p.bg },
    hidden: { display: 'none' },
}));
