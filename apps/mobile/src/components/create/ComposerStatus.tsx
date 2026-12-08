import { ds } from '../../theme';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from '../ui';

export type ComposerMessage = { text: string; danger?: boolean; action?: ReactNode; testID?: string };
/** Callers supply messages in priority order; the form shows one. A danger message outranks every notice, so a blocking reason is never hidden. */
export function ComposerStatus({ messages }: { messages: readonly (ComposerMessage | null | false | undefined)[] }) {
    const present = messages.filter((item): item is ComposerMessage => !!item && !!item.text);
    const message = present.find(item => item.danger) ?? present[0];
    if (!message) return null;
    return <View testID="create-status" style={{ flexDirection: 'row', alignItems: 'center', gap: ds.space.sm }}>
        <Text testID={message.testID} variant="caption" tone={message.danger ? 'danger' : 'secondary'} accessibilityRole={message.danger ? 'alert' : undefined} accessibilityLiveRegion={message.danger ? undefined : 'polite'} style={{ flex: 1 }}>{message.text}</Text>
        {message.action}
    </View>;
}
