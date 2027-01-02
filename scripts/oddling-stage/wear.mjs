// Everything worn or held: beards, horns, ears, hats, glasses, neck pieces, props, torso pieces and built limbs.
import path from 'node:path';
import { EARS, FACIAL_HAIR, HEADWEAR, HORNS } from './anchors.mjs';
import { BEARD_AREAS, BEARD_SHAPES, BETWEEN_HORNS, FACE_WEAR, GLASSES, HATS, HOOPS, HORN_SHAPES, LIMBS, NECKLACE, NECKS, NOSE_RINGS, PROPS, STUDS, TORSO, WING_EARS } from './shapes.mjs';
import { TENTH, blob, cover, line, polygon } from './space.mjs';
import { blurPlane, collect, defringe, fillRows, fold, heal, load, lum, map, median, plane, spreadIn, ss, tidy } from './pixels.mjs';

/** The height of a line of points at x, and how far in from its two ends x is. */
const lineAt = (line, x) => { const i = Math.min(line.length - 1, Math.max(1, line.findIndex((p) => p[0] >= x))), [a, b] = [line[i - 1], line[i]]; return { y: a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]), in: Math.min(x - line[0][0], line.at(-1)[0] - x) }; };
const FRAME = 0.3; // the frame of the glasses is no brighter than this: pale wall shows beside so thin a line
const HAIRS = { long: 0.16, ragged: 0.8, contrast: 0.05 }; // the edge of fur over a neck: how long its hairs are in tenths, how uneven, and how much brighter than its surroundings a whole one is
const WALL = [0.62, 0.78], TINTED = [0.08, 0.14], WALL_IN = 5; // how bright the wall behind a built limb is (brass as bright as that has a colour), and how many pixels in from the edge it can show
const WALL_LIGHT = 0.82, EDGE = 3, CONTRAST = 0.4; // the same wall in the middle, how many pixels wide its mix with the edge of the metal is, and how much darker than the wall that metal must be
const LIMB_UNIT = 60, LIMB_PER = 1.6; // how many units of the body a tenth of a built limb is, and how many pixels such a unit is
const GLINT = 0.11; // how wide such a jewel is, from its middle
const INSIDE = [0.5, 0.85]; // how bright the inside of a fur collar is, at the bottom and at the top
const BRIDGE = 4.1; // the middle of the sunglasses, in tenths of their tile
const SHADE = 0.42, SHADE_DEEP = 0.6; // the shadow a hat throws on the forehead: how dark, and how far down in tenths
const ELF_NOTCH = [214, -27]; // where the top of an elf ear leaves the head, in head space
const inside = ({ cut, hole }, soft = 0.02) => { const a = cut.map((p) => polygon(p, soft)), b = hole.map((p) => polygon(p, soft)); return (x, y) => Math.max(...a.map((t) => t(x, y))) * (1 - Math.max(0, ...b.map((t) => t(x, y)))); };
const chroma = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b);
const KEYS = {
  warm: (r, g, b) => ss(r - b, 0.05, 0.11),
  dark: (r, g, b) => Math.max(ss(0.4 - lum(r, g, b), 0, 0.12), 0),
};
/** The plain parts of a thing that are painted rather than cut (`drawn` in shapes.mjs): their colour and how solid they are at a point. */
function drawnParts(list) {
  const parts = list.map(({ area, line: path, half, tone }) => [area ? polygon(area, 0.02) : line(path, half, 0.02), tone]);
  return (x, y) => parts.reduce((best, [test, tone]) => { const on = test(x, y); return on > best[3] ? [...tone, on] : best; }, [0, 0, 0, 0]);
}
/** A tile without the hands that cover a thing (`hidden` in shapes.mjs). `unit` is a tenth of the tile in pixels. */
function unhide(img, unit, list) {
  const parts = list.map(({ area, from }) => [polygon(area, 0.001), from]), STEP = 0.25;
  const colour = (x, y) => { const x0 = Math.floor(x), y0 = Math.floor(y), at = (dx, dy, c) => img.d[((y0 + dy) * img.w + x0 + dx) * 4 + c], mix = (a, b, t) => a + (b - a) * t; return [0, 1, 2].map((c) => mix(mix(at(0, 0, c), at(1, 0, c), x - x0), mix(at(0, 1, c), at(1, 1, c), x - x0), y - y0)); };
  return map(img, (r, g, b, a, x, y) => {
    const part = parts.find(([test]) => test(x / unit, y / unit) > 0.5);
    if (!part) return [r, g, b, a];
    const [test, from] = part, dx = from[0] * unit - x, dy = from[1] * unit - y, far = Math.hypot(dx, dy);
    let way = 0; while (way < far && test((x + (dx * way) / far) / unit, (y + (dy * way) / far) / unit) > 0.5) way += STEP;
    return [...colour(x + (dx * way) / far, y + (dy * way) / far), 1];
  });
}
/** Clears the wall that shows through the `gaps` of a built limb and beside its edges. */
function clearWall(img, unit, gaps) {
  const { w } = img, tests = gaps.map((one) => polygon(one, 0.001)), wall = plane(img, (r, g, b) => ss(lum(r, g, b), ...WALL) * (1 - ss(chroma(r, g, b), ...TINTED)));
  let kept = plane(img, (r, g, b, a) => a).map((a, i) => (a && tests.some((test) => test((i % w) / unit, Math.floor(i / w) / unit) > 0.5) ? a * (1 - wall[i]) : a));
  for (let round = 0; round < WALL_IN; round++) { const before = kept; kept = before.map((a, i) => (a > 1 - wall[i] && [i - 1, i + 1, i - w, i + w].some((n) => !(before[n] > 0.5)) ? 1 - wall[i] : a)); }
  return map(img, (r, g, b, a, x, y) => [r, g, b, kept[y * w + x]]);
}
/** The edge of dark metal in front of the wall is some of both. It takes the colour of the metal beside it, as solid as it is dark; where the metal is as light as the wall nothing changes. */
function darkEdge(img) {
  const { w, h } = img, light = plane(img, lum), solid = plane(img, (r, g, b, a) => a), full = blurPlane(solid, w, h, EDGE), near = Array.from({ length: (EDGE * 2 + 1) ** 2 }, (_, i) => [(i % (EDGE * 2 + 1)) - EDGE, Math.floor(i / (EDGE * 2 + 1)) - EDGE]);
  return map(img, (r, g, b, a, x, y) => {
    if (!a || full[y * w + x] > 0.999) return [r, g, b, a];
    const around = near.filter(([dx, dy]) => x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h).map(([dx, dy]) => (y + dy) * w + x + dx), metal = around.filter((i) => solid[i] > 0.9);
    if (!metal.length) return [r, g, b, light[y * w + x] > WALL[0] ? 0 : a]; // a crumb of the wall
    if (!around.some((i) => solid[i] < 0.5)) return [r, g, b, a];
    const dark = metal.reduce((one, i) => (light[i] < light[one] ? i : one)), depth = WALL_LIGHT - light[dark];
    if (depth < CONTRAST || light[y * w + x] - light[dark] < 0.04) return [r, g, b, a];
    return [img.d[dark * 4], img.d[dark * 4 + 1], img.d[dark * 4 + 2], Math.min(a, Math.max(0, (WALL_LIGHT - light[y * w + x]) / depth))];
  });
}
/** Cuts one tile in head space: `alpha` says how much of each pixel to keep. */
const cutter = ({ inHeadSpace, keep }) => async (id, name, at, alpha, { finish = (i) => i, extra, overlay = true } = {}) => {
  const img = await inHeadSpace(name, at, overlay);
  const keyed = map(img, (r, g, b, a, x, y) => [r, g, b, ss(a, 0.4, 0.95) * alpha({ px: x - img.ox, py: y - img.oy, tx: x / img.sx / TENTH, ty: y / img.sy / TENTH, r, g, b, l: lum(r, g, b), c: chroma(r, g, b), i: y * img.w + x })]);
  await keep(id, { ...(await finish(keyed)), ox: img.ox, oy: img.oy }, extra);
};
const BEARD_DARK = 0.42; // between the lightest hair in a beard and the skin beside it
export async function beards(space) {
  const head = cutter(space);
  const even = (img) => { const mid = Math.max(0.05, median(collect(img, (r, g, b, a) => (a > 0.9 ? lum(r, g, b) : null)))); return map(img, (r, g, b, a) => { const v = Math.min(0.9, 0.46 * (lum(r, g, b) / mid) ** 0.6); return [v, v, v, a]; }); };
  for (const [id, at] of Object.entries(FACIAL_HAIR)) {
    if (BEARD_SHAPES[id]) { const on = inside(BEARD_SHAPES[id]); await head(`beard/${id}`, `face_facial_hair_${id}`, at, ({ tx, ty }) => on(tx, ty), { finish: (i) => even(defringe(i, 2)) }); continue; }
    if (id === 'stubble') { await head('beard/stubble', 'face_facial_hair_stubble', at, ({ px, py }) => 0.34 * blob(px, py - 215, 190, 150, 0.5) * (1 - blob(px, py - 190, 84, 34, 0.3)) * (1 - blob(px, py - 120, 60, 40, 0.3)), { finish: (i) => map(i, (r, g, b, a, x, y) => { const v = 0.42 + ((x * 7919 + y * 104729) % 17) / 100; return [v, v, v, a * (((x * 31 + y * 17) ^ (x * y)) % 5 ? 1 : 0.55)]; }) }); continue; }
    const area = inside(BEARD_AREAS[id]); await head(`beard/${id}`, `face_facial_hair_${id}`, at, ({ tx, ty, l }) => area(tx, ty) * ss(BEARD_DARK - l, 0, 0.1), { finish: (i) => even(tidy(i, 0.08)) });
  }
}
export async function horns(space) {
  const head = cutter(space);
  const between = polygon(BETWEEN_HORNS, 0.015);
  await head('horns/big-horns', 'face_horns_big-horns', HORNS['big-horns'], ({ tx, ty, py }) => (py < 130 ? 1 - between(tx, ty) : 0), { finish: (i) => defringe(tidy(i, 0.1), 2) });
  const antler = inside(HORN_SHAPES.antlers);
  await head('horns/antlers', 'face_horns_antlers', HORNS.antlers, ({ tx, ty }) => antler(tx, ty), { finish: (i) => defringe(fold(i, HORNS.antlers[0] * TENTH * i.sx, 1), 1) });
  const grow = inside(HORN_SHAPES['small-horns']);
  await head('horns/small-horns', 'face_horns_small-horns', HORNS['small-horns'], ({ tx, ty }) => grow(tx, ty), { extra: { skin: true } });
  // Drawn behind the head. Above the notch where the ear starts, its edge runs out at a slant; what is inside of that is the mannequin's own head.
  await head('ears/elf-ears', 'face_ears_elf-ears', EARS['elf-ears'], ({ px, py }) => (py > 175 ? 0 : ss(Math.abs(px) - (py < ELF_NOTCH[1] ? ELF_NOTCH[0] + ELF_NOTCH[1] - py : 172), 0, 3)), { extra: { skin: true } });
  const wings = inside(WING_EARS);
  await head('ears/wing-ears', 'face_ears_wing-ears', EARS['wing-ears'], ({ tx, ty }) => wings(tx, ty), { extra: { skin: true } });
}
export async function hats(space) { await Promise.all(Object.entries(HEADWEAR).map(([id, at]) => hat(space, id, at))); }
export async function necks(space) { await Promise.all(Object.entries(NECKS).map(([id, s]) => neck(space, id, s))); }

