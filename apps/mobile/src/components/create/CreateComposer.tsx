import { ds } from '../../theme';
import { useState, type ReactNode, type RefObject, type ComponentRef } from 'react';
import { ScrollView, View } from 'react-native';
import { Stack } from 'expo-router';
import { headerCreditsOptions } from '../HeaderChips';
import { KeyboardFormScrollView } from '../KeyboardFormScrollView';
import { KeyboardScreen } from '../KeyboardScreen';
import { themedStyles, useThemedStyles } from '../ui';
import { t } from '../../lib/i18n';
import { useKeyboardOpen } from '../../lib/useKeyboardOpen';
import { useOptionalSafeAreaInsets } from '../../lib/safeArea';

/** Less free height than this and the result panel would only be a cut-off picture. */
export const RESULT_ROOM = 120;

/**
 * The frame of the Image and Video form. The form is as high as its content and shrinks when there is no room, so the priced
 * button follows it directly, as on the website, and still never scrolls away. What is left under the button shows `result`.
 * `below` is for the Create tab: the other ways to start, hidden while the person types.
 */
export function CreateComposer({ children, footer, attach, attachOpen = false, result, below, inTab = false, scrollRef }: {
    children: ReactNode; footer: ReactNode; attach: ReactNode; attachOpen?: boolean; result?: ReactNode; below?: ReactNode; inTab?: boolean;
    scrollRef: RefObject<ComponentRef<typeof ScrollView> | null>;
}) {
    const s = useThemedStyles(sheets);
    const insets = useOptionalSafeAreaInsets();
    const typing = useKeyboardOpen();
    const [room, setRoom] = useState(0);
    // In the tab the bar below owns the bottom of the screen, and its scene already keeps clear of the sides.
    const side = { paddingLeft: ds.space.gutter + (inTab ? 0 : insets.left), paddingRight: ds.space.gutter + (inTab ? 0 : insets.right) };
    return <View style={s.screen}>
        {/* The attach panel is not a native modal, so while it is open the header offers nothing to press: no back or credits.
            The tab keeps its own header: the panel covers the form only. */}
        <Stack.Screen options={inTab ? { title: t('label.Create') } : attachOpen
            ? { title: t('label.Create'), headerLeft: () => null, headerBackVisible: false, gestureEnabled: false, headerRight: () => null, unstable_headerRightItems: () => [] }
            : { title: t('label.Create'), headerLeft: undefined, headerBackVisible: true, gestureEnabled: true, ...headerCreditsOptions() }} />
        <KeyboardScreen style={s.screen}>
            <KeyboardFormScrollView ref={scrollRef} style={s.form} contentContainerStyle={[s.body, side]} keyboardShouldPersistTaps="handled">{children}</KeyboardFormScrollView>
            <View testID="create-action" style={[s.action, side]}>{footer}</View>
            <View testID="create-result-room" style={s.room} onLayout={event => setRoom(event.nativeEvent.layout.height)}>
                {result && room >= RESULT_ROOM ? <View style={[s.result, side]}>{result}</View> : null}
            </View>
            {below && !typing ? <View style={side}>{below}</View> : null}
            {inTab ? null : <View style={{ height: insets.bottom }} />}
        </KeyboardScreen>
        {attach}
    </View>;
}
const sheets = themedStyles(p => ({
    screen: { flex: 1, backgroundColor: p.bg },
    form: { flexGrow: 0, flexShrink: 1 },
    body: { gap: ds.space.md, paddingVertical: ds.space.gutter },
    action: { paddingVertical: ds.space.gutter / 2 },
    room: { flex: 1, minHeight: 0, overflow: 'hidden' },
    result: { flex: 1, paddingVertical: ds.space.sm },
}));
