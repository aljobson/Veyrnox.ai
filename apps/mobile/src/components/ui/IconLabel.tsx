import type { ReactNode } from 'react';
import { StyleSheet, View, type ColorValue } from 'react-native';
import type { MenuIcon } from '../../lib/menuIcons';
import { ds } from '../../theme';
import { Icon, type IconTone } from './Icon';

// A label with a small Phosphor icon beside it, in place of a tick or box glyph typed into the text. With no icon the
// label is drawn alone.
export function IconLabel({ icon, tint, tone, after = false, children }: { icon: MenuIcon | null; tint?: ColorValue; tone?: IconTone; after?: boolean; children: ReactNode }) {
    const mark = icon ? <Icon name={icon} size={16} tint={tint} tone={tone} /> : null;
    return <View style={styles.row}>{after ? null : mark}<View style={styles.label}>{children}</View>{after ? mark : null}</View>;
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: ds.space.xs, flexShrink: 1 }, label: { flexShrink: 1 } });
