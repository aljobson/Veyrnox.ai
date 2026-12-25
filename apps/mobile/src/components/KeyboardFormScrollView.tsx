import { useContext, useCallback, useEffect, useImperativeHandle, useRef, type ComponentRef, type Ref } from 'react';
import { Keyboard, ScrollView, TextInput, type ScrollViewProps, type View } from 'react-native';
import { keyboardTarget, SheetFocusContext, KeyboardFocusContext, ShowInFormContext } from './KeyboardFocusContext';
import { lastKnownReducedMotion } from './ui/useReducedMotion';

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
    const topField = useRef<ReturnType<typeof TextInput.State.currentlyFocusedInput>>(null);
    const reveal = useCallback((place?: 'top') => {
        if (place === 'top') topField.current = TextInput.State.currentlyFocusedInput();
        if (frame.current) clearTimeout(frame.current);
        frame.current = setTimeout(() => {
            const field = TextInput.State.currentlyFocusedInput();
            const view = scroll.current;
            if (!field || !view || !Keyboard.isVisible()) return;
            const keyboardTop = Keyboard.metrics()?.screenY;
            if (field === topField.current && keyboardTop !== undefined) {
                // React Native puts the field's bottom at the keyboard; the rest of the way up is all but the field itself.
                field.measureInWindow((_left, _y, _w, fieldHeight) => {
                    if (scroll.current === view) view.scrollResponderScrollNativeHandleToKeyboard(field, keyboardTop - fieldHeight - REVEAL_GAP, true);
                });
                return;
            }
            // React Native places the field as if the scroll view began at the top of the window. Below a header it
            // begins lower, so without the scroll view's own top the field ended that far under the keyboard (paid QA
            // 2026-12-06: the Create prompt). Adding it puts the field's bottom REVEAL_GAP above the keyboard.
            view.measureInWindow((_x, top, _width, height) => {
                const [target, origin] = keyboardTarget(sheet, field, top);
                const show = (node: typeof target, gap = REVEAL_GAP) => {
                    if (scroll.current === view && (!sheet?.adaptive || TextInput.State.currentlyFocusedInput() === field))
                        view.scrollResponderScrollNativeHandleToKeyboard(node, gap + origin, true);
                };
                // Keep the input in view when its help and error would push it above the viewport.
                if (sheet?.adaptive && target !== field) {
                    target.measureInWindow((_left, y, _w, groupHeight) => {
                        if (groupHeight + REVEAL_GAP <= height) return show(target);
                        // Spend spare room below the box on feedback, without scrolling its first line away.
                        field.measureInWindow((_x, fieldY, _width, fieldHeight) => {
                            const feedback = y + groupHeight - fieldY - fieldHeight;
                            show(field, Math.max(0, Math.min(height - fieldHeight, feedback + REVEAL_GAP)));
                        });
                    });
                } else show(target);
            });
        }, 0);
    }, [sheet]);
    const show = useCallback((node: ComponentRef<typeof View>) => {
        const view = scroll.current, content = view?.getInnerViewRef?.();
        if (!view || !content) return;
        view.measureInWindow((_x, top, _w, height) => content.measureInWindow((_cx, contentTop) => node.measureInWindow((_nx, y, _nw, nodeHeight) => {
            const above = y - REVEAL_GAP - top, below = y + nodeHeight + REVEAL_GAP - (top + height);
            // Up when it opened above what is in view (a message further down can open it), otherwise down.
            const move = above < 0 ? above : Math.max(0, Math.min(below, above));
            if (scroll.current === view && move !== 0) view.scrollTo({ y: top - contentTop + move, animated: lastKnownReducedMotion() === false });
        })));
    }, []);
    useEffect(() => {
        const shown = Keyboard.addListener('keyboardDidShow', () => reveal());
        const changed = Keyboard.addListener('keyboardDidChangeFrame', () => reveal());
        return () => { shown.remove(); changed.remove(); if (frame.current) clearTimeout(frame.current); };
    }, [reveal]);
    return <KeyboardFocusContext value={reveal}><ShowInFormContext value={show}>
        <ScrollView keyboardDismissMode="on-drag" {...props} ref={scroll} keyboardShouldPersistTaps="handled" onLayout={event => { props.onLayout?.(event); reveal(); }} />
    </ShowInFormContext></KeyboardFocusContext>;
}
