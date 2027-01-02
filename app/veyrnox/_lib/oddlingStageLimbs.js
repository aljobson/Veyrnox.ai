// Arms and legs of another kind, or none at all, on the live Oddling preview. The clothes are opened along the edge of the arm or the leg; a built arm hangs in front of them from the end of the sleeve,
// a built leg comes out of the trousers, each over the character's own hand or shoe, as in the option pictures. Pure data and maths, in units of the plain body, with each side measured outwards from the middle.
import { fitRow } from './oddlingStageGeometry.js';
import { hairTileSlug } from './oddlingHairTiles.js';
import { STAGE_LAYERS } from './oddlingStageLayers.js';

const FAR = 3000; // past the edge of every picture
const LIMBS = [['right_arm', 'arm', 0], ['left_arm', 'arm', 1], ['right_leg', 'leg', 0], ['left_leg', 'leg', 1]]; // the picture's left (0) is the side of the right arm
const COMPLETE = ['limb/arm-prosthetic', 'limb/leg-mechanical', 'limb/leg-prosthetic', 'limb/leg-robotic']; // these end in a hook or a foot of their own
const SLEEVE = 276, KNEE = 642, SOCKET = 706; // where an arm and a leg are taken off; a blade starts below the knee
const SLEEVES = { 'modern-basics': 272, 'soft-sculpture': 287, 'utility-pop': 300 }; // at the hem of the T-shirt, below the big shoulder, and below a pouch
const TILT = 0.17, SHORT = { 'modern-basics': { tilt: 0.085, deep: 1.5 } }; // how much lower the inner end of a sleeve is, for its width: at right angles to the arm, or as the hem of the T-shirt is
const UNDER = 12, CLEAR = 24; // how much higher than a sleeve the skin of an arm is taken off, and how much further in
const HEM = Array.from({ length: 13 }, (_, i) => (Math.PI * i) / 12), FULL = 0.7; // the points of a hem, and how full its corners are
const ROUNDS = [0, 0.3, 0.6, 0.9, 1.2, Math.PI / 2]; // the points of a quarter of a circle
const DEEP = { arm: 4, leg: 6 }, ROUND = { arm: 16, leg: 26 }; // how much lower the middle of a hem is, and the end of a limb that is not there
export const TIPS = 616; // below the longest finger
const LOWEST_HAND = 730, ROOM = 12, STEP = 8; // below the longest finger of the largest hand; how far past the edge of a leg the clothes are opened as far down as that; the distance between the points of a long edge
const OVER = 0.8; // how far an arm goes over the end of its sleeve, so that nothing shows between them
const INSIDE = 2, LAP = 6, FLARE = 14, LEG = 0.97, CUFF = 1.12; // how far a built part is inside a sleeve at each side, how far it goes over the hand, how soon below that the hand has its full width, the size of a built leg, and how much larger the cuff of an arm is than its top
const HOOK = [16, 184]; // where a hook holds something, in its picture
/**
 * Where each outfit is opened, for the left and the right side of the picture, read from the pictures. An arm: the line between it and the body as [height, distance from the middle], the two edges of the sleeve
 * where it is cut, and [height, inner edge, outer edge] of the hand below the sleeve and a little lower. A leg: the same three at the knee and on the way down; the last but one is where the shoe starts. `beside` is the line to what hangs next to a leg, and `own` the outline of a hand or a shoe (left hand, right hand, left shoe, right shoe) that has more than itself to keep, or a part of the clothes beside it.
 */
