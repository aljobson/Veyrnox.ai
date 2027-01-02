// Heads, faces and the parts of a face: skulls take a skin tone, painted faces and eyes come from the heritage pictures, patches come from the face tiles.
import { BEINGS, SKINS } from './anchors.mjs';
import { CHEEK_SHINE, JAWS, LOWER_EDGES, NECK_PATCH } from './shapes.mjs';
import { TENTH, blob, coverHead, polygon } from './space.mjs';
import { blurPlane, collect, heal, lum, map, median, plane, ss, tidy } from './pixels.mjs';

const GREY = 0.62; // stored brightness of a grey cheek, matched by the skin tint in oddlingStage.js
const HERITAGE = ['african', 'asian', 'european', 'indian', 'middle-eastern', 'mixed'];
/** Grey skulls: layer id -> tile. Every one has a detected face. */
const SKULLS = {
  female: 'identity_gender_female', male: 'identity_gender_male', diamond: 'face_head_shape_diamond', heart: 'face_head_shape_heart', round: 'face_head_shape_perfect-round', square: 'face_head_shape_square',
  dimples: 'face_cheeks_dimples', 'full-cheeks': 'face_cheeks_full-cheeks', 'hollow-cheeks': 'face_cheeks_hollow-cheeks', 'high-cheekbones': 'face_cheeks_high-cheekbones',
  'pointed-chin': 'face_chin_jaw_pointed-chin', 'prominent-chin': 'face_chin_jaw_prominent-chin', 'round-chin': 'face_chin_jaw_round-chin', 'soft-jaw': 'face_chin_jaw_soft-jaw', 'strong-jaw': 'face_chin_jaw_strong-jaw',
};
const HUMAN_HEADS = ['elf', 'fungus', 'spectre']; // creatures with the head of a person
const OVER_CLOTHES = ['bird', 'dog', 'octopus'], FURRY = { dog: 4 }; // feathers, fur and tentacles that hang over the collar, and how soft a furry edge is
const NECK_ROWS = [34, 62], JAW_OUT = 10; // the plain part of a neck, from the chin down, and how far outside the neck a jaw starts, where the cheek still slopes
const cheekOf = (img) => (c) => median(collect(img, (r, g, b, a, x, y) => { const px = Math.abs(x - img.ox), py = y - img.oy; return a > 0.95 && px > 50 && px < 140 && py > 45 && py < img.chin * 0.55 ? [r, g, b][c] : null; }));
const toneOf = (img) => { const at = cheekOf(img); return [at(0), at(1), at(2)]; };
const bytes = (tone) => tone.map((v) => Math.round(v * 255));