/** The part behind the head: everything above the front part, with the mannequin painted over: row by row from its two sides, or all smooth for the `lining` of a hat. */
async function behind(img, s, lining = false) {
  const [all, gone, over] = await Promise.all([s.cut, s.hole, s.front].map((outlines) => cover(img, outlines)));
  const figure = map(img, (r, g, b, a, x, y) => [r, g, b, ss(a, 0.4, 0.95) * (lining ? all[y * img.w + x] : 1)]), whole = lining ? spreadIn(figure, gone, 2 * TENTH * img.sx) : s.rim ? furInside(figure, gone, s) : fillRows(figure, (x, y) => gone[y * img.w + x] > 0), rim = s.rim && strands(whole, s.rim);
  const near = Math.round(0.35 * TENTH * img.sy) * img.w, done = (i) => over[i] > 0.5 || !(all[i] > 0.5), covered = (i) => over[i] > 0.5 && done(i - near) && done(i + near); // it goes on a little way under the front part, so no gap shows between the two
  return map(whole, (r, g, b, a, x, y) => { const i = y * img.w + x; return [r, g, b, covered(i) ? 0 : a * all[i] * (rim ? rim[i] : 1)]; });
}

async function hat({ inHeadSpace, keep, round }, id, at) {
  const s = HATS[id], img = await inHeadSpace(`headwear_${id}`, at), on = await cover(img, s.front || s.cut), off = await cover(img, s.hole);
  const shade = (x, y) => {
    if (!s.tuck) return 0;
    const ty = y / img.sy / TENTH, line = lineAt(s.tuck, x / img.sx / TENTH);
    return line.in > 0 && ty > line.y ? SHADE * (1 - ss(ty - line.y, 0, SHADE_DEEP)) * ss(line.in, 0, 0.5) : 0;
  };
  const over = map(img, (r, g, b, a, x, y) => {
    const i = y * img.w + x, mine = ss(a, 0.4, 0.95) * on[i] * (s.front ? 1 : 1 - off[i]), dark = shade(x, y) * (1 - mine), sum = mine + dark;
    return sum ? [(r * mine) / sum, (g * mine) / sum, (b * mine) / sum, sum] : [0, 0, 0, 0];
  });
  const spot = ([x, y]) => [round(x * TENTH * img.sx - img.ox), round(y * TENTH * img.sy - img.oy)];
  await keep(`hat/${id}`, over, s.tuck ? { tuck: s.tuck.map(spot) } : { band: Math.min(...s.hole[0].map((p) => spot(p)[1])) }); // headphones have no edge to tuck hair under; their band rests on the top of the head
  if (s.front) await keep(`hat-back/${id}`, await behind(img, s, true));
}

