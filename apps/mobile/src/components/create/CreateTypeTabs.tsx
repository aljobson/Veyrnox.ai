import { useEffect, useRef, type ComponentRef } from 'react';
import { Pressable, ScrollView, type LayoutChangeEvent } from 'react-native';
import { ds } from '../../theme';
import { Icon, Text, themedStyles, useThemedStyles } from '../ui';
import { useReducedMotion } from '../ui/useReducedMotion';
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
/** The name on a tab. Only the bare words Image and Video need a capital: the others are sentences and keep their own. */
export function createTypeLabel(type: CreateType): string {
    const name = t(TABS.find(tab => tab.type === type)!.label);
    return type === 'image' || type === 'video' ? name.charAt(0).toLocaleUpperCase(getLocale()) + name.slice(1) : name;
}
/** What to make: the website's four choices, in its order. The row scrolls sideways, so long words are never cut. `onStudio` adds the Music Studio, which is a place to go and not a choice. */
export function CreateTypeTabs({ value, onChange, onStudio, disabled = false }: { value: CreateType; onChange: (next: CreateType) => void; onStudio?: () => void; disabled?: boolean }) {
    const s = useThemedStyles(sheets);
    const reduced = useReducedMotion();
    const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
    const size = useRef({ view: 0, content: 0, tabs: {} as Partial<Record<CreateType, { x: number; width: number }>> });
    const frameRef = useRef<number | null>(null);
    // Puts the chosen tab in view without ever clipping its leading edge on narrow screens (e.g. "Create an AI Music Video").
    const reveal = (type: CreateType, animated: boolean) => {
        if (frameRef.current !== null && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(frameRef.current); frameRef.current = null; }
        const { view, content, tabs } = size.current, tab = tabs[type];
        if (!view || !content || !tab) return;
        const centered = tab.x + tab.width / 2 - view / 2;
        const leadingSafe = Math.max(0, tab.x - ds.space.xs);
        const x = Math.max(0, Math.min(Math.max(0, content - view), Math.min(centered, leadingSafe)));
        scroller.current?.scrollTo({ x, animated });
        if (!animated && typeof requestAnimationFrame === 'function') {
            frameRef.current = requestAnimationFrame(() => { frameRef.current = null; scroller.current?.scrollTo({ x, animated: false }); });
        }
    };
    useEffect(() => () => { if (frameRef.current !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frameRef.current); }, []);
    const shown = useRef(value);
    useEffect(() => {
        if (shown.current === value) return;
        shown.current = value;
        reveal(value, !reduced);
    }, [value, reduced]);
    // Opening, a turned phone or larger text: the row jumps into place, without movement.
    const measured = (change: () => void) => { change(); reveal(value, false); };
    return <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" accessibilityRole="tablist"
        accessibilityLabel={rawText(t('app.create.goal.label'))} style={s.scroll} contentContainerStyle={s.row}
        onLayout={({ nativeEvent: { layout } }: LayoutChangeEvent) => measured(() => { size.current.view = layout.width; })}
        onContentSizeChange={width => measured(() => { size.current.content = width; })}>
        {TABS.map(tab => {
            const selected = tab.type === value, label = createTypeLabel(tab.type);
            return <Pressable key={tab.type} accessibilityRole="tab" accessibilityLabel={rawText(label)} accessibilityState={{ selected, disabled }} disabled={disabled}
                onLayout={({ nativeEvent: { layout } }) => measured(() => { size.current.tabs[tab.type] = { x: layout.x, width: layout.width }; })}
                onPress={() => { if (!selected) onChange(tab.type); }} style={[s.item, selected && s.selected, disabled && !selected && s.disabled]}>
                <Icon name={tab.icon} size={CREATE_LOOK.icon} tone={selected ? 'accent' : 'secondary'} />
                <Text variant="footnote" tone={selected ? 'accent' : 'secondary'} style={s.label}>{label}</Text>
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
    label: { fontWeight: '500' },
}));
