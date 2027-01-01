// Everything worn or held: beards, horns, ears, hats, glasses, neck pieces, props, torso pieces and built limbs.
import path from 'node:path';
import { EARS, FACIAL_HAIR, HEADWEAR, HORNS } from './anchors.mjs';
import { FACE_WEAR, HATS, HORN_SHAPES, LIMBS, NECKS, PROPS, TORSO, WING_EARS } from './shapes.mjs';
import { TENTH, blob, polygon } from './space.mjs';
import { blurPlane, collect, load, lum, map, median, plane, ss, tidy } from './pixels.mjs';

const inside = ({ cut, hole }, soft = 0.02) => { const a = cut.map((p) => polygon(p, soft)), b = hole.map((p) => polygon(p, soft)); return (x, y) => Math.max(...a.map((t) => t(x, y))) * (1 - Math.max(0, ...b.map((t) => t(x, y)))); };
const chroma = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b);
const KEYS = {
  warm: (r, g, b) => ss(r - b, 0.05, 0.11),
  pale: (r, g, b) => ss(lum(r, g, b), 0.66, 0.74),
  dark: (r, g, b) => Math.max(ss(0.4 - lum(r, g, b), 0, 0.12), 0),
  comb: (r, g, b) => ss(0.33 - lum(r, g, b), 0, 0.1),
};
export async function wear(space) {
  const { inHeadSpace, keep } = space;
  const head = async (id, name, at, alpha, { finish = (i) => i, extra, overlay = true } = {}) => {
    const img = await inHeadSpace(name, at, overlay);
    const keyed = map(img, (r, g, b, a, x, y) => [r, g, b, ss(a, 0.4, 0.95) * alpha({ px: x - img.ox, py: y - img.oy, tx: x / img.sx / TENTH, ty: y / img.sy / TENTH, r, g, b, l: lum(r, g, b), c: chroma(r, g, b), i: y * img.w + x })]);
    await keep(id, { ...finish(keyed), ox: img.ox, oy: img.oy }, extra);
  };
  const even = (img) => { const mid = Math.max(0.05, median(collect(img, (r, g, b, a) => (a > 0.9 ? lum(r, g, b) : null)))); return map(img, (r, g, b, a) => { const v = Math.min(0.9, 0.46 * (lum(r, g, b) / mid) ** 0.6); return [v, v, v, a]; }); };
  for (const [id, at] of Object.entries(FACIAL_HAIR)) {
    if (id === 'stubble') { await head('beard/stubble', 'face_facial_hair_stubble', at, ({ px, py }) => 0.34 * blob(px, py - 215, 190, 150, 0.5) * (1 - blob(px, py - 190, 84, 34, 0.3)) * (1 - blob(px, py - 120, 60, 40, 0.3)), { finish: (i) => map(i, (r, g, b, a, x, y) => { const v = 0.42 + ((x * 7919 + y * 104729) % 17) / 100; return [v, v, v, a * (((x * 31 + y * 17) ^ (x * y)) % 5 ? 1 : 0.55)]; }) }); continue; }
    await head(`beard/${id}`, `face_facial_hair_${id}`, at, ({ px, py, l }) => (py > 66 && Math.abs(px) < 420 ? ss(0.29 - l, 0, 0.08) : 0), { finish: (i) => even(tidy(i, 0.08)) });
  }
  await head('horns/big-horns', 'face_horns_big-horns', HORNS['big-horns'], ({ py, r, b }) => ss(r - b, 0.03, 0.08) * (py < 80 ? 1 : 0), { finish: (i) => tidy(i, 0.1) });
  await head('horns/antlers', 'face_horns_antlers', HORNS.antlers, ({ py, r, b }) => ss(r - b, 0.012, 0.045) * (py < -30 ? 1 : 0), { finish: (i) => tidy(i, 0.1) });
  const grow = inside(HORN_SHAPES['small-horns']);
  await head('horns/small-horns', 'face_horns_small-horns', HORNS['small-horns'], ({ tx, ty }) => grow(tx, ty), { extra: { skin: true } });
  await head('ears/elf-ears', 'face_ears_elf-ears', EARS['elf-ears'], ({ px, py }) => ss(Math.abs(px), 176, 196) * (py > -200 && py < 175 ? 1 : 0), { extra: { skin: true } });
  const wings = inside(WING_EARS);
  await head('ears/wing-ears', 'face_ears_wing-ears', EARS['wing-ears'], ({ tx, ty }) => wings(tx, ty), { extra: { skin: true } });
  for (const [id, at] of Object.entries(HEADWEAR)) { const on = inside(HATS[id]); await head(`hat/${id}`, `headwear_${id}`, at, ({ tx, ty }) => on(tx, ty)); }
  for (const [id, s] of Object.entries(NECKS)) {
    const on = inside(s);
    const mirror = (img) => (s.mirror ? map(img, (r, g, b, a, x, y) => { const mx = Math.round(2 * s.mirror * TENTH * img.sx - x), q = (y * img.w + Math.min(img.w - 1, Math.max(0, mx))) * 4; return x / img.sx / TENTH > s.mirror ? [img.d[q], img.d[q + 1], img.d[q + 2], mx >= 0 ? img.d[q + 3] : 0] : [r, g, b, a]; }) : img);
    const img = await inHeadSpace(`neck_${id}`), wide = s.mirror ? { ...img } : img;
    const keyed = mirror(map(wide, (r, g, b, a, x, y) => [r, g, b, ss(a, 0.4, 0.95) * on(x / img.sx / TENTH, y / img.sy / TENTH)]));
    await keep(`neck/${id}`, keyed);
  }
  await faceWear(space, head);
  await props(space);
}

