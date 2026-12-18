import { SheetFocusContext } from './KeyboardFocusContext';
import { useContext, type ComponentRef, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, View, type ViewProps } from 'react-native';

// Measure the actual screen origin, including navigation chrome and banners. Fixed
// 88/90pt guesses stop working with different safe areas or a visible offline strip.
export function KeyboardScreen({ children, style, onViewportHeightChange }: {
    children: ReactNode; style?: ViewProps['style']; onViewportHeightChange?(height: number): void;
}) {
    const sheet = useContext(SheetFocusContext);
    const origin = useRef<ComponentRef<typeof View>>(null);
    const [offset, setOffset] = useState(0);
    // A collapsing pin moves the scroll area while the keyboard is already open. Keep the
    // avoiding view directly under the sheet so its own layout includes the new y immediately.
    if (sheet?.adaptive && Platform.OS === 'ios') return (
        <KeyboardAvoidingView style={[{ flex: 1 }, style]} behavior="padding" keyboardVerticalOffset={sheet.offset}>
            <View style={{ flex: 1 }} onLayout={event => onViewportHeightChange?.(event.nativeEvent.layout.height)}>{children}</View>
        </KeyboardAvoidingView>
    );
    return <View ref={origin} style={[{ flex: 1 }, style]} onLayout={() => {
        origin.current?.measureInWindow((_x, y) => setOffset(y));
    }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={offset + (sheet?.offset ?? 0)}>
            <View style={{ flex: 1 }} onLayout={event => onViewportHeightChange?.(event.nativeEvent.layout.height)}>{children}</View>
        </KeyboardAvoidingView>
    </View>;
}