/** The neck is a column that only ever gets narrower below the jaw and fades out under the collar; shoulders are the outfit's job. */
function neckColumn(img) {
  const first = Math.round(img.chin * 0.95 + img.oy), left = [], right = [];
  let l = -Infinity, r = Infinity;
  for (let y = first; y < img.h; y++) {
    let a = 0, b = 0;
    for (let x = 0; x < img.w; x++) if (img.d[(y * img.w + x) * 4 + 3] > 0.5) { const px = x - img.ox; if (px < a) a = px; if (px > b) b = px; }
    l = Math.min(-58, Math.max(l, a)); r = Math.max(58, Math.min(r, b)); left.push(l); right.push(r);
  }
  return (px, py) => {
    const i = Math.round(py + img.oy) - first;
    if (i < 0) return 1;
    return (1 - ss(py, img.chin + 74, img.chin + 102)) * ss(px, left[i] - 1, left[i] + 3) * (1 - ss(px, right[i] - 3, right[i] + 1));
  };
}
/** Some tiles cut the crown off flat; a slightly rounded edge looks like a head again. */
function dome(img) {
  let half = 0;
  for (let x = 0; x < img.w; x++) if (img.d[(img.w + x) * 4 + 3] > 0.5) half = Math.max(half, Math.abs(x - img.ox));
  if (half < 20) return () => 1;
  return (px, py) => { const down = 0.13 * half * Math.min(1.3, (px / half) ** 2); return ss(py + img.oy, down - 1, down + 2); };
}
const EARS_FROM = -130, EARS_TO = 214, EAR_EDGE = 0.3; // the heights ears can have, and how little an ear sticks out where it starts and ends
/** Where each ear joins the head, left then right: [x, y] of the upper end and of the lower end. */
function earRoots(img) {
  const edges = Array.from({ length: EARS_TO - EARS_FROM + 1 }, (_, i) => { const y = Math.round(EARS_FROM + i + img.oy); let l = 0, r = 0; for (let x = 0; x < img.w; x++) if (img.d[(y * img.w + x) * 4 + 3] > 0.5) { l = Math.min(l, x - img.ox); r = Math.max(r, x - img.ox); } return [l, r]; });
  const at = (py) => edges[py - EARS_FROM], wide = (py) => at(py)[1] - at(py)[0];
  let top = -40, low = 90;
  for (let y = -40; y > EARS_FROM; y -= 4) if (wide(y) < wide(top) - 1) top = y; else if (wide(y) > wide(top) + 6) break;
  for (let y = 90; y < Math.min(EARS_TO - 4, img.chin - 40); y += 4) if (wide(y) < wide(low) - 4) low = y;
  return [0, 1].map((side) => {
    const out = (y) => Math.abs(at(y)[side]), past = (y) => out(y) - (out(top) + ((out(low) - out(top)) * (y - top)) / (low - top)); // how far the edge is outside the line from temple to jaw
    let peak = 40;
    for (let y = top; y <= low; y++) if (past(y) > past(peak)) peak = y;
    const end = (step, last) => { let y = peak; while (y !== last && past(y) > past(peak) * EAR_EDGE) y += step; while (y !== last && past(y + step) < past(y) - 0.4) y += step; return [Math.round(at(y)[side]), y]; };
    return [...end(-1, top), ...end(1, low)];
  });
}
const LOBE_DOWN = 0.45; // of the way from the eyes to the chin
const ELF_ROOT = [[212, -28], [185, 155]], SEATS = { from: -90, to: 60, out: 20 }; // the two ends of where a pointed ear joins a person's head, how far up or down it may go on a creature, and how far out
/** Where earrings hang on a creature, left then right: on the edge of its head, as far down its face as the lobes of a person. */
function lobesOf(img, chin) {
  const y = Math.round(chin * LOBE_DOWN), row = Math.round(y + img.oy) * img.w, on = (x) => img.d[(row + Math.round(x + img.ox)) * 4 + 3] > 0.5;
  return [-1, 1].map((side) => { let x = 0; while (on(x + side)) x += side; return [x, y]; });
}
/** Where pointed ears go on a creature, left then right: [across, down] from where they are on a person, so that the whole root is on the head. */
function earSeats(img) {
  const edge = (side, y) => { const row = Math.min(img.h - 1, Math.max(0, Math.round(y + img.oy))); let x = side < 0 ? 0 : img.w - 1; while (x >= 0 && x < img.w && img.d[(row * img.w + x) * 4 + 3] <= 0.5) x -= side; return side * (x - img.ox); };
  const [[x0, y0], [x1, y1]] = ELF_ROOT, along = [0, 0.2, 0.4, 0.6, 0.8, 1];
  let best = { loss: Infinity };
  for (let down = SEATS.from; down <= SEATS.to; down += 10) { // both at the same height, where the head is the right width for them
    const sides = [-1, 1].map((side) => { const past = along.map((t) => edge(side, y0 + (y1 - y0) * t + down) - (x0 + (x1 - x0) * t)), across = Math.min(SEATS.out, ...past); return { across: side * across, loss: Math.max(...past) - across }; });
    const loss = sides[0].loss + sides[1].loss + Math.abs(down) * 0.4;
    if (loss < best.loss) best = { loss, seats: sides.map(({ across }) => [Math.round(across), down]) };
  }
  return best.seats;
}
const rowEdge = (img, y) => { const row = Math.round(y + img.oy) * img.w; let l = 0, r = 0; for (let x = 0; x < img.w; x++) if (img.d[(row + x) * 4 + 3] > 0.5) { l = Math.min(l, x - img.ox); r = Math.max(r, x - img.ox); } return [l, r]; };
/** The lower edge of a face as [x, y, x, y, chin]: where the neck starts on the left and on the right, found from the outline, and the height of the chin. */
function jawOf(img, chin) {
  const from = Math.round(chin * 0.95), ends = rowEdge(img, from);
  const [left, right] = ends.map((edge, side) => { let y = from; while (y > chin * 0.4 && Math.abs(rowEdge(img, y - 1)[side]) < Math.abs(edge) + JAW_OUT) y--; return y; });
  return [ends[0] - JAW_OUT, left, ends[1] + JAW_OUT, right, chin + 6].map(Math.round);
}
/** The patch of plain neck that is stretched down inside a collar, as [x, y, x, y]. */
const neckOf = (img, chin) => { const [l, r] = rowEdge(img, chin + (NECK_ROWS[0] + NECK_ROWS[1]) / 2); return [l, chin + NECK_ROWS[0], r, chin + NECK_ROWS[1]].map(Math.round); };
const neckParts = (body, chin) => ({ jaw: jawOf(body, chin), neck: neckOf(body, chin) });
const column = (img, round = false) => { const cut = neckColumn(img), top = round ? dome(img) : () => 1; return map(img, (r, g, b, a, x, y) => [r, g, b, ss(a, 0.3, 0.9) * cut(x - img.ox, y - img.oy) * top(x - img.ox, y - img.oy)]); };
/** Where the eyes, nose and lips of a detected face sit. */
const placesOf = (space, name, img) => {
  const at = (key) => space.centre(space.feature(name, key, img)).map(space.round);
  const lips = space.feature(name, 'lips', img).map((p) => p[0]), eye = space.feature(name, 'le', img).map((p) => p[0]);
  return { eyes: [...at('le'), ...at('re')], eyeWide: space.round(Math.max(...eye) - Math.min(...eye)), lips: at('lips'), lipsWide: space.round(Math.max(...lips) - Math.min(...lips)), nose: at('nose') };
};

