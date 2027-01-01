// The live Oddling preview: turns picks into an ordered list of pictures to stack, so the figure looks like the finished character after every pick.
// Pure data, no React and no canvas. The website (oddlingStagePaint.js) and the phone (OddlingStage.tsx) each paint the same list.
// Space: x 0 is the middle of the body, y 0 the top of an ordinary head, y 1000 the soles. Head pictures have their own space (eye line y 0, face 400 wide).
import { SWATCHES } from './oddlingCatalog.js';
import { isChildPicks } from './characterChildren.js';
import { STAGE_LAYERS } from './oddlingStageLayers.js';
import { bodyShape, headScale } from './oddlingStageBody.js';
import { hairTileSlug } from './oddlingHairTiles.js';

const GREY = 0.62, HAIR_GREY = 0.46; // brightness the grey layers are stored at (scripts/oddling-stage)
const CHIN_Y = 122; // where the chin rests on the body
const NECK_LOW = 192; // the neck goes down behind the collar to here
const DEFAULT_TONE = [214, 168, 135];
const TONES = { African: [122, 80, 60], Asian: [226, 188, 154], European: [226, 184, 162], Indian: [168, 112, 82], 'Middle Eastern': [190, 138, 106], Mixed: [184, 128, 98] };
// Which painted face stands for a heritage, for each gender. '' is "no heritage picked".
const FACES = {
  Male: { '': 'european', African: 'african', Asian: 'asian', European: 'european', Indian: 'african', 'Middle Eastern': 'middle-eastern', Mixed: 'african' },
  Female: { '': 'mixed', African: 'mixed', Asian: 'asian', European: 'mixed', Indian: 'indian', 'Middle Eastern': 'indian', Mixed: 'mixed' },
};
const FACE_OF = { African: 'african', Asian: 'asian', European: 'european', Indian: 'indian', 'Middle Eastern': 'middle-eastern', Mixed: 'mixed' };
const SKULL_OF_FACE = { african: 'male', asian: 'female', european: 'male', indian: 'female', 'middle-eastern': 'male', mixed: 'female' };
const SKULLS = {
  head_shape: { 'Perfect Round': 'round', Square: 'square', Heart: 'heart', Diamond: 'diamond' },
  chin_jaw: { 'Strong Jaw': 'strong-jaw', 'Soft Jaw': 'soft-jaw', 'Pointed Chin': 'pointed-chin', 'Round Chin': 'round-chin', 'Prominent Chin': 'prominent-chin' },
  cheeks: { 'High Cheekbones': 'high-cheekbones', 'Full Cheeks': 'full-cheeks', Dimples: 'dimples', 'Hollow Cheeks': 'hollow-cheeks' },
};
const OWN_COLOUR_SKINS = ['material-fish-skin', 'material-porcelain', 'material-glass', 'material-metallic', 'material-amphibian', 'material-scales', 'material-fur', 'condition-albinism'];
const FEATURE_SCALE = { Small: 0.78, Medium: 1, Large: 1.24, 'Extra Large': 1.5 };
const NOSES = { Button: [0.82, 0.8], Aquiline: [0.95, 1.2], Snub: [1.02, 0.84], Wide: [1.32, 1], Narrow: [0.76, 1.06], 'Round Tip': [1.16, 1.02], Straight: [0.95, 1.06] };
// Eye shapes as [width, height, tilt in degrees, sideways shift].
const EYE_SHAPES = { Round: [1, 1.24, 0, 0], Narrow: [1.06, 0.7, 0, 0], Downturned: [1, 0.94, 10, 0], Upturned: [1, 0.96, -11, 0], Almond: [1.1, 0.88, -4, 0], Hooded: [1.04, 0.78, 2, 0], Uneven: [1, 1, 0, 0], 'Wide Set': [1, 1, 0, 24], 'Close Set': [1, 1, 0, -18] };
const GREYING = { '50s': [118, 108, 102], '60s': [146, 145, 148], '70+': [184, 184, 188] }; // hair and brows, when no hair colour is picked
const PALEST_HAIR = 188;
const BALD = 'Bald';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const slug = (option) => hairTileSlug(option);
const fill = (group, value) => (Object.hasOwn(SWATCHES[group], value) ? rgb(SWATCHES[group][value].fill) : null);
/** Multiplies a grey layer up to `tone` (0-255). */
const onGrey = (tone, grey = GREY) => tone.map((v) => v / 255 / grey);
/** Moves a painted layer from its own skin tone to another. */
const fromTone = (tone, own) => tone.map((v, i) => v / own[i]);
const blend = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
/** Any paler and the highlights of white or platinum hair burn out to one flat patch. */
const keepStrands = (tone) => tone.map((v) => v * Math.min(1, PALEST_HAIR / Math.max(...tone)));
const lipTone = (tone) => blend(tone, [190, 74, 78], 0.42);