async function faceWear(space, head) {
  const everyday = 'accessories_everyday_accessories_', other = 'accessories_accessories_';
  await head('face-wear/glasses', `${everyday}glasses`, undefined, ({ px, py, l }) => (py > -75 && py < 80 && Math.abs(px) < 214 ? ss(0.36 - l, 0, 0.12) : 0), { finish: (i) => tidy(i, 0.05) });
  const ring = (x, y, cx, cy) => { const d = Math.abs(Math.hypot(x - cx, y - cy) - 0.77); return 1 - ss(d, 0.05, 0.08); };
  const bridge = polygon([[4.9, 2.98], [5.7, 3.05], [5.72, 3.2], [4.9, 3.12]], 0.03);
  await head('face-wear/round-glasses', `${everyday}round-glasses`, undefined, ({ tx, ty }) => Math.max(ring(tx, ty, 4.16, 3.28), ring(tx, ty, 6.53, 3.28), bridge(tx, ty)), { finish: (i) => map(i, (r, g, b, a) => [r * 0.92, g * 0.8, b * 0.52, a]) });
  for (const id of ['sunglasses', 'chrome-brows', 'bug-head-mask', 'geometric-veil']) {
    const on = inside(FACE_WEAR[id]), at = id === 'bug-head-mask' ? [4.67, 2.6, 3.25, 5.05] : undefined;
    await head(`face-wear/${id}`, `${id === 'sunglasses' ? everyday : other}${id}`, at, ({ tx, ty, l }) => on(tx, ty) * (id === 'geometric-veil' ? 0.16 + 0.62 * ss(l, 0.58, 0.82) : 1), id === 'geometric-veil' ? { finish: (i) => map(i, (r, g, b, a) => [0.93, 0.95, 0.98, a]) } : {});
  }
  await head('face-wear/tiny-sunglasses', `${other}tiny-sunglasses`, undefined, ({ px, py, l }) => (Math.abs(py) < 62 && Math.abs(px) < 205 ? ss(0.34 - l, 0, 0.1) : 0), { finish: (i) => tidy(i, 0.05) });
  await head('face-wear/tiny-monocle', `${other}tiny-monocle`, undefined, ({ tx, ty, r, b, l }) => (tx > 4.05 && tx < 6.1 && ty > 2 && ty < 5.9 ? Math.max(ss(r - b, 0.05, 0.12), ss(l, 0.74, 0.82) * 0.5) : 0));
  await head('face-wear/jewellery', `${everyday}jewellery`, undefined, ({ py, r, b }) => (py > 300 ? ss(r - b, 0.02, 0.06) : ss(r - b, 0.06, 0.13)), { finish: (i) => tidy(i, 0.03) });
  const detail = async (id, name, test) => {
    const img = await space.inHeadSpace(name), grey = plane(img, lum), soft = blurPlane(grey, img.w, img.h, 9);
    await head(id, name, undefined, (p) => test({ ...p, edge: Math.abs(p.l - soft[p.i]) }));
  };
  const chain = inside(FACE_WEAR['object-jewellery']), charms = await space.inHeadSpace(`${other}object-jewellery`), light = plane(charms, lum), even = blurPlane(light, charms.w, charms.h, 12), busy = blurPlane(light.map((l, i) => Math.abs(l - even[i])), charms.w, charms.h, 4);
  await head('face-wear/object-jewellery', `${other}object-jewellery`, undefined, ({ tx, ty, i }) => chain(tx, ty) * ss(busy[i], 0.028, 0.055), { finish: (i) => tidy(i, 0.1) });
  await detail('face-wear/piercings', `${other}piercings`, ({ px, py, edge, l }) => (py > -300 && py < 300 && Math.abs(px) < 235 ? ss(edge, 0.11, 0.2) * (l < 0.3 || l > 0.7 ? 1 : 0.4) * (Math.abs(py) < 34 && Math.abs(px) < 150 ? 0 : 1) : 0));
  await head('face-wear/cyber-markings', `${other}cyber-markings`, undefined, ({ py, c }) => (py < 330 ? ss(c, 0.05, 0.16) : 0));
}

