import { useMemo } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { HEADER_MAX_FONT_SCALE } from '../../lib/a11y';
import { t } from '../../lib/i18n';
import type { Canvas, CanvasAspect, Timeline } from '../../lib/nativeEditorModel';
import { Icon } from '../ui/Icon';
import { RATIOS, originalAspect } from './EditorCanvasSheet';
import { styles } from './fullEditorStyles';

/** The line under the Simple preview. Its shape button drops a list open over the bottom of the picture; choosing a shape closes it. Custom sizes, fill and background are behind the last row. */
export function EditorShapeRow({ canvas, timeline, open, onOpen, onCanvas, onSettings }: {
    canvas: Canvas; timeline: Timeline; open: boolean; onOpen(open: boolean): void; onCanvas(patch: Partial<Canvas>): void; onSettings(): void;
}) {
    const original = useMemo(() => originalAspect(timeline), [timeline]);
    const shapes: { value: CanvasAspect; label: string }[] = [
        ...RATIOS.map(value => ({ value, label: value })),
        ...(original && !RATIOS.includes(original) ? [{ value: original, label: t('editorParity.original') }] : []),
    ];
    const current = shapes.find(shape => shape.value === canvas.aspect_ratio)?.label ?? canvas.aspect_ratio.replace('custom:', '');
    const pick = (aspect_ratio: CanvasAspect) => { onOpen(false); if (aspect_ratio !== canvas.aspect_ratio) onCanvas({ aspect_ratio }); };
    return <View style={styles.simplePreviewFooter}>
        <Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.eyebrow}>{t('editor.pREVIEW')}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`${t('editor.shape')} · ${current}`} accessibilityState={{ expanded: open }} onPress={() => onOpen(!open)}
            style={({ pressed }) => [styles.previewAspect, pressed && styles.pressed]}><Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.previewAspectText}>{current}</Text>
            <View style={open ? styles.shapeCaretOpen : undefined}><Icon name="caretDown" size={16} tint={styles.previewAspectText.color} /></View></Pressable>
        {open ? <View testID="editor-shape-menu" style={styles.shapeMenu}>
            <ScrollView testID="editor-shape-choices" style={styles.shapeMenuList} accessibilityRole="radiogroup" accessibilityLabel={t('editor.shape')}>
                {shapes.map(({ value, label }) => { const selected = canvas.aspect_ratio === value; return <Pressable key={value} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected }}
                    onPress={() => pick(value)} style={({ pressed }) => [styles.shapeMenuRow, pressed && styles.pressed]}>
                    <Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={[styles.shapeMenuText, selected && styles.shapeMenuTextSelected]}>{label}</Text>
                    {selected ? <Icon name="check" size={20} tint={styles.shapeMenuTextSelected.color} /> : null}
                </Pressable>; })}
            </ScrollView>
            <Pressable accessibilityRole="button" accessibilityLabel={t('editorParity.canvasSettings')} onPress={() => { onOpen(false); onSettings(); }}
                style={({ pressed }) => [styles.shapeMenuRow, styles.shapeMenuSettings, pressed && styles.pressed]}>
                <Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.shapeMenuText}>{t('editorParity.canvasSettings')}</Text></Pressable>
        </View> : null}
    </View>;
}
