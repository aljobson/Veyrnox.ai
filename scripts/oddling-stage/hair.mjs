// Hair: dark or brown hair on a neutral grey mannequin, kept whole (shine included) and stored as even grey so any colour can be laid on it.
import { HAIR_ROWS } from '../../app/veyrnox/_lib/oddlingStageHats.js';
import { HAIR } from './anchors.mjs';
import { blurPlane, collect, lum, map, median, plane, regions, ss, touching, unlessEmpty } from './pixels.mjs';
import { HAIR_SHAPES } from './shapes.mjs';
import { cover, TENTH } from './space.mjs';

const MID = 0.46; // stored brightness of ordinary hair, matched by the tint in oddlingStage.js
const RIM = 4; // pixels
// Styles whose hair covers the whole face in the tile (seen from behind, or a full ball): the face is opened again.
const FACE_HOLE = { 'sphere-cut': [0, 105, 168, 215], ponytail: [0, 130, 178, 260] };
const STUBBLE = { edge: 9, hides: 0.74 }; // shaved hair: how soft its edge is, in pixels, and how much of the scalp it hides
const SHINE = { from: 0.62, most: 0.3 }; // brighter than this, shine is held back, or light hair burns out to white patches
const DARKEST = 0.3; // the shadows keep this much of the hair's colour, or the inside of light hair would be black holes
const LOOK = { across: 120, gap: 14, rows: [-30, 40], most: 330 }; // where the fringe and the face opening are measured, in head space
const BACK_LOW = -70; // at the sides the dark inside of a hairstyle goes down to the top of the ears, unless HAIR_SHAPES says how far down its back hangs
const NAPE = { short: 0.6, hanging: 0.35 }; // from there its lower edge curves down to the nape of the neck: how deep that curve is for its width, for hair that ends at the ears and for hair that hangs
const GAP_MOST = 120, ALONG = 120; // pixels: the widest ear a strand goes on behind, and how far up and down it is evened out there
const SPECK = 60; // pixels: a pale spot this small is always shine
const ROOTS = { least: 0.2, wider: 1.5, darker: 0.5 }; // spikes from behind the head: a bit smaller than this, for the biggest, is not one; and how much wider and darker than in the tile a root gets
const warmth = (r, b, l) => (r - b) / (l + 0.03);

/** Pale islands in the hair: shine keeps some of the hair's own warmth, an ear or the scalp behind it does not. */
function isShine(area, held, light, warm, own) {
  if (area.size < SPECK) return true;
  if (own > 0.1 && warm < own * 0.25) return false;
  return held > 0.8 || (held > 0.49 && light < 0.6 && own > 0.1);
}

