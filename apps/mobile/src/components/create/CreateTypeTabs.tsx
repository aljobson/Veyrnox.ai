import { Pressable, ScrollView } from 'react-native';
import { ds } from '../../theme';
import { Icon, Text, themedStyles, useThemedStyles } from '../ui';
import type { MenuIcon } from '../../lib/menuIcons';
import { MIN_TARGET } from '../../lib/a11y';
import { rawText, t } from '../../lib/i18n';
import { CREATE_LOOK } from './createLook';

export type CreateType = 'image' | 'video' | 'musicVideo' | 'song';
const TABS: readonly { type: CreateType; icon: MenuIcon; label: Parameters<typeof t>[0] }[] = [
    { type: 'image', icon: 'image', label: 'public.library.image' },
    { type: 'video', icon: 'video', label: 'public.library.video' },
    { type: 'musicVideo', icon: 'slate', label: 'app.create.workflow.musicVideo.label' },
    { type: 'song', icon: 'musicNote', label: 'app.create.workflow.song.label' },
];
/** What to make: the website's four choices, in its order. The row scrolls sideways, so long words are never cut. `onStudio` adds the Music Studio, which is a place to go and not a choice. */
export function CreateTypeTabs({ value, onChange, onStudio, disabled = false }: { value: CreateType; onChange: (next: CreateType) => void; onStudio?: () => void; disabled?: boolean }) {
    const s = useThemedStyles(sheets);
    return <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" accessibilityRole="tablist"
        accessibilityLabel={rawText(t('app.create.goal.label'))} style={s.scroll} contentContainerStyle={s.row}>
        {TABS.map(tab => {
            const selected = tab.type === value;
            return <Pressable key={tab.type} accessibilityRole="tab" accessibilityLabel={rawText(t(tab.label))} accessibilityState={{ selected, disabled }} disabled={disabled}
                onPress={() => { if (!selected) onChange(tab.type); }} style={[s.item, selected && s.selected, disabled && !selected && s.disabled]}>
                <Icon name={tab.icon} size={CREATE_LOOK.icon} tone={selected ? 'accent' : 'secondary'} />
                <Text variant="footnote" tone={selected ? 'accent' : 'secondary'} style={s.label}>{t(tab.label)}</Text>
            </Pressable>;
        })}
        {onStudio ? <Pressable accessibilityRole="link" accessibilityLabel={rawText(t('beat.title'))} onPress={onStudio} style={s.item}>
            <Icon name="pianoKeys" size={CREATE_LOOK.icon} tone="secondary" />
            <Text variant="footnote" tone="secondary" style={s.label}>{t('beat.title')}</Text>
        </Pressable> : null}
    </ScrollView>;
}
const sheets = themedStyles(p => ({
    scroll: { flexGrow: 0 },
    row: { gap: ds.space.xs, padding: ds.space.xs, borderWidth: 1, borderColor: p.borderSubtle, borderRadius: CREATE_LOOK.tabRadius, backgroundColor: p.bgElevated1 },
    item: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm, minHeight: MIN_TARGET, paddingHorizontal: ds.space.md, borderRadius: CREATE_LOOK.tabItemRadius },
    selected: { backgroundColor: p.bg }, disabled: { opacity: CREATE_LOOK.disabledOpacity },
    label: { textTransform: 'capitalize', fontWeight: '500' },
}));
