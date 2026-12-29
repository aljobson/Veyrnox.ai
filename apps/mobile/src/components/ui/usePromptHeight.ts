import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, type TextInput, type TextInputProps } from 'react-native';

// A scrollable native TextInput doesn't always grow with its content. Measure
// wrapped lines as well as explicit newlines, then let the field scroll at its cap.
export function usePromptHeight(value: string, minHeight: number, maxHeight: number) {
    const [measured, setMeasured] = useState(minHeight);
    const ref = useRef<ComponentRef<typeof TextInput>>(null);
    const previousLength = useRef(value.length);
    const caret = useRef(0);
    const onSelectionChange: TextInputProps['onSelectionChange'] = ({ nativeEvent: { selection } }) => {
        caret.current = selection.start === selection.end ? selection.end : -1;
    };
    // A single paste can grow the field and leave iOS scrolled to the top.
    // Reassert the existing end caret after layout, without moving mid-draft edits.
    useEffect(() => {
        const end = value.length;
        const added = end - previousLength.current;
        previousLength.current = end;
        if (Platform.OS !== 'ios' || added < 2) return;
        const frame = requestAnimationFrame(() => {
            if (caret.current === end && ref.current?.isFocused()) ref.current.setSelection(end, end);
        });
        return () => cancelAnimationFrame(frame);
    }, [value]);

    // iOS Fabric emits content-size changes during layout. A fixed height
    // prevents that layout from growing, so let iOS size between the bounds.
    if (Platform.OS === 'ios') return { style: { minHeight, maxHeight }, bindings: { ref, onSelectionChange } };
    const onContentSizeChange: TextInputProps['onContentSizeChange'] = event => {
        const height = Math.ceil(event.nativeEvent.contentSize.height);
        if (Number.isFinite(height)) setMeasured(Math.max(minHeight, height));
    };
    return {
        style: { minHeight, maxHeight, height: value ? Math.min(measured, maxHeight) : minHeight },
        bindings: { onContentSizeChange },
    };
}