/** How much of each pixel on one side of a line (under it, or over it when `side` is -1) is left when the line follows the hairs: the bright ones reach up to it, and the dark between them ends sooner. */
function strands(img, edge, side = 1) {
  const grey = plane(img, lum), even = blurPlane(grey, img.w, img.h, 7);
  return grey.map((l, i) => {
    const at = lineAt(edge, (i % img.w) / img.sx / TENTH), pull = Math.min(1, Math.max(-1, (l - even[i]) / HAIRS.contrast));
    return at.in > 0 ? ss((side * (((i / img.w) | 0) / img.sy / TENTH - at.y)) / HAIRS.long + pull * HAIRS.ragged, 0.2, 1) : 1;
  });
}
/** The inside of a fur collar behind the neck: a mirror image of the fur in front of it, in shade and darkest at the bottom. */
function furInside(img, gone, { front: [edge] }) {
  return map(img, (r, g, b, a, x, y) => {
    if (!gone[y * img.w + x]) return [r, g, b, a];
    const low = lineAt(edge, x / img.sx / TENTH).y * TENTH * img.sy, from = (Math.min(img.h - 1, Math.round(Math.abs(2 * low - y))) * img.w + x) * 4, k = INSIDE[0] + (INSIDE[1] - INSIDE[0]) * ss(low - y, 0, 1.6 * TENTH * img.sy);
    return [img.d[from] * k, img.d[from + 1] * k, img.d[from + 2] * k, 1];
  });
}

