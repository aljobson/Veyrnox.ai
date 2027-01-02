// Shared by the website and phone painters of the live Oddling preview: turns one picture operation into plain "copy this rectangle there" steps.
// Pure maths. A step is [source x, y, width, height, target x, y, width, height]: source in the picture's pixels, target in stage units.
import { STAGE_LAYERS } from './oddlingStageLayers.js';

/** The studio wall behind the figure, from the middle out. */
export const STAGE_WALL = ['#6a7488', '#343a48', '#232733'];
const ROW = 8, THIN = 0.15, SIDESTEP = 1.2, SLANTED = 0.4; // when a picture is bent to the body: the tallest strip in stage units, the share of it that the thinnest one has, and how far its sides may move from one strip to the next, or those of a built limb, which are straight
const FAR = 3000; // past the edge of every picture
const EAR_ROOT = 16; // how far a resized ear goes in behind the head
const LOBE = 4; // how much further down the cheek that line goes, so that no row of the lobe stays on the head
const BEND = [0, 0.15, 0.3, 0.5, 0.7, 0.85, 1], BULGE = 0.045; // a head without ears is a little round where an ear was: the points of that curve, and how deep it is for its height
const JAW = [-1, -0.85, -0.7, -0.55, -0.4, -0.2, 0, 0.2, 0.4, 0.55, 0.7, 0.85, 1]; // the points of a jaw line, from one side of the neck to the other
const PIT = 88; // where the arm starts, from the middle of the body
const FLOOR = 128; // free space under the feet, where the builder keeps its view buttons
const PALM = 148, HAND_LOW = 612, CUFF = 26; // middle of a hanging hand, where the longest one ends, and how soon below the wrist it has its full size
const ANKLE = 70, KNEE = 640, HEM = [30, 6], SOLES = 1000; // middle of a foot, where the legs start to give way to big shoes, and how far above and below its edge a hem follows them

const mix = (warp, col, y) => {
  if (y <= warp[0][0]) return col === 2 ? y + (warp[0][2] - warp[0][0]) : warp[0][col];
  for (let i = 1; i < warp.length; i++) if (y <= warp[i][0]) { const [a, b] = [warp[i - 1], warp[i]]; return a[col] + ((b[col] - a[col]) * (y - a[0])) / (b[0] - a[0]); }
  const last = warp.at(-1);
  return col === 2 ? last[2] + (y - last[0]) : last[col];
};

/** The line where each ear joins the head, left then right, from its upper to its lower end. */
const earLines = (roots) => roots.map(([x0, y0, x1, y1], i) => {
  const line = BEND.map((t) => [x0 + (x1 - x0) * t + (i ? 1 : -1) * BULGE * (y1 - y0) * Math.sin(Math.PI * t), y0 + (y1 - y0) * t]), [x, y] = line.at(-2);
  return [...line, [x1 + ((x1 - x) * LOBE) / (y1 - y), y1 + LOBE]];
});
/** The outline of one ear alone: `ear` 0 left, 1 right. */
function earOutline(roots, ear) {
  const side = ear ? 1 : -1, root = earLines(roots)[ear].map(([x, y]) => [x - side * EAR_ROOT, y]);
  return [...root, [side * FAR, root.at(-1)[1]], [side * FAR, root[0][1]]];
}
/** The lower edge of a face, from the left side of the neck through the chin to the right: a parabola on each side. */
const jawLine = ([x0, y0, x1, y1, chin]) => JAW.map((t) => { const [x, y] = t < 0 ? [x0, y0] : [x1, y1]; return [x * Math.abs(t), chin - (chin - y) * t * t]; });
/** The outline of a head without its ears (`roots`), or without all that is under its jaw (`jaw`; hair and frills beside the neck stay when that says so), or both. */
function headOutline(roots, jaw, top = [[-FAR, -FAR], [FAR, -FAR]]) {
  const [left, right] = roots ? earLines(roots) : [[], []], out = (line, x) => (line.length ? [[x, line[0][1]], ...line, [x, line.at(-1)[1]]] : []), low = jaw ? jawLine(jaw).reverse() : [], beside = !jaw || jaw[5];
  const under = [...(beside ? [[FAR, FAR]] : []), ...(jaw ? [[beside ? low[0][0] : FAR, beside ? FAR : low[0][1]], ...low, [beside ? low.at(-1)[0] : -FAR, beside ? FAR : low.at(-1)[1]]] : []), ...(beside ? [[-FAR, FAR]] : [])];
  return [...top, ...out(right, FAR), ...under, ...out([...left].reverse(), -FAR)];
}

