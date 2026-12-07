import { ds } from '../../theme';
import type { ReactNode, RefObject, ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import { Stack } from 'expo-router';
import { CreditsChip } from '../HeaderChips';
import { SafeKeyboardFormScrollView } from '../SafeContentScrollView';
import { ComposerIconButton } from './OptionChip';
import { themedStyles, useThemedStyles } from '../ui';
import { t } from '../../lib/i18n';

export function CreateComposer({ children, footer, attach, onTemplates, scrollRef }: {
    children: ReactNode; footer: ReactNode; attach: ReactNode; onTemplates?: () => void;
    scrollRef: RefObject<ComponentRef<typeof ScrollView> | null>;
}) {
    const s = useThemedStyles(sheets);
    return <View style={s.screen}>
        <Stack.Screen options={{ title: t('label.Create'), headerRight: () => <View style={s.header}>
            {onTemplates && <ComposerIconButton icon="squares" label={t('label.Templates')} onPress={onTemplates} />}<CreditsChip />
        </View> }} />
        <SafeKeyboardFormScrollView ref={scrollRef} style={s.screen} gutter={ds.space.gutter} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" footer={footer}>{children}</SafeKeyboardFormScrollView>
        {attach}
    </View>;
}
const sheets = themedStyles(p => ({ screen: { flex: 1, backgroundColor: p.bg }, body: { gap: ds.space.md }, header: { flexDirection: 'row', alignItems: 'center' } }));