/** Collects picture operations in one head's or body's space. */
function painter() {
  const ops = [], seen = new Set();
  return {
    ops, seen,
    used: (...groups) => groups.forEach((group) => seen.add(group)),
    /** place: { x, y, s, sx, sy, turn } puts the layer's own zero point on the stage. */
    add(id, place, extra = {}) {
      const layer = STAGE_LAYERS[id];
      if (!layer) return false;
      const [x, y, w, h] = layer.at, k = 1 / (layer.per || 1);
      ops.push({ id, x: x * k, y: y * k, w: w * k, h: h * k, px: place.x, py: place.y, sx: (place.s ?? 1) * (place.sx ?? 1), sy: (place.s ?? 1) * (place.sy ?? 1), turn: place.turn || 0, ...extra });
      return true;
    },
  };
}

/** Which head to draw: a creature, a skin that covers the whole head, or a person (child or adult). */
function chooseHead(picks) {
  const type = picks.character_type || 'Human';
  if (type !== 'Human' && STAGE_LAYERS[`being/${slug(type)}`]) return { kind: 'being', id: `being/${slug(type)}`, groups: ['character_type'] };
  const skins = [['face_skin_material', 'material', 'Human Skin'], ['face_surface_pattern', 'pattern', 'Solid'], ['skin_conditions', 'condition', '']];
  for (const [group, prefix, plain] of skins) {
    if (!picks[group] || picks[group] === plain) continue;
    return { kind: 'skin', id: `skin/${prefix}-${slug(picks[group])}`, groups: ['character_type', group] };
  }
  if (isChildPicks(picks)) return { kind: 'child', id: 'head/human', groups: ['character_type', 'age', 'gender'] };
  const shape = Object.entries(SKULLS).find(([group, shapes]) => shapes[picks[group]])?.[0];
  if (shape) return { kind: 'shape', id: `skull/${SKULLS[shape][picks[shape]]}`, groups: ['character_type', shape] };
  if (['60s', '70+'].includes(picks.age)) return { kind: 'skin', id: 'skin/condition-wrinkled', groups: ['character_type', 'age'] };
  return { kind: 'person', id: '', groups: ['character_type', 'gender', 'ethnicity_origin_base'] };
}
function faceFor(picks) {
  const heritage = picks.ethnicity_origin_base || '';
  const face = picks.gender ? FACES[picks.gender]?.[heritage] : FACE_OF[heritage] || 'mixed';
  // That face has a beard painted on, so any facial hair pick, Clean Shaven included, needs a bare face instead.
  const needsBareFace = picks.facial_hair && face === 'middle-eastern';
  return needsBareFace ? 'african' : face || 'mixed';
}

/** The head picture, with its own ears left out or resized when the picks ask for that. */
function addBase(stage, picks, id, at, extra) {
  const ears = STAGE_LAYERS[id].ears, size = FEATURE_SCALE[picks.ear_size] || 1, worn = picks.ears && picks.ears !== 'Human';
  if (!ears || (!worn && size === 1)) { stage.add(id, at(), extra); return; }
  const [top, low, lt, lb, rt, rb] = ears, mid = (top + low) / 2;
  if (!worn) for (const [ear, edge] of [[-1, (lt + lb) / 2], [1, (rt + rb) / 2]]) stage.add(id, at(edge * (1 - size), mid * (1 - size), { sx: size, sy: size }), { ...extra, trim: ears, ear });
  stage.add(id, at(), { ...extra, trim: ears });
}