export async function skulls(space) {
  for (const [id, name] of Object.entries(SKULLS)) {
    const img = await space.inHeadSpace(name, undefined, false), cheek = Math.max(0.2, cheekOf(img)(1)), body = column(img, true);
    const mouth = polygon(space.feature(name, 'lips', img), 5);
    await space.keep(`liptint/${id}`, map(img, (r, g, b, a, x, y) => { const v = Math.min(1, GREY * (lum(r, g, b) / cheek)); return [v, v, v, a * mouth(x - img.ox, y - img.oy) * 0.8]; }), {}, [0, 0], 88);
    await space.keep(`skull/${id}`, map(body, (r, g, b, a) => { const v = Math.min(1, GREY * (lum(r, g, b) / cheek) ** 0.92); return [v, v, v, a]; }), { chin: space.round(img.chin), ears: earRoots(body), ...neckParts(body, img.chin), ...placesOf(space, name, img) });
  }
  const img = await space.inHeadSpace('species_human', undefined, false), body = column(img);
  await space.keep('head/human', body, { chin: space.round(img.chin), ears: earRoots(body), ...neckParts(body, img.chin), tone: bytes(toneOf(body)), ...placesOf(space, 'species_human', img) });
  for (const [id, [name, ...at]] of Object.entries(BEINGS)) {
    const being = await space.inHeadSpace(name, at, false), over = OVER_CLOTHES.includes(id), edge = LOWER_EDGES[id];
    const kept = edge && await coverHead(being, [[[-900, -900], ...edge, [900, -900]]], FURRY[id]), solid = map(being, (r, g, b, a, x, y) => [r, g, b, ss(a, 0.3, 0.9) * (edge ? kept[y * being.w + x] : 1)]);
    const body = edge || over ? solid : column(being), ears = HUMAN_HEADS.includes(id) ? {} : { earAt: earSeats(being) };
    await space.keep(`being/${id}`, body, { chin: space.round(being.chin), tone: bytes(toneOf(being)), ...ears, lobes: lobesOf(being, being.chin), neck: NECK_PATCH[id] || neckOf(body, being.chin), ...(over ? {} : { jaw: JAWS[id] }) });
  }
}
export async function skins(space) {
  for (const [id, [name, ...at]] of Object.entries(SKINS)) {
    const img = await space.inHeadSpace(name, at, false);
    const body = column(img);
    await space.keep(`skin/${id}`, body, { chin: space.round(img.chin), ears: earRoots(body), ...neckParts(body, img.chin), tone: bytes(toneOf(img)) });
  }
}

