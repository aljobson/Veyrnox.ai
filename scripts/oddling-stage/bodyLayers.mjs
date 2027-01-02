// Outfits on one line: the top of the mannequin head at y 0, soles at y 1000. The bare parts are also a second grey layer, laid on top, so they take the skin tone.
import path from 'node:path';
import { OUTFITS } from './anchors.mjs';
import { NECKLINES, WALL_GAPS } from './shapes.mjs';
import { TENTH, polygon } from './space.mjs';
import { PLACES, TIPS, along } from '../../app/veyrnox/_lib/oddlingStageLimbs.js';
import { blurPlane, defringe, load, lum, map, plane, regions, ss, unlessEmpty } from './pixels.mjs';

const PALE_SLEEVES = ['modern-basics']; // next to white cloth even the dark shadow on an arm is skin
const ROOM = { side: 70, low: 200 }; // the mannequin's neck is inside this
const JAW_LOW = 112; // a collar is seen from here down; higher up it is behind the jaw
const WALL = { pale: [0.64, 0.76], dim: [0.34, 0.48], all: [-2, -1] }, CRUMBS = [0.35, 0.6]; // how light a pixel in a gap is when it is some of the wall, and all of it; and how much of what is round it must stay for it to stay
const CHEST = { side: 45, low: 215, shine: 0.05 }; // collar bones shine in the tiles: here a highlight is no more than this brighter than the skin round it

const ARMPIT = 24, BELLY = 60, LEGS = 700; // how far below its upper end the line between arm and body parts the skin of an arm from the clothes; a bare belly is nearer the middle than this, and bare legs are lower

/** How much of the skin at a point can be that of an arm or a hand: none on the body's side of the line between them, or below the fingers. */
function beyondBody(id, px, py) {
  const [line] = PLACES[id].arms[px < 0 ? 0 : 1], x = Math.abs(px);
  if (x < BELLY || py > LEGS || py < line[0][0] + ARMPIT) return 1;
  return py > TIPS ? 0 : ss(x - along(line, py)[0], -1, 1);
}
/**
 * Two measures of each point (body units, 0 to 1): `gone`, how much of it is the mannequin's head and neck, which make room for the character's own; and `skin`, where
 * bare skin can be: near the neck only inside the line, from where the chest starts.
 */
