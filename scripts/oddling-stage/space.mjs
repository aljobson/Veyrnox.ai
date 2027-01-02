// Puts a 1024 px tile into head space (eye line y 0, face 400 wide, chin near y 300) and remembers where each cut layer sits.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { UNDETECTED } from './anchors.mjs';
import { blurPlane, load, saveTrimmed } from './pixels.mjs';

export const TENTH = 102.4, FACE = 400, CHIN = 300;
const round = (n) => Math.round(n * 10) / 10;
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

export function makeSpace({ lift, out, marks }) {
  const layers = {};
  /** Anchor from the face detector: [centre x, eye line y, face width, chin y] in tenths. */
  const detected = (name) => {
    const m = marks[name];
    if (UNDETECTED[name]) return UNDETECTED[name];
    if (!m) throw new Error(`${name}: no detected face`);
    const eyes = [...m.le, ...m.re], jaw = m.jaw;
    return [mean(eyes.map((p) => p[0])) * 10, mean(eyes.map((p) => p[1])) * 10, Math.abs(jaw[0][0] - jaw.at(-1)[0]) * 10, jaw[8][1] * 10];
  };
  async function inHeadSpace(name, at = detected(name), overlay = true) {
    const [cx, eye, width, chin] = at;
    const sx = FACE / (width * TENTH), natural = (chin - eye) * TENTH;
    const sy = overlay ? Math.min(sx * 1.16, Math.max(sx * 0.86, CHIN / natural)) : sx;
    const img = await load(path.join(lift, `${name}.png`), [Math.round(1024 * sx), Math.round(1024 * sy)]);
    return { ...img, ox: cx * TENTH * sx, oy: eye * TENTH * sy, sx, sy, chin: natural * sy };
  }
  /** Detected points of one feature, in the head space of `img`. */
  const feature = (name, key, img) => (marks[name]?.[key] || []).map(([x, y]) => [x * 1024 * img.sx - img.ox, y * 1024 * img.sy - img.oy]);
  const centre = (points) => [mean(points.map((p) => p[0])), mean(points.map((p) => p[1]))];
  async function keep(id, img, extra = {}, from = [0, 0], quality = 84) {
    const file = path.join(out, `${id}.webp`);
    await mkdir(path.dirname(file), { recursive: true });
    const [x, y, w, h] = await saveTrimmed(img, file, quality);
    layers[id] = { at: [round(x - img.ox - from[0]), round(y - img.oy - from[1]), w, h], ...extra };
  }
  return { layers, lift, inHeadSpace, feature, centre, keep, detected, round };
}
/** A soft ellipse: 1 in the middle, 0 outside. */
export const blob = (x, y, rx, ry, soft = 0.45) => { const d = Math.hypot(x / rx, y / ry), t = Math.min(1, Math.max(0, (1 - d) / soft)); return t * t * (3 - 2 * t); };
/** How far a point is from the straight piece between two others. */
function away(x, y, [xi, yi], [xj, yj]) {
  const dx = xj - xi, dy = yj - yi, t = Math.min(1, Math.max(0, ((x - xi) * dx + (y - yi) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - xi - t * dx, y - yi - t * dy);
}
/** Soft line test, points in any unit: 1 within `half` of the line, falling to 0 within `soft` more. */
export const line = (points, half, soft = half) => (x, y) => Math.min(1, Math.max(0, 1 - (Math.min(...points.slice(1).map((to, i) => away(x, y, points[i], to))) - half) / soft));
/** Soft polygon test, points in any unit: 1 inside, falling to 0 within `soft` outside the edge. */
export function polygon(points, soft = 0.03) {
  return (x, y) => {
    let inside = false, near = Infinity;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i], [xj, yj] = points[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      near = Math.min(near, away(x, y, points[i], points[j]));
    }
    return inside ? 1 : Math.max(0, 1 - near / soft);
  };
}
/** How much of each pixel the outlines (points in tenths of the tile) cover, drawn once: far faster than asking for every pixel. `soft` is the width of the edge in pixels. */
export async function cover(img, outlines, soft = 1) {
  const d = outlines.map((points) => `M${points.map(([x, y]) => `${(x * TENTH * img.sx).toFixed(1)} ${(y * TENTH * img.sy).toFixed(1)}`).join('L')}Z`).join('');
  const { data, info } = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${img.w}" height="${img.h}"><path d="${d}"/></svg>`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return blurPlane(Float32Array.from({ length: img.w * img.h }, (_, i) => data[i * info.channels + 3] / 255), img.w, img.h, soft);
}
/** The same for outlines in head space. */
export const coverHead = (img, outlines, soft) => cover(img, outlines.map((points) => points.map(([x, y]) => [(x + img.ox) / TENTH / img.sx, (y + img.oy) / TENTH / img.sy])), soft);
