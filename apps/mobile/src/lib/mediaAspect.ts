import { formatCustomCanvasAspect, type CanvasAspect } from './nativeEditorModel';

const PRESETS = [['9:16', 9 / 16], ['16:9', 16 / 9], ['1:1', 1], ['4:5', 4 / 5]] as const;
const PRESET_TOLERANCE = 0.01;
const MAX_PART = 100; // the largest side a custom canvas ratio may have (editorCanvasFormat.mjs)

/** The canvas shape for a picture size: a preset when it is one, otherwise the closest allowed custom ratio. */
export function mediaAspect({ width, height }: { width: number; height: number }): CanvasAspect | null {
    if (!(width > 0) || !(height > 0)) return null;
    const ratio = width / height;
    const preset = PRESETS.find(([, value]) => Math.abs(ratio / value - 1) <= PRESET_TOLERANCE);
    if (preset) return preset[0];
    const heights = Array.from({ length: MAX_PART }, (_unused, index) => index + 1);
    const closest = heights
        .map(side => ({ width: Math.round(ratio * side), height: side }))
        .filter(part => part.width >= 1 && part.width <= MAX_PART)
        .reduce<{ width: number; height: number } | null>((best, part) =>
            !best || Math.abs(part.width / part.height - ratio) < Math.abs(best.width / best.height - ratio) - 1e-9 ? part : best, null);
    return closest ? formatCustomCanvasAspect(closest.width, closest.height) as CanvasAspect | null : null;
}
