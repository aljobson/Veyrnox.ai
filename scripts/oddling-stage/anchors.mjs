// Where the head, outfit or item sits in each 1024 px tile, in tenths of the tile: [centre x, eye line y, face width, chin y].
// Measured with the system face detector where it finds a face, and by eye on a grid where the mannequin has none.
export const HEADS = {
  human: ['species_human', 5.11, 4.17, 4.79, 7.55],
  female: ['identity_gender_female', 4.95, 3.3, 3.94, 6.47],
  male: ['identity_gender_male', 5.0, 3.11, 4.09, 6.61],
  african: ['identity_ethnicity_origin_base_african', 5.02, 3.9, 3.31, 6.59],
  asian: ['identity_ethnicity_origin_base_asian', 5.05, 4.02, 3.35, 6.57],
  european: ['identity_ethnicity_origin_base_european', 5.03, 4.08, 3.21, 6.6],
  indian: ['identity_ethnicity_origin_base_indian', 5.06, 4.16, 3.37, 6.56],
  'middle-eastern': ['identity_ethnicity_origin_base_middle-eastern', 5.06, 4.03, 3.33, 6.68],
  mixed: ['identity_ethnicity_origin_base_mixed', 5.06, 4.03, 3.39, 6.58],
};

// Beings keep their own face; the width is the part of the head a hat or hair would sit on.
export const BEINGS = {
  elf: ['species_elf', 5.14, 4.35, 4.19, 7.24],
  fungus: ['species_fungus', 5.04, 5.13, 4.22, 7.89],
  spectre: ['species_spectre', 5.0, 4.6, 5.0, 7.9],
  alien: ['species_alien', 5.0, 4.85, 5.3, 7.81],
  amphibian: ['species_amphibian', 5.0, 2.2, 6.3, 6.9],
  ant: ['species_ant', 5.0, 4.5, 3.5, 6.7],
  bee: ['species_bee', 5.1, 4.1, 5.2, 6.8],
  beetle: ['species_beetle', 5.05, 4.0, 4.5, 6.9],
  bird: ['species_bird', 5.1, 3.6, 5.6, 6.9],
  cat: ['species_cat', 5.05, 4.7, 6.2, 7.4],
  crocodile: ['species_crocodile', 5.05, 2.4, 5.2, 5.7],
  dog: ['species_dog', 5.1, 3.5, 5.2, 7.0],
  iguana: ['species_iguana', 5.0, 4.2, 4.1, 6.4],
  lizard: ['species_lizard', 6.0, 2.4, 5.7, 5.5],
  mantis: ['species_mantis', 5.1, 5.0, 5.0, 7.3],
  moth: ['species_moth', 5.1, 5.3, 4.5, 7.9],
  octopus: ['species_octopus', 5.2, 4.0, 5.0, 6.5],
  reptile: ['species_reptile', 5.0, 4.2, 5.3, 6.8],
  rodent: ['species_rodent', 5.0, 4.0, 6.3, 7.15],
};

// Skin materials, surface patterns and conditions are whole heads; live eyes are laid over their blank ones.
export const SKINS = {
  'material-scales': ['skin_face_skin_material_scales', 5.0, 4.2, 4.7, 7.8],
  'material-amphibian': ['skin_face_skin_material_amphibian', 5.0, 4.02, 4.47, 7.84],
  'material-fish-skin': ['skin_face_skin_material_fish-skin', 5.0, 4.05, 4.5, 7.85],
  'material-porcelain': ['skin_face_skin_material_porcelain', 5.01, 4.1, 4.71, 7.96],
  'material-glass': ['skin_face_skin_material_glass', 5.0, 4.1, 4.7, 7.9],
  'material-fur': ['skin_face_skin_material_fur', 5.0, 3.72, 4.5, 7.3],
  'material-metallic': ['skin_face_skin_material_metallic', 5.05, 3.7, 4.5, 7.2],
  'pattern-stripes': ['skin_face_surface_pattern_stripes', 5.05, 3.95, 4.45, 7.2],
  'pattern-spots': ['skin_face_surface_pattern_spots', 5.05, 3.95, 4.45, 7.2],
  'pattern-chess': ['skin_face_surface_pattern_chess', 5.05, 3.95, 4.45, 7.25],
  'pattern-veins': ['skin_face_surface_pattern_veins', 5.05, 3.95, 4.45, 7.2],
  'pattern-gradient': ['skin_face_surface_pattern_gradient', 5.05, 3.95, 4.45, 7.2],
  'pattern-cracked': ['skin_face_surface_pattern_cracked', 5.02, 3.85, 4.47, 7.21],
  'pattern-giraffe': ['skin_face_surface_pattern_giraffe', 5.05, 3.95, 4.45, 7.2],
  'condition-vitiligo': ['skin_skin_conditions_vitiligo', 4.96, 3.88, 4.64, 7.79],
  'condition-pigmentation': ['skin_skin_conditions_pigmentation', 4.96, 3.88, 4.64, 7.79],
  'condition-freckles': ['skin_skin_conditions_freckles', 5.02, 3.85, 4.55, 7.85],
  'condition-birthmarks': ['skin_skin_conditions_birthmarks', 5.05, 3.88, 4.66, 7.79],
  'condition-scars': ['skin_skin_conditions_scars', 4.97, 3.86, 4.59, 7.78],
  'condition-albinism': ['skin_skin_conditions_albinism', 5.06, 3.92, 4.67, 7.8],
  'condition-cracked-skin': ['skin_skin_conditions_cracked-skin', 5.0, 3.88, 4.64, 7.8],
  'condition-wrinkled': ['skin_skin_conditions_wrinkled', 5.0, 3.95, 4.66, 8.06],
  'condition-burns': ['skin_skin_conditions_burns', 5.07, 3.49, 4.62, 7.0],
};

