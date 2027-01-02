// How build, height, sizes and proportions bend the body picture: each row of the outfit is widened or narrowed, and its height moved.
import { isChildPicks } from './characterChildren.js';
import { handPoint } from './oddlingStageGeometry.js';

// Heights on the plain body, in order, and the width of the body at each one for every build.
const ROWS = [0, 120, 175, 265, 370, 470, 600, 720, 960, 1000];
const BUILDS = {
  Slim: [1, 1, 0.94, 0.93, 0.9, 0.93, 0.92, 0.93, 1, 1],
  Lean: [1, 1, 0.98, 0.97, 0.93, 0.95, 0.95, 0.96, 1, 1],
  Skinny: [1, 1, 0.9, 0.87, 0.82, 0.86, 0.85, 0.86, 0.95, 0.95],
  'Very Skinny': [1, 1, 0.84, 0.79, 0.72, 0.77, 0.76, 0.78, 0.9, 0.9],
  Lanky: [1, 1, 0.9, 0.85, 0.8, 0.83, 0.82, 0.84, 0.92, 0.92],
  Compact: [1, 1, 1.14, 1.16, 1.18, 1.16, 1.14, 1.12, 1.05, 1.05],
  Athletic: [1, 1.02, 1.14, 1.12, 1.0, 1.04, 1.08, 1.05, 1, 1],
  Muscular: [1, 1.08, 1.28, 1.26, 1.06, 1.1, 1.18, 1.12, 1.02, 1.02],
  'Hyper-Muscular': [1, 1.18, 1.52, 1.5, 1.14, 1.2, 1.34, 1.22, 1.06, 1.06],
  Curvy: [1, 1, 1.06, 1.14, 1.02, 1.28, 1.26, 1.14, 1, 1],
  Pear: [1, 1, 1.0, 1.06, 1.14, 1.4, 1.38, 1.2, 1, 1],
  'Inverted Triangle': [1, 1.04, 1.36, 1.28, 1.02, 0.98, 0.96, 0.96, 1, 1],
  Barrel: [1, 1.04, 1.3, 1.48, 1.54, 1.4, 1.2, 1.1, 1.02, 1.02],
  Heavy: [1, 1.03, 1.22, 1.3, 1.34, 1.32, 1.26, 1.18, 1.05, 1.05],
  Fat: [1, 1.05, 1.32, 1.46, 1.58, 1.52, 1.4, 1.26, 1.08, 1.08],
};
const HEIGHTS = { 'Very Short': 0.76, Short: 0.88, Average: 1, Tall: 1.1, 'Very Tall': 1.22 };
const CHILD_HEIGHTS = { 'Child 4-6': 0.66, 'Child 7-9': 0.74, 'Child 10-12': 0.82 };
const SIZES = { Small: 0.86, Medium: 1, Large: 1.14, 'Extra Large': 1.3 };
const PARTS = { Small: 0.74, Medium: 1, Large: 1.34, 'Extra Large': 1.7 };
const HEADS = { Small: 0.82, Medium: 1, Large: 1.2, 'Extra Large': 1.42 };
const ARMS = { Small: 0.74, Medium: 1, Large: 1.34, 'Extra Large': 1.72 };
const SHOULDER = 175, UPPER_ARM = 265, FOREARM = 70; // a thick or thin arm gets its size between the first two, and has lost it again at the wrist, this far below where it starts to
/** How near the middle a hand comes when that is not the same on both sides and all the way down: for the left and the right side, [height, distance] from the wrist to the lowest finger. */
const NEAR = {
  'domestic-futurist': [[[516, 140], [612, 163]], [[516, 134], [612, 147]]], goth: [[[480, 117], [612, 129]], [[480, 124], [535, 125], [548, 128.3], [560, 128.8], [612, 138]]],
  'office-surrealist': [[[506, 123.5]], [[506, 117.5]]], 'quilted-royalty': [[[522, 129], [540, 131.3], [592, 138.8], [612, 143]], [[522, 121], [584, 132.6], [606, 132.6], [612, 134]]],
  'tiny-formalwear': [[[478, 113.5]], [[478, 105.5]]], 'utility-pop': [[[512, 138], [612, 148]], [[512, 114], [560, 117.5], [612, 125]]],
};
/**
 * Where hands and shoes start on each outfit: [height of the wrist, how near the middle a hand comes, height where the shoes start, how far from the middle each hand holds something]. A long coat has no shoes
 * to show. `reach` is how far out the shoes go when something else hangs beside them.
 */
const ENDS = {
  'business-suit': [498, 121, 944, [147, 145]], 'ceremonial-sportswear': [498, 102, 905, [121, 112]], 'domestic-futurist': [516, NEAR['domestic-futurist'], 944, [163, 152]], goth: [480, NEAR.goth, 930, [143, 148]],
  'modern-basics': [490, 112, 912, [153, 155]], 'office-surrealist': [506, NEAR['office-surrealist'], 940, [146, 141]], 'quilted-royalty': [522, NEAR['quilted-royalty'], 0, [156, 148]], retro: [480, 114, 951, [152, 152]],
  'soft-sculpture': [490, 107, 908, [121, 121]], sporty: [480, 114, 914, [159, 143]], streetwear: [480, 122, 905, [157, 155]], 'tiny-formalwear': [478, NEAR['tiny-formalwear'], 935, [134, 126]],
  'utility-pop': [512, NEAR['utility-pop'], 955, [166, 142]], 'weather-couture': [490, 114, 928, [136, 136]], y2k: [488, 116, 958, [150, 146]],
};
const GRIP = 62; // how far below the wrist a hand holds something
const REACH = { 'domestic-futurist': 118 };
const BODY_GROUPS = ['body_type', 'height', 'torso_size', 'leg_size', 'neck_size', 'arm_size'];

