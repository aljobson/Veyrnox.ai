import { View } from 'react-native';
import { ds } from '../../theme';
import { Button } from './Button';
import { Text } from './Text';
import { themedStyles, useThemedStyles } from './AppearanceContext';

type StepperRowProps = {
    value: string; lessLabel: string; moreLabel: string; onLess: () => void; onMore: () => void;
    lessDisabled?: boolean; moreDisabled?: boolean;
};

// One compact row instead of two full-width buttons: − value +. Each icon button keeps its full spoken label.
export function StepperRow({ value, lessLabel, moreLabel, onLess, onMore, lessDisabled, moreDisabled }: StepperRowProps) {
    const s = useThemedStyles(sheets);
    return <View style={s.row}>
        <Button variant="secondary" size="md" icon="minusCircle" iconOnly label={lessLabel} accessibilityLabel={lessLabel} disabled={lessDisabled} onPress={onLess} />
        <Text variant="bodyStrong" accessibilityLiveRegion="polite" style={s.value}>{value}</Text>
        <Button variant="secondary" size="md" icon="plus" iconOnly label={moreLabel} accessibilityLabel={moreLabel} disabled={moreDisabled} onPress={onMore} />
    </View>;
}
const sheets = themedStyles((p) => ({
    row: { flexDirection: 'row', alignItems: 'center', gap: ds.space.sm, padding: ds.space.xs, borderRadius: ds.radius.md, backgroundColor: p.surface },
    value: { flex: 1, textAlign: 'center' },
}));
