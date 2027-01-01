// Hair: dark or brown hair on a neutral grey mannequin, kept whole (shine included) and stored as even grey so any colour can be laid on it.
import { HAIR } from './anchors.mjs';
import { blurPlane, collect, lum, map, median, plane, regions, ss, touching } from './pixels.mjs';

const MID = 0.46; // stored brightness of ordinary hair, matched by the tint in oddlingStage.js
const RIM = 4; // pixels
// Boxes [x0, y0, x1, y1] in head space that are never hair (earrings, back-of-head props, painted lips).
const NOT_HAIR = { antennae: [[-260, -60, 260, 400]], spines: [[-120, -60, 120, 420]], 'crescent-cut': [[-90, 40, 110, 420]] };
// Styles whose hair covers the whole face in the tile (seen from behind, or a full ball): the face is opened again.
const FACE_HOLE = { 'sphere-cut': [0, 105, 168, 215], ponytail: [0, 130, 178, 260] };

export function hairMask(img, id) {
  const { w, h } = img, boxes = NOT_HAIR[id] || [], n = w * h, key = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = img.d[i * 4], g = img.d[i * 4 + 1], b = img.d[i * 4 + 2], a = img.d[i * 4 + 3], px = (i % w) - img.ox, py = ((i / w) | 0) - img.oy, l = lum(r, g, b);
    if (boxes.some(([x0, y0, x1, y1]) => px > x0 && px < x1 && py > y0 && py < y1)) continue;
    if (id === 'shelf-cut') { const tx = px / img.sx / 102.4 + 5.4, ty = py / img.sy / 102.4 + 5.6; key[i] = ss(a, 0.45, 0.95) * (ty < 4.95 || (ty < 8 && (tx < 4.35 || tx > 6.75)) ? 1 : 0); continue; }
    if (id === 'buzz-cut') { key[i] = ss(a, 0.45, 0.95) * 0.82 * ss(-116 - (px / 200) ** 2 * -74 - py, 0, 16) * (Math.abs(px) < 205 ? 1 : 0); continue; }
    const column = py > img.chin * 0.72 ? 1 - ss(Math.abs(px), 112, 140) : 0, neck = column > 0.5;
    const warm = ss((r - b) / (l + 0.03), 0.07, 0.15), dark = ss(0.34 - l, 0.02, 0.1) * (1 - column);
    key[i] = ss(a, 0.45, 0.95) * Math.max(warm * (neck && l > 0.3 ? 0 : 1), dark);
  }
  const figure = (i) => img.d[i * 4 + 3] > 0.5;
  // Shine is pale enough to look like skin: any pale island that hair surrounds is hair.
  const gaps = regions(w, h, (i) => figure(i) && key[i] < 0.5), held = touching(w, h, gaps.label, gaps.areas, (i) => key[i] >= 0.5);
  const face = gaps.label[Math.round(img.oy + 60) * w + Math.round(img.ox)];
  for (let i = 0; i < n; i++) if (gaps.label[i] && gaps.label[i] !== face && (held[gaps.label[i]] > 0.8 || gaps.areas[gaps.label[i]].size < 60)) key[i] = Math.max(key[i], ss(img.d[i * 4 + 3], 0.45, 0.95));
  // Loose specks (nostrils, lips, ear shadows) are not hair.
  const bits = regions(w, h, (i) => key[i] >= 0.35), biggest = Math.max(...bits.areas.slice(1).map((a) => a.size)), small = id === 'spines' ? 0.002 : 0.03;
  return key.map((k, i) => (k > 0 && bits.label[i] && bits.areas[bits.label[i]].size < biggest * small ? 0 : bits.label[i] ? k : k * 0.5));
}

export async function hair({ inHeadSpace, keep }, part = 0, parts = 1) {
  for (const [id, at] of Object.entries(HAIR).filter((_, i) => i % parts === part)) {
    const img = await inHeadSpace(`hair_${id}`, at), key = hairMask(img, id), hole = FACE_HOLE[id];
    const cut = map(img, (r, g, b, a, x, y) => {
      const px = x - img.ox, py = y - img.oy;
      const open = hole ? ss(Math.hypot((px - hole[0]) / hole[2], (py - hole[1]) / hole[3]), 0.94, 1.02) : 1;
      return [r, g, b, key[y * img.w + x] * (py > hole?.[1] && Math.abs(px) < hole[2] ? 0 : open)];
    });
    const mid = Math.max(0.05, median(collect(cut, (r, g, b, a) => (a > 0.9 ? lum(r, g, b) : null))));
    const inside = blurPlane(plane(cut, (r, g, b, a) => a), cut.w, cut.h, RIM);
    // The rim has some of the tile's pale wall in it, which would glow on light hair: it is held at the brightness of ordinary hair.
    await keep(`hair/${id}`, map(cut, (r, g, b, a, x, y) => { const v = MID * (lum(r, g, b) / mid) ** 0.62, rim = 1 - ss(inside[y * cut.w + x], 0.72, 0.98); return [v, v, v].map((one) => one + (Math.min(one, MID * 0.92) - one) * rim).concat(a); }));
  }
}
