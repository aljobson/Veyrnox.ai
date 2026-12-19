import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { rawText } from '../lib/i18n/translate';
import { toolDrawings } from '../lib/toolDrawings';
import { TEXT_SCALE } from '../theme';
import { Text } from './ui';
import { useAppearance } from './ui/AppearanceContext';

export type ToolAction = { key: string; label: string; hint?: string; selected?: boolean; onPress: () => void };

const colors = {
    light: { bg: '#FFFFFF', ink: '#19232C', circle: '#E8F1FC', pressed: '#D2E5FA', focus: '#146755' },
    dark: { bg: '#131B24', ink: '#F1F5F9', circle: '#26394F', pressed: '#354D68', focus: '#84DFCB' },
};

export function useToolColors() {
    const { scheme, settings } = useAppearance();
    return { ...colors[scheme], textScale: TEXT_SCALE[settings.textSize] };
}

export function ToolDrawing({ name }: { name: string }) {
    const { ink } = useToolColors();
    const path = toolDrawings[name] || toolDrawings.other;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="84" height="84" viewBox="0 0 24 24"><path d="${path}" fill="none" stroke="${ink}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    return <Image accessible={false} importantForAccessibility="no" style={styles.icon} source={{ uri: 'data:image/svg+xml;base64,' + btoa(svg) }} />;
}

export function ToolGrid({ items, compact = false }: { items: ToolAction[]; compact?: boolean }) {
    const { fontScale } = useWindowDimensions();
    const [width, setWidth] = useState(0);
    const [focus, setFocus] = useState<string>();
    const palette = useToolColors();
    const minimum = (compact ? 104 : 78) * Math.max(1, fontScale * palette.textScale);
    const columns = Math.max(1, Math.min(6, Math.floor((width + 8) / (minimum + 8))));
    const cellWidth = (width + 8) / columns - 8;

    return (
        <View onLayout={e => setWidth(e.nativeEvent.layout.width)}
            style={[styles.grid, { rowGap: compact ? 16 : 20, backgroundColor: palette.bg }]}>
            {items.map(item => (
                <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={rawText(item.label)}
                    accessibilityHint={item.hint ? rawText(item.hint) : undefined}
                    accessibilityState={{ selected: item.selected }}
                    onFocus={() => setFocus(item.key)} onBlur={() => setFocus(undefined)} onPress={item.onPress}
                    style={({ pressed }) => [styles.cell, { width: width ? cellWidth : '100%' },
                        focus === item.key && { outlineColor: palette.focus, outlineWidth: 2, outlineOffset: 3 },
                        compact && pressed && styles.pressed]}>
                    {({ pressed }) => <>
                        <View style={!compact && [styles.circle, { backgroundColor: pressed ? palette.pressed : palette.circle }]}>
                            <ToolDrawing name={item.key} />
                        </View>
                        <Text variant="callout" style={[styles.label, { color: palette.ink, fontSize: 14 * palette.textScale, lineHeight: 19 * palette.textScale }]}>{item.label}</Text>
                        {item.selected && <View style={[styles.mark, { backgroundColor: palette.ink }]} />}
                    </>}
                </Pressable>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8 },
    cell: { alignItems: 'center', minHeight: 88, minWidth: 48, gap: 8, borderRadius: 8 },
    circle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
    icon: { width: 28, height: 28 },
    label: { width: '100%', textAlign: 'center', fontWeight: '500' },
    mark: { width: 24, height: 2 },
    pressed: { opacity: 0.65 },
});