const along = (xs, ys, x) => {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]);
  return ys.at(-1);
};

/** What the painters need to grow hands and feet out of the wrist and the ankle: `hands` and `feet` are the sizes at the left and the right of the picture. Null when all are plain. */
export function limbEnds(outfit, hands, feet) {
  const [wrist, near, shoe] = ENDS[outfit], sizes = shoe ? feet : [1, 1];
  return [...hands, ...sizes].every((size) => size === 1) ? null : { wrist, near, shoe, hands, feet: sizes, ...(REACH[outfit] ? { reach: REACH[outfit] } : {}) };
}
export const showsShoes = (outfit) => ENDS[outfit][2] > 0;
/** Where a hand of this size holds something, at one side of the picture (0 left, 1 right) and on the plain body: [distance from the middle, height]. */
export const gripOf = (outfit, side, size) => handPoint({ wrist: ENDS[outfit][0], hands: [size, size] }, side, ENDS[outfit][3][side], ENDS[outfit][0] + GRIP);

/** Head size on the body. The ordinary figure has the big head of a collectable toy; exaggeration and the head picks change it. */
export function headScale(picks) {
  const drama = { Natural: 0.36, Bold: 0.5, Extreme: 0.62 }[picks.exaggeration] || 0.42;
  const shape = { 'Tiny Head': 0.6, 'Oversized Head': 1.45 }[picks.head_shape] || 1;
  return drama * shape * (HEADS[picks.head_size] || 1) * (isChildPicks(picks) ? 1.02 : 1);
}

/**
 * The bend of the body: `warp` is [height on the picture, width factor, height on the stage, arm thickness] from top to bottom, `at(y)` the width factor and
 * `down(y)` the stage height for a point of the plain body, `neck` how far the head is lifted (or sunk, below 0).
 */
export function bodyShape(picks, outfit) {
  const groups = BODY_GROUPS.filter((group) => picks[group]), proportions = picks.proportions || '', child = isChildPicks(picks);
  const build = BUILDS[picks.body_type] || ROWS.map(() => 1), torso = SIZES[picks.torso_size] || 1, legs = SIZES[picks.leg_size] || 1, neck = SIZES[picks.neck_size] || 1;
  const shoulders = { 'Wide Shoulders': 1.3, 'Narrow Shoulders': 0.8 }[proportions] || 1;
  const widths = ROWS.map((y, i) => build[i] * (y === 120 ? neck : 1) * (y > 120 && y < 480 ? torso : 1) * (y > 480 ? legs : 1) * ({ 175: shoulders, 265: 1 + (shoulders - 1) * 0.6 }[y] || 1) * (child ? 0.84 : 1));
  const longTorso = (proportions === 'Long Torso' || picks.body_type === 'Long Torso' ? 1.24 : proportions === 'Tiny Torso' ? 0.7 : 1), longLegs = picks.body_type === 'Long Legs' ? 1.22 : picks.body_type === 'Lanky' ? 1.12 : picks.body_type === 'Compact' ? 0.82 : 1;
  const tall = (HEIGHTS[picks.height] || 1) * (CHILD_HEIGHTS[picks.age] || 1);
  let y = 120; // the shoulders stay put, so the head never jumps
  const downs = ROWS.map((row, i) => { if (row <= 120) return row; y += (row - ROWS[i - 1]) * tall * (row <= 470 ? longTorso : longLegs); return y; });
  const hands = { 'Huge Hands': 1.8, 'Tiny Hands': 0.62 }[proportions] || PARTS[picks.hand_size] || 1;
  if (proportions) groups.push('proportions');
  if (picks.exaggeration) groups.push('exaggeration');
  if (picks.head_size) groups.push('head_size');
  if (['Tiny Head', 'Oversized Head'].includes(picks.head_shape)) groups.push('head_shape');
  if (picks.hand_size === 'Medium') groups.push('hand_size');
  if (picks.foot_size === 'Medium') groups.push('foot_size');
  const [wrist] = ENDS[outfit], arm = (row) => 1 + ((ARMS[picks.arm_size] || 1) - 1) * along([SHOULDER, UPPER_ARM, wrist - FOREARM, wrist], [0, 1, 1, 0], row);
  return {
    groups, warp: [...new Set([...ROWS, wrist - FOREARM, wrist])].sort((a, b) => a - b).map((row) => [row, along(ROWS, widths, row), along(ROWS, downs, row), arm(row)]), at: (v) => along(ROWS, widths, v), down: (v) => along(ROWS, downs, v),
    hands, handGroup: PARTS[picks.hand_size] ? 'hand_size' : 'proportions', feet: PARTS[picks.foot_size] || 1,
    neck: { 'Long Neck': 88, 'No Visible Neck': -30 }[proportions] || { Small: -8, Large: 14, 'Extra Large': 30 }[picks.neck_size] || 0,
  };
}