/** Painted eyes, one layer per part: lid (skin and lashes), ball (white, iris) and iris alone, each measured from the middle of its own eye. */
export async function faces(space) {
  for (const id of [...HERITAGE, 'human']) {
    const name = id === 'human' ? 'species_human' : `identity_ethnicity_origin_base_${id}`, img = await space.inHeadSpace(name, undefined, false), tone = toneOf(img), skin = lum(...tone), warm = (tone[0] - tone[2]) / skin;
    const places = placesOf(space, name, img), brows = ['lb', 'rb'].map((k) => space.feature(name, k, img));
    const inBrow = (px, py, list, room) => { const xs = list.map((p) => p[0]), ys = list.map((p) => p[1]); return px > Math.min(...xs) - room && px < Math.max(...xs) + room && py > Math.min(...ys) - room * 1.2 && py < Math.max(...ys) + room * 0.9; };
    const mask = new Uint8Array(img.w * img.h);
    for (let i = 0; i < mask.length; i++) { const px = (i % img.w) - img.ox, py = ((i / img.w) | 0) - img.oy; if (py < -26 && brows.some((b) => inBrow(px, py, b, 20)) && img.d[i * 4 + 3] > 0.5 && lum(img.d[i * 4], img.d[i * 4 + 1], img.d[i * 4 + 2]) < skin * 0.86) mask[i] = 1; }
    const grown = mask.map((v, i) => (v || mask[i - 1] || mask[i + 1] || mask[i - img.w] || mask[i + img.w] || mask[i - 2] || mask[i + 2] || mask[i - 2 * img.w] || mask[i + 2 * img.w] ? 1 : 0));
    const clean = heal(img, grown);
    if (id !== 'human') await space.keep(`face/${id}`, map(clean, (r, g, b, a, x, y) => { const px = x - img.ox, py = y - img.oy; return [r, g, b, a * (id === 'middle-eastern' ? blob(px, py - 105, 205, 232, 0.16) : blob(px, py - 85, 186, 222, 0.34))]; }), { chin: space.round(img.chin), tone: bytes(tone), ...places });
    await space.keep(`nose/${id}`, map(clean, (r, g, b, a, x, y) => [r, g, b, a * blob(x - img.ox - places.nose[0], y - img.oy - places.nose[1] - 2, 82, 88, 0.42)]), { tone: bytes(tone) }, places.nose, 88);
    await space.keep(`lips/${id}`, map(clean, (r, g, b, a, x, y) => [r, g, b, a * blob(x - img.ox - places.lips[0], y - img.oy - places.lips[1], places.lipsWide * 0.72, 52, 0.42)]), { tone: bytes(tone), wide: places.lipsWide }, places.lips, 88);
    for (const [side, k] of [['l', 0], ['r', 1]]) {
      const [ex, ey] = places.eyes.slice(k * 2, k * 2 + 2), wide = places.eyeWide / 2, from = [ex, ey], browMid = space.centre(brows[k]);
      // The left brow sits in shadow in these pictures, so only the right one is cut and the painter mirrors it.
      if (k) await space.keep(`brow/${id}`, tidy(map(img, (r, g, b, a, x, y) => { const px = x - img.ox, py = y - img.oy, l = lum(r, g, b), v = Math.min(0.6, 0.46 * (l / (skin * 0.35)) ** 0.5); return [v, v, v, inBrow(px, py, brows[k], 18) && py < -24 ? ss(skin * 0.8 - l, 0, skin * 0.22) : 0]; }), 0.5), { lift: space.round(browMid[1] - ey), shift: space.round(browMid[0] - ex) }, browMid, 88);
      await space.keep(`lid/${id}-${side}`, map(clean, (r, g, b, a, x, y) => [r, g, b, blob(x - img.ox - ex, y - img.oy - ey, wide * 1.62, wide * 1.28, 0.42)]), { tone: bytes(tone), wide: places.eyeWide }, from, 88);
      const ball = map(img, (r, g, b, a, x, y) => {
        const px = x - img.ox - ex, py = y - img.oy - ey, l = lum(r, g, b), own = (r - b) / (l + 0.02);
        const white = ss(warm - own, warm * 0.3, warm * 0.55), dark = ss(skin * 0.62 - l, 0, skin * 0.16);
        return [r, g, b, blob(px, py, wide * 1.12, wide * 0.72, 0.12) * Math.max(white, dark)];
      });
      await space.keep(`ball/${id}-${side}`, ball, {}, from, 90);
      const opening = polygon(space.feature(name, k ? 're' : 'le', img).map(([px, py]) => [px - ex, (py - ey) * 1.12]), 2.5);
      await space.keep(`open/${id}-${side}`, map(img, (r, g, b, a, x, y) => { const dx = x - img.ox - ex, dy = y - img.oy - ey, v = 0.62 - 0.16 * ss(-dy, 0, wide * 0.5) - 0.1 * ss(Math.abs(dx), wide * 0.55, wide); return [v, v, v, opening(dx, dy)]; }), {}, from, 90);
      // The iris is the round dark part: find its middle from the darkest pixels, then store it as even grey with the pupil and the glint kept.
      let sx = 0, sy = 0, n = 0;
      for (let y = Math.round(ey - wide * 0.6 + img.oy); y < ey + wide * 0.6 + img.oy; y++) for (let x = Math.round(ex - wide * 0.7 + img.ox); x < ex + wide * 0.7 + img.ox; x++) { const i = (y * img.w + x) * 4; if (lum(img.d[i], img.d[i + 1], img.d[i + 2]) < skin * 0.3) { sx += x - img.ox; sy += y - img.oy; n++; } }
      const ix = n ? sx / n : ex, iy = n ? sy / n : ey, rad = wide * 0.52;
      const open = blurPlane(plane(ball, (r, g, b, a) => (a > 0.3 ? 1 : 0)), img.w, img.h, 2);
      await space.keep(`iris/${id}-${side}`, map(ball, (r, g, b, a, x, y) => {
        const dx = x - img.ox - ix, dy = y - img.oy - iy, d = Math.hypot(dx, dy) / rad, l = lum(r, g, b), v = 0.5 + 0.2 * (dy / rad) - 0.24 * ss(d, 0.72, 1) + 0.05 * Math.sin(Math.atan2(dy, dx) * 22);
        return [v, v, v, ss(open[y * img.w + x], 0.45, 0.75) * (1 - ss(d, 0.9, 1.03)) * ss(d, 0.38, 0.52) * (1 - ss(l, 0.5, 0.68)) * ss(dy / rad, -0.74, -0.5)];
      }), {}, from, 92);
    }
  }
}