function drawHead(stage, picks, tone, head, origin, H) {
  const at = (x = 0, y = 0, more = {}) => ({ x: origin.x + x * H * origin.wide, y: origin.y + y * H * origin.tall, s: H, sx: origin.wide * (more.sx ?? 1), sy: origin.tall * (more.sy ?? 1), turn: more.turn || 0 });
  const face = faceFor(picks);
  const layer = STAGE_LAYERS[head.id] || {};
  if (head.kind === 'being') { stage.add(head.id, at()); return { chin: layer.chin, at, places: null, face: null }; }
  if (head.kind === 'skin') addBase(stage, picks, head.id, at, { tint: picks.skin_tone && !OWN_COLOUR_SKINS.includes(head.id.slice(5)) ? fromTone(tone, layer.tone) : null });
  if (head.kind === 'child') addBase(stage, picks, head.id, at, { tint: fromTone(tone, layer.tone) });
  const skull = head.kind === 'shape' ? head.id.slice(6) : SKULL_OF_FACE[face];
  const places = head.kind === 'child' ? layer : STAGE_LAYERS[`skull/${head.kind === 'skin' ? 'female' : skull}`];
  if (head.kind === 'shape') { addBase(stage, picks, head.id, at, { tint: onGrey(tone) }); stage.add(`liptint/${skull}`, at(), { tint: onGrey(lipTone(tone)) }); }
  if (head.kind === 'person') {
    const painted = STAGE_LAYERS[`face/${face}`], base = STAGE_LAYERS[`skull/${skull}`];
    addBase(stage, picks, `skull/${skull}`, at, { tint: onGrey(tone) });
    stage.add(`face/${face}`, at(0, 0, { sy: base.chin / painted.chin }), { tint: fromTone(tone, painted.tone) });
    const fit = base.chin / painted.chin, move = (p) => p.map((v, i) => (i % 2 ? v * fit : v));
    return { chin: base.chin, at, face, painted: true, places: { ...painted, eyes: move(painted.eyes), lips: move(painted.lips), nose: move(painted.nose) }, own: face };
  }
  return { chin: layer.chin, at, face, painted: false, places, own: head.kind === 'child' ? 'human' : head.kind === 'shape' ? face : null };
}

function drawFace(stage, picks, tone, head, drawn, hairTone) {
  const { at, places, face, painted, own } = drawn, blank = head.kind === 'skin', child = head.kind === 'child';
  const size = (group) => { if (picks[group]) stage.used(group); return FEATURE_SCALE[picks[group]] || 1; };
  const [lx, ly, rx, ry] = places.eyes, tint = onGrey(tone);
  // Nose
  const nose = NOSES[picks.nose_shape], noseSize = picks.nose_size ? size('nose_size') : 1;
  if (nose || noseSize !== 1) {
    stage.used('nose_shape');
    const id = head.kind === 'shape' ? `nose/own-${SKULL_OF_FACE[face]}` : `nose/${own}`;
    if (!blank) stage.add(id, at(places.nose[0], places.nose[1], { sx: (nose?.[0] || 1) * noseSize, sy: (nose?.[1] || 1) * noseSize }), { tint: head.kind === 'shape' ? tint : fromTone(tone, STAGE_LAYERS[id].tone) });
    else { stage.seen.delete('nose_shape'); stage.seen.delete('nose_size'); }
  }
  // Mouth: a mouth pick beats a lips pick, because it shows the teeth or the tongue.
  const mouthSize = picks.mouth_size ? size('mouth_size') : 1, plain = head.kind === 'shape' || blank ? `lips/own-${SKULL_OF_FACE[face] || 'female'}` : `lips/${own}`;
  const mouth = picks.mouth ? `mouth/${slug(picks.mouth)}` : picks.lips ? `lips/${slug(picks.lips)}` : mouthSize !== 1 ? plain : '', painting = STAGE_LAYERS[mouth];
  if (painting) {
    const fit = Math.min(1.15, Math.max(0.8, places.lipsWide / painting.wide)) * (child ? 0.95 : 1) * mouthSize, spot = at(places.lips[0], places.lips[1], { sx: fit, sy: fit });
    stage.add(mouth, spot, { tint: painting.tone ? fromTone(tone, painting.tone) : tint });
    stage.add(`${mouth}-lip`, spot, { tint: onGrey(lipTone(tone)) }); stage.add(`${mouth}-ink`, spot);
    stage.used(picks.mouth ? 'mouth' : 'lips');
  }
  // Brows take the hair colour. A painted or child face has its own; a bare skull gets the face's.
  const aged = head.groups.includes('age') && picks.age === '70+'; // white brows set 70+ apart from 60s, which shares the lined face
  const browY = Math.min(ly, ry), browTone = picks.brows === 'Bleached' ? blend(tone, [238, 226, 200], 0.55) : blend(hairTone, [30, 22, 18], aged ? 0 : 0.25);
  const tileBrow = { Thick: 'thick', Thin: 'thin', Arched: 'arched', Straight: 'straight', Bushy: 'bushy' }[picks.brows] || { 'One Brow': 'one-brow', 'Tiny Brows': 'tiny-brows' }[picks.face_features];
  if (tileBrow) { stage.add(`brows/${tileBrow}`, at((lx + rx) / 2, browY), { tint: onGrey(browTone, HAIR_GREY) }); stage.used(picks.brows ? 'brows' : 'face_features'); }
  else if ((own || aged) && !child) {
    const brows = own || 'mixed', brow = STAGE_LAYERS[`brow/${brows}`];
    if (picks.brows) stage.used('brows');
    for (const side of [-1, 1]) stage.add(`brow/${brows}`, at(side < 0 ? lx - brow.shift : rx + brow.shift, browY + brow.lift, { sx: side }), { tint: onGrey(browTone, HAIR_GREY) });
  } else if (child) { const brow = STAGE_LAYERS['brow/asian']; for (const side of [-1, 1]) stage.add('brow/asian', at(side < 0 ? lx - brow.shift : rx + brow.shift, browY - 50, { sx: side * 0.86, sy: 0.7 }), { tint: onGrey(browTone, HAIR_GREY) }); }
  drawEyes(stage, picks, tone, drawn, { blank, painted: painted || child, size });
}

