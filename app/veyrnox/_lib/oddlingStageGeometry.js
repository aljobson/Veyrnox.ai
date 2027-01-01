// Shared by the website and phone painters of the live Oddling preview: turns one picture operation into plain "copy this rectangle there" steps.
// Pure maths. A step is [source x, y, width, height, target x, y, width, height]: source in the picture's pixels, target in stage units.
import { STAGE_LAYERS } from './oddlingStageLayers.js';

/** The studio wall behind the figure, from the middle out. */
export const STAGE_WALL = ['#6a7488', '#343a48', '#232733'];
const ROW = 8; // tallest strip, in stage units, when a picture is bent to the body
const TRIM = 3; // height of the rows that leave the ears out
const EAR_ROOT = 4; // how far a resized ear reaches behind the head
const EAR_SPAN = [0.3, 0.87]; // the part of the temple-to-jaw line an ear takes up; outside it there is only the edge of the head
const PIT = 88; // where the arm starts, from the middle of the body
const FLOOR = 128; // free space under the feet, where the builder keeps its view buttons
const OVERLAP = 0.7; // strips overlap a little so no gap shows between them

const mix = (warp, col, y) => {
  if (y <= warp[0][0]) return col === 2 ? y + (warp[0][2] - warp[0][0]) : warp[0][col];
  for (let i = 1; i < warp.length; i++) if (y <= warp[i][0]) { const [a, b] = [warp[i - 1], warp[i]]; return a[col] + ((b[col] - a[col]) * (y - a[0])) / (b[0] - a[0]); }
  const last = warp.at(-1);
  return col === 2 ? last[2] + (y - last[0]) : last[col];
};

/** Cuts at the line from temple to jaw: the head without its ears (no `ear`), or one ear alone (`ear` -1 left, 1 right). */
function trimmed([x0, y0, x1, y1], [top, low, lt, lb, rt, rb], ear) {
  const rows = [];
  for (let y = top; y < low; y += TRIM) {
    const t = (y + TRIM / 2 - top) / (low - top);
    if (ear && (t < EAR_SPAN[0] || t > EAR_SPAN[1])) continue;
    const l = lt + (lb - lt) * t, r = rt + (rb - rt) * t, end = Math.min(low, y + TRIM) + OVERLAP;
    const round = Math.sqrt(Math.max(0, 1 - ((t - (EAR_SPAN[0] + EAR_SPAN[1]) / 2) / ((EAR_SPAN[1] - EAR_SPAN[0]) / 2)) ** 2)) * 1.3; // no square corners where the cut starts and ends
    rows.push(!ear ? [l, y, r, end] : ear < 0 ? [Math.max(x0, l - (l - x0) * round), y, l + EAR_ROOT, end] : [r - EAR_ROOT, y, Math.min(x1, r + (x1 - r) * round), end]);
  }
  return (ear ? rows : [[x0, y0, x1, top + OVERLAP], ...rows, [x0, low, x1, y1]]).filter((r) => r[3] > r[1] && r[2] > r[0]);
}

/** The part of the picture an operation uses, in the picture's own units: [x0, y0, x1, y1], or null when nothing is left. */
function window(op) {
  const [x0, y0, x1, y1] = op.crop || [-Infinity, -Infinity, Infinity, Infinity], side = op.side || [-Infinity, Infinity];
  const box = [Math.max(op.x, x0, side[0]), Math.max(op.y, y0, op.top ?? -Infinity), Math.min(op.x + op.w, x1, side[1]), Math.min(op.y + op.h, y1)];
  return box[2] > box[0] && box[3] > box[1] ? box : null;
}

/**
 * Steps for one operation: { id, tint, steps, place }. Steps of a bent picture are already on the stage (`place` only mirrors them);
 * other steps are in the picture's own units and `place` ({ x, y, sx, sy, turn }) puts them there. `erase` operations have targets only.
 */
