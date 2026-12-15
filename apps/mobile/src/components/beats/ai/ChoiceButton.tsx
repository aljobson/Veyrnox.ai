import { Button, Icon, Text, themedStyles, useThemedStyles } from '../../ui';
import { ds } from '../../../theme';

/** One choice in a list. The chosen one has a frame and a tick, also while the list is locked, and is read as selected. */
export function ChoiceButton({ label, selected, disabled, compact = false, onPress }: { label: string; selected: boolean; disabled: boolean; compact?: boolean; onPress(): void }) {
    const s = useThemedStyles(styles);
    return <Button label={label} size={compact ? 'sm' : 'lg'} variant="secondary" disabled={disabled} accessibilityState={{ selected }}
        style={[s.choice, compact && s.compact, selected && s.selected]} disabledStyle={selected ? s.lockedSelected : undefined} onPress={onPress}>
        {selected ? <Icon name="check" size={16} /> : null}
        {/* Long song names wrap: the track and bar at the end tell two parts of one song apart. */}
        <Text variant={compact ? 'footnote' : 'bodyStrong'} numberOfLines={0} adjustsFontSizeToFit={false} style={s.label}>{label}</Text>
    </Button>;
}
const styles = themedStyles(p => ({
    choice: { borderWidth: 2, borderColor: 'transparent', paddingVertical: ds.space.xs },
    compact: { paddingHorizontal: ds.space.sm },
    selected: { borderColor: p.accent, backgroundColor: p.accentSubtle },
    lockedSelected: { opacity: 1 },
    label: { flexShrink: 1, textAlign: 'center' },
}));