/** Paints over the jewels of the mannequin that shine through the fur. */
function withoutGlints(img, spots) {
  const off = (i, [x, y]) => Math.hypot((i % img.w) / img.sx / TENTH - x, ((i / img.w) | 0) / img.sy / TENTH - y);
  return heal(img, Array.from({ length: img.w * img.h }, (_, i) => spots.some((spot) => off(i, spot) < GLINT)));
}

async function neck({ inHeadSpace, keep }, id, s) {
  const tile = await inHeadSpace(`neck_${id}`), img = s.glints ? withoutGlints(tile, s.glints) : tile;
  const on = await cover(img, s.cut), over = s.front ? await cover(img, s.front) : null, edges = s.hem ? [strands(img, s.front[0].slice(1, -3)), strands(img, s.hem, -1)] : [];
  const mirror = (one) => (s.mirror ? fold(one, s.mirror * TENTH * one.sx, -1) : one);
  const cut = mirror(map(img, (r, g, b, a, x, y) => { const i = y * img.w + x; return [r, g, b, ss(a, 0.4, 0.95) * on[i] * (over ? over[i] : 1) * edges.reduce((all, edge) => all * edge[i], 1)]; }));
  await keep(`neck/${id}`, s.hem ? tidy(cut, 0.02) : defringe(cut, 2));
  if (s.front) await keep(`neck-back/${id}`, await behind(img, s));
}