function drawEyes(stage, picks, tone, { at, places, own, face }, { blank, painted, size }) {
  const [lx, ly, rx, ry] = places.eyes, eyeSize = picks.eye_size ? size('eye_size') : 1;
  if (picks.eyes_type === 'Mechanical') { stage.add('mark/mechanical', at((lx + rx) / 2, (ly + ry) / 2)); stage.used('eyes_type'); return; }
  const source = picks.eye_shape === 'Monolid' ? 'asian' : own || face || 'mixed', shape = EYE_SHAPES[picks.eye_shape] || [1, 1, 0, 0];
  if (picks.eye_shape) stage.used('eye_shape');
  const moved = Boolean(picks.eye_shape || eyeSize !== 1) && picks.eye_shape !== 'Graphic Liner';
  const whole = picks.eyes_type === 'Reptile' ? 'reptile' : { Heterochromia: 'heterochromia', 'Blind Eye': 'blind-eye', 'Glowing Eye': 'glowing-eye' }[picks.eyes_details];
  if (whole) stage.used(picks.eyes_type === 'Reptile' ? 'eyes_type' : 'eyes_details');
  if (picks.eyes_type === 'Human') stage.used('eyes_type');
  const colour = picks.eye_color && fill('eye_color', picks.eye_color), solid = ['Solid Black', 'Blind / Empty'].includes(picks.eye_color);
  for (const [side, k] of [['l', 0], ['r', 1]]) {
    const x = (k ? rx : lx) + (k ? shape[3] : -shape[3]), y = k ? ry : ly, lid = STAGE_LAYERS[`lid/${source}-${side}`];
    const uneven = picks.eye_shape === 'Uneven' ? (k ? 1.22 : 0.86) : 1, fit = Math.min(1.25, Math.max(0.8, places.eyeWide / lid.wide)) * eyeSize * uneven;
    const spot = at(x, y, { sx: fit * shape[0], sy: fit * shape[1], turn: k ? shape[2] : -shape[2] });
    if ((moved || !painted) && !blank) stage.add(`lid/${source}-${side}`, spot, { tint: fromTone(tone, lid.tone) });
    const cloudy = whole === 'blind-eye' && k;
    if (whole && whole !== 'blind-eye') { // the reptile tile has one good eye, so the other is its mirror image
      const mirrored = whole === 'reptile' && k, eye = STAGE_LAYERS[`eye/${whole}-${mirrored ? 'l' : side}`], fitted = (fit * lid.wide) / eye.wide;
      stage.add(`eye/${whole}-${mirrored ? 'l' : side}`, at(x, y, { sx: fitted * shape[0] * (mirrored ? -1 : 1), sy: fitted * shape[1], turn: k ? shape[2] : -shape[2] }));
      continue;
    }
    stage.add(`ball/${source}-${side}`, spot);
    if (solid || cloudy) stage.add(`open/${source}-${side}`, spot, { tint: onGrey(cloudy ? [214, 224, 228] : colour) });
    else if (colour) stage.add(`iris/${source}-${side}`, spot, { tint: onGrey(colour, HAIR_GREY) });
  }
  if (colour && (!whole || whole === 'blind-eye')) stage.used('eye_color');
  if (picks.eye_shape === 'Graphic Liner') stage.add('mark/graphic-liner', at((lx + rx) / 2, (ly + ry) / 2, { sx: eyeSize, sy: eyeSize }));
  if (picks.eyes_details === 'Scarred Eye' && !blank) { stage.add('mark/scarred-eye', at((lx + rx) / 2, (ly + ry) / 2), { tint: onGrey(blend(tone, [190, 90, 80], 0.2)) }); stage.used('eyes_details'); }
}