/** The part of the picture an operation uses, in the picture's own units: [x0, y0, x1, y1], or null when nothing is left. */
function window(op) {
  const [x0, y0, x1, y1] = op.crop || [-Infinity, -Infinity, Infinity, Infinity], side = op.side || [-Infinity, Infinity];
  const box = [Math.max(op.x, x0, side[0]), Math.max(op.y, y0, op.top ?? -Infinity), Math.min(op.x + op.w, x1, side[1]), Math.min(op.y + op.h, y1)];
  return box[2] > box[0] && box[3] > box[1] ? box : null;
}

/**
 * Steps for one operation: { id, tint, steps, place }, and `clip` when only the inside of that outline is painted (in the picture's own units, or on the stage for a stretched or a bent picture; an operation with `fit` has it in units of the plain body). Steps of a `bent` picture are already on the stage (`place` only mirrors them) and each
 * ends exactly where the next one starts, so a painter must not soften their edges; other steps are in the picture's own units and `place` ({ x, y, sx, sy, turn }) puts them there. A part with `on` (another part) shows only where that one is painted.
 */
export function stageSteps(op) {
  if (op.on) { const { on, ...own } = op, part = stageSteps(own), under = stageSteps(on); return part && under && { ...part, on: under }; }
  const box = window(op);
  if (!box) return null;
  const [wide, high] = STAGE_LAYERS[op.id].at.slice(2), kx = wide / op.w, ky = high / op.h;
  const source = (x0, y0, x1, y1) => [(x0 - op.x) * kx, (y0 - op.y) * ky, (x1 - x0) * kx, (y1 - y0) * ky];
  const [x0, y0, x1, y1] = box;
  if (op.stretch) return { id: op.id, tint: op.tint, steps: [[...source(x0, y0, x1, y1), op.px + x0 * op.sx, op.stretch[0], (x1 - x0) * op.sx, op.stretch[1] - op.stretch[0]]], place: null, ...(op.clip ? { clip: op.clip } : {}) };
  const place = { x: op.px, y: op.py, sx: op.sx, sy: op.sy, turn: op.turn };
  const clip = op.ear !== undefined ? earOutline(op.trim, op.ear) : op.trim || op.jaw || op.brow ? headOutline(op.trim, op.jaw, op.brow) : op.clip;
  if (!op.warp) return { id: op.id, tint: op.tint, steps: [[...source(x0, y0, x1, y1), x0, y0, x1 - x0, y1 - y0]], place, ...(clip ? { clip } : {}) };
  return bent(op, box, source);
}

