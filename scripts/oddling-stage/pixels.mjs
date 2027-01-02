// Small float-pixel helpers for the Oddling stage art. An image is { w, h, d } with straight RGBA floats from 0 to 1.
import sharp from 'sharp';

export const ss = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const clamp = (x) => Math.min(1, Math.max(0, x));
export const lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
export const median = (list) => { const s = Float32Array.from(list).sort(); return s.length ? s[s.length >> 1] : 0; };

const fromRaw = ({ data, info }) => ({ w: info.width, h: info.height, d: Float32Array.from(data, (v) => v / 255) });
export async function load(file, size = null) {
  const pipe = sharp(file).ensureAlpha();
  return fromRaw(await (size ? pipe.resize(size[0], size[1], { fit: 'fill', kernel: 'lanczos3' }) : pipe).raw().toBuffer({ resolveWithObject: true }));
}
/** A new image: fn(r, g, b, a, x, y) returns the four new values. */
export function map(img, fn) {
  const d = new Float32Array(img.d.length);
  for (let y = 0, i = 0; y < img.h; y++) for (let x = 0; x < img.w; x++, i += 4) {
    const p = fn(img.d[i], img.d[i + 1], img.d[i + 2], img.d[i + 3], x, y);
    d[i] = clamp(p[0]); d[i + 1] = clamp(p[1]); d[i + 2] = clamp(p[2]); d[i + 3] = clamp(p[3]);
  }
  return { ...img, d };
}
/** Values of fn over the pixels it accepts (returns a number), for medians. */
export function collect(img, fn) {
  const out = [];
  for (let y = 0, i = 0; y < img.h; y++) for (let x = 0; x < img.w; x++, i += 4) { const v = fn(img.d[i], img.d[i + 1], img.d[i + 2], img.d[i + 3], x, y); if (v !== null) out.push(v); }
  return out;
}
/** Separable box blur of one channel plane. */
export function blurPlane(src, w, h, r) {
  const pass = (input, n, m, at) => { const out = new Float32Array(input.length); for (let j = 0; j < m; j++) { let sum = 0; for (let k = -r; k <= r; k++) sum += input[at(Math.min(n - 1, Math.max(0, k)), j)]; for (let i = 0; i < n; i++) { out[at(i, j)] = sum / (2 * r + 1); sum += input[at(Math.min(n - 1, i + r + 1), j)] - input[at(Math.max(0, i - r), j)]; } } return out; };
  return pass(pass(src, w, h, (i, j) => j * w + i), h, w, (i, j) => i * w + j);
}
/** One half and its mirror image. `axis` is the middle in pixels; `side` is the half that is kept, -1 left or 1 right. */
export const fold = (img, axis, side) => map(img, (r, g, b, a, x, y) => {
  const from = Math.round(2 * axis - x), q = (y * img.w + from) * 4;
  return (x - axis) * side >= 0 ? [r, g, b, a] : from >= 0 && from < img.w ? [...img.d.subarray(q, q + 4)] : [r, g, b, 0];
});
/** Paints over the mask with the colours round it, spread in from its edge and solid all through: for something smooth, such as the inside of a hat. */
export function spreadIn(img, mask, reach) {
  const { w, h } = img, known = plane(img, (r, g, b, a) => (a > 0.9 ? 1 : 0)).map((v, i) => (mask[i] > 0.01 ? 0 : v)), colours = [0, 1, 2].map((c) => known.map((v, i) => v * img.d[i * 4 + c]));
  let fill = null;
  for (const r of [1, 0.5, 0.25, 0.12, 0.06].map((share) => Math.max(1, Math.round(reach * share)))) { // the nearest colours count most
    const weight = blurPlane(known, w, h, r), near = colours.map((one) => blurPlane(one, w, h, r).map((v, i) => (weight[i] > 1e-5 ? v / weight[i] : 0)));
    fill = fill ? fill.map((one, c) => one.map((v, i) => v + (near[c][i] - v) * ss(weight[i], 0.01, 0.3))) : near;
  }
  return map(img, (r, g, b, a, x, y) => { const i = y * w + x, on = mask[i]; return [r + (fill[0][i] - r) * on, g + (fill[1][i] - g) * on, b + (fill[2][i] - b) * on, Math.max(a, on)]; });
}
export const plane = (img, fn) => { const p = new Float32Array(img.w * img.h); for (let i = 0; i < p.length; i++) p[i] = fn(img.d[i * 4], img.d[i * 4 + 1], img.d[i * 4 + 2], img.d[i * 4 + 3]); return p; };

const EMPTY = 'nothing left after cutting';
/** For a picture that may turn out to have nothing in it: no picture is made then. */
export const unlessEmpty = (error) => { if (!error.message.endsWith(EMPTY)) throw error; };
/** Cuts the empty border away and writes a WebP. Returns where the cut picture sits: [x, y, width, height] in the image's own pixels. */
export async function saveTrimmed(img, file, quality = 84) {
  let x0 = img.w, y0 = img.h, x1 = -1, y1 = -1;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) if (img.d[(y * img.w + x) * 4 + 3] > 0.02) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) throw new Error(`${file}: ${EMPTY}`);
  const w = x1 - x0 + 1, h = y1 - y0 + 1, out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) out[(y * w + x) * 4 + c] = Math.round(img.d[((y + y0) * img.w + x + x0) * 4 + c] * 255);
  await sharp(out, { raw: { width: w, height: h, channels: 4 } }).webp({ quality, alphaQuality: 92, effort: 6 }).toFile(file);
  return [x0, y0, w, h];
}