export const PLACES = {
  'business-suit': { arms: [[[[264, 94], [280, 92], [284, 88.5], [288, 87], [296, 87], [312, 93], [336, 94.5], [360, 97.5], [408, 108.5], [480, 119], [496, 120], [516, 121], [524, 116], [544, 114], [612, 114]], [93, 143], [504, 134.5, 171], [521, 132, 173]], [[[264, 90], [304, 88.5], [352, 92], [412, 106], [500, 120], [516, 119.5], [528, 114], [612, 114]], [90, 141], [504, 129, 167.5], [521, 127, 165]]],
    legs: [[[642, 22, 100], [706, 30, 98], [780, 39, 102], [860, 39, 106], [950, 54, 93], [985, 52, 111]], [[642, 15, 97], [706, 26, 92], [780, 34, 98], [860, 36, 101], [950, 45, 91], [985, 47, 111]]] },
  'ceremonial-sportswear': { arms: [[[[264, 78], [280, 78], [284, 72.5], [292, 72.5], [296, 74.5], [300, 77.5], [352, 80.5], [488, 104.5], [548, 101], [572, 102.5], [580, 108], [612, 104]], [78, 129], [504, 109, 139.5], [521, 107, 142]], [[[264, 78], [280, 78], [284, 74.5], [292, 73.5], [296, 75.5], [476, 101.5], [576, 99], [580, 104.5], [612, 100.5]], [78, 127.5], [504, 106.5, 135], [521, 104, 135]]],
    legs: [[[642, 22, 85], [706, 31, 85], [780, 33, 92], [860, 44, 85], [911, 45, 90], [985, 44, 105]], [[642, 19, 83], [706, 28, 84], [780, 32, 91], [860, 41, 82], [911, 42, 85], [985, 41, 103]]] },
  'domestic-futurist': { arms: [[[[264, 107], [280, 108], [300, 99], [320, 99], [344, 107], [424, 116], [452, 118], [480, 127], [520, 134], [548, 143.5], [612, 157]], [107.5, 166], [522, 156, 190]], [[[264, 93.5], [316, 97], [428, 113.5], [464, 122.5], [492, 130.5], [528, 137], [592, 141], [612, 143.5]], [94.5, 161], [522, 140, 172], [539, 137.5, 173.5]]],
    legs: [[[642, 19, 101], [706, 29, 98], [780, 32, 108], [860, 36, 101], [950, 50, 95], [985, 49, 110]], [[642, 13, 91], [706, 22, 90], [780, 26, 98], [860, 29, 93], [950, 39, 88], [985, 39, 100]]],
    beside: [[[642, 102], [680, 104], [760, 114], [840, 120], [920, 122], [1000, 128]], [[642, 92], [660, 93], [710, 99], [810, 108], [930, 112], [1000, 118]]],
    own: [[[121, 451], [147, 451], [147, 474], [141, 478], [143.5, 500], [146, 519], [150, 533], [153, 536], [156, 523], [160, 515], [165, 506], [183, 495], [190, 494], [FAR, 494], [FAR, 616], [140, 616], [140, 560], [136, 540], [131, 500], [130, 478], [121, 474]], null] },
  goth: { arms: [[[[264, 82], [296, 82], [312, 88], [360, 90], [384, 102], [432, 116], [524, 119.5], [556, 125], [568, 130.5], [612, 134]], [87.5, 129], [486, 135, 169], [503, 128, 170]], [[[264, 82], [300, 82.5], [316, 89], [360, 90], [392, 109], [492, 128.5], [528, 124.5], [556, 127.5], [572, 136], [612, 143]], [88, 129.5], [486, 140, 169], [503, 135, 170]]] },
  'modern-basics': { arms: [[[[260, 88], [336, 92], [480, 120], [516, 116.5], [612, 117]], [91, 139.5], [484, 142, 164], [501, 132, 166]], [[[260, 90], [336, 90], [480, 120], [612, 117]], [90, 138], [484, 143, 166], [501, 134, 168]]],
    legs: [[[642, 24, 91], [706, 34, 93], [780, 41, 102], [860, 48, 95], [918, 51, 91], [985, 58, 114]], [[642, 27, 92], [706, 36, 96], [780, 42, 103], [860, 53, 96], [918, 52, 90], [985, 57, 116]]] },
  'office-surrealist': { arms: [[[[264, 95], [280, 95], [288, 92], [296, 92], [300, 93.5], [364, 97.5], [408, 109], [428, 110], [520, 127.5], [528, 126], [536, 117.5], [548, 116], [612, 118]], [95, 156.5], [512, 133.5, 165]], [[[264, 95], [280, 94], [288, 92], [296, 91], [300, 92], [372, 95.5], [408, 105], [448, 108.5], [516, 121.5], [528, 120.5], [540, 109.5], [560, 108], [612, 114]], [94.5, 156], [512, 127.5, 158]]],
    legs: [[[642, 18, 100], [706, 25, 94], [780, 31, 98], [860, 36, 102], [946, 48, 88], [985, 51, 110]], [[642, 14, 95], [706, 20, 93], [780, 24, 93], [860, 29, 92], [946, 41, 85], [985, 41, 103]]],
    own: [[[134.5, 508], [165, 508], [165.5, 517], [166.5, 524], [168, 530], [170.8, 540], [173.4, 552], [173.4, 566], [170, 616], [105, 616], [105, 530], [128, 529], [131.5, 523], [133.5, 517]], [[129, 508], [159, 508], [160, 517], [161.5, 524], [163, 530], [165.5, 540], [168.3, 552], [168.3, 566], [165, 616], [98, 616], [98, 530], [122, 529], [126, 523], [128, 517]]] },
  'quilted-royalty': { arms: [[[[264, 83.5], [336, 80.5], [388, 92], [428, 104.5], [456, 109], [520, 122], [536, 127.5], [544, 129.5], [600, 137.5], [612, 140]], [83.5, 147], [530, 141, 174], [547, 135, 178]], [[[264, 82.5], [324, 78], [360, 79], [448, 104], [464, 106.5], [468, 103], [472, 103.5], [532, 116.5], [560, 120.5], [588, 126], [592, 124.5], [600, 125.5], [612, 131]], [82.5, 143.5], [530, 135, 171], [547, 130, 171]]] },
  retro: { arms: [[[[264, 81], [320, 79.5], [436, 93.5], [452, 102], [456, 109], [480, 115], [528, 111], [612, 114]], [80.5, 140], [486, 137, 162], [503, 127, 164]], [[[264, 94.5], [332, 91], [352, 95], [368, 90], [432, 99.5], [448, 106], [456, 114], [480, 119], [528, 115.5], [612, 118]], [94, 144], [486, 137, 166], [503, 130, 164]]],
    legs: [[[642, 18, 91], [706, 24, 96], [780, 22, 106], [860, 20, 117], [957, 51, 103], [985, 48, 110]], [[642, 27, 96], [706, 29, 103], [780, 27, 111], [860, 23, 124], [957, 57, 107], [985, 53, 113]]] },
  'soft-sculpture': { arms: [[[[275, 82.5], [287, 73.5], [311, 69.5], [319, 71], [335, 84], [375, 87], [387, 92.5], [415, 95.5], [431, 90], [471, 100.5], [483, 108.5], [547, 103], [583, 111.5], [611, 106]], [81.5, 129], [496, 114.5, 142], [513, 112, 142]], [[[275, 82.5], [283, 78], [287, 74], [307, 68], [315, 67.5], [335, 80], [419, 94], [431, 88], [463, 95.5], [483, 105], [535, 105.5], [547, 101.5], [571, 106.5], [575, 110], [611, 105]], [81, 127], [496, 116, 141.5], [513, 112, 142]]],
    legs: [[[642, 29, 88], [706, 31, 104], [780, 28, 106], [860, 5, 133], [906, 5, 139]], [[642, 27, 83], [706, 28, 93], [780, 27, 103], [860, 5, 133], [906, 5, 139]]] },
  sporty: { arms: [[[[264, 96], [312, 93], [368, 98.5], [408, 110.5], [504, 122], [536, 118], [612, 122]], [95.5, 145], [486, 142.5, 170], [503, 135, 171]], [[[264, 88], [304, 85], [364, 90], [412, 104], [504, 113], [612, 112]], [87.5, 136.5], [486, 134, 166.5], [503, 129, 163]]],
    legs: [[[642, 23, 92], [706, 34, 87], [780, 40, 96], [860, 52, 94], [920, 57, 96], [985, 57, 115]], [[642, 14, 87], [706, 25, 83], [780, 31, 89], [860, 39, 89], [920, 43, 79], [985, 44, 107]]] },
  streetwear: { arms: [[[[264, 112.5], [380, 112], [420, 115], [468, 124], [524, 119], [612, 129.5]], [112, 161.5], [486, 137, 162.5], [503, 132, 172]], [[[264, 113], [380, 115], [456, 120], [464, 124], [504, 117], [612, 128]], [113, 156.5], [486, 138, 169.5], [503, 133, 168]]],
    legs: [[[642, 18, 121], [706, 24, 102], [780, 28, 110], [860, 29, 102], [928, 54, 102], [985, 50, 126]], [[642, 16, 120], [706, 30, 106], [780, 25, 113], [860, 32, 106], [928, 52, 108], [985, 54, 126]]] },
  'tiny-formalwear': { arms: [[[[264, 88.5], [328, 86.5], [384, 98], [432, 102.5], [460, 101.5], [488, 103], [496, 100.5], [504, 99.5], [508, 105.5], [516, 107.5], [612, 108.5]], [88, 140], [484, 125, 143.5], [501, 121, 148]], [[[264, 90.5], [328, 87], [392, 98], [432, 100], [488, 101], [496, 99.5], [500, 101], [504, 104.5], [552, 102.5], [580, 103], [588, 106.5], [612, 105.5]], [90, 139.5], [484, 120, 143.5], [501, 112, 144]]],
    legs: [[[642, 22, 97], [706, 28, 99], [780, 33, 106], [860, 55, 91], [941, 58, 91], [985, 67, 113]], [[642, 19, 94], [706, 25, 96], [780, 32, 101], [860, 53, 88], [941, 57, 86], [985, 61, 106]]] },
  'utility-pop': { arms: [[[[288, 114.5], [348, 106], [364, 108], [392, 114], [404, 119.5], [412, 121.5], [500, 122.5], [504, 126.5], [508, 128], [536, 128.5], [548, 133], [552, 131.5], [556, 125.5], [560, 121.5], [564, 122], [600, 135], [612, 141]], [113, 181], [520, 152, 190], [537, 150, 191]], [[[288, 96], [312, 93.5], [332, 94.5], [380, 105.5], [472, 106.5], [476, 107.5], [480, 110.5], [500, 112], [540, 112], [548, 113.5], [552, 111.5], [560, 103], [568, 105.5], [612, 123]], [95, 168.5], [520, 126, 168], [537, 123, 166]]],
    legs: [[[642, 17, 128], [706, 24, 120], [780, 24, 155], [860, 15, 133], [966, 50, 124], [985, 57, 116]], [[642, 1, 120], [706, 7, 103], [780, 6, 137], [860, 2, 119], [966, 38, 90], [985, 25, 92]]],
    own: [null, null, [[62, 960], [110, 960], [112, 972], [116, 977], [FAR, 980], [FAR, FAR], [52, FAR], [52, 985], [56, 981], [58, 975]], [[40, 960], [88, 960], [89, 972], [92, 977], [FAR, 980], [FAR, FAR], [32, FAR], [31, 991], [33, 987], [36, 982], [38, 976]]] },
  'weather-couture': { arms: [[[[264, 99], [324, 98], [332, 93], [364, 94], [444, 109], [484, 110.5], [488, 114], [512, 115.5], [520, 107], [612, 111]], [99, 146.5], [496, 120, 153.5], [513, 118, 154.5]], [[[264, 96], [352, 98], [388, 105], [500, 117.5], [516, 117], [520, 112], [528, 108.5], [612, 112.5]], [96, 145.5], [496, 123, 159.5], [513, 121.5, 156.5]]],
    legs: [[[642, 16, 94], [706, 23, 89], [780, 29, 96], [860, 31, 94], [934, 37, 84], [985, 48, 104]], [[642, 20, 97], [706, 27, 93], [780, 30, 98], [860, 33, 93], [934, 39, 87], [985, 52, 108]]] },
  y2k: { arms: [[[[264, 101], [376, 102], [380, 97], [384, 97], [496, 120], [532, 119], [568, 124], [612, 122]], [101, 155], [494, 133, 169.5], [511, 132, 175]], [[[264, 101], [400, 99], [488, 118], [612, 118]], [101, 150.5], [494, 128, 163.5], [511, 129, 167]]],
    legs: [[[642, 26, 95], [706, 35, 98], [780, 39, 110], [860, 35, 123], [972, 48, 115], [985, 54, 118]], [[642, 23, 92], [706, 29, 96], [780, 36, 106], [860, 29, 120], [972, 49, 114], [985, 53, 117]]] },
};
const MIDDLE = { 'utility-pop': -7 }; // where the gap between the legs is, when it is not in the middle
const TOUCH = { 'soft-sculpture': [[850, 14], [856, 8], [861, 3.6], [868, 1.4], [878, 0.8], [890, 1.4], [899, 3], [906, 5]] }; // shoes that touch each other: [height, how far from the middle each of them starts]

