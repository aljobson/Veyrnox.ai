// Phone painter for the live Oddling preview: the same list of pictures the website stacks (oddlingStage.js), recorded once per pick as a Skia picture.
import { BlendMode, ClipOp, FilterMode, MipmapMode, Skia, TileMode, type SkCanvas, type SkImage, type SkPicture } from '@shopify/react-native-skia';
import { oddlingStage } from '../../../../../app/veyrnox/_lib/oddlingStage.js';
import { stageFrame, stageSteps } from '../../../../../app/veyrnox/_lib/oddlingStageGeometry.js';
import { sanitizePicks, type Picks } from '../oddlingsBuilder';
import { stageLayerBytes } from '../oddlingsPortraitFile';

export type StageFocus = 'face' | 'head' | 'body';
type Step = [number, number, number, number, number, number, number, number];
interface Part { id?: string; tint?: number[] | null; steps: Step[]; place: { x: number; y: number; sx: number; sy: number; turn?: number } | null; erase?: boolean }
export interface StageScene { picks: Picks; picture: SkPicture; missing: number; seen: ReadonlySet<string>; frames: Record<StageFocus, number[]> }

const KEEP_IMAGES = 48; // each is a full picture in memory
const SPACE = Skia.XYWHRect(-1400, -1800, 2800, 4200); // the whole stage, with room for the tallest hair
const images = new Map<string, Promise<SkImage | null>>();

async function decode(id: string): Promise<SkImage | null> {
    const bytes = await stageLayerBytes(id);
    return bytes ? Skia.Image.MakeImageFromEncoded(Skia.Data.fromBytes(bytes)) : null;
}
/** One decoded layer, or null when it could not be loaded; a failure is forgotten, so the next pick tries again. */
function layer(id: string): Promise<SkImage | null> {
    const held = images.get(id);
    if (held) { images.delete(id); images.set(id, held); return held; }
    const loading = decode(id).catch(() => null).then((image) => { if (!image) images.delete(id); return image; });
    images.set(id, loading);
    return loading;
}
function forgetOldest(inUse: ReadonlySet<string>) {
    for (const id of [...images.keys()]) { if (images.size <= KEEP_IMAGES) return; if (!inUse.has(id)) images.delete(id); }
}

function drawPart(canvas: SkCanvas, part: Part, image: SkImage | null) {
    const paint = Skia.Paint();
    if (part.erase) {
        paint.setBlendMode(BlendMode.Clear);
        for (const [, , , , x, y, w, h] of part.steps) canvas.drawRect(Skia.XYWHRect(x, y, w, h), paint);
        return;
    }
    if (!image) return;
    if (part.tint) { const [r, g, b] = part.tint; paint.setColorFilter(Skia.ColorFilter.MakeMatrix([r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0])); }
    canvas.save();
    if (part.place) { canvas.translate(part.place.x, part.place.y); if (part.place.turn) canvas.rotate(part.place.turn, 0, 0); canvas.scale(part.place.sx, part.place.sy); }
    for (const [sx, sy, sw, sh, x, y, w, h] of part.steps) canvas.drawImageRectOptions(image, Skia.XYWHRect(sx, sy, sw, sh), Skia.XYWHRect(x, y, w, h), FilterMode.Linear, MipmapMode.Linear, paint);
    canvas.restore();
}
function drawShadow(canvas: SkCanvas, feet: number) {
    const paint = Skia.Paint();
    paint.setShader(Skia.Shader.MakeRadialGradient({ x: 0, y: 0 }, 190, [Skia.Color('rgba(0,0,0,0.42)'), Skia.Color('rgba(0,0,0,0)')], null, TileMode.Clamp));
    canvas.save();
    canvas.translate(0, feet - 4);
    canvas.scale(1, 0.13);
    canvas.drawCircle(0, 0, 190, paint);
    canvas.restore();
}

/** Loads what these picks need and records the figure. A layer that did not load is left out and counted in `missing`. */
export async function prepareStage(picks: Picks): Promise<StageScene> {
    const stage = oddlingStage(sanitizePicks(picks)), parts = (stage.ops as object[]).map((op) => stageSteps(op)).filter(Boolean) as Part[];
    const ids = [...new Set(parts.flatMap((part) => (part.id ? [part.id] : [])))], loaded = new Map<string, SkImage | null>();
    await Promise.all(ids.map(async (id) => { loaded.set(id, await layer(id)); }));
    const recorder = Skia.PictureRecorder(), canvas = recorder.beginRecording(SPACE);
    drawShadow(canvas, stage.feet);
    canvas.saveLayer(); // a taken-off arm is cleared from the figure, not from the wall behind it
    canvas.clipRect(SPACE, ClipOp.Intersect, false);
    for (const part of parts) drawPart(canvas, part, part.id ? loaded.get(part.id) ?? null : null);
    canvas.restore();
    const frame = (focus: StageFocus): number[] => stageFrame(stage, parts, focus);
    forgetOldest(new Set(ids));
    return { picks, picture: recorder.finishRecordingAsPicture(), missing: [...loaded.values()].filter((image) => !image).length, seen: stage.seen as Set<string>, frames: { face: frame('face'), head: frame('head'), body: frame('body') } };
}