/** What is hair in the tile: how much of each pixel, and for a shaved head how much of it is stubble. */
export async function hairMask(img, id) {
  const { w, h } = img, s = HAIR_SHAPES[id] || {}, n = w * h, figure = (i) => ss(img.d[i * 4 + 3], 0.45, 0.95);
  const [only, always, never, ears] = await Promise.all([s.only, s.always, s.never, s.ears].map((outlines) => (outlines ? cover(img, outlines) : null)));
  const shaved = s.shaved ? await cover(img, s.shaved, STUBBLE.edge) : null;
  if (only) return { shaved, key: only.map((k, i) => (shaved ? shaved[i] * STUBBLE.hides : figure(i) * k)) };
  const light = plane(img, lum), warm = plane(img, (r, g, b) => warmth(r, b, lum(r, g, b)));
  const key = light.map((l, i) => {
    if (s.darker) return figure(i) * ss(s.darker - l, -0.08, 0.08) * (1 - never[i]);
    const column = ((i / w) | 0) - img.oy > img.chin * 0.72 ? 1 - ss(Math.abs((i % w) - img.ox), 112, 140) : 0, neck = column > 0.5;
    const found = Math.max(ss(warm[i], 0.07, 0.15) * (neck && l > 0.3 ? 0 : 1), ss(0.34 - l, 0.02, 0.1) * (1 - column));
    return figure(i) * Math.max(found, always?.[i] || 0) * (1 - (never?.[i] || 0)) * (1 - (ears?.[i] || 0) * (1 - ss(0.2 - l, 0, 0.07)));
  });
  const own = median(Array.from(warm).filter((_, i) => key[i] > 0.9)), open = (i) => !(never?.[i] > 0.5) && !(ears?.[i] > 0.5);
  const gaps = regions(w, h, (i) => img.d[i * 4 + 3] > 0.5 && key[i] < 0.5 && open(i)), held = touching(w, h, gaps.label, gaps.areas, (i) => key[i] >= 0.5);
  const sums = gaps.areas.map(() => ({ light: 0, warm: 0 })), face = gaps.label[Math.round(img.oy + 60) * w + Math.round(img.ox)];
  for (let i = 0; i < n; i++) if (gaps.label[i]) { sums[gaps.label[i]].light += light[i]; sums[gaps.label[i]].warm += warm[i]; }
  const shine = gaps.areas.map((area, j) => Boolean(area) && !s.darker && j !== face && isShine(area, held[j], sums[j].light / area.size, sums[j].warm / area.size, own));
  const filled = key.map((k, i) => (shine[gaps.label[i]] ? Math.max(k, figure(i)) : k));
  // Loose specks (nostrils, lips, ear shadows) are not hair, and neither is the faint haze away from it.
  const bits = regions(w, h, (i) => filled[i] >= 0.35), biggest = Math.max(...bits.areas.slice(1).map((a) => a.size)), small = id === 'spines' ? 0.002 : 0.03;
  const kept = filled.map((_, i) => (bits.label[i] && bits.areas[bits.label[i]].size >= biggest * small ? 1 : 0)), near = blurPlane(kept, w, h, 2);
  const deep = blurPlane(filled.map((k, i) => (kept[i] && k >= 0.5 ? 1 : 0)), w, h, 2); // well inside the hair nothing shows through
  return { key: filled.map((k, i) => (deep[i] > 0.995 ? figure(i) : kept[i] ? k : near[i] > 0 && !bits.label[i] ? k * 0.5 : 0)) };
}

const steps = (from, to, by) => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, i) => from + i * by);
const part = (list, share) => list.sort((a, b) => a - b)[Math.floor(list.length * share)];
/** `fringe`: where the hair ends over the eyes. `open`: how far out the face shows at the eyes. The preview fits a creature's hair by these. */
function faceOpening({ d, w, h, ox, oy }) {
  const on = (px, py) => { const x = Math.round(px + ox), y = Math.round(py + oy); return x >= 0 && x < w && y >= 0 && y < h && d[(y * w + x) * 4 + 3] > 0.5; };
  const ends = steps(-LOOK.across, LOOK.across, 4).map((px) => { let end = null; for (let py = Math.ceil(-oy); py < h - oy && (end === null ? py < 0 : py - end < LOOK.gap); py++) if (on(px, py)) end = py; return end; });
  const open = [-1, 1].map((side) => part(steps(...LOOK.rows, 5).map((py) => { let px = 0; while (px < LOOK.most && !on(px * side, py)) px += 2; return px; }), 0.2));
  return { fringe: part(ends.filter((end) => end !== null), 0.8), open: Math.max(...open) };
}