/** The value of a list of rows at a height: each row is [height, value, …]. */
export const along = (rows, y) => {
  if (y <= rows[0][0]) return rows[0].slice(1);
  const i = rows.findIndex(([height]) => y <= height);
  if (i < 0) return rows.at(-1).slice(1);
  const [a, b] = [rows[i - 1], rows[i]], t = (y - a[0]) / (b[0] - a[0]);
  return a.slice(1).map((v, n) => v + (b[n + 1] - v) * t);
};
const steps = (from, to) => Array.from({ length: Math.ceil((to - from) / STEP) + 1 }, (_, i) => Math.min(to, from + i * STEP));
/** The middle between the legs, seen from a side; and how far from it the leg of that side can start at a height. */
const middleOf = (outfit, side) => (MIDDLE[outfit] || 0) * (side ? 1 : -1), startOf = (outfit, side, y) => (TOUCH[outfit] ? along(TOUCH[outfit], y)[0] : middleOf(outfit, side));
const bend = (v) => Math.sign(v) * Math.abs(v) ** FULL;
/** The lower edge of a sleeve or a trouser leg, from its outer to its inner end. */
const hem = ([inner, outer], y, slant, deep) => HEM.map((turn) => { const out = bend(Math.cos(turn)) / 2; return [(inner + outer) / 2 + (outer - inner) * out, y - slant * out + deep * bend(Math.sin(turn))]; });