async function props({ lift, keep }) {
  const tile = async (name, scale) => { const size = Math.round(1024 * scale); return load(path.join(lift, `${name}.png`), [size, size]); };
  const cutOut = (img, scale, s) => { const on = inside(s), key = KEYS[s.key]; return map(img, (r, g, b, a, x, y) => [r, g, b, ss(a, 0.4, 0.95) * on(x / scale / TENTH, y / scale / TENTH) * (key ? key(r, g, b) : 1)]); };
  const whole = (img, s) => (s.key === 'warm' || s.key === 'dark' ? tidy(img, 0.04) : img);
  for (const [id, s] of Object.entries(PROPS)) {
    const ys = s.cut.flat().map((p) => p[1]), scale = s.tall / ((Math.max(...ys) - Math.min(...ys)) * TENTH) * 1.5;
    const img = await tile(s.tile, scale);
    await keep(`prop/${id}`, { ...whole(cutOut(img, scale, s), s), ox: s.grip[0] * TENTH * scale, oy: s.grip[1] * TENTH * scale }, { per: 1.5 });
  }
  for (const [id, s] of Object.entries(TORSO)) {
    const scale = (150 / (s.at[2] * TENTH)) * 1.3, img = await tile(s.tile, scale); // shoulders are 150 units either side on the body
    await keep(`torso/${id}`, { ...whole(cutOut(img, scale, s), s), ox: s.at[0] * TENTH * scale, oy: s.at[1] * TENTH * scale }, { per: 1.3 });
  }
  for (const [id, s] of Object.entries(LIMBS)) {
    const scale = (s.to[2] / (s.top[2] * TENTH)) * 1.4, img = await tile(s.tile, scale);
    await keep(`limb/${id.replace('/', '-')}`, { ...cutOut(img, scale, s), ox: s.top[0] * TENTH * scale, oy: s.top[1] * TENTH * scale }, { per: 1.4, to: s.to.slice(0, 2) });
  }
}