/** Hair, beards, horns, ears, hats, glasses and collars, all in head space. */
function drawWorn(stage, picks, tone, head, drawn, hairTone) {
  const { at, places, chin } = drawn, eyes = places?.eyes || [-85, 0, 85, 0], eyeX = (eyes[0] + eyes[2]) / 2, eyeY = (eyes[1] + eyes[3]) / 2, skin = onGrey(tone), low = chin / 300;
  const marks = { 'Glossy Cheeks': 'glossy-cheeks', 'Painted Blush': 'painted-blush', 'Huge Lashes': 'huge-lashes', 'Metallic Freckles': 'metallic-freckles', 'Beauty Mark Constellation': 'beauty-mark-constellation' };
  const mark = marks[picks.face_features];
  if (mark) { stage.add(`mark/${mark}`, at(eyeX, eyeY)); stage.used('face_features'); }
  if (picks.chin_jaw === 'Cleft Chin' && head.kind !== 'being') { stage.add('mark/cleft-chin', at(0, chin - 30)); stage.used('chin_jaw'); }
  const size = FEATURE_SCALE[picks.ear_size] || 1, ears = { 'Elf Ears': 'elf-ears', 'Wing Ears': 'wing-ears' }[picks.ears];
  if (ears) { stage.add(`ears/${ears}`, at(0, 0, { sx: 0.96 + (size - 1) * 0.25, sy: size }), { tint: skin }); stage.used('ears', 'ear_size'); }
  if (['Human', 'No Ears'].includes(picks.ears) && head.kind !== 'being') stage.used('ears');
  if (picks.ear_size && head.kind !== 'being') stage.used('ear_size');
  if (picks.accessories === 'Piercings' || picks.accessories === 'Cyber Markings') { stage.add(`face-wear/${slug(picks.accessories)}`, at()); stage.used('accessories'); }
  if (picks.facial_hair === 'Clean Shaven') stage.used('facial_hair');
  else if (picks.facial_hair) { const lips = places?.lips; if (stage.add(`beard/${slug(picks.facial_hair)}`, at(lips ? lips[0] : 0, lips ? lips[1] - 200 : 0, { sy: low }), { tint: onGrey(hairTone, HAIR_GREY) })) stage.used('facial_hair'); }
  drawHair(stage, picks, at, hairTone);
  if (picks.horns) { stage.add(`horns/${slug(picks.horns)}`, at(), picks.horns === 'Small Horns' ? { tint: skin } : {}); stage.used('horns'); }
  const glasses = { Glasses: 'glasses', 'Round Glasses': 'round-glasses', Sunglasses: 'sunglasses', Jewellery: 'jewellery' }[picks.everyday_accessories];
  if (glasses) { stage.add(`face-wear/${glasses}`, at(glasses === 'jewellery' ? 0 : eyeX, glasses === 'jewellery' ? 0 : eyeY)); stage.used('everyday_accessories'); }
  const wear = { 'Tiny Sunglasses': 'tiny-sunglasses', 'Tiny Monocle': 'tiny-monocle', 'Chrome Brows': 'chrome-brows', 'Bug Head Mask': 'bug-head-mask', 'Geometric Veil': 'geometric-veil' }[picks.accessories];
  if (wear) { stage.add(`face-wear/${wear}`, at(eyeX, eyeY)); stage.used('accessories'); }
  if (picks.neck === 'Bare') stage.used('neck');
  else if (picks.neck) { stage.add(`neck/${slug(picks.neck)}`, at(0, chin - 300)); stage.used('neck'); }
  if (picks.accessories === 'Object Jewellery') { stage.add('face-wear/object-jewellery', at(0, chin - 300)); stage.used('accessories'); }
  if (picks.headwear) { const hat = `hat/${slug(picks.headwear)}`; if (stage.add(hat, at(0, 0, { sx: 1.06, sy: 1.04 }))) stage.used('headwear'); }
}
function drawHair(stage, picks, at, hairTone) {
  // A colour picked before a style still shows hair, or the pick would seem to do nothing.
  const style = picks.hair || (picks.hair_color && (picks.gender === 'Female' ? 'Long Hair' : 'Short Hair'));
  if (!style) return;
  if (picks.hair) stage.used('hair');
  if (style === BALD) return;
  const id = `hair/${slug(style)}`, tint = (hex) => ({ tint: onGrey(rgb(hex), HAIR_GREY) });
  // A brimmed or close hat covers the crown, so hair above it is not drawn.
  const hidden = picks.headwear && picks.headwear !== 'Headphones' ? { top: -150 } : {};
  if (picks.hair_color) stage.used('hair_color');
  if (picks.hair_color === 'Split Color') { stage.add(id, at(), { ...tint('#1b1713'), ...hidden, side: [-9999, 0] }); stage.add(id, at(), { ...tint('#f06fb0'), ...hidden, side: [0, 9999] }); return; }
  if (picks.hair_color === 'Rainbow Stripe') { ['#ff5a5a', '#ffd24a', '#58d68d', '#4aa8ff', '#a56bff'].forEach((hex, i) => stage.add(id, at(), { ...tint(hex), ...hidden, side: [i ? -150 + (i - 1) * 100 : -9999, i < 4 ? -50 + (i - 1) * 100 : 9999] })); return; }
  stage.add(id, at(), { tint: onGrey(hairTone, HAIR_GREY), ...hidden });
}

