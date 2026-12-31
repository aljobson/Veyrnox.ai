import type { ViewStyle } from 'react-native';
import { evaluatedReveal, evaluatedTransform } from '../../../../app/veyrnox/_lib/editorAnimation.mjs';
import { TEXT_REVEALS } from '../../../../app/veyrnox/_lib/editorMotionRecipes.mjs';
import { evaluatedMask } from '../../../../app/veyrnox/_lib/editorMask.mjs';
import type { EditorPreviewTransition } from './editorPreviewPlan';
import type { Clip, TextClip } from './nativeEditorModel';

/** Part of a picture, in points from its own top left corner. */
export type LiveWindow = { left: number; top: number; width: number; height: number; radius?: number | `${number}%` };
type Fraction = { x: number; y: number; width: number; height: number };
type Mask = Fraction & { rotation: number; feather: number; inverted: boolean };

const WHOLE: Fraction = { x: 0, y: 0, width: 1, height: 1 };
/** A view can be cut to a box or a circle. These shapes fade in instead, which is closer than a sudden cut. */
export const FADED_SHAPES: ReadonlySet<string> = new Set(['iris-close', 'clock', 'blinds', 'pixels']);
const isWhole = (box: Fraction) => box.x <= 0 && box.y <= 0 && box.x + box.width >= 1 && box.y + box.height >= 1;
/** A waiting clip holds its first look and an ended one its last, as the exporter does under a transition. */
const within = (offset: number, len: number) => Math.max(0, Math.min(offset, len - 1));

function overlap(a: Fraction, b: Fraction): Fraction {
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    return { x, y, width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x), height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y) };
}

/** The part a wipe or barn doors has uncovered, matching clipPictureWipe and shapeClipOps on the website. */
function uncovered(transition: EditorPreviewTransition | null | undefined): Fraction {
    if (transition?.shape?.kind === 'barn') return { ...WHOLE, x: (1 - transition.shape.progress) / 2, width: transition.shape.progress };
    if (!transition?.wipe) return WHOLE;
    const { direction, progress } = transition.wipe;
    if (direction === 'right') return { ...WHOLE, x: 1 - progress, width: progress };
    if (direction === 'up') return { ...WHOLE, y: 1 - progress, height: progress };
    if (direction === 'down') return { ...WHOLE, height: progress };
    return { ...WHOLE, width: progress };
}

/** Places a moving clip: its own motion, its animation and its part of a transition. */
export function livePictureStyle(clip: Clip, offset: number, width: number, height: number, transition?: EditorPreviewTransition | null): ViewStyle {
    const v = evaluatedTransform(clip, within(offset, clip.len)), scale = v.scale * (transition?.zoom ?? 1);
    const alpha = transition?.shape && FADED_SHAPES.has(transition.shape.kind) ? transition.shape.progress : transition?.alpha ?? 1;
    return { opacity: v.opacity * alpha, transform: [
        { translateX: (v.x - .5 + (transition?.slideX ?? 0)) * width }, { translateY: (v.y - .5 + (transition?.slideY ?? 0)) * height },
        { rotate: `${v.rotation + (transition?.spin ?? 0)}deg` }, { scaleX: scale * (v.flipX ? -1 : 1) }, { scaleY: scale * (v.flipY ? -1 : 1) }] };
}

/** What is cut away from a moving clip. `cut` belongs to animations and transitions, `mask` to the clip's own mask. */
export function livePictureWindows(clip: Clip, offset: number, width: number, height: number, transition?: EditorPreviewTransition | null): { cut: LiveWindow | null; mask: LiveWindow | null } {
    const at = within(offset, clip.len), box = overlap(evaluatedReveal(clip, at) as Fraction, uncovered(transition));
    const circle = transition?.shape?.kind === 'iris-open' ? Math.hypot(width, height) / 2 * transition.shape.progress : null;
    const cut = circle !== null ? { left: width / 2 - circle, top: height / 2 - circle, width: circle * 2, height: circle * 2, radius: circle }
        : isWhole(box) ? null : { left: box.x * width, top: box.y * height, width: box.width * width, height: box.height * height };
    if (!clip.mask || clip.mask === 'none') return { cut, mask: null };
    const mask = evaluatedMask(clip, at) as Mask;
    if (mask.inverted || mask.rotation % 360 !== 0) return { cut, mask: null };
    const w = mask.width * width, h = mask.height * height;
    return { cut, mask: { left: mask.x * width - w / 2, top: mask.y * height - h / 2, width: w, height: h,
        radius: clip.mask === 'circle' ? '50%' : clip.mask === 'rounded' ? Math.min(w, h) * .15 : 0 } };
}

/** Moves a title about its own anchor on a canvas-sized layer. */
export function liveTextStyle(item: TextClip, offset: number, width: number, height: number): ViewStyle {
    const v = evaluatedTransform(item, within(offset, item.len));
    return { opacity: v.opacity, transformOrigin: [item.x * width, item.y * height, 0],
        transform: [{ translateX: (v.x - .5) * width }, { translateY: (v.y - .5) * height }, { rotate: `${v.rotation}deg` }, { scale: v.scale }] };
}

const titleMotions = (item: TextClip) => [item.animation?.in ?? 'none', item.animation?.out ?? 'none'];
export const titleMoves = (item: TextClip) => !!(item.animation || item.keyframes?.length);
export const titleWipes = (item: TextClip) => titleMotions(item).some(name => name.startsWith('wipe-'));
export const titleTypes = (item: TextClip) => titleMotions(item).some(name => TEXT_REVEALS.includes(name));
/** The uncovered part of a title that wipes in or out, or nothing once it is all there. */
export function liveTextWindow(item: TextClip, offset: number, block: LiveWindow): LiveWindow | null {
    const reveal = evaluatedReveal(item, within(offset, item.len)) as Fraction;
    if (isWhole(reveal)) return null;
    return { left: block.left + block.width * reveal.x, top: block.top + block.height * reveal.y, width: block.width * reveal.width, height: block.height * reveal.height };
}
