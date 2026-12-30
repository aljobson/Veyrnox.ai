import type { ReactNode } from 'react';
import { Canvas as DrawingCanvas, Path } from '@shopify/react-native-skia';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { canvasPixelSize, type Canvas } from '../../lib/nativeEditorModel';
import { studioColors as colors } from '../../theme';

const LINE = 5;
const GAP = 6;
const RADIUS = 14;
const EDGE = LINE + GAP;
const MAX_HEIGHT = 320;
const SCREEN_SHARE = 0.42;
const SHEET_PADDING = 24;

/** The largest picture in the shape of the canvas that fits the space. */
export function exportStageSize(canvas: Canvas, maxWidth: number, maxHeight: number) {
    const shape = canvasPixelSize(canvas.aspect_ratio);
    const scale = Math.min(maxWidth / shape.width, maxHeight / shape.height);
    return { width: Math.round(shape.width * scale), height: Math.round(shape.height * scale) };
}

/** A rounded rectangle that starts at the top centre and goes clockwise, so a trimmed end reads as progress. */
export function ringPath(width: number, height: number, line: number, radius: number): string {
    const near = line / 2, right = width - near, bottom = height - near, middle = width / 2;
    const r = Math.min(radius, middle - near, height / 2 - near);
    const corner = (x: number, y: number) => `A ${r} ${r} 0 0 1 ${x} ${y}`;
    return [`M ${middle} ${near}`, `L ${right - r} ${near}`, corner(right, near + r), `L ${right} ${bottom - r}`, corner(right - r, bottom),
        `L ${near + r} ${bottom}`, corner(near, bottom - r), `L ${near} ${near + r}`, corner(near + r, near), `L ${middle} ${near}`].join(' ');
}

/** The video of an export, in one place from the first frame to the finished file. `percent` draws the line around it. */
export function LocalExportStage({ canvas, percent, label, children }: { readonly canvas: Canvas; readonly percent: number | null; readonly label?: string; readonly children: ReactNode }) {
    const screen = useWindowDimensions();
    const size = exportStageSize(canvas, screen.width - (SHEET_PADDING + EDGE) * 2, Math.min(MAX_HEIGHT, screen.height * SCREEN_SHARE));
    const width = size.width + EDGE * 2, height = size.height + EDGE * 2;
    const path = ringPath(width, height, LINE, RADIUS + GAP);
    return <View style={[styles.stage, { width, height }]} {...(percent === null ? {}
        : { accessible: true, accessibilityRole: 'progressbar' as const, accessibilityLabel: label, accessibilityValue: { min: 0, max: 100, now: percent } })}>
        {percent === null ? null : <DrawingCanvas style={StyleSheet.absoluteFill} pointerEvents="none">
            <Path path={path} style="stroke" strokeWidth={LINE} color={colors.border} />
            <Path path={path} style="stroke" strokeWidth={LINE} strokeCap="round" color={colors.accent} end={percent / 100} />
        </DrawingCanvas>}
        <View style={[styles.picture, size]}>{children}</View>
    </View>;
}

const styles = StyleSheet.create({
    stage: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
    picture: { overflow: 'hidden', borderRadius: RADIUS, backgroundColor: colors.surface },
});