const HELD = { accessories: ['Tiny Teacup', 'Tiny Handbag', 'Impossible Handbag'], distinctive_features: ['Tiny Microphone', 'Giant Comb', 'Pocket Weather Station', 'Sacred Stapler', 'Snack Sceptre', 'Miniature Chair', 'Impossible Handbag', 'Miniature Thermos', 'Miniature Cake'], everyday_accessories: ['Tote Bag'] };
const BODY_ART = { Tattoos: 'tattoos', Scarification: 'scarification', 'Symbols / Markings': 'symbols-markings' };
const TORSO = { everyday_accessories: { 'Everyday Bag': 'everyday-bag' }, distinctive_features: { 'Receipt Train': 'receipt-train' }, accessories: { 'Receipt Ribbons': 'receipt-ribbons' } };

function drawBody(stage, picks, tone, shape) {
  const outfit = picks.wardrobe_style && STAGE_LAYERS[`cloth/${slug(picks.wardrobe_style)}`] ? slug(picks.wardrobe_style) : 'modern-basics';
  if (picks.wardrobe_style) stage.used('wardrobe_style');
  const skin = onGrey(tone), ground = { x: 0, y: 0 }, warp = { warp: shape.warp };
  stage.add(`cloth/${outfit}`, ground, warp);
  stage.add(`bare/${outfit}`, ground, { ...warp, tint: skin });
  const art = BODY_ART[picks.accessories];
  if (art && stage.add(`ink/${art}-${outfit}`, ground, warp)) stage.used('accessories');
  const grow = (group, factor, boxes) => {
    for (const [x0, y0, x1, y1, gx, gy] of boxes) for (const part of ['cloth', 'bare']) stage.add(`${part}/${outfit}`, { x: gx - gx * factor, y: gy - gy * factor, s: factor }, { ...warp, crop: [x0, y0, x1, y1], ...(part === 'bare' ? { tint: skin } : {}) });
    stage.used(group);
  };
  if (shape.hands !== 1) grow(shape.handGroup, shape.hands, [[-205, 498, -112, 640, -150, 505], [112, 498, 205, 640, 150, 505]]);
  if (shape.feet !== 1) grow('foot_size', shape.feet, [[-130, 930, 0, 1010, -62, 1000], [0, 930, 130, 1010, 62, 1000]]);
  for (const [group, map] of Object.entries(TORSO)) if (map[picks[group]]) { stage.add(`torso/${map[picks[group]]}`, { x: 0, y: 150 }, warp); stage.used(group); }
  const robe = ['quilted-royalty', 'soft-sculpture', 'goth'].includes(outfit);
  for (const [group, part, side] of [['left_arm', 'arm', 1], ['right_arm', 'arm', -1], ['left_leg', 'leg', 1], ['right_leg', 'leg', -1]]) {
    if (!picks[group]) continue;
    if (picks[group] === 'Normal') { stage.used(group); continue; }
    if (robe && part === 'leg') continue; // hidden under the skirt
    const box = part === 'arm' ? [96, 338, 260, 640] : [6, 642, 190, 1010];
    stage.ops.push({ erase: side > 0 ? box : [-box[2], box[1], -box[0], box[3]], warp: shape.warp });
    const limb = STAGE_LAYERS[`limb/${part}-${slug(picks[group])}`];
    if (limb) stage.add(`limb/${part}-${slug(picks[group])}`, { x: limb.to[0] * side, y: limb.to[1], sx: side }, warp);
    stage.used(group);
  }
}
function drawHeld(stage, picks, shape) {
  const free = [-1, 1];
  for (const group of ['distinctive_features', 'accessories', 'everyday_accessories']) {
    if (!HELD[group].includes(picks[group]) || !free.length) continue;
    const side = free.shift();
    stage.add(`prop/${slug(picks[group])}`, { x: side * 152 * shape.at(545), y: shape.down(560) });
    stage.used(group);
  }
}

