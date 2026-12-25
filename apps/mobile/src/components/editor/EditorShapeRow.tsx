import { useMemo } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { HEADER_MAX_FONT_SCALE } from '../../lib/a11y';
import { t } from '../../lib/i18n';
import type { Canvas, Timeline } from '../../lib/nativeEditorModel';
import { RATIOS, originalAspect } from './EditorCanvasSheet';
import { Action, Choice } from './EditorControls';
import { styles } from './fullEditorStyles';

/** The line under the Simple preview. Its shape chip shows the shapes on that same line, so the picture above changes in view. Custom sizes, fill and background are behind the last button. */
export function EditorShapeRow({ canvas, timeline, open, onOpen, onCanvas, onSettings }: {
    canvas: Canvas; timeline: Timeline; open: boolean; onOpen(open: boolean): void; onCanvas(patch: Partial<Canvas>): void; onSettings(): void;
}) {
    const original = useMemo(() => originalAspect(timeline), [timeline]);
    const pick = (aspect_ratio: Canvas['aspect_ratio']) => { if (aspect_ratio !== canvas.aspect_ratio) onCanvas({ aspect_ratio }); };
    return <View style={styles.simplePreviewFooter}>
        {open ? <ScrollView testID="editor-shape-choices" horizontal showsHorizontalScrollIndicator={false} style={styles.shapeStrip} contentContainerStyle={styles.shapeStripContent}>
            <View accessibilityRole="radiogroup" accessibilityLabel={t('editor.shape')} style={styles.shapeStripContent}>
                {RATIOS.map(ratio => <Choice key={ratio} radio compact label={ratio} selected={canvas.aspect_ratio === ratio} onPress={() => pick(ratio)} />)}
                {original && !RATIOS.includes(original) ? <Choice radio compact label={t('editorParity.original')} selected={canvas.aspect_ratio === original} onPress={() => pick(original)} /> : null}
            </View>
            <Action label={t('editorParity.canvasSettings')} onPress={onSettings} compact />
        </ScrollView> : <Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.eyebrow}>{t('editor.pREVIEW')}</Text>}
        <Pressable accessibilityRole="button" accessibilityLabel={`${t('editor.shape')} · ${canvas.aspect_ratio}`} accessibilityState={{ expanded: open }} onPress={() => onOpen(!open)}
            style={({ pressed }) => [styles.previewAspect, pressed && styles.pressed]}><Text maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE} style={styles.previewAspectText}>{String.fromCodePoint(9635)} {canvas.aspect_ratio}</Text></Pressable>
    </View>;
}
