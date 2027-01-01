// How build, height, sizes and proportions bend the body picture: each row of the outfit is widened or narrowed, and its height moved.
import { isChildPicks } from './characterChildren.js';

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
const ARM_ROWS = { 265: 1, 370: 1, 470: 1, 600: 0.5 }; // how much of the arm size each height takes
const BODY_GROUPS = ['body_type', 'height', 'torso_size', 'leg_size', 'neck_size', 'arm_size'];

const along = (xs, ys, x) => {
  if (x <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1]);
  return ys.at(-1);
};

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
export function bodyShape(picks) {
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
  return {
    groups, warp: ROWS.map((row, i) => [row, widths[i], downs[i], 1 + ((ARMS[picks.arm_size] || 1) - 1) * (ARM_ROWS[row] || 0)]), at: (v) => along(ROWS, widths, v), down: (v) => along(ROWS, downs, v),
    hands, handGroup: PARTS[picks.hand_size] ? 'hand_size' : 'proportions', feet: PARTS[picks.foot_size] || 1,
    neck: { 'Long Neck': 88, 'No Visible Neck': -30 }[proportions] || { Small: -8, Large: 14, 'Extra Large': 30 }[picks.neck_size] || 0,
  };
}
