// Website painter for the live Oddling preview: loads the layer pictures once, tints them, and stacks them on a canvas.
import { oddlingStage } from './oddlingStage.js';
import { STAGE_DIR } from './oddlingStageLayers.js';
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
      img.src = `${STAGE_DIR}${id}.webp`;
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
  const view = () => context.setTransform(scale, 0, 0, scale, (canvas.width - fw * scale) / 2 - fx * scale, (canvas.height - fh * scale) / 2 - fy * scale);
  const keep = Math.max(KEEP_TINTED, scene.parts.filter((part) => part.tint).length);
  for (const { id, tint, steps, place, erase } of scene.parts) {
    view();
    if (erase) { context.globalCompositeOperation = 'destination-out'; for (const step of steps) context.fillRect(...step.slice(4)); context.globalCompositeOperation = 'source-over'; continue; }
    const img = scene.images.get(id);
    if (!img) continue;
    const source = colour(id, img, tint, keep);
    if (place) { context.translate(place.x, place.y); if (place.turn) context.rotate((place.turn * Math.PI) / 180); context.scale(place.sx, place.sy); }
    for (const step of steps) context.drawImage(source, ...step);
  }
  view();
  context.globalCompositeOperation = 'destination-over'; // the shadow on the floor goes under everything
  context.translate(0, scene.stage.feet - 4); context.scale(1, 0.13);
  const shade = context.createRadialGradient(0, 0, 10, 0, 0, 190);
  shade.addColorStop(0, 'rgba(0,0,0,0.42)'); shade.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = shade; context.fillRect(-200, -200, 400, 400);
  context.globalCompositeOperation = 'source-over';
}
