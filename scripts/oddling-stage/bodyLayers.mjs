// Outfits on one line: the top of the mannequin head at y 0, soles at y 1000. The bare parts are also a second grey layer, laid on top, so they take the skin tone.
import path from 'node:path';
import { OUTFITS } from './anchors.mjs';
import { TENTH, polygon } from './space.mjs';
import { blurPlane, defringe, load, lum, map, plane, regions, ss } from './pixels.mjs';

// Where the mannequin's own neck stops and the character's neck takes over. Tall collars are kept from higher up.
const COLLAR_TOP = { 'quilted-royalty': 98, 'domestic-futurist': 92, 'utility-pop': 92, y2k: 92, sporty: 104, streetwear: 104 };
const COLLAR_LOW = { 'modern-basics': 178, 'business-suit': 178, 'tiny-formalwear': 166, 'office-surrealist': 166 }; // how far down the mannequin's neck shows; grey clothes would be taken for neck below 146
const COLLAR_HALF = 54, GAP = 7; // how far out the neck is looked for, and how big a highlight in it may be
const PALE_SLEEVES = ['modern-basics']; // next to white cloth even the dark shadow on an arm is skin
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

/** The collar as one smooth line: for each column, where the mannequin's neck ends. Returns a test that is 0 above the line and 1 below it. */
function collarLine(img, from, low, isNeck) {
  const row = (py) => Math.round(py + img.oy), ends = [];
  for (let px = -COLLAR_HALF; px <= COLLAR_HALF; px++) {
    let end = from, gap = 0;
    for (let py = from; py <= low && gap <= GAP; py++) { if (isNeck(Math.round(px + img.ox), row(py))) { end = py; gap = 0; } else gap++; }
    ends.push(end);
  }
  const near = (list, i, r) => list.slice(Math.max(0, i - r), i + r + 1), even = ends.map((_, i) => median(near(ends, i, 9))), line = even.map((_, i) => near(even, i, 5).reduce((a, b) => a + b, 0) / near(even, i, 5).length);
  return (px, py) => { const i = Math.round(px) + COLLAR_HALF; return line[i] === undefined || line[i] <= from + 2 ? 1 : ss(py, line[i] - 0.5, line[i] + 2.5); };
}

/** Body art: the sleeve of each tile, laid over whatever skin the outfit leaves bare. */
const BODY_ART = { tattoos: ['accessories_accessories_tattoos', 'ink'], scarification: ['accessories_accessories_scarification', 'relief'], 'symbols-markings': ['accessories_accessories_symbols-markings', 'ink'] };