const ease = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Where a point of a hand lands when the hand has another size (`x` from the middle of the body): it widens from the wrist down, with no step. */
export function handPoint({ wrist, hands }, side, x, y) {
  const more = hands[side] - 1, k = Math.min(1, (y - wrist) / CUFF), below = Math.max(0, y - wrist - CUFF);
  return [PALM + (x - PALM) * (1 + more * ease(y, wrist, wrist + CUFF)), y + more * (CUFF * (k ** 3 - k ** 4 / 2) + below)]; // the second is the sum of the first's growth from the wrist to y
}
/** How near the middle of the body a hand comes at the height `y`: a distance, or a line for each side. */
const nearest = ({ near }, side, y) => (near[side] ? mix(near[side], 1, y) : near);
/** Where a distance from the middle lands when the foot has another size. It grows less towards the other foot. */
const footReach = ({ shoe, feet }, side, x, y) => ANKLE + (x - ANKLE) * (1 + (feet[side] - 1) * ease(y, shoe - HEM[0], shoe + HEM[1]) * (x < ANKLE ? 0.5 : 1));
/** Big shoes push the legs up, because the soles stay on the floor. */
function legHeight({ shoe, feet }, y) {
  const size = feet.find((one) => one !== 1) || 1, top = SOLES - (SOLES - shoe) * size;
  if (size === 1 || y <= KNEE) return y;
  return y < shoe ? KNEE + ((y - KNEE) * (top - KNEE)) / (shoe - KNEE) : SOLES - (SOLES - y) * size;
}

/** How a bent picture lies on the stage at the height `at`: `cuts`, where its parts meet, and `land(x, part)`, where a point goes as a piece of the part that `part` is in. */
function levelOf({ warp, ends }, at, own) {
  const mid = own(at), wide = mix(warp, 1, mid), arm = mix(warp, 3, mid), pit = PIT + (mid - 200) * 0.035;
  const near = ends && at >= ends.wrist && at < HAND_LOW ? [0, 1].map((side) => nearest(ends, side, at)) : [Infinity, Infinity], held = (part) => Math.abs(part) > near[part < 0 ? 0 : 1], feet = ends?.shoe && at > ends.shoe - HEM[0] ? ends.reach || Infinity : 0;
  const out = (x) => (Math.abs(x) <= pit ? x : Math.sign(x) * (pit + (Math.abs(x) - pit) * arm)) * wide; // only what is outside the armpit gets thicker or thinner with the arm
  return {
    cuts: [...(arm === 1 ? [] : [-pit, pit]), ...(near[0] < Infinity ? [-near[0], near[1]] : []), ...(feet ? [-feet, -ANKLE, 0, ANKLE, feet] : [])],
    hand: held,
    land(x, part) {
      const side = part < 0 ? 0 : 1, sign = side ? 1 : -1;
      if (held(part)) { const [to, height] = handPoint(ends, side, sign * x, at); return sign * to * mix(warp, 1, height); }
      return out(Math.abs(part) < feet ? sign * footReach(ends, side, sign * x, at) : x);
    },
  };
}

/** Where the row `y` of a built arm or leg lies on the plain body: `at`, its height there, and `x`, for each point of that row. `fit` is fitOf in oddlingStageLimbs.js. */
export function fitRow({ from, to }, y) {
  const t = (y - from[0][2]) / (from[1][2] - from[0][2]), between = ([a, b]) => a.map((v, i) => v + (b[i] - v) * t), [left, right] = between(from), [inner, outer, at] = between(to);
  return { at, x: (x) => inner + ((x - left) * (outer - inner)) / (right - left) };
}
/** Where a point of the plain body is on the stage. */
export const onStage = (warp, x, y) => [levelOf({ warp }, y, (v) => v).land(x, x), mix(warp, 2, y)];