export async function faceWear(space) {
  const head = cutter(space);
  const everyday = 'accessories_everyday_accessories_', other = 'accessories_accessories_';
  const rim = line(GLASSES.rim, 0.025), nose = line(GLASSES.bridge, 0.045, 0.02), hinge = line(GLASSES.hinge, 0.06, 0.02);
  await head('face-wear/glasses', `${everyday}glasses`, undefined, ({ tx, ty }) => (tx > 7 ? 0 : Math.max(rim(tx, ty), nose(tx, ty), hinge(tx, ty))), { finish: (i) => map(fold(i, GLASSES.middle * TENTH * i.sx, -1), (r, g, b, a) => [Math.min(r, FRAME), Math.min(g, FRAME), Math.min(b, FRAME), a]) });
  const ring = (x, y, cx, cy) => { const d = Math.abs(Math.hypot(x - cx, y - cy) - 0.77); return 1 - ss(d, 0.05, 0.08); };
  const bridge = polygon([[4.9, 2.98], [5.7, 3.05], [5.72, 3.2], [4.9, 3.12]], 0.03);
  await head('face-wear/round-glasses', `${everyday}round-glasses`, undefined, ({ tx, ty }) => Math.max(ring(tx, ty, 4.16, 3.28), ring(tx, ty, 6.53, 3.28), bridge(tx, ty)), { finish: (i) => map(i, (r, g, b, a) => [r * 0.92, g * 0.8, b * 0.52, a]) });
  const FINISH = {
    'geometric-veil': (i) => map(i, (r, g, b, a) => [0.93, 0.95, 0.98, a]), 'bug-head-mask': (i) => defringe(i, 3),
    sunglasses: (i) => defringe(fold(i, BRIDGE * TENTH * i.sx, -1), 1),
  };
  for (const id of ['sunglasses', 'chrome-brows', 'bug-head-mask', 'geometric-veil']) {
    const on = inside(FACE_WEAR[id]), at = id === 'bug-head-mask' ? [4.67, 2.6, 3.25, 5.05] : undefined;
    await head(`face-wear/${id}`, `${id === 'sunglasses' ? everyday : other}${id}`, at, ({ tx, ty, l }) => on(tx, ty) * (id === 'geometric-veil' ? 0.16 + 0.62 * ss(l, 0.58, 0.82) : 1), { finish: FINISH[id] });
  }
  await head('face-wear/tiny-sunglasses', `${other}tiny-sunglasses`, undefined, ({ px, py, l }) => (Math.abs(py) < 62 && Math.abs(px) < 205 ? ss(0.34 - l, 0, 0.1) : 0), { finish: (i) => tidy(i, 0.05) });
  await head('face-wear/tiny-monocle', `${other}tiny-monocle`, undefined, ({ tx, ty, r, b, l }) => (tx > 4.05 && tx < 6.1 && ty > 2 && ty < 5.9 ? Math.max(ss(r - b, 0.05, 0.12), ss(l, 0.74, 0.82) * 0.5) : 0));
  const necklace = line(NECKLACE, 0.03, 0.025);
  await head('face-wear/jewellery', `${everyday}jewellery`, undefined, ({ tx, ty }) => necklace(tx, ty));
  await head('face-wear/earrings', `${everyday}jewellery`, undefined, ({ py, r, b }) => (py > 300 ? 0 : ss(r - b, 0.06, 0.13)), { finish: (i) => tidy(i, 0.1) });
  const chain = inside(FACE_WEAR['object-jewellery']), charms = await space.inHeadSpace(`${other}object-jewellery`), light = plane(charms, lum), even = blurPlane(light, charms.w, charms.h, 12), busy = blurPlane(light.map((l, i) => Math.abs(l - even[i])), charms.w, charms.h, 4);
  await head('face-wear/object-jewellery', `${other}object-jewellery`, undefined, ({ tx, ty, i }) => chain(tx, ty) * ss(busy[i], 0.028, 0.055), { finish: (i) => tidy(i, 0.1) });
  const studs = STUDS.map(([x, y, r]) => (tx, ty) => 1 - ss(Math.hypot(tx - x, ty - y), r - 0.015, r + 0.015)), rings = NOSE_RINGS.map((one) => line(one, 0.03, 0.02)), hoops = HOOPS.map((one) => line(one, 0.045, 0.02)), any = (list) => ({ tx, ty }) => Math.max(...list.map((test) => test(tx, ty)));
  await head('face-wear/piercings', `${other}piercings`, undefined, any(studs));
  await head('face-wear/nose-rings', `${other}piercings`, undefined, any(rings));
  await head('face-wear/hoops', `${other}piercings`, undefined, any(hoops));
  await head('face-wear/cyber-markings', `${other}cyber-markings`, undefined, ({ py, c }) => (py < 330 ? ss(c, 0.05, 0.16) : 0));
}

