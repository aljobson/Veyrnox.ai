import { rawText } from '../../lib/i18n/translate';
import { Pressable, Text, View } from 'react-native';
import { useOptionLists } from '../create/OptionList';
import { PickList, type PickChoice } from '../oddlings/PickList';
import { touchTarget } from '../../lib/a11y';
import { colors } from '../../theme';

export function FilmSelect({ label, value, options, onChange }: {
    label: string; value: string; options: readonly PickChoice[]; onChange: (value: string) => void;
}) {
    const lists = useOptionLists<'choices'>(), opener = lists.opener('choices');
    const current = options.find(option => option.value === value)?.label ?? value;
    return <View style={{ gap: 8 }}>
        <Pressable ref={opener.ref} accessibilityRole="button" accessibilityLabel={rawText(`${label}, ${current}`)} accessibilityState={{ expanded: opener.expanded }} onPress={opener.onPress}
            style={{ ...touchTarget, borderWidth: 1, borderColor: opener.expanded ? colors.accent : colors.border, borderRadius: 12, padding: 12, gap: 6 }}>
            <Text style={{ color: colors.muted }}>{label}</Text>
            <Text style={{ color: colors.text }}>{current}</Text>
        </Pressable>
        <PickList title={label} choices={options} value={value} noneLabel={null} onPick={onChange} {...lists.list('choices')} />
    </View>;
}