/** `sides`: how far from the middle the hair goes on its left and its right at each of HAIR_ROWS, for the curve in which it comes out from under a hat. Where there is none it is as far as at the nearest height, and nowhere further than `most`. */
function sidesOf({ d, w, h, ox, oy }, most = Infinity) {
  const outermost = (y, side) => { let x = side < 0 ? 0 : w - 1; while (side * (x - ox) > 0 && !(d[(y * w + x) * 4 + 3] > 0.5)) x -= side; return side * (x - ox) > 0 ? side * (x - ox) : null; };
  return [-1, 1].map((side) => {
    const out = HAIR_ROWS.map((py) => { const seen = steps(-RIM, RIM, 1).map((more) => Math.round(py + oy) + more).filter((y) => y >= 0 && y < h).map((y) => outermost(y, side)).filter((x) => x !== null); return seen.length ? Math.round(Math.min(most, Math.max(...seen))) : null; });
    return out.map((own, i) => own ?? HAIR_ROWS.map((_, k) => k).filter((k) => out[k] !== null).sort((a, b) => Math.abs(a - i) - Math.abs(b - i)).map((k) => out[k])[0] ?? 0);
  });
}

/** The dark inside of the hair, as a mask: where the mannequin shows in the tile with hair over it, and with hair beside it further from the middle. Behind a head of another shape it fills the gap. */
function insideOf({ d, w, h, ox, oy }, figure, low) {
  const roof = new Uint8Array(w), on = new Float32Array(w * h), isHair = (i) => d[i * 4 + 3] > 0.5;
  for (let y = 0; y < Math.min(h, Math.round(oy + low)); y++) {
    let left = w, right = -1;
    for (let x = 0; x < w; x++) if (isHair(y * w + x)) { roof[x] = 1; left = Math.min(left, x); right = x; }
    for (let x = left; x <= right; x++) { const i = y * w + x; if (roof[x] && figure[i * 4 + 3] > 0.5 && !isHair(i) && (x < ox ? left < x : right > x)) on[i] = 1; }
  }
  return on;
}

/** Down the back: from where the hair on each side ends, the dark inside goes on to the nape of the neck in a curve. `deep` is how deep that is for its width. Returns the lower edge for each column, and fills `on` down to there. */
function downToNape(on, { w, h, ox }, deep) {
  const ends = [-1, 1].map((side) => { // the lowest row that has some of it on this side, and how far out it is there
    for (let y = h - 1; y >= 0; y--) for (let x = side < 0 ? 0 : w - 1; x !== Math.round(ox); x -= side) if (on[y * w + x] > 0.5) return { x, y: y + 1 };
    return null;
  });
  if (ends.includes(null)) return new Float32Array(w).fill(h);
  const nape = Math.max(...ends.map((end) => end.y)) + (deep * (ends[1].x - ends[0].x)) / 2;
  return Float32Array.from({ length: w }, (_, x) => {
    const end = ends[x < ox ? 0 : 1], t = (x - ox) / (end.x - ox), low = t > 1 ? end.y : nape - (nape - end.y) * t * t;
    if (t <= 1) for (let y = end.y; y < Math.min(h, low + RIM * 2); y++) on[y * w + x] = 1;
    return low;
  });
}

/** Hair goes on behind an ear of the mannequin: for each pixel of a `gap`, how light the strand beside it is, evened out along the strand because the outline of that ear is still in it. */
function pastEars({ d, w, ox }, key, gap) {
  const beside = gap.map((share, i) => {
    if (!share) return -1;
    const out = i % w < ox ? -1 : 1;
    let n = 0;
    while (n < GAP_MOST && !(key[i + out * n] > 0.95 && key[i + 2 * out * n] > 0.95)) n++; // not one thin strand that crosses the ear
    const from = (i + 2 * out * n) * 4; // a mirror image, on the side away from the face
    return lum(d[from], d[from + 1], d[from + 2]);
  });
  return beside.map((l, i) => {
    if (l < 0) return 0;
    const near = [];
    for (let k = -ALONG; k <= ALONG; k += 3) near.push(beside[i + k * w] ?? -1);
    const known = near.filter((v) => v >= 0);
    return known.reduce((sum, v) => sum + v, 0) / known.length;
  });
}