export async function props({ lift, keep, round }) {
  const tile = async (name, scale) => { const size = Math.round(1024 * scale); return load(path.join(lift, `${name}.png`), [size, size]); };
  const cutOut = (img, scale, s) => { const on = inside(s), key = KEYS[s.key]; return map(img, (r, g, b, a, x, y) => [r, g, b, ss(a, 0.4, 0.95) * on(x / scale / TENTH, y / scale / TENTH) * (key ? key(r, g, b) : 1)]); };
  const whole = (img, s) => (s.key === 'warm' || s.key === 'dark' ? tidy(img, 0.04) : img);
  for (const [id, s] of Object.entries(PROPS)) {
    const ys = s.cut.flat().map((p) => p[1]), scale = s.tall / ((Math.max(...ys) - Math.min(...ys)) * TENTH) * 1.5, unit = TENTH * scale, under = drawnParts(s.drawn || []);
    const own = cutOut(unhide(await tile(s.tile, scale), unit, s.hidden || []), scale, s), all = map(own, (r, g, b, a, x, y) => { const plain = under(x / unit, y / unit); return plain[3] > a ? plain : [r, g, b, a]; });
    await keep(`prop/${id}`, { ...all, ox: s.grip[0] * unit, oy: s.grip[1] * unit }, { per: 1.5 });
  }
  for (const [id, s] of Object.entries(TORSO)) {
    const scale = (150 / (s.at[2] * TENTH)) * 1.3, img = await tile(s.tile, scale); // shoulders are 150 units either side on the body
    await keep(`torso/${id}`, { ...whole(cutOut(img, scale, s), s), ox: s.at[0] * TENTH * scale, oy: s.at[1] * TENTH * scale }, { per: 1.3 });
  }
  for (const [id, s] of Object.entries(LIMBS)) {
    const unit = LIMB_UNIT * LIMB_PER, scale = unit / TENTH, x = (s.top[0] + s.top[1]) / 2, y = s.top[2], end = ([x0, x1, at]) => [x0 - x, x1 - x, at - y].map((v) => round(v * LIMB_UNIT));
    const cut = cutOut(unhide(await tile(s.tile, scale), unit, s.hidden || []), scale, s);
    await keep(`limb/${id.replace('/', '-')}`, { ...(s.gaps ? darkEdge(tidy(clearWall(cut, unit, s.gaps), 0.01)) : cut), ox: x * unit, oy: y * unit }, { per: LIMB_PER, ends: [end(s.top), end(s.low)] });
  }
}
