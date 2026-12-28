import { rawText } from '../../lib/i18n/translate';
import { Icon } from '../ui';
import { displayLabel } from '../../lib/displayLabels';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MIN_TARGET } from '../../lib/a11y';
import { plural, t } from '../../lib/i18n';
import { CATEGORIES, groupById, offeredGroup, optionLabel, swatchOf, type Category, type Picks } from '../../lib/oddlingsBuilder';
import { colors } from '../../theme';
import { useOptionLists } from '../create/OptionList';
import { PickList } from './PickList';

interface Props {
    categoryId: string;
    picks: Picks;
    onCategory: (id: string) => void;
    onPick: (groupId: string, value: string) => void;
}

export const pickedIn = (category: Category, picks: Picks): number => category.groupIds.filter((id) => picks[id]).length;

// Categories along the top (the web's rail), and under them one row per group showing the current pick.
export function CategoryList({ categoryId, picks, onCategory, onPick }: Props) {
    const lists = useOptionLists<string>();
    const offered = CATEGORIES.filter((c) => c.groupIds.some((id) => { const group = groupById(id); return group && offeredGroup(group, picks); }));
    const category = offered.find((c) => c.id === categoryId) ?? CATEGORIES[0];
    return (
        <View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
                {offered.map((item) => {
                    const on = item.id === category.id;
                    const n = pickedIn(item, picks);
                    return (
                        <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={rawText(n ? `${displayLabel(item.label)}, ${plural('oddlings.build.chosen', n)}` : displayLabel(item.label))} style={[styles.chip, on && styles.chipOn]} onPress={() => { lists.setOpen(null); onCategory(item.id); }}>
                            <Text style={[styles.chipText, on && styles.chipTextOn]}>{displayLabel(item.label)}{n ? ` · ${n}` : ''}</Text>
                        </Pressable>
                    );
                })}
            </ScrollView>
            <Text style={styles.hint}>{displayLabel(category.hint)}</Text>
            {category.groupIds.map((id) => {
                const full = groupById(id);
                const group = full && offeredGroup(full, picks);
                if (!group) return null;
                const value = picks[id];
                const shown = value ? displayLabel(optionLabel(id, value)) : t('oddlings.build.notSet');
                const opener = lists.opener(id);
                return (
                    <View key={id}>
                    <Pressable ref={opener.ref} accessibilityRole="button" accessibilityLabel={rawText(`${displayLabel(group.label)}: ${shown}`)} accessibilityState={{ expanded: opener.expanded }} style={styles.row} onPress={opener.onPress}>
                        <Text style={styles.rowLabel}>{displayLabel(group.label)}</Text>
                        <Text style={[styles.rowValue, !value && styles.rowEmpty]} numberOfLines={1}>{shown}</Text>
                        <Icon name="caretDown" size={20} tint={opener.expanded ? colors.accent : styles.chev.color} />
                    </Pressable>
                    <PickList title={displayLabel(group.label)} choices={group.options.map(([option, , label]) => ({ value: option, label: displayLabel(label), swatch: swatchOf(id, option) }))}
                        value={value || ''} onPick={next => onPick(id, next)} {...lists.list(id)} />
                    </View>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    rail: { gap: 8 },
    chip: { minHeight: MIN_TARGET, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
    chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    chipText: { color: colors.body, fontSize: 14 },
    chipTextOn: { color: colors.accentInk, fontWeight: '700' },
    hint: { color: colors.muted, fontSize: 13, marginVertical: 10 },
    row: { minHeight: MIN_TARGET, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    rowLabel: { color: colors.text, fontSize: 16, flex: 1 },
    rowValue: { color: colors.accent, fontSize: 15, maxWidth: '50%' },
    rowEmpty: { color: colors.muted },
    chev: { color: colors.muted, fontSize: 22 },
});