/** The limbs that are not the character's own: { group, part, side, id }, `id` null when nothing takes its place. Legs under a long skirt are left out. */
export function otherLimbs(picks, outfit) {
  return LIMBS.flatMap(([group, part, side]) => {
    const kind = picks[group], id = kind === 'None' ? null : `limb/${part}-${hairTileSlug(kind || 'Normal')}`;
    return (id && !STAGE_LAYERS[id]) || !PLACES[outfit][`${part}s`] ? [] : [{ group, part, side, id }];
  });
}
export const keepsOwn = ({ id }) => Boolean(id) && !COMPLETE.includes(id);
const cutAt = (outfit, { part, id }) => (part === 'arm' ? SLEEVES[outfit] || SLEEVE : id === 'limb/leg-prosthetic' ? SOCKET : KNEE);

/** How a built part lies: its upper and its lower end in the picture (`from`) and on the body (`to`), each [inner edge, outer edge, height]. */
export function fitOf(outfit, limb) {
  const from = STAGE_LAYERS[limb.id].ends, cut = cutAt(outfit, limb), wide = ([x0, x1]) => x1 - x0, around = (middle, width, y) => [middle - width / 2, middle + width / 2, y];
  if (limb.part === 'arm') {
    const [, [inner, outer], [y, a, b]] = PLACES[outfit].arms[limb.side], top = outer - inner - INSIDE * 2;
    return { from, to: [around((inner + outer) / 2, top, cut - INSIDE), around((a + b) / 2, (CUFF * top * wide(from[1])) / wide(from[0]), y + LAP)] };
  }
  const rows = PLACES[outfit].legs[limb.side], [inner, outer] = along(rows, cut), size = Math.min(LEG, (outer - inner - INSIDE * 2) / wide(from[0])), [y, a, b] = rows.at(-2);
  const low = keepsOwn(limb) ? around((a + b) / 2, size * wide(from[1]), y + LAP) : around((inner + outer) / 2, size * wide(from[1]), 1000);
  return { from, to: [around((inner + outer) / 2, size * wide(from[0]), cut - INSIDE), low] };
}
/** Where a hook holds something: [distance from the middle, height]. */
export function hookOf(outfit, side) { const row = fitRow(fitOf(outfit, { part: 'arm', side, id: 'limb/arm-prosthetic' }), HOOK[1]); return [row.x(HOOK[0]), row.at]; }

