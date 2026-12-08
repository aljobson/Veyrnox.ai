import { ds } from '../../theme';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from '../ui';

export type ComposerMessage = { text: string; danger?: boolean; action?: ReactNode; testID?: string };
/** Callers supply messages in priority order and the form shows the first: each caller lists what blocks the button before its notices. */
export function ComposerStatus({ messages }: { messages: readonly (ComposerMessage | null | false | undefined)[] }) {
    const message = messages.find((item): item is ComposerMessage => !!item && !!item.text);
    if (!message) return null;
    return <View testID="create-status" style={{ flexDirection: 'row', alignItems: 'center', gap: ds.space.sm }}>
        <Text testID={message.testID} variant="caption" tone={message.danger ? 'danger' : 'secondary'} accessibilityRole={message.danger ? 'alert' : undefined} accessibilityLiveRegion={message.danger ? undefined : 'polite'} style={{ flex: 1 }}>{message.text}</Text>
        {message.action}
    </View>;
}
