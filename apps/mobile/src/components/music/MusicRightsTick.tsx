import { Pressable, View } from 'react-native';
import { MIN_TARGET } from '../../lib/a11y';
import { rawText, t } from '../../lib/i18n';
import { playSelection } from '../../lib/haptics';
import { ds } from '../../theme';
import { Icon, Text, themedStyles, useThemedStyles } from '../ui';

/** The promise that the lyrics may be used. Only the person sets it, and new or restored words ask again. */
export function MusicRightsTick({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
    const s = useThemedStyles(sheets), label = t('app.music.suno.rights');
    return <Pressable accessibilityRole="checkbox" accessibilityLabel={rawText(label)} accessibilityState={{ checked }}
        onPress={() => { void playSelection(); onChange(!checked); }} style={s.row}>
        <View style={[s.box, checked && s.on]}>{checked ? <Icon name="check" size={16} tone="accent" /> : null}</View>
        <Text variant="footnote" tone="secondary" style={s.label}>{label}</Text>
    </Pressable>;
}
const sheets = themedStyles(p => ({
    row: { minHeight: MIN_TARGET, flexDirection: 'row', alignItems: 'center', gap: ds.space.sm },
    box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1, borderColor: p.textTertiary, alignItems: 'center', justifyContent: 'center' },
    on: { borderColor: p.accent },
    label: { flex: 1 },
}));
