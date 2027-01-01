// Hand-measured outlines, in tenths of each tile. `cut` is what to keep; `hole` is taken out of it.
const row = (list) => list.trim().split(/\s+/).map((p) => p.split(',').map(Number));
const shape = (cut, hole) => ({ cut: [].concat(cut).map(row), hole: hole ? [].concat(hole).map(row) : [] });

/** Hats: everything above the face opening. */
export const HATS = {
  'baseball-cap': shape('2.6,3.8 2.6,0.2 7.4,0.2 7.4,3.85 7.0,3.72 6.6,3.3 5.9,2.92 5,2.8 4.1,2.92 3.45,3.3 3.1,3.7'),
  beanie: shape('3.15,5.3 2.5,4 2.5,0.2 7.4,0.2 7.4,4.3 6.7,5.3 6.66,4.7 6.25,4.05 5.6,3.7 4.9,3.6 4.2,3.75 3.55,4.3 3.3,4.9'),
  'bucket-hat': shape('1.4,5.6 1.4,0.2 8.6,0.2 8.6,5.6', '3.25,5.9 3.12,4.6 3.1,3.55 3.7,3.16 5,3.0 6.3,3.16 6.9,3.55 6.88,4.6 6.55,5.9'),
  headphones: shape('1.8,5.6 1.8,0.2 8.2,0.2 8.2,5.6', '3.4,5.9 3.32,5.0 3.18,3.3 3.05,2.4 3.3,1.5 4,1.02 5,0.86 6,1.02 6.7,1.5 6.95,2.4 6.82,3.3 6.68,5.0 6.6,5.9'),
  'wide-brim-hat': shape('0.6,5 0.6,0.2 9.4,0.2 9.4,5', '3.35,5.2 3.1,3.7 3.7,3.26 5,3.08 6.3,3.24 7.0,3.7 6.65,5.2'),
};
export const HORN_SHAPES = { 'small-horns': shape(['3.0,0.4 2.7,1.3 2.9,2.1 3.3,2.58 3.78,2.3 3.9,1.8 3.7,1.45 3.3,1.4 3.1,0.9', '6.95,0.4 7.25,1.3 7.1,2.2 6.75,2.62 6.25,2.4 6.03,1.9 6.2,1.48 6.65,1.4 6.85,0.9']) };
export const WING_EARS = shape(['2.05,1.3 1.7,3.0 1.7,4.2 2.25,6.2 2.48,7.8 2.67,7.75 2.87,5.5 2.97,4.6 2.67,3.2 2.3,2.2', '7.85,1.3 8.2,2.8 8.25,4.2 7.75,6.2 7.47,7.8 7.24,7.75 7.1,5.5 7.03,4.6 7.33,3.2 7.7,2.2']);