function neckline({ edge, fade, shoulders: [left, right] = [[], []] }) {
  const line = [...left, ...edge, ...right], shape = (points) => polygon([...points, [points.at(-1)[0], -ROOM.low], [points[0][0], -ROOM.low]], 1.5), hole = shape(edge), open = left.length ? shape(line) : hole;
  const top = Math.min(edge[0][1], edge.at(-1)[1]), low = Math.max(...edge.map(([, y]) => y)), near = (px, py) => Math.abs(px) < ROOM.side && py < ROOM.low;
  return {
    gone: (px, py) => { const inside = near(px, py) || py < top ? open(px, py) : 0; return Math.max(fade && py > fade[0] ? 0 : inside, py < top ? 1 - inside : 0); },
    skin: (px, py) => (fade && Math.abs(px) < ROOM.side && py < low ? (py > fade[0] ? hole(px, py) : 0) : 1),
  };
}
/** The widest points of a collar, left and right, as [x, y, x, y]: the neck is made to fill it. */
function collarOf({ edge }) {
  const low = edge.filter(([, y]) => y > JAW_LOW), seen = low.length ? low : edge;
  return [...seen.reduce((a, b) => (b[0] < a[0] ? b : a)), ...seen.reduce((a, b) => (b[0] > a[0] ? b : a))];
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
    const bare = (r, g, b, px, py) => Math.max(0, ...boxes.map((on) => on(px, py))) * greyness(r, g, b) * beyondBody(id, px, py);
    const { gone, skin: chest } = neckline(NECKLINES[id]), gaps = Object.entries(WALL_GAPS[id] || {}).flatMap(([kind, outlines]) => outlines.map((outline) => ({ on: polygon(outline, 1), light: WALL[kind] }))), wall = (px, py, l) => Math.max(0, ...gaps.map(({ on, light }) => on(px, py) * ss(l, ...light)));
    const whole = map(img, (r, g, b, a, x, y) => [r, g, b, ss(a, 0.4, 0.95) * (1 - gone(x - img.ox, y - img.oy)) * (1 - wall(x - img.ox, y - img.oy, lum(r, g, b)))]);
    const held = blurPlane(plane(whole, (r, g, b, a) => a), img.w, img.h, 2), inGap = (px, py) => Math.max(0, ...gaps.map(({ on }) => on(px, py)));
    const tidy = gaps.length ? map(whole, (r, g, b, a, x, y) => [r, g, b, a * (1 - inGap(x - img.ox, y - img.oy) * (1 - ss(held[y * img.w + x], ...CRUMBS)))]) : whole;
    const bits = regions(img.w, img.h, (i) => tidy.d[i * 4 + 3] > 0.25), biggest = Math.max(...bits.areas.slice(1).map((a) => a.size));
    const cloth = defringe(map(tidy, (r, g, b, a, x, y) => { const n = bits.label[y * img.w + x]; return [r, g, b, n && bits.areas[n].size < biggest * 0.002 ? 0 : a]; }));
    const { fade } = NECKLINES[id], collar = { collar: collarOf(NECKLINES[id]) };
    if (!boxes.length) { await keep(`cloth/${id}`, cloth, collar); continue; }
    // Small holes (highlights) are filled and specks dropped, so an arm is one even piece of skin.
    const on = plane(cloth, () => 0); for (let i = 0; i < on.length; i++) on[i] = bare(cloth.d[i * 4], cloth.d[i * 4 + 1], cloth.d[i * 4 + 2], (i % img.w) - img.ox, ((i / img.w) | 0) - img.oy) * chest((i % img.w) - img.ox, ((i / img.w) | 0) - img.oy);
    const light = plane(cloth, lum), even = blurPlane(on, img.w, img.h, 3), around = blurPlane(on, img.w, img.h, 8), calm = blurPlane(light, img.w, img.h, 8);
    const onChest = (i) => Math.abs((i % img.w) - img.ox) < CHEST.side && ((i / img.w) | 0) - img.oy < CHEST.low, shines = (i) => onChest(i) && light[i] > calm[i] + CHEST.shine;
    const skinAt = (i) => Math.max(on[i] * ss(even[i], 0.3, 0.5), ss(even[i], 0.62, 0.8), shines(i) ? ss(around[i], 0.5, 0.7) : 0);
    // A bare chest fades out towards the neck. This comes after the edges are cleaned, which would cut into the fade.
    const fades = (x, y) => (fade && Math.abs(x - img.ox) < ROOM.side && y - img.oy < fade[1] ? chest(x - img.ox, y - img.oy) : 0), bareAt = (x, y, a) => a * skinAt(y * img.w + x) * (1 - (fade ? fades(x, y) * (1 - ss(y - img.oy, ...fade)) : 0));
    await keep(`cloth/${id}`, map(cloth, (r, g, b, a, x, y) => [r, g, b, a * (1 - fades(x, y))]), collar); // where a bare chest fades out, nothing of the tile is left under it
    await keep(`bare/${id}`, map(cloth, (r, g, b, a, x, y) => { const i = y * img.w + x, l = Math.min(1, (shines(i) ? calm[i] + CHEST.shine : light[i]) * 1.02); return [l, l, l, bareAt(x, y, a)]; }));
    for (const { name, kind, pic, light, soft } of art) {
      // The sleeve in the tile runs from the shoulder (y 5.6) to the cut (y 9.5); it repeats, mirrored, down the whole arm.
      const sample = (px, py) => { const down = Math.abs(((py / 150) % 2) - 1), tx = Math.round((1.85 + (Math.abs(px) - 128) / 46) * TENTH), ty = Math.round((5.9 + 3.3 * down) * TENTH), i = ty * 1024 + Math.min(1023, Math.max(0, tx)); return [pic.d[i * 4 + 3], light[i], light[i] - soft[i]]; };
      await keep(`ink/${name}-${id}`, map(cloth, (r, g, b, a, x, y) => {
        const px = x - img.ox, py = y - img.oy, skin = bareAt(x, y, a);
        if (skin < 0.05 || py < 165) return [0, 0, 0, 0];
        const [there, l, rise] = sample(px, py);
        return kind === 'ink' ? [0.1, 0.11, 0.14, skin * there * ss(0.42 - l, 0, 0.16) * 0.86] : rise > 0 ? [1, 0.93, 0.86, skin * there * ss(rise, 0.02, 0.1) * 0.5] : [0.25, 0.12, 0.08, skin * there * ss(-rise, 0.02, 0.1) * 0.55];
      }), {}, [0, 0], 82).catch(unlessEmpty); // an outfit with no bare arms has nowhere to put it
    }
  }
}
