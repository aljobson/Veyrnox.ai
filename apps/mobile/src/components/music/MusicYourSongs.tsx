import { useState, type ComponentProps } from 'react';
import { Pressable, View } from 'react-native';
import { MIN_TARGET } from '../../lib/a11y';
import { rawText, t } from '../../lib/i18n';
import { ds } from '../../theme';
import { Icon, Text } from '../ui';
import { MusicQueue } from './MusicQueue';

/** The songs made from this page, under the form. It opens by itself when a new song starts. */
export function MusicYourSongs(props: ComponentProps<typeof MusicQueue>) {
    const count = props.entries.length;
    const [open, setOpen] = useState(count > 0), [seen, setSeen] = useState(count);
    if (seen !== count) { setSeen(count); if (count > seen) setOpen(true); }
    const label = t('app.music.suno.yourSongs', { count });
    return <View style={{ gap: ds.space.md }}>
        <Pressable accessibilityRole="button" accessibilityLabel={rawText(label)} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
            style={{ minHeight: MIN_TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: ds.space.sm }}>
            <Text variant="bodyStrong" style={{ flexShrink: 1 }}>{label}</Text>
            <View style={open ? { transform: [{ rotate: '180deg' }] } : undefined}><Icon name="caretDown" size={16} tone="secondary" /></View>
        </Pressable>
        {open ? <MusicQueue {...props} /> : null}
    </View>;
}