/** Feathered cuttings from the face tiles: skin in grey (takes the skin tone), lips in grey (take the lip tone), then teeth, tongue and make-up in their own colours. */
export async function patches(space) {
  const cut = async (id, name, { at, mid, shape, ink = true, extra = {}, teeth = false, tongue = false, ownLips = false }) => {
    const img = await space.inHeadSpace(name, at), places = placesOf(space, name, img), [mx, my] = mid(places), put = (key) => space.feature(name, key, img).map(([x, y]) => [x - mx, y - my]);
    const outer = polygon(put('lips'), 6), inner = teeth ? polygon(put('inner'), 2.5) : () => 0, n = img.w * img.h, spot = (i) => [(i % img.w) - img.ox - mx, ((i / img.w) | 0) - img.oy - my];
    const shaped = (x, y) => shape(x - img.ox - mx, y - img.oy - my), chroma = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b);
    // Light falls differently in every tile, so the skin is divided by its own soft shading and only the detail is kept.
    const skin = new Float32Array(n), weight = new Float32Array(n);
    for (let i = 0; i < n; i++) { const [px, py] = spot(i), d = img.d, w = d[i * 4 + 3] > 0.9 && outer(px, py) < 0.02 && chroma(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) < 0.12 ? 1 : 0.0001; weight[i] = w; skin[i] = w * lum(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); }
    const soft = blurPlane(blurPlane(skin, img.w, img.h, 26), img.w, img.h, 26), sum = blurPlane(blurPlane(weight, img.w, img.h, 26), img.w, img.h, 26), shade = (x, y) => Math.max(0.1, soft[y * img.w + x] / sum[y * img.w + x]);
    const origin = mid(places), more = typeof extra === 'function' ? extra(places) : extra;
    const grey = (r, g, b, x, y, lift = 1) => Math.min(1, GREY * lift * (lum(r, g, b) / shade(x, y)) ** 0.9);
    const own = (r, g, b, x, y) => { const px = x - img.ox - mx, py = y - img.oy - my; return Math.max(ss(chroma(r, g, b), 0.1, 0.16), inner(px, py), teeth ? outer(px, py) * ss(lum(r, g, b) / shade(x, y), 1.3, 1.5) : 0); };
    const whole = tongue ? blurPlane(Float32Array.from({ length: n }, (_, i) => { const [px, py] = spot(i), d = img.d, [r, g, b] = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]]; return py > 0 && shaped(px + mx + img.ox, py + my + img.oy) > 0.05 && Math.max(ss(chroma(r, g, b), 0.06, 0.1), ss(0.26 - lum(r, g, b), 0, 0.06)) > 0.5 ? 1 : 0; }), img.w, img.h, 4) : null;
    await space.keep(id, map(img, (r, g, b, a, x, y) => { const v = grey(r, g, b, x, y); return [v, v, v, a * shaped(x, y)]; }), more, origin, 86);
    if (!ownLips) await space.keep(`${id}-lip`, map(img, (r, g, b, a, x, y) => { const px = x - img.ox - mx, py = y - img.oy - my, v = grey(r, g, b, x, y, 0.94); return [v, v, v, a * outer(px, py) * (1 - inner(px, py)) * ss(shaped(x, y), 0.2, 0.6)]; }), {}, origin, 86);
    if (ink) { try { await space.keep(`${id}-ink`, map(img, (r, g, b, a, x, y) => { const warm = inner(x - img.ox - mx, y - img.oy - my) * (1 - ss(chroma(r, g, b), 0.06, 0.12)); return [r * (1 + 0.1 * warm), g * (1 + 0.06 * warm), b, a * ss(shaped(x, y), 0.2, 0.7) * Math.max(own(r, g, b, x, y), whole ? ss(whole[y * img.w + x], 0.42, 0.62) : 0)]; }), {}, origin, 88); } catch { /* nothing but skin in this one */ } }
  };
  const lips = (p) => p.lips, wide = (p) => ({ wide: p.lipsWide });
  for (const id of ['cupid-bow', 'full', 'glossy', 'matte-dark', 'thin']) await cut(`lips/${id}`, `face_lips_${id}`, { mid: lips, shape: (x, y) => blob(x, y, 104, 62, 0.5), extra: wide, ink: /glossy|matte/.test(id), ownLips: /glossy|matte/.test(id) });
  for (const id of ['bright-smile', 'crooked-teeth', 'gap-teeth', 'gold-tooth', 'large-mouth', 'no-teeth', 'sharp-teeth', 'small-mouth', 'unique-teeth']) await cut(`mouth/${id}`, `face_mouth_${id}`, { mid: lips, shape: (x, y) => blob(x, y, 128, 74, 0.5), extra: wide, teeth: id !== 'no-teeth' && id !== 'small-mouth' });
  for (const id of ['forked-tongue', 'two-tongues']) await cut(`mouth/${id}`, `face_mouth_${id}`, { mid: lips, shape: (x, y) => Math.max(blob(x, y, 128, 74, 0.5), y > 0 ? blob(x, y - 90, 96, 250, 0.3) * 0.9 : 0), extra: wide, teeth: true, tongue: true });
  for (const id of ['female', 'male']) {
    await cut(`lips/own-${id}`, `identity_gender_${id}`, { mid: lips, shape: (x, y) => blob(x, y, 112, 60, 0.5), extra: wide, ink: false });
    await cut(`nose/own-${id}`, `identity_gender_${id}`, { mid: (p) => p.nose, shape: (x, y) => blob(x, y - 2, 84, 90, 0.42), ink: false, ownLips: true });
  }
  for (const id of ['arched', 'bushy', 'straight', 'thick', 'thin']) await browLayer(space, `brows/${id}`, `face_brows_${id}`);
  await browLayer(space, 'brows/one-brow', 'face_face_features_one-brow');
  await browLayer(space, 'brows/tiny-brows', 'face_face_features_tiny-brows');
  const only = (test) => async (id, name) => { const img = await space.inHeadSpace(name); await space.keep(id, map(img, (r, g, b, a, x, y) => { const px = x - img.ox, py = y - img.oy, l = lum(r, g, b), c = Math.max(r, g, b) - Math.min(r, g, b); return [r, g, b, a * test({ px, py, tx: x / img.sx / TENTH, ty: y / img.sy / TENTH, l, c, r, g, b })]; })); };
  const shine = polygon(CHEEK_SHINE);
  await only(({ py, tx, ty, c }) => (py > 22 ? Math.max(ss(c, 0.05, 0.16), shine(tx, ty)) : 0))('mark/glossy-cheeks', 'face_face_features_glossy-cheeks');
  await only(({ py, c }) => (py > 12 ? ss(c, 0.08, 0.25) : 0))('mark/painted-blush', 'face_face_features_painted-blush');
  await only(({ py, l }) => (py < 26 ? ss(0.3 - l, 0, 0.12) : 0))('mark/huge-lashes', 'face_face_features_huge-lashes');
  await only(({ py, r, b }) => (Math.abs(py) < 24 ? 0 : ss(r - b, 0.06, 0.13)))('mark/metallic-freckles', 'face_face_features_metallic-freckles');
  await only(({ px, py, l }) => (px < -30 && Math.abs(py) > 20 && py < 240 && px > -190 ? ss(0.26 - l, 0, 0.08) : 0))('mark/beauty-mark-constellation', 'face_face_features_beauty-mark-constellation');
  await only(({ py, l }) => (Math.abs(py) < 110 ? ss(0.16 - l, 0, 0.06) : 0))('mark/graphic-liner', 'face_eye_shape_graphic-liner');
  for (const id of ['glowing-eye', 'heterochromia', 'blind-eye']) await eyePair(space, id, `face_eyes_details_${id}`);
  await eyePair(space, 'reptile', 'face_eyes_type_reptile');
  const mech = await space.inHeadSpace('face_eyes_type_mechanical');
  await space.keep('mark/mechanical', map(mech, (r, g, b, a, x, y) => { const px = x - mech.ox, py = y - mech.oy; const lens = Math.max(blob(px + 82, py, 74, 74, 0.05), blob(px - 90, py, 74, 74, 0.05)), frame = Math.abs(py) < 62 && Math.abs(px) > 150 ? 1 : 0, bridge = Math.abs(px) < 30 && Math.abs(py + 4) < 14 ? 1 : 0; return [r, g, b, a * Math.max(lens, frame, bridge)]; }), {});
  const blank = await space.inHeadSpace('identity_gender_male', undefined, false);
  await space.keep('mark/cleft-chin', map(blank, (r, g, b, a, x, y) => { const px = x - blank.ox, py = y - blank.oy; return [0.16, 0.08, 0.05, 0.62 * blob(px, py, 5 + 3 * ss(py, -20, 20), 30, 0.9)]; }), {});
  const scar = await space.inHeadSpace('face_eyes_details_scarred-eye'), cheek = cheekOf(scar)(1);
  await space.keep('mark/scarred-eye', map(scar, (r, g, b, a, x, y) => { const px = x - scar.ox, py = y - scar.oy, v = Math.min(1, GREY * (lum(r, g, b) / cheek)); return [v, v, v, a * Math.max(blob(px - 95, py - 20, 120, 165, 0.35), blob(px + 20, py - 20, 90, 36, 0.5))]; }), { skin: true });
}
async function browLayer(space, id, name) {
  const img = await space.inHeadSpace(name), cheek = cheekOf(img)(1), thin = /thin|tiny/.test(id), low = /bushy/.test(id) ? -4 : -22; // bushy hairs hang over the lids
  await space.keep(id, map(img, (r, g, b, a, x, y) => { const py = y - img.oy, px = Math.abs(x - img.ox), l = lum(r, g, b), v = Math.min(0.62, 0.42 + l * 0.35); return [v, v, v, py < low && py > -130 && px < 200 ? a * ss(cheek * (thin ? 0.86 : 0.74) - l, 0, cheek * 0.2) : 0]; }), {}, [0, 0], 90);
}
async function eyePair(space, id, name) {
  const img = await space.inHeadSpace(name), { eyes, eyeWide } = placesOf(space, name, img), wide = eyeWide / 2;
  for (const [side, k] of [['l', 0], ['r', 1]]) {
    const [ex, ey] = eyes.slice(k * 2, k * 2 + 2), glow = id === 'glowing-eye' ? 1.5 : 1;
    await space.keep(`eye/${id}-${side}`, map(img, (r, g, b, a, x, y) => { const px = x - img.ox - ex, py = y - img.oy - ey, l = lum(r, g, b), c = Math.max(r, g, b) - Math.min(r, g, b); return [r, g, b, blob(px, py, wide * 1.15 * glow, wide * 0.78 * glow, id === 'glowing-eye' ? 0.5 : 0.14) * Math.max(ss(c, 0.05, 0.14), ss(0.34 - l, 0, 0.1), ss(l, 0.72, 0.82), id === 'blind-eye' && k ? 1 : 0)]; }), { wide: eyeWide }, [ex, ey], 90);
  }
}