export const HAIR = {
  'short-hair': [5.0, 4.5, 4.6, 7.8], 'sharp-bob': [5.05, 4.6, 4.5, 7.7], 'sculpted-waves': [5.0, 4.5, 4.2, 7.7],
  'sculptural-wave-tower': [4.95, 5.5, 3.5, 8.2], 'monumental-hair': [4.9, 5.5, 3.5, 8.1], 'cube-cut': [5.0, 4.5, 4.2, 7.8],
  'sphere-cut': [5.0, 5.2, 4.2, 7.7], 'wedge-cut': [5.0, 4.5, 4.3, 7.6], tabletop: [5.05, 4.7, 4.6, 7.7], 'spiral-tower': [5.0, 4.6, 4.6, 7.7],
  'twin-discs': [5.0, 4.5, 4.5, 7.6], 'zigzag-cut': [5.0, 4.6, 4.3, 7.6], 'anvil-cut': [5.0, 4.5, 4.4, 7.7], 'donut-halo': [5.05, 4.5, 4.5, 7.7],
  'tube-tower': [5.0, 5.6, 3.5, 7.8], 'shelf-cut': [5.4, 5.6, 2.7, 7.9], 'long-hair': [5.1, 4.6, 3.9, 7.4], afro: [4.75, 5.1, 4.0, 7.8],
  punk: [5.0, 4.9, 3.6, 7.9], 'buzz-cut': [5.6, 4.4, 4.1, 7.5], 'bowl-cut': [4.6, 4.9, 4.2, 7.6], mullet: [5.05, 4.1, 4.2, 7.4],
  braids: [4.9, 4.4, 4.0, 7.35], pigtails: [5.0, 4.5, 4.1, 7.6], perm: [4.75, 4.7, 4.0, 7.6], beehive: [4.8, 4.85, 3.7, 7.58],
  'pixie-cut': [4.75, 4.7, 4.1, 7.7], ponytail: [4.65, 4.6, 4.2, 7.6], 'top-knot': [4.75, 5.14, 3.6, 7.7], undercut: [4.45, 5.08, 3.6, 7.69],
  pompadour: [5.0, 5.0, 4.2, 8.2], cornrows: [5.0, 4.7, 4.6, 8.0], locs: [5.0, 4.8, 4.3, 7.7], 'fur-mane': [5.0, 4.9, 4.4, 8.0],
  tentacles: [5.0, 4.5, 3.9, 7.6], flowers: [5.05, 5.0, 4.3, 8.1], 'crescent-cut': [5.75, 4.0, 3.2, 6.2], spines: [5.45, 4.26, 2.9, 6.46],
  antennae: [4.95, 4.4, 3.2, 6.6],
};