/** Everything the painters need for these picks: the pictures in order, where the face and feet are, and `seen`, the groups the figure shows. */
export function oddlingStage(rawPicks) {
  const picks = rawPicks || {}, stage = painter(), head = chooseHead(picks), layer = STAGE_LAYERS[head.id] || {};
  if (picks.face_skin_material === 'Human Skin') stage.used('face_skin_material');
  if (picks.face_surface_pattern === 'Solid') stage.used('face_surface_pattern');
  if (picks.age && head.kind !== 'being') stage.used('age');
  const heritage = TONES[picks.ethnicity_origin_base];
  const picked = picks.skin_tone && fill('skin_tone', picks.skin_tone);
  const ownTone = head.kind === 'being' || (head.kind === 'skin' && (!picked || OWN_COLOUR_SKINS.includes(head.id.slice(5))));
  const tone = ownTone ? layer.tone : picked || heritage || (head.kind === 'child' ? layer.tone : DEFAULT_TONE);
  if (picked && !ownTone) stage.used('skin_tone');
  stage.used(...head.groups);
  if (heritage && head.kind !== 'being') stage.used('ethnicity_origin_base');
  const hairTone = keepStrands((picks.hair_color && fill('hair_color', picks.hair_color)) || GREYING[picks.age] || [70, 46, 32]);
  const shape = bodyShape(picks), H = headScale(picks);
  stage.used(...shape.groups);
  drawBody(stage, picks, tone, shape);
  const oval = picks.head_shape === 'Long Oval', wide = oval ? 0.88 : 1, tall = oval ? 1.16 : 1;
  if (oval) stage.used('head_shape');
  const skull = head.kind === 'person' ? STAGE_LAYERS[`skull/${SKULL_OF_FACE[faceFor(picks)]}`] : layer;
  const origin = { x: 0, y: shape.down(CHIN_Y) - shape.neck - skull.chin * H * tall, wide, tall };
  const drawn = drawHead(stage, picks, tone, head, origin, H);
  // The head's own neck fades out at the collar. Behind the clothes the same skin goes on, so an open collar never shows a gap: the strip under the chin, stretched down.
  const { chin } = skull, base = stage.ops.find((op) => op.id === (head.id || `skull/${SKULL_OF_FACE[faceFor(picks)]}`) && !op.ear);
  stage.ops.unshift({ ...base, trim: undefined, px: origin.x, sx: H * wide, crop: [-140, chin + 34, 140, chin + 62], stretch: [origin.y + (chin + 34) * H * tall, shape.down(NECK_LOW)] });
  if (head.kind !== 'being') drawFace(stage, picks, tone, head, drawn, hairTone);
  drawWorn(stage, picks, tone, head, drawn, hairTone);
  drawHeld(stage, picks, shape);
  const face = [origin.x, origin.y + 40 * H];
  return { ops: stage.ops, seen: stage.seen, feet: shape.down(1000), headSize: H, face, chinY: origin.y + skull.chin * H * tall };
}