/** The lower edge of the sleeve that an arm is taken out of, from its outer to its inner end, `up` above where the clothes end. */
function sleeveEnd(outfit, limb, up = 0) {
  const [, sleeve] = PLACES[outfit].arms[limb.side], { tilt = TILT, deep = limb.id ? DEEP.arm : ROUND.arm } = SHORT[outfit] || {};
  return hem(sleeve, cutAt(outfit, limb) - up, (sleeve[1] - sleeve[0]) * tilt, deep);
}
/** The outline of all that is below a sleeve, for the arm that hangs out of it. */
export function belowSleeve(outfit, limb) { const end = sleeveEnd(outfit, limb, OVER); return [[FAR, end[0][1]], ...end, [-FAR, end.at(-1)[1]], [-FAR, FAR], [FAR, FAR]]; }

/** The outline of the character's own hand or shoe where it comes out of a built part. */
export function ownPart(outfit, limb) {
  const sign = limb.side ? 1 : -1, arm = limb.part === 'arm', { arms, legs, own } = PLACES[outfit], outline = own?.[limb.side + (arm ? 0 : 2)];
  if (outline) return outline.map(([x, height]) => [x * sign, height]);
  const rows = arm ? arms[limb.side].slice(2) : legs[limb.side].slice(-2), [c0, c1, end] = fitOf(outfit, limb).to[1], top = rows[0][0] - LAP, open = end + FLARE - LAP / 2, [a, b] = along(rows, open);
  const round = (from, to) => ROUNDS.map((turn) => [from + (to - from) * Math.sin(turn), open - (open - end) * Math.cos(turn)]), inner = (y) => [arm ? a - CLEAR : Math.max(a - CLEAR, startOf(outfit, limb.side, y)), y];
  const points = [[c0 + 1, top], [c1 - 1, top], ...round(c1 - 1, b + 4), [FAR, open], [FAR, arm ? TIPS : FAR], ...(arm ? [TIPS, open] : [FAR, ...steps(open, 1000).reverse()]).map(inner), ...round(c0 + 1, a - 4).reverse()];
  return points.map(([x, height]) => [x * sign, height]);
}

