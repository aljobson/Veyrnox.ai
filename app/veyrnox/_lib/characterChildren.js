// Child characters for stories (ADR-0415). An age in CHILD_AGES puts the whole character into child mode: a different
// base prompt, drawn styles only, and only the options listed here. The rules are applied by resolveExclusivePicks, so
// every prompt and every saved character goes through them. Pure data and functions, no imports.

export const CHILD_AGES = Object.freeze(['Child 4-6', 'Child 7-9', 'Child 10-12']);
export const CHILD_AGE_OPTIONS = Object.freeze([
  ['Child 4-6', 'child aged four to six'],
  ['Child 7-9', 'child aged seven to nine'],
  ['Child 10-12', 'child aged ten to twelve'],
]);

export const CHILD_BASE = 'Family-friendly storybook picture of an original fictional child character, not a real person, fully dressed in everyday children\'s clothes, natural child proportions, clearly a young child, wholesome and age-appropriate';
export const CHILD_FINISH = 'Cartoon';

const ALL = true;
/** Group id -> the options a child may have (true = all of them). A group that is not listed is not offered. */
export const CHILD_OPTIONS = Object.freeze({
  character_type: ALL, gender: ALL, ethnicity_origin_base: ALL, age: ALL, skin_tone: ALL, eye_color: ALL, hair_color: ALL,
  exaggeration: ['Natural', 'Bold'],
  eye_shape: ['Round', 'Narrow', 'Downturned', 'Upturned', 'Almond', 'Monolid', 'Hooded', 'Wide Set', 'Close Set'],
  eyes_details: ['Heterochromia'],
  eye_size: ALL, head_size: ALL, ear_size: ALL, nose_size: ALL, nose_shape: ALL, horns: ALL,
  mouth: ['Gap Teeth', 'Crooked Teeth', 'Bright Smile'],
  ears: ['Human', 'Elf Ears', 'Wing Ears'],
  skin_conditions: ['Vitiligo', 'Pigmentation', 'Freckles', 'Birthmarks', 'Albinism'],
  head_shape: ['Long Oval', 'Perfect Round', 'Square', 'Heart', 'Diamond'],
  brows: ['Thick', 'Thin', 'Arched', 'Straight', 'Bushy'],
  cheeks: ['Full Cheeks', 'Dimples'],
  chin_jaw: ['Soft Jaw', 'Round Chin', 'Pointed Chin'],
  face_skin_material: ['Human Skin', 'Scales', 'Fur', 'Amphibian', 'Fish Skin'],
  face_surface_pattern: ['Solid', 'Stripes', 'Spots', 'Giraffe'],
  left_arm: ALL, right_arm: ALL, left_leg: ALL, right_leg: ALL,
  hair: ['Bald', 'Short Hair', 'Sharp Bob', 'Cube Cut', 'Sphere Cut', 'Zigzag Cut', 'Long Hair', 'Afro', 'Buzz Cut', 'Bowl Cut', 'Braids', 'Pigtails', 'Perm', 'Pixie Cut', 'Ponytail', 'Top Knot', 'Cornrows', 'Locs', 'Fur / Mane', 'Antennae', 'Flowers'],
  wardrobe_style: ['Utility Pop', 'Soft Sculpture', 'Weather Couture', 'Streetwear', 'Retro', 'Sporty'],
  headwear: ALL,
  everyday_accessories: ['Glasses', 'Round Glasses', 'Sunglasses', 'Everyday Bag', 'Tote Bag'],
  distinctive_features: ALL,
  rendering_style: ['Cartoon', '2D Illustration'],
});

export const isChildPicks = (picks) => CHILD_AGES.includes(picks?.age);

const allows = (groupId, value) => {
  const rule = Object.hasOwn(CHILD_OPTIONS, groupId) ? CHILD_OPTIONS[groupId] : null;
  return rule === ALL || (Array.isArray(rule) && rule.includes(value));
};

/** The picks as a child may have them: options that are not offered go, and the picture is always drawn. Adults pass through unchanged. */
export function childSafePicks(picks) {
  if (!isChildPicks(picks)) return picks;
  const safe = Object.fromEntries(Object.entries(picks).filter(([key, value]) => key.startsWith('oddling_') || allows(key, value)));
  return { ...safe, rendering_style: safe.rendering_style || CHILD_FINISH };
}

/** The group with only the options on offer for these picks, or null when none are. */
export function offeredGroup(group, picks) {
  if (!isChildPicks(picks)) return group;
  const options = group.options.filter(([value]) => allows(group.id, value));
  return options.length ? { ...group, options } : null;
}

/** Some option phrases say "adult"; a child's prompt must not. */
export const childPhrase = (phrase) => phrase.replace(/,? (?:with polished )?adult styling\b/, '').replace(/\badult /, '');
