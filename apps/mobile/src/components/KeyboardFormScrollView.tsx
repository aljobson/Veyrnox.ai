import { useContext, useCallback, useEffect, useImperativeHandle, useRef, type ComponentRef, type Ref } from 'react';
import { Keyboard, ScrollView, TextInput, type ScrollViewProps } from 'react-native';
import { keyboardTarget, SheetFocusContext, KeyboardFocusContext } from './KeyboardFocusContext';

// The shared KeyboardScreen resizes for the real header. Scroll the actual focused
// native input as well: resizing alone does not reveal a field far down a form. A drag closes the keyboard: a multiline
// prompt's Return key adds a line, so otherwise nothing closes it on a form like Create.
// A screen may hold the scroll view too (Create scrolls its result into view), so the inner ref is handed out.
const REVEAL_GAP = 16;
export function KeyboardFormScrollView({ ref, ...props }: ScrollViewProps & { ref?: Ref<ComponentRef<typeof ScrollView>> }) {
    const sheet = useContext(SheetFocusContext);
    const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
    useImperativeHandle(ref, () => scroll.current as ComponentRef<typeof ScrollView>, []);
    const frame = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const reveal = useCallback(() => {
        if (frame.current) clearTimeout(frame.current);
        frame.current = setTimeout(() => {
            const field = TextInput.State.currentlyFocusedInput();
            const view = scroll.current;
            if (!field || !view || !Keyboard.isVisible()) return;
            // React Native places the field as if the scroll view began at the top of the window. Below a header it
            // begins lower, so without the scroll view's own top the field ended that far under the keyboard (paid QA
            // 2026-12-06: the Create prompt). Adding it puts the field's bottom REVEAL_GAP above the keyboard.
            view.measureInWindow((_x, top) => {
                const [target, origin] = keyboardTarget(sheet, field, top);
                if (scroll.current === view) view.scrollResponderScrollNativeHandleToKeyboard(target, REVEAL_GAP + origin, true);
            });
        }, 0);
    }, [sheet]);
    useEffect(() => {
        const shown = Keyboard.addListener('keyboardDidShow', reveal);
        const changed = Keyboard.addListener('keyboardDidChangeFrame', reveal);
        return () => { shown.remove(); changed.remove(); if (frame.current) clearTimeout(frame.current); };
    }, [reveal]);
    return <KeyboardFocusContext value={reveal}>
        <ScrollView keyboardDismissMode="on-drag" {...props} ref={scroll} keyboardShouldPersistTaps="handled" onLayout={event => { props.onLayout?.(event); reveal(); }} />
    </KeyboardFocusContext>;
}
