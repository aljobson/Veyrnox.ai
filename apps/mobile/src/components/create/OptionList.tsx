import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import { AccessibilityInfo, Keyboard, View, type Pressable } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { ds } from '../../theme';
import { rawText, t } from '../../lib/i18n';
import { ShowInFormContext } from '../KeyboardFocusContext';
import { Chip, Text, themedStyles, useThemedStyles } from '../ui';
import { useReducedMotionResolved } from '../ui/useReducedMotion';
import { ComposerIconButton } from './OptionChip';

type Target = ComponentRef<typeof Pressable>;
export type OptionChipBinding = { ref: Ref<Target>; expanded: boolean; onPress: () => void };
export type OptionListBinding = { visible: boolean; onClose: () => void; asked?: number };
export type OptionLists<K extends string> = {
    open: K | null;
    setOpen: (next: K | null) => void;
    /** Opens `key` from somewhere else on the page, such as a message, and brings it into view even when it is open already. */
    show: (key: K) => void;
    /** For the chip or button that opens `key`: a second press closes it. A second opener of the same list says which one it is in `from`. */
    opener: (key: K, from?: string) => OptionChipBinding;
    /** For the list of `key`. Closing it puts a screen reader back on what opened it. */
    list: (key: K) => OptionListBinding;
};

/** Closes the list that is open now. A list has a level of its own for the lists inside it, so opening one there leaves its parent open. */
type OpenNow = { close: (() => void) | null };
const OptionLevel = createContext<OpenNow>({ close: null });

/** Which option list is open. Opening one closes any other on the page, also one that another part of the page owns. */
export function useOptionLists<K extends string>(onOpen?: () => void): OptionLists<K> {
    const level = useContext(OptionLevel);
    const [open, change] = useState<K | null>(null);
    const close = useCallback(() => change(null), []);
    const setOpen = useCallback((next: K | null) => {
        if (next !== null && level.close !== close) { level.close?.(); level.close = close; }
        change(next);
    }, [level, close]);
    const [asked, setAsked] = useState(0);
    const openers = useRef<Record<string, Target | null>>({}), pressed = useRef<string | null>(null);
    return {
        open, setOpen,
        show: key => { pressed.current = null; setOpen(key); setAsked(times => times + 1); },
        opener: (key, from = key) => ({
            ref: node => { openers.current[from] = node; },
            expanded: open === key,
            onPress: () => {
                pressed.current = from;
                if (open !== key) onOpen?.();
                setOpen(open === key ? null : key);
            },
        }),
        list: key => ({
            visible: open === key,
            asked,
            onClose: () => {
                setOpen(null);
                const opener = openers.current[pressed.current ?? key];
                if (opener) AccessibilityInfo.sendAccessibilityEvent(opener, 'focus');
            },
        }),
    };
}

/**
 * The choices of one chip, on the same page under the chips. Nothing covers the form: the words, the price and the button stay.
 * `stays` is for a list with more than one thing to set: it stays open after a choice and has its own Close button.
 */
export function OptionList({ title, visible, onClose, asked = 0, stays = false, children, testID = 'option-list' }: OptionListBinding & {
    title: string; stays?: boolean; children: ReactNode; testID?: string;
}) {
    return visible ? <OpenList title={title} onClose={onClose} asked={asked} stays={stays} testID={testID}>{children}</OpenList> : null;
}

function OpenList({ title, onClose, asked, stays, children, testID }: { title: string; onClose: () => void; asked: number; stays: boolean; children: ReactNode; testID: string }) {
    const s = useThemedStyles(sheets);
    const panel = useRef<ComponentRef<typeof View>>(null);
    const showInForm = useContext(ShowInFormContext);
    const placed = useRef(false);
    const reducedMotion = useReducedMotionResolved();
    const [inside] = useState<OpenNow>(() => ({ close: null }));
    const reveal = useCallback(() => { if (panel.current) showInForm?.(panel.current); }, [showInForm]);
    // A keyboard would hide the choices, so it goes first and the list is brought into view after it.
    useEffect(() => {
        if (!Keyboard.isVisible()) return;
        const hidden = Keyboard.addListener('keyboardDidHide', () => { hidden.remove(); reveal(); });
        Keyboard.dismiss();
        return () => hidden.remove();
        // Only when it opens: a text box inside the list opens the keyboard again.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    // Asked for again while it is open: it may be out of view by now.
    useEffect(() => { if (placed.current) reveal(); }, [asked, reveal]);
    return <View ref={panel} collapsable={false} testID={testID} onAccessibilityEscape={onClose} onLayout={() => {
        if (placed.current) return;
        placed.current = true;
        if (!Keyboard.isVisible()) reveal();
    }}>
        <Animated.View entering={reducedMotion === false ? FadeIn.duration(ds.motion.state) : undefined} style={s.panel}>
            <View style={s.header}>
                <Text variant="bodyStrong" accessibilityRole="header" style={s.title}>{title}</Text>
                {stays ? <ComposerIconButton icon="close" label={t('common.close')} onPress={onClose} /> : null}
            </View>
            <OptionLevel value={inside}>{children}</OptionLevel>
        </Animated.View>
    </View>;
}

export type OptionChoice<T> = { value: T; label: string; spoken?: string; disabled?: boolean; swatch?: string | null };
/** One choice out of a few, as chips. */
export function OptionChoices<T extends string | number>({ label, value, choices, onPick, disabled = false }: {
    label: string; value: T | null | undefined; choices: readonly OptionChoice<T>[]; onPick: (value: T) => void; disabled?: boolean;
}) {
    const s = useThemedStyles(sheets);
    return <View accessibilityRole="radiogroup" accessibilityLabel={rawText(label)} style={s.choices}>
        {choices.map(choice => <Chip key={choice.value} accessibilityRole="radio" label={choice.label} accessibilityLabel={rawText(choice.spoken ?? choice.label)}
            accessibilityState={{ checked: choice.value === value, disabled: disabled || !!choice.disabled }} disabled={disabled || choice.disabled}
            selected={choice.value === value} onPress={() => onPick(choice.value)}>
            {choice.swatch ? <><View style={[s.swatch, { backgroundColor: choice.swatch }]} /><Text variant="caption" tone={choice.value === value ? 'primary' : 'secondary'}>{choice.label}</Text></> : null}
        </Chip>)}
    </View>;
}

const sheets = themedStyles(p => ({
    panel: { gap: ds.space.md, padding: ds.space.md, borderRadius: ds.radius.lg, borderWidth: 1, borderColor: p.borderSubtle, backgroundColor: p.bgElevated1 },
    header: { flexDirection: 'row', alignItems: 'center', gap: ds.space.md }, title: { flex: 1 },
    choices: { flexDirection: 'row', flexWrap: 'wrap', gap: ds.space.sm },
    swatch: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: p.borderStrong },
}));
