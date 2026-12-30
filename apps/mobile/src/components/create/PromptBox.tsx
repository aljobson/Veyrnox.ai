import { ds } from '../../theme';
import { useState, type ReactNode } from 'react';
import { Platform, useWindowDimensions, View } from 'react-native';
import { Icon, Text, TextField, themedStyles, useThemedStyles } from '../ui';
import { usePromptHeight } from '../ui/usePromptHeight';
import type { TextFieldProps } from '../ui/TextField';
import type { MenuIcon } from '../../lib/menuIcons';
import { ComposerIconButton } from './OptionChip';
import type { OptionChipBinding } from './OptionList';
import { CREATE_LOOK, promptTextMax } from './createLook';
import { rawText, t } from '../../lib/i18n';
import { useAnnouncement } from '../../lib/useAnnouncement';

/**
 * The one prompt box of every Create screen. A screen passes only the tools it has; their order is fixed here
 * (attach, improve, dictate, templates, saved, counter), so callers cannot pass a footer of their own.
 * Short text grows the box and longer text scrolls inside it. An editor passed as children grows with the form instead.
 */
export function PromptBox({ notice, counter, onAttach, onEnhance, enhance, enhanceLabel, enhanceIcon = 'sparkle', dictate, onTemplates, saved, title, helper, children, style, onFocus, onBlur, onSelectionChange, onContentSizeChange, ...props }: Omit<TextFieldProps, 'footer' | 'label' | 'shellStyle' | 'trailing'> & {
    notice?: ReactNode; counter?: string; onAttach?: () => void; onEnhance?: () => void;
    /** Names another action than improving the typed text, such as a list of ideas. That action also works on an empty box. */
    enhanceLabel?: string; enhanceIcon?: MenuIcon;
    /** Instead of onEnhance, when that action opens a list on the page. */
    enhance?: OptionChipBinding;
    dictate?: ReactNode; onTemplates?: () => void;
    /** Spoken text of the saved tick. */
    saved?: string;
    title?: string; helper?: string; children?: ReactNode;
}) {
    const s = useThemedStyles(sheets);
    const [focused, setFocused] = useState(false);
    const input = usePromptHeight(props.value ?? '', CREATE_LOOK.textMin, promptTextMax(useWindowDimensions().height));
    useAnnouncement(saved ? rawText(saved) : null, { everywhere: true });
    const nothingToImprove = !enhanceLabel && !props.value?.trim();
    const tools = onAttach || onEnhance || enhance || dictate || onTemplates || saved || counter ? <View style={s.footer}>
        <View style={s.actions}>
            {onAttach && <ComposerIconButton icon="paperclip" label={t('create.workspace.references')} onPress={onAttach} />}
            {(onEnhance || enhance) && <ComposerIconButton icon={enhanceIcon} label={enhanceLabel ?? t('create.workspace.promptWriter')} disabled={nothingToImprove} onPress={() => onEnhance?.()} {...enhance} />}
            {dictate}
            {onTemplates && <ComposerIconButton icon="layout" label={t('label.Templates')} onPress={onTemplates} />}
            {saved ? <View accessible accessibilityLabel={rawText(saved)} style={s.saved}><Icon name="check" size={16} /></View> : null}
        </View>
        {counter ? <Text variant="caption" tone="tertiary" style={s.counter}>{counter}</Text> : null}
    </View> : undefined;
    const box = children
        ? <View style={s.card}><View style={s.editor}>{children}</View>{tools ? <View style={s.divider}>{tools}</View> : null}</View>
        : <TextField {...props} {...input.bindings} multiline scrollEnabled footer={notice ? <>{notice}{tools}</> : tools} shellStyle={[s.card, focused && s.focused, !!props.error && s.error]}
            style={[style, s.input, input.style]}
            onFocus={event => { setFocused(true); onFocus?.(event); }} onBlur={event => { setFocused(false); onBlur?.(event); }}
            onSelectionChange={event => { input.bindings.onSelectionChange?.(event); onSelectionChange?.(event); }}
            onContentSizeChange={event => { input.bindings.onContentSizeChange?.(event); onContentSizeChange?.(event); }} />;
    if (!title && !helper) return box;
    return <View style={s.group}>
        {title ? <Text variant="footnote" tone="secondary">{title}</Text> : null}
        {box}
        {helper ? <Text variant="caption" tone="secondary">{helper}</Text> : null}
    </View>;
}
const sheets = themedStyles(p => ({
    group: { gap: ds.space.sm },
    // No side padding on the card: the line above the tools runs from edge to edge, as on the website.
    card: { backgroundColor: p.bgElevated1, borderWidth: 1, borderColor: p.borderSubtle, borderRadius: CREATE_LOOK.boxRadius, paddingHorizontal: 0 },
    focused: { borderColor: p.accent },
    error: { borderColor: p.danger },
    input: { textAlignVertical: 'top', paddingHorizontal: ds.space.lg },
    editor: { paddingHorizontal: ds.space.lg, paddingVertical: ds.space.md },
    divider: { borderTopWidth: 1, borderTopColor: p.borderSubtle },
    footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, gap: ds.space.sm, paddingHorizontal: ds.space.sm },
    actions: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
    saved: { minHeight: 44, justifyContent: 'center', paddingHorizontal: ds.space.xs },
    counter: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', paddingEnd: ds.space.sm },
}));