/** A picture bent to the body, strip by strip. With `ends` (limbEnds in oddlingStageBody.js) its hands and feet have a size of their own; with `fit` it is a built arm or leg. */
function bent(op, [x0, y0, x1, y1], source) {
  const { ends, warp, fit } = op, steps = [], hands = [], down = (y) => mix(warp, 2, y), own = (y) => (fit ? fitRow(fit, y).at : ends ? legHeight(ends, op.py + y) : op.py + y);
  const level = (y) => { const plain = levelOf(op, y, own); if (!fit) return plain; const { x } = fitRow(fit, y); return { cuts: [], hand: () => false, land: (v) => plain.land(x(v), x(v)) }; };
  const put = (list, [from, to], [y, end], [left, right], [top, low]) => list.push([...source(from, y, to, end), left, top, right - left, low - top]);
  /** The parts of one height, each [its left end, its right end, a point inside it]. */
  const partsAt = ({ cuts }) => { const edges = [x0, ...new Set(cuts.filter((x) => x > x0 && x < x1).sort((a, b) => a - b)), x1]; return edges.slice(0, -1).map((from, i) => [from, edges[i + 1], (from + edges[i + 1]) / 2]); };
  /** Where the strip that starts at y ends: sooner where an edge of a part moves sideways fast, so that it has no steps. */
  const after = (y) => {
    const full = ROW, thin = full * THIN, a = level(y);
    const slope = (high) => { const b = level(y + high); return Math.max(...partsAt(b).flatMap(([from, to, part]) => [from, to].map((x) => Math.abs(b.land(x, part) - a.land(x, part))))) / high; };
    return Math.min(y1, y + Math.min(full, Math.max(thin, (fit ? SLANTED : SIDESTEP) / Math.max(slope(full), slope(thin))))); // both, because a slope can begin or end inside a full strip
  };
  for (let y = y0, end; y < y1; y = end) {
    end = after(y);
    const at = level((y + end) / 2);
    for (const [from, to, part] of partsAt(at)) {
      const held = at.hand(part), height = (v) => (held ? handPoint(ends, part < 0 ? 0 : 1, 0, v)[1] : own(v));
      put(held ? hands : steps, [from, to], [y, end], [at.land(from, part), at.land(to, part)], [down(height(y)), down(height(end))]);
    }
  }
  const spot = ([x, y]) => { if (fit) return onStage(warp, x, y); const at = level(y); return [at.land(x, x), down(at.hand(x) ? handPoint(ends, x < 0 ? 0 : 1, 0, y)[1] : own(y))]; };
  return { id: op.id, tint: op.tint, bent: true, steps: [...steps, ...hands], place: op.sx < 0 ? { x: 0, y: 0, sx: -1, sy: 1, turn: 0 } : null, ...(op.clip ? { clip: op.clip.map(spot) } : {}) }; // hands last: they hang in front of the clothes
}

/** The box a step list covers on the stage: [x0, y0, x1, y1]. */
function boundsOf({ steps, place }) {
  const xs = [], ys = [];
  for (const [, , , , x, y, w, h] of steps) for (const [u, v] of [[x, y], [x + w, y + h]]) { xs.push(place ? place.x + u * place.sx : u); ys.push(place ? place.y + v * place.sy : v); }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** What the camera shows: 'face' close on the face, 'head' with hair and hats, 'body' everything. Returns [x, y, width, height] on the stage. */
export function stageFrame(stage, parts, focus = 'body') {
  const H = stage.headSize, [fx, fy] = stage.face;
  if (focus === 'face') { const high = Math.max(640 * H, (stage.chinY - fy) * 2 + 120 * H); return [fx - high * 0.383, stage.chinY + 50 * H - high, high * 0.766, high]; }
  const boxes = parts.map((part) => ({ id: part.id, box: boundsOf(part) }));
  const worn = focus === 'head' ? boxes.filter(({ id }) => !/^(cloth|bare|torso|limb|prop)\//.test(id)) : boxes;
  const x0 = Math.min(...worn.map(({ box }) => box[0])), y0 = Math.min(...worn.map(({ box }) => box[1])), x1 = Math.max(...worn.map(({ box }) => box[2])), y1 = Math.max(...worn.map(({ box }) => box[3]));
  if (focus === 'head') { const half = Math.max(-x0, x1, 250 * H) + 14, top = y0 - 16; return [-half, top, half * 2, Math.max(y1 - top, stage.chinY - top + 90) + 10]; }
  const half = Math.max(-x0, x1, 210) + 24;
  return [-half, Math.min(y0, -150) - 24, half * 2, Math.max(y1, stage.feet) - Math.min(y0, -150) + 24 + FLOOR];
}
