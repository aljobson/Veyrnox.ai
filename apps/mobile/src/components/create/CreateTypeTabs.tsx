import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ds } from '../../theme';
import { Icon, Text, themedStyles, useThemedStyles } from '../ui';
import type { MenuIcon } from '../../lib/menuIcons';
import { MIN_TARGET } from '../../lib/a11y';
import { getLocale, rawText, t } from '../../lib/i18n';
import { CREATE_LOOK } from './createLook';

export type CreateType = 'image' | 'video' | 'musicVideo' | 'song';
const TABS: readonly { type: CreateType; icon: MenuIcon; label: Parameters<typeof t>[0] }[] = [
    { type: 'image', icon: 'image', label: 'public.library.image' },
    { type: 'video', icon: 'video', label: 'public.library.video' },
    { type: 'musicVideo', icon: 'slate', label: 'create.goal.musicVideo' },
    { type: 'song', icon: 'musicNote', label: 'create.goal.song' },
];
/** The name of a choice. Only the bare words Image and Video need a capital: the others are sentences and keep their own. */
export function createTypeLabel(type: CreateType): string {
    const name = t(TABS.find(tab => tab.type === type)!.label);
    return type === 'image' || type === 'video' ? name.charAt(0).toLocaleUpperCase(getLocale()) + name.slice(1) : name;
}
/**
 * What to make: the website's four choices, in its order, in a drop-down menu. Closed, it names the current choice; open,
 * every choice is on the screen at once, so none is hidden past an edge. The list opens in the page and pushes the form
 * down, so it is never cut off and long words wrap. `onStudio` adds the Music Studio, which is a place to go and not a choice.
 */
export function CreateTypeTabs({ value, onChange, onStudio, disabled = false }: { value: CreateType; onChange: (next: CreateType) => void; onStudio?: () => void; disabled?: boolean }) {
    const s = useThemedStyles(sheets);
    const [opened, setOpened] = useState(false);
    const open = opened && !disabled;
    const current = TABS.find(tab => tab.type === value)!, currentLabel = createTypeLabel(value);
    const pick = (action?: () => void) => { setOpened(false); action?.(); };
    return <View style={s.box} onAccessibilityEscape={open ? () => pick() : undefined}>
        <Pressable testID="create-type-menu" accessibilityRole="button" accessibilityLabel={rawText(t('app.create.goal.label'))} accessibilityValue={{ text: currentLabel }}
            accessibilityState={{ expanded: open, disabled }} disabled={disabled} onPress={() => setOpened(!open)} style={[s.item, disabled && s.disabled]}>
            <Icon name={current.icon} size={CREATE_LOOK.icon} tone="accent" />
            <Text variant="footnote" tone="accent" style={s.label}>{currentLabel}</Text>
            <View style={open ? s.flipped : undefined}><Icon name="caretDown" size={CREATE_LOOK.icon} tone="secondary" /></View>
        </Pressable>
        {open ? <View accessibilityRole="menu" style={s.list}>
            {TABS.map(tab => {
                const selected = tab.type === value, label = createTypeLabel(tab.type);
                return <Pressable key={tab.type} testID={`create-type-${tab.type}`} accessibilityRole="menuitem" accessibilityLabel={rawText(label)} accessibilityState={{ selected }}
                    onPress={() => pick(selected ? undefined : () => onChange(tab.type))} style={[s.item, selected && s.selected]}>
                    <Icon name={tab.icon} size={CREATE_LOOK.icon} tone={selected ? 'accent' : 'secondary'} />
                    <Text variant="footnote" tone={selected ? 'accent' : 'primary'} style={s.label}>{label}</Text>
                    {selected ? <Icon name="check" size={CREATE_LOOK.icon} tone="accent" /> : null}
                </Pressable>;
            })}
            {onStudio ? <Pressable testID="create-type-studio" accessibilityRole="menuitem" accessibilityLabel={rawText(t('beat.title'))} onPress={() => pick(onStudio)} style={s.item}>
                <Icon name="pianoKeys" size={CREATE_LOOK.icon} tone="secondary" />
                <Text variant="footnote" style={s.label}>{t('beat.title')}</Text>
            </Pressable> : null}
        </View> : null}
    </View>;
}
const sheets = themedStyles(p => ({
    box: { padding: ds.space.xs, borderWidth: 1, borderColor: p.borderSubtle, borderRadius: CREATE_LOOK.tabRadius, backgroundColor: p.bgElevated1 },
    list: { gap: ds.space.xs, marginTop: ds.space.xs, paddingTop: ds.space.xs, borderTopWidth: 1, borderTopColor: p.borderSubtle },
    item: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm, minHeight: MIN_TARGET, paddingHorizontal: ds.space.md, paddingVertical: ds.space.xs, borderRadius: CREATE_LOOK.tabItemRadius },
    selected: { backgroundColor: p.bg }, disabled: { opacity: CREATE_LOOK.disabledOpacity },
    label: { flex: 1, fontWeight: '500' },
    flipped: { transform: [{ rotate: '180deg' }] },
}));