/** Neck pieces, drawn over the neck and under the chin. `mirror` copies the whole left half to the cropped right half. */
export const NECKS = {
  'bow-sculpture': { ...shape('4.1,4.4 5.2,4.82 6.2,5.28 6.7,5.15 6.72,6.5 6.2,6.4 5.0,7.15 4.3,7.15 4.1,6.5'), mirror: 6.68 },
  'feather-halo': shape('1.7,5.5 2.1,4.3 3.2,3.8 7,3.6 8.4,4.0 9.2,5.2 9.2,6.6 8.4,7.9 6.5,8.7 4.5,8.7 2.7,8.1 1.8,6.8', '4.1,3.4 4.3,4.4 4.7,5.1 5.3,5.5 6.1,5.45 6.7,4.8 7.1,3.3'),
  ruff: shape('0.6,5.2 0.9,4.0 2.3,3.1 6.5,3.0 7.6,3.6 8.8,4.3 9,5.5 8.7,7.3 7.1,8.3 4.7,8.8 2.5,8.5 0.9,7.3 0.6,6.4', '3.1,2.9 3.55,4.5 4.1,5.2 4.7,5.45 5.3,5.25 5.9,4.5 6.45,2.9'),
  'stacked-rings': shape('4.72,4.8 5.3,5.0 6.1,5.1 7.0,4.95 7.55,4.55 7.6,5.5 7.55,6.4 6.9,6.8 6,6.85 5.1,6.65 4.75,6.2'),
  'tower-collar': shape('2.8,4.2 3.5,3.4 8.2,3.4 8.8,4.2 8.6,6.0 7.9,7.0 6.5,7.6 5.6,7.7 4.3,7.5 3.3,6.5', '4.25,3.2 4.7,4.75 5.3,5.15 6.3,5.15 6.9,4.5 7.35,3.2'),
};
export const FACE_WEAR = {
  sunglasses: shape('1.95,2.55 4.0,2.72 6.25,2.55 6.15,3.6 5.9,4.02 5.0,4.08 4.5,3.6 4.35,3.02 3.85,3.02 3.7,3.6 3.3,4.02 2.4,3.98 2.05,3.4'),
  'chrome-brows': shape(['3.3,2.7 3.35,2.1 3.9,1.83 4.5,2.0 5.05,2.38 5.0,2.6 4.4,2.44 3.8,2.38', '5.55,2.6 5.55,2.35 6.1,2.02 6.6,1.86 7.1,2.08 7.2,2.7 6.8,2.42 6.2,2.48']),
  'bug-head-mask': shape('2.9,3.8 2.9,2.4 3.05,1.2 3.2,0.4 6.1,0.4 6.4,1.4 6.45,2.5 6.35,3.8 5.85,4.65 5.3,5.08 4.2,5.08 3.5,4.6'),
  'object-jewellery': shape('3.05,5.5 3.65,4.85 3.95,5.2 4.35,6.05 5.2,6.05 5.65,5.3 5.72,4.8 6.0,4.85 6.65,5.8 6.4,6.5 5.5,7.2 4.2,7.35 3.4,6.8'),
  'geometric-veil': shape('3.95,1.75 5.05,1.25 6,1.12 8.1,1.2 9.05,1.7 9.05,3.5 8.5,5.0 7.2,6.25 6.0,6.3 4.85,5.85 4.5,4.6'),
};
/** Things held in a hand. `grip` is the point the hand holds, `tall` the height on a 1000-unit body, `key` narrows the cut to the object's own colours. */
export const PROPS = {
  'tiny-teacup': { tile: 'accessories_accessories_tiny-teacup', grip: [5.05, 6.75], tall: 72, ...shape('4.15,6.62 4.5,6.3 4.45,5.75 5.6,5.7 5.95,5.85 5.9,6.3 5.7,6.45 5.95,6.6 5.6,6.85 4.5,6.85') },
  'tiny-handbag': { tile: 'accessories_accessories_tiny-handbag', grip: [5.0, 5.3], tall: 125, ...shape('3.9,7.85 3.97,6.5 4.2,6.1 4.45,5.9 4.55,5.4 5,5.18 5.5,5.3 5.68,5.9 5.95,6.2 6.17,7.0 6.22,7.85 5,7.9', '4.72,6.05 4.77,5.55 5.05,5.38 5.38,5.5 5.5,6.05') },
  'impossible-handbag': { tile: 'accessories_accessories_impossible-handbag', grip: [5.0, 3.0], tall: 265, ...shape('2.6,4.85 3.75,4.3 3.85,3.7 4.3,3.05 5,2.8 5.7,3.05 6.15,3.7 6.25,4.2 7.55,4.85 7.1,6.5 7.1,7.3 7.65,7.8 6.1,8.65 5.4,8.25 4,8.7 2.7,7.95 3.1,7.1 3.25,6.2', '4.2,4.05 4.5,3.4 5,3.15 5.6,3.4 5.85,4.1 4.95,4.45') },
  'miniature-cake': { tile: 'accessories_distinctive_features_miniature-cake', grip: [5.0, 6.85], tall: 88, ...shape('3.3,6.68 3.8,6.5 3.78,5.2 4.1,5.05 6.3,5.3 6.38,6.6 6.72,6.75 5.5,6.98 4.2,6.95') },
  'miniature-chair': { tile: 'accessories_distinctive_features_miniature-chair', grip: [5.0, 3.5], tall: 215, key: 'warm', ...shape('3.6,8.4 3.6,3.1 6.5,3.1 6.5,8.4') },
  'miniature-thermos': { tile: 'accessories_distinctive_features_miniature-thermos', grip: [5.9, 5.9], tall: 140, ...shape('4.48,4.3 5.0,4.15 5.58,4.3 5.58,5.2 6.05,5.25 6.1,6.6 5.62,6.85 5.6,7.2 4.45,7.2 4.4,5.0', '5.66,5.45 5.86,5.45 5.86,6.5 5.66,6.6') },
  'pocket-weather-station': { tile: 'accessories_distinctive_features_pocket-weather-station', grip: [7.45, 5.4], tall: 170, ...shape('6.3,3.05 6.35,2.5 7.4,2.55 8.25,2.35 8.3,3.05 7.7,2.95 7.65,3.6 7.9,4.0 8.15,4.3 8.1,5.5 7.7,5.72 6.9,5.62 6.83,4.2 7.3,3.9 7.35,3.0') },
  'sacred-stapler': { tile: 'accessories_distinctive_features_sacred-stapler', grip: [5.0, 6.9], tall: 88, ...shape('3.35,5.45 3.6,5.33 6.0,5.8 6.85,6.15 6.9,6.8 6.4,7.02 3.3,7.05 3.35,6.8 5.4,6.62 3.65,6.35') },
  'snack-sceptre': { tile: 'accessories_distinctive_features_snack-sceptre', grip: [2.62, 5.6], tall: 400, ...shape('2.05,1.5 2.15,1.05 3.05,1.0 3.05,1.5 3.25,2.2 2.95,2.7 2.97,3.1 2.77,3.3 2.8,7.5 2.4,7.6 2.45,3.3 2.22,3.0 2.27,2.6 1.95,2.1') },
  'tiny-microphone': { tile: 'accessories_distinctive_features_tiny-microphone', grip: [5.0, 6.6], tall: 180, ...shape('4.45,4.6 4.65,4.05 5.25,4.05 5.5,4.6 5.45,5.05 5.63,5.2 5.58,5.98 5.2,6.1 5.15,8.3 4.8,8.3 4.85,6.1 4.38,5.98 4.42,5.2') },
  'giant-comb': { tile: 'accessories_distinctive_features_giant-comb', grip: [3.6, 6.2], tall: 300, key: 'comb', ...shape('1.45,7.5 2.0,6.8 3.5,5.2 5,3.3 6.2,2.7 7.1,2.5 7.95,3.1 8.5,4.3 7.5,5.15 6.3,6.3 5,7.3 3.8,8.7 2.9,9.3 1.5,8.2') },
  'tote-bag': { tile: 'accessories_everyday_accessories_tote-bag', grip: [3.9, 5.3], tall: 210, ...shape('2.15,5.75 2.5,5.42 5.5,5.3 5.68,8.8 2.1,9.05 2.2,7.0') },
};
/** Things worn on the torso: [centre x, shoulder line y, shoulder half-width] places them on the body. */
export const TORSO = {
  'everyday-bag': { tile: 'accessories_everyday_accessories_everyday-bag', at: [5.05, 3.2, 2.45], key: 'warm', ...shape('2,9.5 2,3.0 7,3.0 7,9.5') },
  'receipt-train': { tile: 'accessories_distinctive_features_receipt-train', at: [4.95, 4.0, 2.75], key: 'pale', ...shape('2.5,9.6 2.5,3.1 7.4,3.1 7.4,9.6') },
  'receipt-ribbons': { tile: 'accessories_accessories_receipt-ribbons', at: [5.0, 5.3, 3.5], key: 'pale', ...shape('0.5,9.6 0.5,3.9 9.5,3.9 9.5,9.6') },
};
/** Built limbs: the top of the part, and how long it is, in the tile; `to` is where the top goes on the body and how long it is there. */
const ARM = { to: [140, 335, 245] }, LEG = { to: [60, 640, 360] };
export const LIMBS = {
  'arm/cute-prosthetic': { tile: 'limbs_left_arm_cute-prosthetic', top: [7.75, 5.35, 3.65], ...ARM, ...shape('7.2,5.5 8.2,5.3 8.75,7 8.55,9.0 8.0,9.05 7.3,7.4') },
  'arm/mechanical': { tile: 'limbs_left_arm_mechanical', top: [7.45, 5.35, 3.65], ...ARM, ...shape('6.7,5.5 7.95,5.28 8.35,7 8.2,9.0 7.6,9.05 6.9,7.4') },
  'arm/prosthetic': { tile: 'limbs_left_arm_prosthetic', top: [7.4, 5.35, 4.1], ...ARM, ...shape('6.9,5.45 7.75,5.35 7.8,8 8.4,9.0 8.0,9.5 7.0,9.5 7.0,8.5 7.3,7.5') },
  'arm/robotic': { tile: 'limbs_left_arm_robotic', top: [7.45, 5.35, 3.75], ...ARM, ...shape('6.75,5.5 7.95,5.3 8.35,7 8.3,9.1 7.6,9.15 6.9,7.4') },
  'leg/cute-prosthetic': { tile: 'limbs_left_leg_cute-prosthetic', top: [6.05, 3.4, 6.1], ...LEG, ...shape('5.3,3.38 6.85,3.38 6.95,9.6 5.5,9.6') },
  'leg/mechanical': { tile: 'limbs_left_leg_mechanical', top: [6.15, 3.4, 6.1], ...LEG, ...shape('5.3,3.38 7.1,3.38 7.1,9.6 5.4,9.6') },
  'leg/prosthetic': { tile: 'limbs_left_leg_prosthetic', top: [6.0, 3.4, 6.1], ...LEG, ...shape('5.2,4.5 6.8,4.7 6.8,7.5 7.9,8.8 7.9,9.6 5.2,9.6') },
  'leg/robotic': { tile: 'limbs_left_leg_robotic', top: [6.15, 3.4, 6.1], ...LEG, ...shape('5.3,3.38 7.1,3.38 7.1,9.6 5.4,9.6') },
};
