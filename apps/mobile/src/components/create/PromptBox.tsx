import { ds } from '../../theme';
import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { Text, TextField, themedStyles, useThemedStyles } from '../ui';
import type { TextFieldProps } from '../ui/TextField';
import { ComposerIconButton } from './OptionChip';
import { t } from '../../lib/i18n';

/** A bounded editor; longer scripts scroll inside the card, never displacing the footer. */
export function PromptBox({ counter, onAttach, onEnhance, enhanceLabel, children, style, ...props }: TextFieldProps & {
    counter?: string; onAttach?: () => void; onEnhance?: () => void; enhanceLabel?: string; children?: ReactNode;
}) {
    const s = useThemedStyles(sheets);
    const [height, setHeight] = useState(96);
    const footer = <View style={s.footer}>
        <View style={s.actions}>
            {onAttach && <ComposerIconButton icon="paperclip" label={t('create.workspace.references')} onPress={onAttach} />}
            {onEnhance && <ComposerIconButton icon="magicWand" label={enhanceLabel ?? t('create.workspace.promptWriter')} onPress={onEnhance} />}
        </View>
        {counter ? <Text variant="caption" tone="tertiary">{counter}</Text> : null}
    </View>;
    if (children) return <View style={s.card}><ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={s.editor}>{children}</ScrollView>{footer}</View>;
    return <TextField {...props} multiline shellStyle={s.card} style={[style, s.input, { height }]}
        scrollEnabled={height >= 160} onContentSizeChange={event => {
            setHeight(Math.min(160, Math.max(96, event.nativeEvent.contentSize.height)));
            props.onContentSizeChange?.(event);
        }} footer={footer} />;
}
const sheets = themedStyles(p => ({
    card: { backgroundColor: p.bgElevated1, borderWidth: 1, borderColor: p.borderSubtle, borderRadius: ds.radius.lg },
    input: { textAlignVertical: 'top', minHeight: 96, maxHeight: 160 },
    editor: { maxHeight: 160, paddingHorizontal: ds.space.md },
    footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, gap: ds.space.sm },
    actions: { flexDirection: 'row', alignItems: 'center' },
}));