/** Plaits and lengths that hang behind the ears and the jaw of the mannequin, each in one piece: above the place where a plait is whole in the tile, its own pattern goes on up behind the head. */
function wholePlaits({ d, w, h, sx, sy }, { top, plaits }) {
  const across = TENTH * sx, down = TENTH * sy, rows = plaits.map(([left, right, whole, repeat, lean, flare = 0]) => ({ left: left * across, right: right * across, whole: Math.round(whole * down), repeat: Math.round(repeat * down), lean, flare: flare * across }));
  const out = new Float32Array(w * h * 4);
  for (const { left, right, whole, repeat, lean, flare } of rows) for (let y = Math.round(top * down); y < h; y++) for (let x = Math.ceil(left - (y < whole ? 0 : flare)); x < right + (y < whole ? 0 : flare); x++) {
    const row = y < whole ? whole + ((((y - whole) % repeat) + repeat) % repeat) : y, from = (row * w + Math.round(x + (y < whole ? lean * (row - whole) : 0))) * 4;
    out.set(d.subarray(from, from + 4), (y * w + x) * 4);
  }
  return out;
}

/** Spikes that come from behind the head, each with its root: from its widest place it goes on along its own line to the middle of the head, wider and darker. */
function withRoots({ d, w, h, ox, oy }) {
  const { label, areas } = regions(w, h, (i) => d[i * 4 + 3] > 0.35), most = Math.max(...areas.slice(1).map((area) => area.size)), spikes = areas.map(() => []), out = new Float32Array(d.length);
  label.forEach((id, i) => { if (areas[id]?.size > most * ROOTS.least) spikes[id].push([i % w, (i / w) | 0]); });
  const at = (x, y, c) => { const col = Math.floor(x), row = Math.floor(y), one = (i, j) => d[((row + j) * w + col + i) * 4 + c]; return (one(0, 0) * (col + 1 - x) + one(1, 0) * (x - col)) * (row + 1 - y) + (one(0, 1) * (col + 1 - x) + one(1, 1) * (x - col)) * (y - row); };
  for (const points of spikes.filter((list) => list.length)) {
    const [cx, cy] = [0, 1].map((k) => points.reduce((sum, point) => sum + point[k], 0) / points.length), spread = (j, k) => points.reduce((sum, point) => sum + (point[j] - [cx, cy][j]) * (point[k] - [cx, cy][k]), 0);
    const lean = Math.atan2(2 * spread(0, 1), spread(0, 0) - spread(1, 1)) / 2, inward = Math.sign(Math.cos(lean) * (ox - cx) + Math.sin(lean) * (oy - cy)), ax = Math.cos(lean) * inward, ay = Math.sin(lean) * inward;
    const along = (x, y) => (x - cx) * ax + (y - cy) * ay, places = points.map(([x, y]) => Math.round(along(x, y))), tip = Math.min(...places), end = along(ox, oy), width = (t) => places.filter((place) => Math.abs(place - t) <= 2).length / 5;
    const foot = places.reduce((best, t) => (width(t) > width(best) ? t : best), tip), half = width(foot) / 2 + RIM;
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
      const t = along(x, y), side = (y - cy) * ax - (x - cx) * ay, wider = Math.min(ROOTS.wider, Math.max(1, (t - tip) / (foot - tip)));
      if (t < tip - RIM || t > end || Math.abs(side) > half * wider) continue;
      const from = t <= foot ? [x, y] : [cx + foot * ax - (side / wider) * ay, cy + foot * ay + (side / wider) * ax], a = at(...from, 3), shade = 1 - (ROOTS.darker * Math.max(0, t - foot)) / (end - foot);
      if (a > out[i + 3]) out.set([at(...from, 0) * shade, at(...from, 1) * shade, at(...from, 2) * shade, a], i);
    }
  }
  return out;
}

