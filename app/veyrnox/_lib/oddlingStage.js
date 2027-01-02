// The live Oddling preview: turns picks into an ordered list of pictures to stack, so the figure looks like the finished character after every pick.
// Pure data, no React and no canvas. The website (oddlingStagePaint.js) and the phone (OddlingStage.tsx) each paint the same list.
// Space: x 0 is the middle of the body, y 0 the top of an ordinary head, y 1000 the soles. Head pictures have their own space (eye line y 0, face 400 wide).
import { SWATCHES } from './oddlingCatalog.js';
import { isChildPicks } from './characterChildren.js';
import { STAGE_LAYERS } from './oddlingStageLayers.js';
import { bodyShape, gripOf, headScale, limbEnds, showsShoes } from './oddlingStageBody.js';
import { onStage } from './oddlingStageGeometry.js';
import { ownHairUnder, STANDING_EARS, underHat } from './oddlingStageHats.js';
import { belowSleeve, fitOf, hookOf, keepsOwn, openedFor, otherLimbs, ownPart } from './oddlingStageLimbs.js';
import { hairTileSlug } from './oddlingHairTiles.js';

const GREY = 0.62, HAIR_GREY = 0.46; // brightness the grey layers are stored at (scripts/oddling-stage)
const CHIN_Y = 122; // where the chin rests on the body
const NECK_LOW = 192; // the neck goes down behind the collar to here
const NECK_LONGER = 90; // how much further down a neck goes inside a collar that stands around it, in head space
const NECK_IN = 2, NECK_SEAM = 4, WIDER_NECK = 1.15, NECK_TURNS = [0, 0.25, 0.5, 0.7, 0.85, 1]; // how far a neck goes in under each side of a collar, how far its two parts overlap, how much wider it may get with its own shadow, and the points of its sides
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
const HAT_FIT = { x: 1.06, y: 1.04 }; // hats are cut from a bald mannequin and sit a little wider on a head
/** Creatures whose skull is not a person's: [its top, the brow, how far out the eyes go, half its width]. Hair, horns and hats are fitted to that, so they rest on the head and leave the eyes free. */
const CREATURES = {
  alien: [-184, -62, 195, 190], amphibian: [-70, 60, 178, 215], ant: [-131, -50, 195, 185], bee: [-221, -55, 175, 220], beetle: [-172, -60, 185, 195], bird: [-221, -55, 155, 215], cat: [-179, -45, 150, 190], crocodile: [-131, -50, 150, 160],
  dog: [-191, -85, 140, 185], iguana: [-160, -55, 190, 190], lizard: [-136, -55, 195, 190], mantis: [-169, -75, 185, 215], moth: [-214, -55, 155, 195], octopus: [-285, -60, 170, 210], reptile: [-153, -50, 195, 200], rodent: [-138, -50, 145, 185],
};
const BEHIND = ['amphibian']; // the eyes of a frog are on top of its head, so what it wears there goes behind them
const SKULL = { top: -310, half: 212 }; // the head that hair is cut for
const WIG = { flattest: 0.75, widest: 1.3 }; // how much hair may be flattened or widened for a creature
const HORN_FIT = { fringe: -170, open: Infinity }; // horns are fitted like hair that ends here
const PHONES = { ears: 60, flattest: 0.55 }; // headphones: how far below the eyes the ears are, and how much they may be squashed to reach a low skull
const HAT_GRIP = 45; // how far the edge of a hat comes down over the top of a skull
const EAR_ROOT = [198, 60]; // the middle of where a pointed ear joins the head: it grows from there
const NOSE = [0, 123]; // the middle of the nose that the nose rings are cut for
const LOBE = [189, 145]; // the lower end of a person's ear, from the middle of the head: earrings are cut to hang there
const FAR = 3000; // past the edge of every picture
// A mushroom's hair and headphones are under its cap. This is the lower edge of the cap, from left to right.
const MUSHROOM = 'being/fungus', CAP_EDGE = [[-FAR, -70], [-415, -70], [-385, -40], [-300, -33], [-200, -45], [-100, -59], [0, -65], [100, -59], [200, -45], [300, -31], [385, -36], [415, -70], [FAR, -70]], ON_CAP = -250;
const SPLIT = [['#1b1713', -FAR, 0], ['#f06fb0', 0, FAR]], RAINBOW = [['#ff5a5a', -FAR, -150], ['#ffd24a', -150, -50], ['#58d68d', -50, 50], ['#4aa8ff', 50, 150], ['#a56bff', 150, FAR]]; // hair colours with more than one tone: [colour, from, to]
const STANDING_COLLARS = ['Tower Collar', 'Stacked Rings', 'Bow Sculpture'], FLAT_COLLARS = ['Ruff', 'Feather Halo'];
const IN_COLLAR = { 'Tower Collar': [[FAR, 232], [384, 232], [352, 350], [318, 450]] }; // a collar that stands all around the head: hair and the sides of a wide head go down inside its front and end there. Half of that line, for its narrower side and a chin at 300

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
  for (const [group, prefix] of [['face_skin_material', 'material'], ['face_surface_pattern', 'pattern'], ['skin_conditions', 'condition']]) { // Human Skin and Solid are plain: they have no picture
    const id = picks[group] && `skin/${prefix}-${slug(picks[group])}`;
    if (STAGE_LAYERS[id]) return { kind: 'skin', id, groups: ['character_type', group] };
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

/** The head picture, with its own ears left out or resized when the picks ask for that. Ears are behind the head, so no cut shows where they join it. */
function addBase(stage, picks, id, at, extra) {
  const { ears } = STAGE_LAYERS[id], size = FEATURE_SCALE[picks.ear_size] || 1, worn = picks.ears && picks.ears !== 'Human';
  if (!ears || (!worn && size === 1)) { stage.add(id, at(), extra); return; }
  if (!worn) ears.forEach(([x0, y0, x1, y1], ear) => stage.add(id, at(((x0 + x1) / 2) * (1 - size), ((y0 + y1) / 2) * (1 - size), { sx: size, sy: size }), { ...extra, trim: ears, ear }));
  stage.add(id, at(), { ...extra, trim: ears });
}

/** Puts a point of head space on the stage. */
const placer = (origin, H) => (x = 0, y = 0, more = {}) => ({ x: origin.x + x * H * origin.wide, y: origin.y + y * H * origin.tall, s: H, sx: origin.wide * (more.sx ?? 1), sy: origin.tall * (more.sy ?? 1), turn: more.turn || 0 });
const creatureOf = (head) => (head.kind === 'being' ? head.id.slice(6) : '');
/** How a hairstyle goes on this head: { x, y } sizes and `down`. On a person it stays as it was cut. `fringe` is where it ends over the face and `open` how far out the face shows (0: it covers the eyes). */
function wigFit(head, { fringe, open }) {
  const own = CREATURES[creatureOf(head)];
  if (!own) return { x: 1, y: 1, down: 0 };
  const [top, brow, eyes, half] = own, y = Math.min(1, Math.max(WIG.flattest, (brow - top) / (fringe - SKULL.top)));
  return { x: Math.min(WIG.widest, Math.max(half / SKULL.half, open ? eyes / open : 0)), y, down: Math.min(top - SKULL.top * y, brow - fringe * y) };
}
const putOn = (at, { x, y, down }) => at(0, down, { sx: x, sy: y });
/** What shows under the cap of a mushroom, in the units of a picture that `fit` puts on the head. */
const underCap = ({ x: wide, y: tall, down }, floor = [[FAR, FAR]]) => ({ clip: [...CAP_EDGE.map(([x, y]) => [x / wide, (y - down) / tall]), ...bothHalves(floor)] });

const hatOf = (picks) => (picks.headwear ? `hat/${slug(picks.headwear)}` : '');
/** How a hat goes on this head: lower on a low skull, and on top of a mushroom's cap. Headphones have a `band` and no `tuck`: the band rests on the skull and the ears stay where they are. */
function hatFit(head, hat) {
  const own = CREATURES[creatureOf(head)], { tuck, band } = STAGE_LAYERS[hat], top = own ? own[0] : head.top;
  if (band) { const y = Math.max(PHONES.flattest, (PHONES.ears - top) / (PHONES.ears - band)); return { x: HAT_FIT.x * (own ? own[3] / SKULL.half : 1), y, down: top - band * y }; }
  if (head.id === MUSHROOM) return { ...HAT_FIT, down: ON_CAP };
  if (!own) return { ...HAT_FIT, down: 0 };
  return { ...HAT_FIT, down: Math.max(0, Math.min(own[0] + HAT_GRIP, own[1]) - tuck[tuck.length >> 1][1] * HAT_FIT.y) };
}
function putHat(stage, picks, head, at) {
  const hat = hatOf(picks);
  if (!STAGE_LAYERS[hat]) return;
  const fit = hatFit(head, hat), capped = head.id === MUSHROOM && STAGE_LAYERS[hat].band;
  stage.add(hat, putOn(at, fit), capped ? underCap(fit) : {});
  stage.used('headwear');
}
function putHorns(stage, picks, head, at, tone) {
  if (!picks.horns) return;
  stage.used('horns');
  stage.add(`horns/${slug(picks.horns)}`, putOn(at, wigFit(head, HORN_FIT)), picks.horns === 'Small Horns' ? { tint: onGrey(tone) } : {});
}
const backOf = (hat) => hat.replace('hat/', 'hat-back/');
/** The ears that go behind a hat because it has a brim, or nothing. */
const earsBehind = (picks, head) => STAGE_LAYERS[backOf(hatOf(picks))] && STANDING_EARS[creatureOf(head)];
const wingsBehind = (picks) => picks.ears === 'Wing Ears' && Boolean(STAGE_LAYERS[backOf(hatOf(picks))]);
/** Under a hat that covers the top of the head big horns come out from behind it, and small ones come up through it. */
function hornPlace(picks, head) {
  if (!STAGE_LAYERS[hatOf(picks)]?.tuck || BEHIND.includes(creatureOf(head))) return 'over';
  return picks.horns === 'Small Horns' ? 'through' : 'behind';
}
/** Pointed ears come out from behind the head. On a creature they are moved to where its head is as wide as they need. */
function putEars(stage, picks, head, at, tone) {
  const ears = { 'Elf Ears': 'elf-ears', 'Wing Ears': 'wing-ears' }[picks.ears];
  if (!ears) return;
  const tall = FEATURE_SCALE[picks.ear_size] || 1, wide = 1 + (tall - 1) * 0.6, [rootX, rootY] = EAR_ROOT;
  for (const side of [-1, 1]) {
    const [x, y] = STAGE_LAYERS[head.id]?.earAt?.[side < 0 ? 0 : 1] || [0, 0];
    stage.add(`ears/${ears}`, at(x + side * rootX * (1 - wide), y + rootY * (1 - tall), { sx: wide, sy: tall }), { tint: onGrey(tone), side: side < 0 ? [-FAR, 0] : [0, FAR] });
  }
  stage.used('ears', 'ear_size');
}

/** A pair of earrings, each hung from its own ear, or from the edge of a creature's head. */
function putEarrings(stage, picks, head, at, id) {
  if (picks.ears === 'No Ears') return;
  const { lobes, ears = [] } = STAGE_LAYERS[head.base], own = !picks.ears || picks.ears === 'Human', size = (own && FEATURE_SCALE[picks.ear_size]) || 1;
  const spots = lobes || ears.map(([x0, y0, x1, y1]) => [(x0 + x1 + (x1 - x0) * size) / 2, (y0 + y1 + (y1 - y0) * size) / 2]);
  spots.forEach(([x, y], right) => stage.add(id, at(x - (right ? LOBE[0] : -LOBE[0]), y - LOBE[1]), { side: right ? [0, FAR] : [-FAR, 0] }));
}

/** What is behind the head: half of a collar, or all of a flat one, so that the face, plaits and long ears lie over it; those, and on a frog everything it wears on its head. */
function drawBehind(stage, picks, tone, head, at, chin, hairTone) {
  const hat = hatOf(picks), behind = BEHIND.includes(creatureOf(head));
  if (picks.neck) stage.add(`neck-back/${slug(picks.neck)}`, at(0, chin - 300));
  if (FLAT_COLLARS.includes(picks.neck)) stage.add(`neck/${slug(picks.neck)}`, at(0, chin - 300));
  drawHair(stage, picks, head, at, hairTone, 'hair-hang');
  if (behind) { drawHair(stage, picks, head, at, hairTone); if (STAGE_LAYERS[hat]?.tuck) putHat(stage, picks, head, at); putHorns(stage, picks, head, at, tone); }
  if (!wingsBehind(picks)) putEars(stage, picks, head, at, tone);
}

function drawHead(stage, picks, tone, head, at) {
  const face = faceFor(picks);
  const layer = STAGE_LAYERS[head.id] || {};
  if (head.kind === 'being') { stage.add(head.id, at(), { trim: earsBehind(picks, head), brow: STAGE_LAYERS[hatOf(picks)]?.tuck && ownHairUnder(creatureOf(head), STAGE_LAYERS[hatOf(picks)].tuck, hatFit(head, hatOf(picks))) }); return { chin: layer.chin, at, places: null, face: null }; }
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
  const { at, places, chin } = drawn, eyes = places?.eyes || [-85, 0, 85, 0], eyeX = (eyes[0] + eyes[2]) / 2, eyeY = (eyes[1] + eyes[3]) / 2, low = chin / 300;
  const marks = { 'Glossy Cheeks': 'glossy-cheeks', 'Painted Blush': 'painted-blush', 'Huge Lashes': 'huge-lashes', 'Metallic Freckles': 'metallic-freckles', 'Beauty Mark Constellation': 'beauty-mark-constellation' };
  const mark = marks[picks.face_features];
  if (mark) { stage.add(`mark/${mark}`, at(eyeX, eyeY), { onHead: mark !== 'huge-lashes' }); stage.used('face_features'); }
  if (picks.chin_jaw === 'Cleft Chin' && head.kind !== 'being') { stage.add('mark/cleft-chin', at(0, chin - 30)); stage.used('chin_jaw'); }
  if (['Human', 'No Ears'].includes(picks.ears) && head.kind !== 'being') stage.used('ears');
  if (picks.ear_size && head.kind !== 'being') stage.used('ear_size');
  if (picks.accessories === 'Piercings' || picks.accessories === 'Cyber Markings') { stage.add(`face-wear/${slug(picks.accessories)}`, at(), { onHead: true }); stage.used('accessories'); }
  if (picks.accessories === 'Piercings') {
    const nose = places?.nose || NOSE;
    stage.add('face-wear/nose-rings', at(nose[0] - NOSE[0], nose[1] - NOSE[1]), { onHead: true });
    putEarrings(stage, picks, head, at, 'face-wear/hoops');
  }
  const behind = BEHIND.includes(creatureOf(head)), strands = () => { if (!behind) drawHair(stage, picks, head, at, hairTone); }, stands = STANDING_COLLARS.includes(picks.neck), phones = picks.headwear && !STAGE_LAYERS[hatOf(picks)]?.tuck;
  if (stands) strands(); // hair, plaits and long ears go down inside a collar that stands up, and lie over a flat one
  if (picks.neck === 'Bare') stage.used('neck');
  else if (picks.neck) { if (!FLAT_COLLARS.includes(picks.neck)) stage.add(`neck/${slug(picks.neck)}`, at(0, chin - 300)); stage.used('neck'); }
  if (picks.facial_hair === 'Clean Shaven') stage.used('facial_hair');
  else if (picks.facial_hair) { const lips = places?.lips; if (stage.add(`beard/${slug(picks.facial_hair)}`, at(lips ? lips[0] : 0, lips ? lips[1] - 200 : 0, { sy: low }), { tint: onGrey(hairTone, HAIR_GREY), onHead: picks.facial_hair === 'Stubble' })) stage.used('facial_hair'); }
  if (!stands) strands();
  const horns = hornPlace(picks, head);
  if (!behind && horns === 'over') putHorns(stage, picks, head, at, tone);
  const glasses = { Glasses: 'glasses', 'Round Glasses': 'round-glasses', Sunglasses: 'sunglasses', Jewellery: 'jewellery' }[picks.everyday_accessories];
  if (glasses) { stage.add(`face-wear/${glasses}`, at(glasses === 'jewellery' ? 0 : eyeX, glasses === 'jewellery' ? 0 : eyeY)); stage.used('everyday_accessories'); }
  if (glasses === 'jewellery') putEarrings(stage, picks, head, at, 'face-wear/earrings');
  const wear = { 'Tiny Sunglasses': 'tiny-sunglasses', 'Tiny Monocle': 'tiny-monocle', 'Chrome Brows': 'chrome-brows', 'Bug Head Mask': 'bug-head-mask', 'Geometric Veil': 'geometric-veil' }[picks.accessories];
  if (wear) { stage.add(`face-wear/${wear}`, at(eyeX, eyeY)); stage.used('accessories'); }
  if (picks.accessories === 'Object Jewellery') { stage.add('face-wear/object-jewellery', at(0, chin - 300)); stage.used('accessories'); }
  if (!behind || phones) putHat(stage, picks, head, at);
  if (horns === 'through') putHorns(stage, picks, head, at, tone);
}
/** Where hair ends, in the units of its picture: past everything, or inside a collar that stands all around the head. The right half of that line, from the outside to the middle. */
const floorOf = (picks, head, { x: wide, y: tall, down }) => IN_COLLAR[picks.neck]?.map(([x, y]) => [x / wide, (y + STAGE_LAYERS[head.base].chin - 300 - down) / tall]) || [[FAR, FAR]];
const bothHalves = (floor) => [...floor, ...floor.map(([x, y]) => [-x, y]).reverse()], above = (floor, top = [[-FAR, -FAR], [FAR, -FAR]]) => ({ clip: [...top, ...bothHalves(floor)] });
// Stubble is painted on the head. The other two are long on top with shaved sides: they are worn over stubble, and go down with a skull that is lower than `SITS_ON`.
const STUBBLE = 'Buzz Cut', OVER_STUBBLE = ['Undercut', 'Anvil Cut'], SITS_ON = -298;
// Where stubble grows on a creature, in the units of its picture: not up its antennae, and not on ears that stand on top of the head.
const DOME = [[-207, 0], [-207, -184], [-188, -270], [-122, -336], [0, -358], [122, -336], [188, -270], [212, -184], [212, 0]];
const BETWEEN_EARS = [[-200, 0], [-185, -120], [-60, -330], [-60, -377], [60, -377], [60, -330], [185, -120], [200, 0]], EARED = ['cat', 'dog', 'rodent', 'moth'];
/** A hairstyle in one colour, two halves or stripes. `from` is which of its pictures: what lies over the head; `hair-hang`, plaits that come from behind it; or `hair-back`, its dark inside, which fills the gap behind a head of another shape and hangs behind the neck. */
function drawHair(stage, picks, head, at, hairTone, from = 'hair') {
  // A colour picked before a style still shows hair, or the pick would seem to do nothing.
  const style = picks.hair || (picks.hair_color && (picks.gender === 'Female' ? 'Long Hair' : 'Short Hair')), id = style && `hair/${slug(style)}`, layer = STAGE_LAYERS[id];
  if (picks.hair) stage.used('hair');
  if (!layer || style === BALD) return;
  if (picks.hair_color) stage.used('hair_color');
  const creature = creatureOf(head), own = wigFit(head, layer), over = from === 'hair' && OVER_STUBBLE.includes(style), hat = hatOf(picks), { tuck } = STAGE_LAYERS[hat] || {};
  const covered = tuck || head.id === MUSHROOM;
  if (covered && from === 'hair' && (layer.spikes || (style === STUBBLE && tuck && BEHIND.includes(creature)))) return; // the hat hides it all
  if (over) drawHair(stage, { ...picks, hair: STUBBLE }, head, at, hairTone);
  const fit = over && !creature ? { ...own, down: Math.max(0, head.top - SITS_ON) } : own, grows = style === STUBBLE && creature ? { clip: EARED.includes(creature) ? BETWEEN_EARS : DOME } : {};
  const floor = floorOf(picks, head, fit), whole = IN_COLLAR[picks.neck] && style !== STUBBLE ? above(floor) : grows;
  const shown = covered && layer.spikes ? whole : head.id === MUSHROOM ? underCap(fit, floor) : tuck ? underHat(tuck, hatFit(head, hat), layer, fit, floor) : whole, onHead = style === STUBBLE && !BEHIND.includes(creature) ? { onHead: true } : {};
  const lock = (tone, side) => stage.add(id.replace('hair', from), putOn(at, fit), { tint: onGrey(tone, HAIR_GREY), ...shown, ...onHead, ...(side ? { side } : {}) });
  const stripes = { 'Split Color': SPLIT, 'Rainbow Stripe': RAINBOW }[picks.hair_color];
  if (stripes) for (const [hex, ...side] of stripes) lock(rgb(hex), side);
  else lock(hairTone);
}

const HELD = { accessories: ['Tiny Teacup', 'Tiny Handbag', 'Impossible Handbag'], distinctive_features: ['Tiny Microphone', 'Giant Comb', 'Pocket Weather Station', 'Sacred Stapler', 'Snack Sceptre', 'Miniature Chair', 'Impossible Handbag', 'Miniature Thermos', 'Miniature Cake'], everyday_accessories: ['Tote Bag'] };
const BODY_ART = { Tattoos: 'tattoos', Scarification: 'scarification', 'Symbols / Markings': 'symbols-markings' };
const TORSO = { everyday_accessories: { 'Everyday Bag': 'everyday-bag' }, distinctive_features: { 'Receipt Train': 'receipt-train' }, accessories: { 'Receipt Ribbons': 'receipt-ribbons' } };

const outfitOf = (picks) => (STAGE_LAYERS[`cloth/${slug(picks.wardrobe_style || '')}`] ? slug(picks.wardrobe_style) : 'modern-basics');
const GROUND = { x: 0, y: 0 };
function drawBody(stage, picks, tone, shape, outfit) {
  if (picks.wardrobe_style) stage.used('wardrobe_style');
  const others = otherLimbs(picks, outfit), art = BODY_ART[picks.accessories], skin = onGrey(tone), { warp, hands, feet } = shape;
  const sizes = (part, size, plain) => [0, 1].map((side) => (plain.some((one) => one.part === part && one.side === side) ? 1 : size));
  /** The clothes and the skin that they leave bare, or a part of them. Where a limb is taken out it has its plain size, because that is exactly what is taken out. */
  const dress = (how, plain = [], skinHow = how) => {
    const ends = limbEnds(outfit, sizes('arm', hands, plain), sizes('leg', feet, plain)), worn = { warp, ...(ends ? { ends } : {}), ...how };
    stage.add(`cloth/${outfit}`, GROUND, worn);
    stage.add(`bare/${outfit}`, GROUND, { ...worn, ...skinHow, tint: skin });
    if (art && stage.add(`ink/${art}-${outfit}`, GROUND, worn)) stage.used('accessories');
  };
  /** A built arm or leg over the character's own hand or shoe. */
  const build = (limb, how) => {
    if (keepsOwn(limb)) { const clip = ownPart(outfit, limb), xs = clip.map(([x]) => x), ys = clip.map(([, y]) => y); dress({ clip, crop: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }); }
    stage.add(limb.id, { ...GROUND, sx: limb.side ? 1 : -1 }, { warp, fit: fitOf(outfit, limb), ...how });
  };
  const built = (part) => others.filter((limb) => limb.id && limb.part === part), opened = (bare) => (others.length ? { clip: openedFor(outfit, others, bare) } : {});
  for (const leg of built('leg')) build(leg);
  dress(opened(false), others, opened(true));
  for (const arm of built('arm')) build(arm, { clip: belowSleeve(outfit, arm) });
  stage.used(...others.map(({ group }) => group), ...['left_arm', 'right_arm', 'left_leg', 'right_leg'].filter((group) => picks[group] === 'Normal'));
  const ownLeft = (part) => others.filter((limb) => limb.part === part && !keepsOwn(limb)).length < 2; // a size shows on the character's own hands and shoes only
  if (hands !== 1 && ownLeft('arm')) stage.used(shape.handGroup);
  if (feet !== 1 && ownLeft('leg') && showsShoes(outfit)) stage.used('foot_size'); // a long coat hides the shoes
  for (const [group, map] of Object.entries(TORSO)) if (map[picks[group]]) { stage.add(`torso/${map[picks[group]]}`, { x: 0, y: 150 }, { warp }); stage.used(group); }
}
function drawHeld(stage, picks, shape, outfit) {
  const kinds = [picks.right_arm, picks.left_arm], free = [0, 1].filter((side) => kinds[side] !== 'None');
  for (const group of ['distinctive_features', 'accessories', 'everyday_accessories']) {
    if (!HELD[group].includes(picks[group]) || !free.length) continue;
    const side = free.shift(), grip = kinds[side] === 'Prosthetic' ? hookOf(outfit, side) : gripOf(outfit, side, shape.hands), [x, y] = onStage(shape.warp, ...grip);
    stage.add(`prop/${slug(picks[group])}`, { x: side ? x : -x, y });
    stage.used(group);
  }
}

/** The outline of a neck that is narrower than the collar: from under the jaw it gets wider towards the two sides of the collar, each [x, y]. */
function flare([left, right], collar, low) {
  const side = ([x, y], [end, down]) => NECK_TURNS.map((t) => [x + (end - x) * t * t, y + (Math.max(down, y + 1) - y) * t]), [a, b] = [side(left, collar[0]), side(right, collar[1])];
  return [...a, [collar[0][0], low], [collar[1][0], low], ...b.reverse()];
}
/**
 * What is behind the clothes: the back of a hat and of long hair, and the neck, which fills the collar (`collar`, its left and right side, each [x, y]) and goes down to `low`. Inside a flat collar of its own the neck keeps its width and is behind the front of that.
 * The head in front then ends at its jaw, unless it hangs over the clothes or a collar that stands all around it hides where its neck ends.
 */
function behindBody(stage, picks, head, at, { layer, tone, hairTone, collar, low }) {
  const back = painter(), hat = hatOf(picks), i = stage.ops.findIndex((op) => op.id === layer.id && op.ear === undefined), own = stage.ops[i], plain = { ...own, trim: undefined, brow: undefined }, [x0, y0, x1, y1] = layer.neck, on = (x, y) => [own.px + x * own.sx, own.py + y * own.sy];
  if (hornPlace(picks, head) === 'behind') putHorns(back, picks, head, at);
  if (wingsBehind(picks)) putEars(back, picks, head, at, tone);
  stage.used(...back.seen);
  earsBehind(picks, head)?.forEach((_, ear, ears) => back.add(head.id, at(), { trim: ears, ear }));
  if (STAGE_LAYERS[hat]) back.add(backOf(hat), putOn(at, hatFit(head, hat)));
  drawHair(back, picks, head, at, hairTone, 'hair-back');
  const flat = FLAT_COLLARS.includes(picks.neck), { jaw } = layer, apart = jaw && !IN_COLLAR[picks.neck], top = apart ? Math.min(jaw[1], jaw[3]) : y0, under = jaw?.[5] ? NECK_SEAM : 0; // with hair beside it, the neck goes in a little way under that
  const [left, right] = (under ? [jaw[0] - under, jaw[2] + under] : [x0, x1]).map((x) => on(x, y1)), hairBeside = [[Math.min(left[0], collar[0][0]), collar[0][1]], [Math.max(right[0], collar[1][0]), collar[1][1]]];
  const sides = flat && jaw ? [left, right] : under ? hairBeside : collar, end = on(0, y1 + NECK_LONGER)[1], sx = (sides[1][0] - sides[0][0]) / (x1 - x0);
  const clip = apart && !flat && sx > own.sx ? { clip: flare([on(jaw[0] - under, top), on(jaw[2] + under, top)], sides, low) } : {}, neck = { ...plain, sx, px: sides[0][0] - x0 * sx, ...clip };
  const shaded = apart && sx < own.sx * WIDER_NECK; // the shadow of the chin is kept, unless the neck gets so much wider that the chin would show twice
  const from = on(0, shaded ? y0 : top)[1], parts = [{ ...neck, crop: [x0, y0, x1, y1], stretch: [from, Math.max(flat ? end : low, from + NECK_SEAM)] }];
  if (shaded) parts.push({ ...neck, crop: [x0, top, x1, y0 + NECK_SEAM], stretch: [on(0, top)[1], on(0, y0 + NECK_SEAM)[1]] });
  if (apart) {
    for (const [n, op] of stage.ops.entries()) if (n === i || op.id?.startsWith('face/')) { const t = own.sy / op.sy; stage.ops[n] = { ...op, jaw: [jaw[0], jaw[1] * t, jaw[2], jaw[3] * t, jaw[4] * t, ...jaw.slice(5)] }; }
  } else {
    if (IN_COLLAR[picks.neck] && head.kind === 'being') stage.ops[i] = { ...own, brow: undefined, ...above(floorOf(picks, head, { x: 1, y: 1, down: 0 }), own.brow) };
    if (jaw) stage.ops.splice(i, 0, { ...plain, crop: [x0, y0, x1, y1], stretch: [on(0, y0)[1], end] }); // down behind the front of that collar
  }
  if (!flat) return [...back.ops, ...parts];
  stage.ops.splice(stage.ops.findIndex((op) => op.id?.startsWith('neck-back/')) + 1, 0, ...parts);
  return back.ops;
}

/** Everything the painters need for these picks: the pictures in order, where the face and feet are, and `seen`, the groups the figure shows. */
export function oddlingStage(rawPicks) {
  const picks = Object.fromEntries(Object.entries(rawPicks || {}).filter(([, option]) => typeof option === 'string' && !(option in {}))); // a saved pick can hold anything, such as the name of something that every object has
  const stage = painter(), chosen = chooseHead(picks), layer = STAGE_LAYERS[chosen.id] || {}, base = chosen.id || `skull/${SKULL_OF_FACE[faceFor(picks)]}`, skull = STAGE_LAYERS[base], head = { ...chosen, base, top: skull.at[1] };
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
  const outfit = outfitOf(picks), shape = bodyShape(picks, outfit), H = headScale(picks);
  stage.used(...shape.groups);
  drawBody(stage, picks, tone, shape, outfit);
  const oval = picks.head_shape === 'Long Oval', wide = oval ? 0.88 : 1, tall = oval ? 1.16 : 1;
  if (oval) stage.used('head_shape');
  const origin = { x: 0, y: shape.down(CHIN_Y) - shape.neck - skull.chin * H * tall, wide, tall };
  const at = placer(origin, H);
  drawBehind(stage, picks, tone, head, at, skull.chin, hairTone);
  const drawn = drawHead(stage, picks, tone, head, at);
  const [x0, y0, x1, y1] = STAGE_LAYERS[`cloth/${outfit}`].collar, collar = [[x0 * shape.at(y0) - NECK_IN, shape.down(y0)], [x1 * shape.at(y1) + NECK_IN, shape.down(y1)]];
  stage.ops.unshift(...behindBody(stage, picks, head, at, { layer: { ...skull, id: base }, tone, hairTone, collar, low: shape.down(NECK_LOW) }));
  if (head.kind !== 'being') drawFace(stage, picks, tone, head, drawn, hairTone);
  drawWorn(stage, picks, tone, head, drawn, hairTone);
  drawHeld(stage, picks, shape, outfit);
  const face = [origin.x, origin.y + 40 * H];
  const bare = stage.ops.find((op) => op.id === base && op.ear === undefined && !op.stretch), ops = stage.ops.map(({ onHead, ...op }) => (onHead ? { ...op, on: bare } : op)); // face paint ends where the head does
  return { ops, seen: stage.seen, feet: shape.down(1000), headSize: H, face, chinY: origin.y + skull.chin * H * tall };
}
