// Website painter for the live Oddling preview: loads the layer pictures once, tints them, and stacks them on a canvas.
import { oddlingStage } from './oddlingStage.js';
import { stagePath } from './oddlingStageLayers.js';
import { stageFrame, stageSteps } from './oddlingStageGeometry.js';

const KEEP_TINTED = 24; // each is a full picture in memory; a character that needs more keeps all of its own
const pictures = new Map(), tinted = new Map();

function picture(id) {
  if (!pictures.has(id)) {
    pictures.set(id, new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => { pictures.delete(id); reject(new Error(`Preview picture ${id} did not load`)); };
      img.src = stagePath(id);
    }));
  }
  return pictures.get(id);
}
/** The picture with each colour channel multiplied, kept for the next paint. */
function colour(id, img, tint, keep) {
  if (!tint) return img;
  const key = `${id}|${tint.map((v) => v.toFixed(3)).join()}`, held = tinted.get(key);
  if (held) { tinted.delete(key); tinted.set(key, held); return held; }
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(img, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height), data = pixels.data, [r, g, b] = tint;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3]) { data[i] *= r; data[i + 1] *= g; data[i + 2] *= b; }
  context.putImageData(pixels, 0, 0);
  tinted.set(key, canvas);
  if (tinted.size > keep) tinted.delete(tinted.keys().next().value);
  return canvas;
}

const spares = []; // two canvases, used again for every paint
/** A clear canvas as large as this one, to put a part together on. */
function emptySheet(n, { width, height }) {
  const sheet = (spares[n] ||= document.createElement('canvas').getContext('2d'));
  if (sheet.canvas.width !== width || sheet.canvas.height !== height) Object.assign(sheet.canvas, { width, height });
  sheet.setTransform(1, 0, 0, 1, 0, 0);
  sheet.globalCompositeOperation = 'source-over';
  sheet.clearRect(0, 0, width, height);
  sheet.imageSmoothingQuality = 'high';
  return sheet;
}

/** Loads what these picks need. Resolves to a ready-to-paint scene; a picture that fails to load is left out and `missing` counts it. */
export async function prepareStage(picks) {
  const stage = oddlingStage(picks), parts = stage.ops.map(stageSteps).filter(Boolean);
  const ids = [...new Set(parts.filter((part) => part.id).map((part) => part.id))];
  const loaded = await Promise.allSettled(ids.map(picture)), images = new Map(ids.map((id, i) => [id, loaded[i].status === 'fulfilled' ? loaded[i].value : null]));
  return { stage, parts, images, missing: loaded.filter((one) => one.status === 'rejected').length };
}
export const frameFor = (scene, focus) => stageFrame(scene.stage, scene.parts, focus);

/** Paints a prepared scene so that `frame` fits inside the canvas, standing on its bottom edge. */
export function paintStage(canvas, scene, frame) {
  const context = canvas.getContext('2d'), [fx, fy, fw, fh] = frame, scale = Math.min(canvas.width / fw, canvas.height / fh);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalCompositeOperation = 'source-over';
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  const view = (target) => target.setTransform(scale, 0, 0, scale, Math.round((canvas.width - fw * scale) / 2 - fx * scale), Math.round((canvas.height - fh * scale) / 2 - fy * scale));
  const whole = (v) => Math.round(v * scale) / scale, snapped = ([x, y, w, h]) => [whole(x), whole(y), whole(x + w) - whole(x), whole(y + h) - whole(y)]; // strips of a bent picture meet on whole pixels: no gap, and nothing see-through is painted twice
  const keep = Math.max(KEEP_TINTED, scene.parts.filter((part) => part.tint).length);
  const put = (target, { id, tint, steps, place, clip, bent }) => {
    const img = scene.images.get(id);
    if (!img) return;
    const source = colour(id, img, tint, keep);
    view(target);
    if (place) { target.translate(place.x, place.y); if (place.turn) target.rotate((place.turn * Math.PI) / 180); target.scale(place.sx, place.sy); }
    target.save();
    if (clip) { target.beginPath(); for (const point of clip) target.lineTo(...point); target.clip(); }
    for (const step of steps) target.drawImage(source, ...step.slice(0, 4), ...(bent ? snapped(step.slice(4)) : step.slice(4)));
    target.restore();
  };
  const putOn = (part) => { // the part, kept only where the thing it is painted on is
    const sheet = emptySheet(0, canvas), under = emptySheet(1, canvas);
    put(sheet, part);
    put(under, part.on);
    sheet.setTransform(1, 0, 0, 1, 0, 0);
    sheet.globalCompositeOperation = 'destination-in'; // in one go and with no outline in force, which would limit what it clears
    sheet.drawImage(under.canvas, 0, 0);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.drawImage(sheet.canvas, 0, 0);
  };
  for (const part of scene.parts) { if (part.on) putOn(part); else put(context, part); }
  view(context);
  context.globalCompositeOperation = 'destination-over'; // the shadow on the floor goes under everything
  context.translate(0, scene.stage.feet - 4); context.scale(1, 0.13);
  const shade = context.createRadialGradient(0, 0, 10, 0, 0, 190);
  shade.addColorStop(0, 'rgba(0,0,0,0.42)'); shade.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = shade; context.fillRect(-200, -200, 400, 400);
  context.globalCompositeOperation = 'source-over';
}
