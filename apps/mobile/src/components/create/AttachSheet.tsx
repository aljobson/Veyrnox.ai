import { ds } from '../../theme';
import { useEffect, useRef, type ReactNode, type ComponentRef } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Icon, Text, themedStyles, useThemedStyles } from '../ui';
import { OptionSheet } from './OptionSheet';
import { t } from '../../lib/i18n';
export type AttachItem = { key: string; label: string; content: ReactNode; /** A file is in it. */ filled?: boolean };
export function SourceTiles({ items, onPick }: { items: readonly AttachItem[]; onPick: (key: string) => void }) {
    const s = useThemedStyles(sheets);
    return <ScrollView horizontal contentContainerStyle={s.row}>
        {items.map(item => <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={item.label} accessibilityHint={t('create.composer.opensOptions')} accessibilityState={{ selected: !!item.filled }}
            onPress={() => onPick(item.key)} style={[s.tile, item.filled && s.filled]}>
            <Icon name={item.filled ? 'check' : 'paperclip'} size={22} {...(item.filled ? { tone: 'accent' as const } : {})} /><Text variant="caption" numberOfLines={1}>{item.label}</Text>
        </Pressable>)}
    </ScrollView>;
}
export function AttachSheet({ visible, selected, onClose, items, children }: {
    visible: boolean; selected: string | null; onClose: () => void; items: readonly AttachItem[]; children: ReactNode;
}) {
    const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
    const positions = useRef<Record<string, number>>({});
    const reveal = () => { if (visible && selected) scroll.current?.scrollTo({ y: positions.current[selected] ?? 0, animated: false }); };
    useEffect(reveal, [visible, selected]);
    return <OptionSheet keepMounted visible={visible} title={t('create.workspace.references')} onClose={onClose} scrollRef={scroll} onLayout={reveal}>
            {items.map(item => <View key={item.key} onLayout={event => { positions.current[item.key] = event.nativeEvent.layout.y; reveal(); }}>{item.content}</View>)}
            {children}
    </OptionSheet>;
}
const sheets = themedStyles(p => ({
    row: { gap: ds.space.sm }, tile: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', borderRadius: ds.radius.sm, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
    filled: { borderColor: p.accent },
}));
