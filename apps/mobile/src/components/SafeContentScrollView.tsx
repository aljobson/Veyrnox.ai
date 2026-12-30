import { useDockInset } from '../lib/bottomBar';
import type { ScrollViewProps, StyleProp, ViewStyle } from 'react-native';
import { ScrollView, View } from 'react-native';
import type { ReactNode, Ref, ComponentRef } from 'react';
import type { ScreenInsets } from '../lib/modalLayout';
import { useOptionalSafeAreaInsets } from '../lib/safeArea';
import { useTypingSideways } from '../lib/useKeyboardOpen';
import { KeyboardFormScrollView } from './KeyboardFormScrollView';
import { KeyboardScreen } from './KeyboardScreen';

export function screenSafePadding(insets: ScreenInsets, gutter: number, includeTopInset = false): ViewStyle {
    return {
        paddingTop: gutter + (includeTopInset ? insets.top : 0),
        paddingRight: gutter + insets.right,
        paddingBottom: gutter + insets.bottom,
        paddingLeft: gutter + insets.left,
    };
}

/** The device insets, less the bottom one where the app bar below the page already clears it. */
function usePageInsets(): ScreenInsets {
    const insets = useOptionalSafeAreaInsets();
    return { ...insets, bottom: useDockInset(insets.bottom) };
}

type SafeContentProps = ScrollViewProps & {
    gutter: number;
    includeTopInset?: boolean;
};

export function SafeContentScrollView({ contentContainerStyle, gutter, includeTopInset = false, ...props }: SafeContentProps) {
    const insets = usePageInsets();
    return <ScrollView {...props} contentContainerStyle={[contentContainerStyle, screenSafePadding(insets, gutter, includeTopInset)]} />;
}

// `footer` stays pinned under the scrolling form and above the keyboard; it then owns the bottom safe area.
// It steps aside while a person types on a phone held sideways, where it would cover the text.
export function SafeKeyboardFormScrollView({ contentContainerStyle, gutter, includeTopInset = false, style, footer, ...props }: SafeContentProps & { footer?: ReactNode; ref?: Ref<ComponentRef<typeof ScrollView>> }) {
    const insets = usePageInsets();
    const typingSideways = useTypingSideways();
    return <KeyboardScreen style={style as StyleProp<ViewStyle>}>
        <KeyboardFormScrollView {...props} contentContainerStyle={[contentContainerStyle, screenSafePadding(footer ? { ...insets, bottom: 0 } : insets, gutter, includeTopInset)]} />
        {footer ? <View style={[{ paddingTop: gutter / 2, paddingRight: gutter + insets.right, paddingBottom: gutter / 2 + insets.bottom, paddingLeft: gutter + insets.left }, typingSideways && { display: 'none' }]}>{footer}</View> : null}
    </KeyboardScreen>;
}