export function stageSteps(op) {
  if (op.erase) {
    const [x0, y0, x1, y1] = op.erase, steps = [];
    for (let y = y0; y < y1; y += ROW) { const k = mix(op.warp, 1, y + ROW / 2), top = mix(op.warp, 2, y), end = mix(op.warp, 2, Math.min(y1, y + ROW)); steps.push([0, 0, 0, 0, x0 * k, top, (x1 - x0) * k, end - top + 3]); } // a deep overlap, so no thin line of the old limb is left
    return { erase: true, steps, place: null };
  }
  const box = window(op);
  if (!box) return null;
  const [wide, high] = STAGE_LAYERS[op.id].at.slice(2), kx = wide / op.w, ky = high / op.h;
  const source = (x0, y0, x1, y1) => [(x0 - op.x) * kx, (y0 - op.y) * ky, (x1 - x0) * kx, (y1 - y0) * ky];
  const [x0, y0, x1, y1] = box;
  if (op.stretch) return { id: op.id, tint: op.tint, steps: [[...source(x0, y0, x1, y1), op.px + x0 * op.sx, op.stretch[0], (x1 - x0) * op.sx, op.stretch[1] - op.stretch[0]]], place: null };
  const place = { x: op.px, y: op.py, sx: op.sx, sy: op.sy, turn: op.turn };
  if (!op.warp) return { id: op.id, tint: op.tint, steps: (op.trim ? trimmed(box, op.trim, op.ear) : [box]).map(([a, b, c, d]) => [...source(a, b, c, d), a, b, c - a, d - b]), place };
  const flip = op.sx < 0 ? -1 : 1, sx = op.sx * flip, px = op.px * flip, strip = ROW / op.sy, steps = [];
  for (let y = y0; y < y1; y += strip) {
    const end = Math.min(y1, y + strip), a = op.py + y * op.sy, b = op.py + end * op.sy, k = mix(op.warp, 1, (a + b) / 2), top = mix(op.warp, 2, a), more = Math.min(y1, end + OVERLAP / op.sy);
    const arm = op.px || op.sx !== 1 ? 1 : mix(op.warp, 3, (a + b) / 2), high = mix(op.warp, 2, op.py + more * op.sy) - top;
    if (arm === 1) { steps.push([...source(x0, y, x1, more), (px + x0 * sx) * k, top, (x1 - x0) * sx * k, high]); continue; }
    const pit = PIT + (a - 200) * 0.035, out = (x) => (Math.abs(x) <= pit ? x : Math.sign(x) * (pit + (Math.abs(x) - pit) * arm)) * k; // only what is outside the armpit gets thicker or thinner
    for (const [from, to] of [[x0, Math.min(x1, -pit)], [Math.max(x0, -pit), Math.min(x1, pit)], [Math.max(x0, pit), x1]]) if (to > from) steps.push([...source(from, y, to, more), out(from), top, out(to) - out(from), high]);
  }
  return { id: op.id, tint: op.tint, steps, place: flip < 0 ? { x: 0, y: 0, sx: -1, sy: 1, turn: 0 } : null };
}

/** The box a step list covers on the stage: [x0, y0, x1, y1]. */
function boundsOf({ steps, place, erase }) {
  if (erase) return null;
  const xs = [], ys = [];
  for (const [, , , , x, y, w, h] of steps) for (const [u, v] of [[x, y], [x + w, y + h]]) { xs.push(place ? place.x + u * place.sx : u); ys.push(place ? place.y + v * place.sy : v); }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** What the camera shows: 'face' close on the face, 'head' with hair and hats, 'body' everything. Returns [x, y, width, height] on the stage. */
export function stageFrame(stage, parts, focus = 'body') {
  const H = stage.headSize, [fx, fy] = stage.face;
  if (focus === 'face') { const high = Math.max(640 * H, (stage.chinY - fy) * 2 + 120 * H); return [fx - high * 0.383, stage.chinY + 50 * H - high, high * 0.766, high]; }
  const boxes = parts.map((part) => ({ id: part.id || '', box: boundsOf(part) })).filter((part) => part.box);
  const worn = focus === 'head' ? boxes.filter(({ id }) => !/^(cloth|bare|torso|limb|prop)\//.test(id)) : boxes;
  const x0 = Math.min(...worn.map(({ box }) => box[0])), y0 = Math.min(...worn.map(({ box }) => box[1])), x1 = Math.max(...worn.map(({ box }) => box[2])), y1 = Math.max(...worn.map(({ box }) => box[3]));
  if (focus === 'head') { const half = Math.max(-x0, x1, 250 * H) + 14, top = y0 - 16; return [-half, top, half * 2, Math.max(y1 - top, stage.chinY - top + 90) + 10]; }
  const half = Math.max(-x0, x1, 210) + 24;
  return [-half, Math.min(y0, -150) - 24, half * 2, Math.max(y1, stage.feet) - Math.min(y0, -150) + 24 + FLOOR];
}