export async function hair({ inHeadSpace, keep }, turn = 0, turns = 1) {
  for (const [id, at] of Object.entries(HAIR).filter((_, i) => i % turns === turn)) {
    const img = await inHeadSpace(`hair_${id}`, at), { key, shaved } = await hairMask(img, id), hole = FACE_HOLE[id], { inside, back = BACK_LOW, only, gap, straight, hangs, roots, arms } = HAIR_SHAPES[id] || {}, hanging = inside && await cover(img, inside), behind = gap && await cover(img, gap), light = gap && pastEars(img, key, behind);
    const cut = map(img, (r, g, b, a, x, y) => {
      const px = x - img.ox, py = y - img.oy;
      const open = hole ? ss(Math.hypot((px - hole[0]) / hole[2], (py - hole[1]) / hole[3]), 0.94, 1.02) : 1;
      return [r, g, b, key[y * img.w + x] * (1 - (hanging?.[y * img.w + x] || 0)) * (py > hole?.[1] && Math.abs(px) < hole[2] ? 0 : open)];
    });
    const solid = only && shaved ? STUBBLE.hides * 0.9 : 0.9, mid = Math.max(0.05, median(collect(cut, (r, g, b, a, x, y) => (a > solid && img.d[(y * img.w + x) * 4 + 3] > 0.5 ? lum(r, g, b) : null))));
    const tone = (l, i) => { const v = (MID * Math.hypot((l / mid) ** 0.62, DARKEST)) / Math.hypot(1, DARKEST), held = v > SHINE.from ? SHINE.from + SHINE.most * (1 - Math.exp((SHINE.from - v) / SHINE.most)) : v; return held + (Math.min(held, MID) - held) * (shaved?.[i] || 0); };
    // The rim has some of the tile's pale wall in it, which would glow on light hair: it is held at the brightness of ordinary hair.
    const evenGrey = (own) => { const depth = blurPlane(plane(own, (r, g, b, a) => a), own.w, own.h, RIM); return map(own, (r, g, b, a, x, y) => { const i = y * own.w + x, v = tone(shaved && img.d[i * 4 + 3] < 0.9 ? 1 : lum(r, g, b), i), rim = (1 - ss(depth[i], 0.72, 0.98)) * (1 - (shaved?.[i] || 0)), one = v + (Math.min(v, MID * 0.92) - v) * rim; return [one, one, one, a]; }); };
    const line = (hangs?.under ?? roots) * TENTH * cut.sy, half = (low) => map(cut, (r, g, b, a, x, y) => [r, g, b, y >= line === low ? a : 0]), above = hangs || roots ? half(false) : cut;
    await keep(`hair/${id}`, evenGrey(above), { ...faceOpening(above), ...(roots ? { spikes: true } : { sides: sidesOf(above, arms?.most), ...(arms ? { low: arms.low } : {}) }) });
    if (hangs) await keep(`hair-hang/${id}`, evenGrey({ ...cut, d: wholePlaits(cut, hangs) }));
    if (roots) await keep(`hair-back/${id}`, evenGrey({ ...cut, d: withRoots(half(true)) }));
    if (only || roots || back === null) continue;
    const dark = tone(0, 0), low = Math.round(img.oy + back) * img.w, filled = insideOf(cut, img.d, back).map((on, i) => (i < low ? Math.max(on, hanging?.[i] || 0) : 0));
    const edge = downToNape(filled, img, straight ? 0 : back > BACK_LOW ? NAPE.hanging : NAPE.short), under = blurPlane(filled, img.w, img.h, RIM); // it reaches a little way in under the strands
    await keep(`hair-back/${id}`, map(img, (r, g, b, a, x, y) => { const i = y * img.w + x, v = behind?.[i] ? tone(light[i], i) : dark; return [v, v, v, Math.max(behind?.[i] || 0, ss(under[i], 0, 0.3) * ss(edge[x] - y, -0.5, 0.5))]; }), {}, [0, 0], 60).catch(unlessEmpty); // tight to the head, or all on top of it: no inside to see
  }
}