/** Labels connected areas where test(i) holds. Returns { label, areas: [{ size, x, y, edge }] } (label 0 is "not in any area"). */
export function regions(w, h, test) {
  const label = new Int32Array(w * h), areas = [null], stack = [];
  for (let s = 0; s < label.length; s++) {
    if (label[s] || !test(s)) continue;
    const id = areas.length, area = { size: 0, x: 0, y: 0, outer: 0, edge: 0 };
    label[s] = id; stack.push(s);
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i / w) | 0;
      area.size++; area.x += x; area.y += y;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const n = ny * w + nx;
        if (test(n)) { if (!label[n]) { label[n] = id; stack.push(n); } } else area.edge++;
      }
    }
    area.x /= area.size; area.y /= area.size;
    areas.push(area);
  }
  return { label, areas };
}
/** How much of each area's edge touches pixels where solid(i) holds, from 0 to 1. */
export function touching(w, h, label, areas, solid) {
  const hit = new Float64Array(areas.length), all = new Float64Array(areas.length);
  for (let i = 0; i < label.length; i++) {
    if (!label[i]) continue;
    const x = i % w, y = (i / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, out = nx < 0 || ny < 0 || nx >= w || ny >= h, n = ny * w + nx;
      if (!out && label[n] === label[i]) continue;
      all[label[i]]++; if (!out && solid(n)) hit[label[i]]++;
    }
  }
  return Array.from(hit, (v, i) => (all[i] ? v / all[i] : 0));
}
/** Paints over the masked pixels from their surroundings (smooth skin only). */
export function heal(img, mask, rounds = 260) {
  const { w, h } = img, d = Float32Array.from(img.d), cells = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) cells.push(i);
  const open = cells.filter((i) => i % w > 0 && i % w < w - 1 && i >= w && i < w * (h - 1));
  for (let r = 0; r < rounds; r++) for (const i of open) for (let c = 0; c < 3; c++) d[i * 4 + c] = (d[(i - 1) * 4 + c] + d[(i + 1) * 4 + c] + d[(i - w) * 4 + c] + d[(i + w) * 4 + c]) / 4;
  return { ...img, d };
}

/** Paints over the masked part of each row with an even blend from the pixel before it to the pixel after it. */
export function fillRows(img, masked) {
  const d = Float32Array.from(img.d);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    if (!masked(x, y)) continue;
    let end = x;
    while (end < img.w && masked(end, y)) end++;
    const from = (y * img.w + Math.max(0, x - 1)) * 4, to = (y * img.w + Math.min(img.w - 1, end)) * 4;
    for (let i = x; i < end; i++) for (let c = 0; c < 4; c++) { const t = (i - x + 1) / (end - x + 1); d[(y * img.w + i) * 4 + c] = img.d[from + c] + (img.d[to + c] - img.d[from + c]) * t; }
    x = end;
  }
  return { ...img, d };
}

/** Drops loose specks: areas smaller than `least` of the biggest one. */
export function tidy(img, least) {
  const on = regions(img.w, img.h, (i) => img.d[i * 4 + 3] > 0.3), top = Math.max(...on.areas.slice(1).map((a) => a.size));
  return map(img, (r, g, b, a, x, y) => { const id = on.label[y * img.w + x]; return [r, g, b, id && on.areas[id].size < top * least ? 0 : a]; });
}

/** Takes the pale fringe off a cut-out: the edge moves in a little and borrows its colour from just inside. Thin parts (straps, whiskers) stay as they are. */
export function defringe(img, reach = 3) {
  const { w, h } = img, solid = plane(img, (r, g, b, a) => (a > 0.9 ? 1 : 0)), near = blurPlane(solid, w, h, reach), core = near.map((v) => (v > 0.985 ? 1 : 0)), edge = blurPlane(plane(img, (r, g, b, a) => a), w, h, 1);
  const inside = (r) => ({ weight: blurPlane(core, w, h, r), rgb: [0, 1, 2].map((c) => blurPlane(core.map((v, i) => v * img.d[i * 4 + c]), w, h, r)) }), close = inside(reach + 2), wide = inside(reach + 5);
  return map(img, (r, g, b, a, x, y) => {
    const i = y * w + x, { weight, rgb } = close.weight[i] >= 0.06 ? close : wide; // the outermost pixels, half clear, are further from the inside; left alone they are a row of dots
    if (core[i] || weight[i] < 0.02 || (weight === wide.weight && a > 0.9)) return [r, g, b, a];
    return [rgb[0][i] / weight[i], rgb[1][i] / weight[i], rgb[2][i] / weight[i], a * ss(edge[i], 0.5, 0.95)];
  });
}
