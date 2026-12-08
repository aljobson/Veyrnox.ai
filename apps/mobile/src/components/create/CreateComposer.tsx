import { ds } from '../../theme';
import type { ReactNode, RefObject, ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import { Stack } from 'expo-router';
import { HeaderCredits } from '../HeaderChips';
import { SafeKeyboardFormScrollView } from '../SafeContentScrollView';
import { ComposerIconButton } from './OptionChip';
import { themedStyles, useThemedStyles } from '../ui';
import { t } from '../../lib/i18n';

export function CreateComposer({ children, footer, attach, attachOpen = false, onTemplates, scrollRef }: {
    children: ReactNode; footer: ReactNode; attach: ReactNode; attachOpen?: boolean; onTemplates?: () => void;
    scrollRef: RefObject<ComponentRef<typeof ScrollView> | null>;
}) {
    const s = useThemedStyles(sheets);
    return <View style={s.screen}>
        {/* The attach panel is not a native modal, so while it is open the header offers nothing to press: no back, credits or Templates. */}
        <Stack.Screen options={attachOpen
            ? { title: t('label.Create'), headerLeft: () => null, headerBackVisible: false, gestureEnabled: false, headerRight: () => null }
            : { title: t('label.Create'), headerLeft: undefined, headerBackVisible: true, gestureEnabled: true, headerRight: () => <HeaderCredits lead={onTemplates && <ComposerIconButton icon="squares" label={t('label.Templates')} onPress={onTemplates} />} /> }} />
        <SafeKeyboardFormScrollView ref={scrollRef} style={s.screen} gutter={ds.space.gutter} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" footer={footer}>{children}</SafeKeyboardFormScrollView>
        {attach}
    </View>;
}
const sheets = themedStyles(p => ({ screen: { flex: 1, backgroundColor: p.bg }, body: { gap: ds.space.md } }));
