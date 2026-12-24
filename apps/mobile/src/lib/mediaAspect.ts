import { formatCustomCanvasAspect, type CanvasAspect, type Media } from './nativeEditorModel';

const PRESETS = [['9:16', 9 / 16], ['16:9', 16 / 9], ['1:1', 1], ['4:5', 4 / 5]] as const;
const PRESET_TOLERANCE = 0.01;
const MAX_PART = 100; // the largest side a custom canvas ratio may have (editorCanvasFormat.mjs)

/** The canvas shape of the first video or picture whose size is known, or null when none is. */
export function mediaAspect(media: Iterable<Pick<Media, 'kind' | 'width' | 'height'>>): CanvasAspect | null {
    const sized = [...media].find(item => (item.kind === 'video' || item.kind === 'image') && Number(item.width) > 0 && Number(item.height) > 0);
    if (!sized) return null;
    const ratio = Number(sized.width) / Number(sized.height);
    const preset = PRESETS.find(([, value]) => Math.abs(ratio / value - 1) <= PRESET_TOLERANCE);
    if (preset) return preset[0];
    const heights = Array.from({ length: MAX_PART }, (_unused, index) => index + 1);
    const closest = heights
        .map(height => ({ width: Math.round(ratio * height), height }))
        .filter(part => part.width >= 1 && part.width <= MAX_PART)
        .reduce<{ width: number; height: number } | null>((best, part) =>
            !best || Math.abs(part.width / part.height - ratio) < Math.abs(best.width / best.height - ratio) - 1e-9 ? part : best, null);
    return closest ? formatCustomCanvasAspect(closest.width, closest.height) as CanvasAspect | null : null;
}