export async function bodies({ lift, keep }, part = 0, of = 1) {
  const art = await Promise.all(Object.entries(BODY_ART).map(async ([name, [tile, kind]]) => { const pic = await load(path.join(lift, `${tile}.png`), [1024, 1024]), light = plane(pic, lum); return { name, kind, pic, light, soft: blurPlane(light, 1024, 1024, 14) }; }));
  for (const [id, { at: [cx, top, soles], skin }] of Object.entries(OUTFITS).filter((_, i) => i % of === part)) {
    const s = 1000 / ((soles - top) * TENTH), size = Math.round(1024 * s);
    const img = { ...(await load(path.join(lift, `outfits_${id}.png`), [size, size])), ox: cx * TENTH * s, oy: top * TENTH * s };
    const boxes = skin.map((part) => polygon((Array.isArray(part[0]) ? part : [[part[0], part[1]], [part[2], part[1]], [part[2], part[3]], [part[0], part[3]]]).map(([x, y]) => [(x - cx) * TENTH * s, (y - top) * TENTH * s]), 4));
    const dark = PALE_SLEEVES.includes(id) ? [0.04, 0.1] : [0.2, 0.3];
    const greyness = (r, g, b) => { const l = lum(r, g, b), c = Math.max(r, g, b) - Math.min(r, g, b); return (1 - ss(c, 0.05, 0.1)) * ss(l, ...dark) * (1 - ss(l, 0.86, 0.93)); };
    const bare = (r, g, b, px, py) => Math.max(0, ...boxes.map((on) => on(px, py))) * greyness(r, g, b);
    const from = COLLAR_TOP[id] || 112;
    const under = collarLine(img, from, COLLAR_LOW[id] || 146, (x, y) => { const i = (y * img.w + x) * 4; return img.d[i + 3] > 0.5 && greyness(img.d[i], img.d[i + 1], img.d[i + 2]) > 0.5; });
    // The mannequin's head goes. Its neck goes too, down to the collar; where the outfit shows the chest, it fades into the character's own neck.
    const chest = Math.max(0, ...boxes.map((on) => on(0, 150))) > 0.5;
    const headOff = (px, py, r, g, b) => (py < from ? 0 : !chest ? under(px, py) : py < 138 && Math.abs(px) < 50 ? 1 - greyness(r, g, b) * (1 - ss(py, 116, 138)) : 1);
    const whole = map(img, (r, g, b, a, x, y) => [r, g, b, ss(a, 0.4, 0.95) * headOff(x - img.ox, y - img.oy, r, g, b)]);
    const bits = regions(img.w, img.h, (i) => whole.d[i * 4 + 3] > 0.25), biggest = Math.max(...bits.areas.slice(1).map((a) => a.size));
    const cloth = defringe(map(whole, (r, g, b, a, x, y) => { const n = bits.label[y * img.w + x]; return [r, g, b, n && bits.areas[n].size < biggest * 0.002 ? 0 : a]; }));
    await keep(`cloth/${id}`, cloth);
    if (!boxes.length) continue;
    // Small holes (highlights) are filled and specks dropped, so an arm is one even piece of skin.
    const on = plane(cloth, () => 0); for (let i = 0; i < on.length; i++) on[i] = bare(cloth.d[i * 4], cloth.d[i * 4 + 1], cloth.d[i * 4 + 2], (i % img.w) - img.ox, ((i / img.w) | 0) - img.oy);
    const even = blurPlane(on, img.w, img.h, 3), skinAt = (i) => Math.max(on[i] * ss(even[i], 0.3, 0.5), ss(even[i], 0.62, 0.8));
    await keep(`bare/${id}`, map(cloth, (r, g, b, a, x, y) => { const l = Math.min(1, lum(r, g, b) * 1.02); return [l, l, l, a * skinAt(y * img.w + x)]; }));
    for (const { name, kind, pic, light, soft } of art) {
      // The sleeve in the tile runs from the shoulder (y 5.6) to the cut (y 9.5); it repeats, mirrored, down the whole arm.
      const sample = (px, py) => { const down = Math.abs(((py / 150) % 2) - 1), tx = Math.round((1.85 + (Math.abs(px) - 128) / 46) * TENTH), ty = Math.round((5.9 + 3.3 * down) * TENTH), i = ty * 1024 + Math.min(1023, Math.max(0, tx)); return [pic.d[i * 4 + 3], light[i], light[i] - soft[i]]; };
      await keep(`ink/${name}-${id}`, map(cloth, (r, g, b, a, x, y) => {
        const px = x - img.ox, py = y - img.oy, skin = a * skinAt(y * img.w + x);
        if (skin < 0.05 || py < 165) return [0, 0, 0, 0];
        const [there, l, rise] = sample(px, py);
        return kind === 'ink' ? [0.1, 0.11, 0.14, skin * there * ss(0.42 - l, 0, 0.16) * 0.86] : rise > 0 ? [1, 0.93, 0.86, skin * there * ss(rise, 0.02, 0.1) * 0.5] : [0.25, 0.12, 0.08, skin * there * ss(-rise, 0.02, 0.1) * 0.55];
      }), {}, [0, 0], 82).catch(() => {}); // an outfit with no bare arms has nowhere to put it
    }
  }
}