// Outfits stand on one line: [centre x, top of the mannequin head, soles]. "skin" lists the bare parts in the same tenths, as boxes or outlines.
const HANDS = (cx, out = 1.75, inn = 1.02, top = 4.8, bottom = 5.9) => [[cx - out, top, cx - inn, bottom], [cx + inn, top, cx + out, bottom]];
const NECK = (cx, bottom, half = 0.42) => [cx - half, 1.2, cx + half, bottom];
export const OUTFITS = {
  'modern-basics': { at: [5.0, 0.45, 9.55], skin: [[[3.2, 2.93], [4.2, 2.98], [4.08, 4.5], [4.08, 5.9], [3.2, 5.9]], [[6.8, 2.93], [5.8, 2.98], [5.92, 4.5], [5.92, 5.9], [6.8, 5.9]]] },
  streetwear: { at: [5.0, 0.45, 9.55], skin: HANDS(5.0, 1.75, 1.02, 4.86) },
  y2k: { at: [5.0, 0.45, 9.55], skin: [...HANDS(5.0, 1.75, 1.1, 4.95), [[4.72, 1.3], [5.28, 1.3], [5.36, 2.0], [5.3, 2.42], [4.8, 2.42], [4.66, 2.0]]] },
  goth: { at: [5.0, 0.45, 9.55], skin: [...HANDS(5.0, 1.75, 1.02, 4.9), NECK(5.0, 2.55, 0.5)] },
  retro: { at: [5.0, 0.45, 9.55], skin: [...HANDS(5.0, 1.75, 1.02, 4.72), NECK(5.0, 1.9)] },
  sporty: { at: [5.03, 0.45, 9.55], skin: HANDS(5.03, 1.75, 1.02, 4.82) },
  'business-suit': { at: [5.0, 0.45, 9.5], skin: [[3.3, 5.0, 3.95, 5.8], [6.05, 5.0, 6.7, 5.8]] },
  'tiny-formalwear': { at: [5.0, 0.45, 9.55], skin: [[3.5, 4.6, 4.1, 5.8], [5.9, 4.6, 6.5, 5.8], [3.8, 7.72, 6.2, 9.6]] },
  'office-surrealist': { at: [5.97, 0.45, 9.55], skin: [[4.05, 5.0, 4.95, 5.95], [6.95, 5.0, 7.7, 5.95]] },
  'quilted-royalty': { at: [5.4, 0.45, 9.5], skin: [[3.6, 5.1, 4.25, 5.95], [6.55, 5.1, 7.2, 5.95]] },
  'utility-pop': { at: [4.92, 0.45, 9.55], skin: [[3.0, 5.0, 3.75, 6.05], [6.0, 5.0, 6.65, 6.05]] },
  'domestic-futurist': { at: [5.25, 0.45, 9.5], skin: [[3.7, 5.05, 4.15, 5.9], [6.5, 5.05, 7.0, 5.9], [[4.98, 1.3], [5.5, 1.3], [5.5, 2.3], [5.5, 4.05], [5.02, 4.05], [5.04, 2.4]]] },
  'ceremonial-sportswear': { at: [5.0, 0.55, 9.55], skin: [[3.7, 5.0, 4.05, 5.9], [5.95, 5.0, 6.4, 5.9]] },
  'soft-sculpture': { at: [5.0, 0.25, 9.5], skin: [[[3.6, 4.7], [4.0, 4.7], [4.01, 5.06], [4.0, 5.37], [3.96, 5.47], [3.92, 5.57], [3.6, 5.57]], [[5.985, 4.7], [5.985, 5.06], [5.99, 5.34], [6.02, 5.45], [6.05, 5.57], [6.4, 5.57], [6.4, 4.7]]] },
  'weather-couture': { at: [5.05, 0.45, 9.55], skin: [[3.6, 4.95, 4.1, 5.85], [6.05, 4.95, 6.6, 5.85], [[4.78, 1.2], [5.3, 1.2], [5.3, 1.9], [5.1, 3.0], [5.02, 3.0], [4.76, 1.9]]] },
};

export const FACIAL_HAIR = {
  stubble: [4.99, 3.44, 4.72, 7.42], 'full-beard': [5.03, 3.5, 4.61, 7.4], goatee: [4.94, 3.43, 4.74, 7.35], 'pencil-moustache': [4.99, 3.44, 4.81, 7.41],
  'giant-moustache': [4.91, 3.56, 4.58, 7.34], 'forked-beard': [4.98, 3.5, 3.92, 6.48], 'beard-cube': [4.33, 3.61, 3.59, 6.37], 'single-chin-curl': [4.96, 3.43, 3.94, 6.39],
};
export const HORNS = { 'small-horns': [5.01, 3.78, 3.84, 6.65], 'big-horns': [5.0, 3.78, 3.68, 6.55], antlers: [4.95, 4.8, 3.12, 7.16] };
export const EARS = { 'elf-ears': [4.99, 3.76, 4.3, 6.94], 'wing-ears': [5.05, 3.76, 4.65, 6.95] };
export const HEADWEAR = {
  'baseball-cap': [5.08, 4.3, 3.9, 6.6], beanie: [5.0, 4.4, 3.8, 6.6], 'bucket-hat': [5.0, 4.3, 3.8, 6.6],
  headphones: [5.05, 4.1, 4.0, 6.5], 'wide-brim-hat': [5.05, 4.3, 4.0, 6.6],
};

/** Tiles where the face detector finds nothing, measured by eye. */
export const UNDETECTED = {
  accessories_accessories_piercings: [5.5, 3.3, 3.15, 5.9], accessories_everyday_accessories_jewellery: [6.15, 3.05, 3.5, 5.85],
  'face_face_features_metallic-freckles': [5.0, 3.45, 5.6, 7.5], 'accessories_accessories_cyber-markings': [4.95, 1.95, 2.3, 3.65],
  'accessories_accessories_geometric-veil': [6.52, 2.89, 3.5, 5.87],
};
