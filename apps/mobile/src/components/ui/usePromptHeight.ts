import { useState } from 'react';
import { Platform, type TextInputProps } from 'react-native';

// A scrollable native TextInput doesn't always grow with its content. Measure
// wrapped lines as well as explicit newlines, then let the field scroll at its cap.
export function usePromptHeight(value: string, minHeight: number, maxHeight: number) {
    const [measured, setMeasured] = useState(minHeight);
    // iOS Fabric emits content-size changes during layout. A fixed height
    // prevents that layout from growing, so let iOS size between the bounds.
    if (Platform.OS === 'ios') return { style: { minHeight, maxHeight }, onContentSizeChange: undefined };
    const onContentSizeChange: TextInputProps['onContentSizeChange'] = event => {
        const height = Math.ceil(event.nativeEvent.contentSize.height);
        if (Number.isFinite(height)) setMeasured(Math.max(minHeight, height));
    };
    return {
        style: { minHeight, maxHeight, height: value ? Math.min(measured, maxHeight) : minHeight },
        onContentSizeChange,
    };
}