/** The edge of the clothes, or of the skin that they leave bare, at one side, from the top to the bottom, with the arm and the leg of that side taken out. */
function edgeOf(outfit, side, limbs, skin) {
  const arm = limbs.find((one) => one.side === side && one.part === 'arm'), leg = limbs.find((one) => one.side === side && one.part === 'leg'), edge = [[FAR, -FAR]];
  if (arm) {
    const end = sleeveEnd(outfit, arm, skin ? UNDER : 0), [line] = PLACES[outfit].arms[side], clear = skin ? CLEAR : 0;
    edge.push([FAR, end[0][1]], ...end, ...steps(end.at(-1)[1], TIPS).map((y) => [along(line, y)[0] - clear, y]), [FAR, TIPS]);
  }
  if (!leg) return [...edge, [FAR, FAR]];
  const { legs, beside } = PLACES[outfit], cut = cutAt(outfit, leg), outer = (y) => (beside ? along(beside[side], y)[0] : y < LOWEST_HAND ? along(legs[side], y)[1] + ROOM : FAR), down = steps(cut, 1000);
  const both = limbs.some((one) => one.side !== side && one.part === 'leg'), inner = (y) => (both ? middleOf(outfit, side) : -startOf(outfit, 1 - side, y)); // nothing stays between two legs that are both taken out
  return [...edge, [FAR, FAR], [outer(FAR), FAR], ...[...down].reverse().map((y) => [outer(y), y]), ...hem(along(legs[side], cut), cut, 0, leg.id ? DEEP.leg : ROUND.leg), ...[...down, FAR].map((y) => [inner(y), y])];
}
/** The outline of the clothes without these limbs, or of the skin that they leave bare. */
export const openedFor = (outfit, limbs, skin) => [...edgeOf(outfit, 1, limbs, skin), ...edgeOf(outfit, 0, limbs, skin).map(([x, y]) => [-x, y]).reverse()];
