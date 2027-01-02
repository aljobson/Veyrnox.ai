// The joins of the live Oddling figure: where one picture meets the next, nothing may float, show a gap or be cut off straight.
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { CHARACTER_GROUPS } from '../app/veyrnox/_lib/character.js';
import { oddlingStage } from '../app/veyrnox/_lib/oddlingStage.js';
import { onStage, stageSteps } from '../app/veyrnox/_lib/oddlingStageGeometry.js';
import { STAGE_LAYERS, stagePath } from '../app/veyrnox/_lib/oddlingStageLayers.js';
import { PLACES, along } from '../app/veyrnox/_lib/oddlingStageLimbs.js';

const HUMAN = { character_type: 'Human' };
const optionsOf = (id) => CHARACTER_GROUPS.find((group) => group.id === id).options.map(([value]) => value);
const CREATURES = optionsOf('character_type').filter((type) => type !== 'Human');
const OUTFITS = optionsOf('wardrobe_style');
const opsOf = (picks) => oddlingStage(picks).ops;
const idsOf = (picks) => opsOf(picks).map((op) => op.id || '');
const at = (ids, prefix) => ids.findIndex((id) => id.startsWith(prefix));
const read = {}; // each picture is read once
const pixelsOf = (id) => (read[id] ||= sharp(`public${stagePath(id)}`).ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
/** Asks, in the units of a picture, whether it is solid at a point, or has at least `least` of its colour there. */
const solidOf = async (id, least = 90) => {
  const { data, info } = await pixelsOf(id), [x, y, w, h] = STAGE_LAYERS[id].at;
  return (px, py) => { const column = Math.floor(((px - x) / w) * info.width), row = Math.floor(((py - y) / h) * info.height); return column >= 0 && column < info.width && row >= 0 && row < info.height && data[(row * info.width + column) * 4 + 3] > least; };
};
/** The separate areas of a picture where its alpha passes `test`: how many pixels each has, and whether it reaches the edge of the picture. */
const areasOf = async (id, test) => {
  const { data, info: { width, height } } = await pixelsOf(id), left = Array.from({ length: width * height }, (_, i) => test(data[i * 4 + 3])), areas = [];
  for (let start = 0; start < left.length; start++) {
    if (!left[start]) continue;
    const stack = [start], area = { size: 0, edge: false };
    left[start] = false;
    while (stack.length) { const i = stack.pop(), x = i % width; area.size++; area.edge ||= !x || x === width - 1 || i < width || i >= left.length - width; for (const next of [x ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) if (left[next]) { left[next] = false; stack.push(next); } }
    areas.push(area);
  }
  return areas;
};
/** Whether a point is inside an outline. */
const within = (outline, [x, y]) => outline.reduce((inside, [x1, y1], i) => { const [x0, y0] = outline.at(i - 1); return (y0 > y) !== (y1 > y) && x < x0 + ((x1 - x0) * (y - y0)) / (y1 - y0) ? !inside : inside; }, false);
/** Asks whether an operation paints something solid at a point of the stage. */
const painterOf = async (op) => {
  const { steps, place, clip } = stageSteps(op) || { steps: [] }, [left, top] = STAGE_LAYERS[op.id].at, solid = await solidOf(op.id), rows = {}; // no steps when the part that it keeps is empty
  for (const step of steps) for (let row = Math.floor(step[5] / 10); row <= (step[5] + step[7]) / 10; row++) (rows[row] ||= []).push(step); // by height, because a bent picture has very many
  return (X, Y) => {
    const [x, y] = place ? [(X - place.x) / place.sx, (Y - place.y) / place.sy] : [X, Y];
    return (rows[Math.floor(y / 10)] || []).some(([u, v, wide, high, tx, ty, w, h]) => x >= tx && x < tx + w && y >= ty && y < ty + h && solid(left + u + ((x - tx) / w) * wide, top + v + ((y - ty) / h) * high)) && (!clip || within(clip, [x, y]));
  };
};
/** The same for all the operations of some kinds together. */
const paintersOf = async (ops, kinds) => { const all = await Promise.all(ops.filter((op) => kinds.test(op.id || '')).map(painterOf)); return (x, y) => all.some((paints) => paints(x, y)); };
/** Where a point of an operation's own picture lands on the stage. */
const land = (op, x, y) => [op.px + x * op.sx, op.py + y * op.sy];

test('the back of a brim is behind the neck and the head, and its front is over them', () => {
  for (const headwear of ['Bucket Hat', 'Wide-Brim Hat']) {
    const ids = idsOf({ ...HUMAN, headwear }), [back, front] = [at(ids, 'hat-back/'), at(ids, 'hat/')];
    assert.ok(back >= 0 && back < at(ids, 'skull/') && front > ids.findLastIndex((id) => id.startsWith('skull/')), headwear);
  }
});

test('a collar that goes round the neck has the neck between its halves, and a flat one is under the face', () => {
  const wraps = optionsOf('neck').filter((neck) => idsOf({ ...HUMAN, neck }).some((id) => id.startsWith('neck-back/')));
  assert.ok(wraps.length >= 3, `only ${wraps.length} collars go round the neck`);
  for (const neck of wraps) for (const look of [HUMAN, { ...HUMAN, cheeks: 'Full Cheeks' }, { character_type: 'Mantis' }, { character_type: 'Elf' }]) {
    const ops = opsOf({ ...look, neck }), ids = ops.map((op) => op.id || ''), isHead = (id) => /^(skull|being)\//.test(id), name = `${neck} on ${JSON.stringify(look)}`;
    const [back, front] = [at(ids, 'neck-back/'), at(ids, 'neck/')], throat = ops.findIndex((op, i) => i > back && op.stretch && isHead(op.id)), face = ids.findLastIndex(isHead);
    assert.ok(back >= 0 && back < throat && throat < front, `${name}: the neck is not inside it`);
    assert.equal(front < face, neck !== 'Tower Collar', `${name}: the face is on the wrong side of it`);
  }
});

test('hair never shows above the edge of a hat, and is left whole under headphones', () => {
  for (const headwear of optionsOf('headwear')) for (const hair of ['Afro', 'Long Hair', 'Short Hair']) {
    const ops = opsOf({ ...HUMAN, headwear, hair }), strands = ops.filter((op) => op.id?.startsWith('hair/')), hat = ops.find((op) => op.id?.startsWith('hat/')), { tuck } = STAGE_LAYERS[hat.id];
    assert.ok(strands.length, `${headwear}, ${hair}: no hair`);
    if (!tuck) { assert.ok(strands.every((op) => !op.clip), `${headwear} cuts ${hair}`); continue; }
    const brim = Math.min(...tuck.map(([x, y]) => land(hat, x, y)[1]));
    for (const op of strands) assert.ok(Math.min(...stageSteps(op).clip.map(([x, y]) => land(op, x, y)[1])) > brim - 12 * op.sy, `${hair} sticks out of ${headwear}`);
  }
});

const BRIMS = ['Wide-Brim Hat', 'Bucket Hat'], HATS = [...BRIMS, 'Baseball Cap', 'Beanie'], SHARPEST = 45; // degrees
test('hair comes out from under a hat in a curve that meets its own outline without a corner', async () => {
  for (const headwear of HATS) for (const hair of ['Sharp Bob', 'Long Hair', 'Afro', 'Sphere Cut', 'Pigtails', 'Wedge Cut', 'Cube Cut', 'Monumental Hair']) {
    const ops = opsOf({ ...HUMAN, headwear, hair }), op = ops.find(({ id }) => id?.startsWith('hair/')), hat = ops.find(({ id }) => id?.startsWith('hat/')), [left, top, wide, high] = STAGE_LAYERS[op.id].at, solid = await solidOf(op.id, 120);
    for (const side of [-1, 1]) {
      const [, brim] = land(hat, ...STAGE_LAYERS[hat.id].tuck.at(side < 0 ? 0 : -1)), from = (brim - op.py) / op.sy;
      const edge = (y, seen) => { for (let x = Math.ceil(Math.max(-left, left + wide)); x > 0; x--) if (solid(side * x, y) && (!seen || within(op.clip, [side * x, y]))) return x; return 0; };
      let meets = from + 6; while (meets < top + high && edge(meets, false) - edge(meets, true) > 1.5) meets += 2;
      assert.ok(meets < top + high - 14, `${hair} never gets its own width under ${headwear}`);
      const turn = Math.atan((edge(meets - 2, true) - edge(meets - 14, true)) / 12) - Math.atan((edge(meets + 14, false) - edge(meets + 2, false)) / 12);
      assert.ok((turn * 180) / Math.PI <= SHARPEST, `${hair} has a corner of ${Math.round((turn * 180) / Math.PI)} degrees beside ${headwear}`);
    }
  }
});

test('ears that stand up are wholly behind a hat with a brim', async () => {
  for (const headwear of BRIMS) for (const look of [{ character_type: 'Cat' }, { character_type: 'Moth' }, { character_type: 'Rodent' }, { ...HUMAN, ears: 'Wing Ears' }]) {
    const ops = opsOf({ ...look, headwear }), name = `${JSON.stringify(look)} in ${headwear}`, isEar = (op) => op.ear !== undefined || op.id?.startsWith('ears/');
    const ears = ops.filter(isEar), brim = at(ops.map((op) => op.id || ''), 'hat-back/'), head = await paintersOf(ops.slice(brim).filter((op) => !isEar(op)), /^(being|skull)\//), ear = await paintersOf(ears, /./);
    assert.ok(ears.length === 2 && ears.every((op) => ops.indexOf(op) < brim), `${name}: an ear is in front of the brim`);
    let seen = 0, twice = 0;
    for (let x = -260; x <= 260; x += 4) for (let y = -160; y <= 140; y += 4) if (ear(x, y)) { seen++; if (head(x, y)) twice++; }
    assert.ok(seen > 60 && twice < seen * 0.35, `${name}: the head in front still has its ears (${twice} of ${seen})`);
  }
});

test('an elf keeps her whole ears under a hat, and her own hair shows nowhere beside it above its edge', async () => {
  const headOf = async (ops) => painterOf(ops.findLast((op) => op.id === 'being/elf' && !op.stretch)), bare = await headOf(opsOf({ character_type: 'Elf' }));
  for (const headwear of [...BRIMS, 'Baseball Cap']) for (const neck of [undefined, 'Tower Collar']) { // a beanie comes down past her ears
    const ops = opsOf({ character_type: 'Elf', headwear, ...(neck && { neck }) }), op = ops.findLast(({ id, stretch }) => id === 'being/elf' && !stretch), hat = ops.find(({ id }) => id?.startsWith('hat/')), head = await painterOf(op), over = await painterOf(hat);
    const [side, edge] = land(hat, ...STAGE_LAYERS[hat.id].tuck[0]), lost = [], above = [];
    for (let x = -460; x <= 460; x += 4) for (let y = -320; y <= 130; y += 4) {
      const spot = land(op, x, y), isEar = Math.abs(x) > 256;
      if (isEar && bare(...spot) && !head(...spot)) lost.push([x, y]);
      if (!isEar && Math.abs(spot[0]) > Math.abs(side) && spot[1] < edge - 3 && head(...spot) && !over(...spot)) above.push([x, y]);
    }
    assert.deepEqual([lost.slice(0, 3), above.slice(0, 3)], [[], []], `${headwear}, ${neck}: ${lost.length} points of her ears are gone and ${above.length} of her hair stick up`);
  }
});

test('the neck fills the collar of every outfit, behind the clothes, and the head in front ends at its jaw', () => {
  const looks = [HUMAN, { ...HUMAN, body_type: 'Hyper-Muscular' }, { ...HUMAN, body_type: 'Very Skinny', neck_size: 'Extra Large' }, { ...HUMAN, head_size: 'Extra Large', exaggeration: 'Extreme' }, { character_type: 'Mantis' }, { character_type: 'Moth' }, { ...HUMAN, age: 'Child 7-9' }];
  for (const wardrobe_style of OUTFITS) for (const look of looks) {
    const ops = opsOf({ ...look, wardrobe_style }), name = `${wardrobe_style} on ${JSON.stringify(look)}`, cloth = ops.findIndex((op) => op.id?.startsWith('cloth/')), { collar: [x0, y0, x1, y1] } = STAGE_LAYERS[ops[cloth].id];
    const necks = ops.slice(0, cloth).filter((op) => op.stretch), widthAt = (y) => { const warp = ops[cloth].warp, i = warp.findIndex((row) => row[0] >= y), [a, b] = [warp[i - 1], warp[i]]; return a[1] + ((b[1] - a[1]) * (y - a[0])) / (b[0] - a[0]); };
    assert.ok(necks.length, `${name}: no neck behind the clothes`);
    for (const neck of necks) { const [[, , , , x, , w]] = stageSteps(neck).steps; assert.ok(x < x0 * widthAt(y0) && x + w > x1 * widthAt(y1), `${name}: a gap beside the neck`); }
    assert.ok(Math.min(...necks.map((op) => op.stretch[0])) < 130 && Math.max(...necks.map((op) => op.stretch[1])) > 170, `${name}: the neck is too short`);
    assert.ok(ops.slice(cloth).some((op) => op.jaw) && !ops.slice(0, cloth).some((op) => op.jaw), `${name}: the head in front keeps its own neck`);
  }
});

test('hair leaves the eyes of every creature free, unless it covers the eyes of a person too', () => {
  for (const character_type of CREATURES) for (const hair of optionsOf('hair').filter((style) => STAGE_LAYERS[`hair/${style.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`]?.open)) {
    const stage = oddlingStage({ character_type, hair }), head = stage.ops.findLastIndex((op) => op.id?.startsWith('being/')), op = stage.ops.slice(head).find((one) => one.id?.startsWith('hair/'));
    if (!op) continue; // on a frog it is behind the head
    const eyeLine = stage.ops[head].py, [, fringe] = land(op, 0, STAGE_LAYERS[op.id].fringe);
    assert.ok(fringe < eyeLine, `${hair} covers the eyes of ${character_type}`);
  }
});

test('on a mushroom, hair and headphones start under the cap and a hat sits on it', () => {
  const look = { character_type: 'Fungus' }, edge = (op) => Math.min(...op.clip.map(([x, y]) => land(op, x, y)[1])), low = (ops) => ops.find((op) => op.id === 'being/fungus').py - 75 * ops.find((op) => op.id === 'being/fungus').sy;
  for (const picks of [{ hair: 'Afro' }, { hair: 'Long Hair' }, { headwear: 'Headphones' }]) { const ops = opsOf({ ...look, ...picks }); for (const op of ops.filter(({ id }) => /^(hair|hat)\//.test(id))) assert.ok(edge(op) >= low(ops), `${op.id} shows above the cap`); }
  const hatted = opsOf({ ...look, headwear: 'Beanie' }), hat = hatted.find((op) => op.id === 'hat/beanie');
  assert.ok(land(hat, 0, Math.min(...STAGE_LAYERS[hat.id].tuck.map((p) => p[1])))[1] < low(hatted), 'the beanie is pulled over the face');
});

test('ears of another size join the head along the same line as its own ears', () => {
  for (const ear_size of ['Small', 'Large', 'Extra Large']) {
    const heads = opsOf({ ...HUMAN, ear_size }).filter((op) => op.trim), ears = heads.filter((op) => op.ear !== undefined), [face] = heads.filter((op) => op.ear === undefined);
    assert.deepEqual(ears.map((op) => op.ear), [0, 1], ear_size);
    for (const op of ears) {
      const [x0, y0, x1, y1] = op.trim[op.ear], own = land(face, (x0 + x1) / 2, (y0 + y1) / 2), moved = land(op, (x0 + x1) / 2, (y0 + y1) / 2);
      assert.ok(Math.hypot(own[0] - moved[0], own[1] - moved[1]) < 0.5, `${ear_size}: an ear has moved off the head`);
      const inside = stageSteps(op).clip.map(([x]) => x); assert.ok(op.ear ? Math.min(...inside) < Math.min(x0, x1) : Math.max(...inside) > Math.max(x0, x1), `${ear_size}: an ear does not reach behind the head`);
    }
  }
});

const BUILDS = [{ body_type: 'Barrel' }, { body_type: 'Hyper-Muscular', proportions: 'Wide Shoulders' }, { body_type: 'Very Skinny', height: 'Very Tall' }], LIMBS = [{ arm_size: 'Extra Large' }, { arm_size: 'Extra Large', hand_size: 'Small' }, { arm_size: 'Small', hand_size: 'Extra Large' }, { hand_size: 'Extra Large', foot_size: 'Extra Large' }, { foot_size: 'Small' }];
const BENDS = OUTFITS.flatMap((wardrobe_style) => [...BUILDS, ...LIMBS].map((look) => ({ name: `${wardrobe_style} with ${JSON.stringify(look)}`, op: opsOf({ ...HUMAN, wardrobe_style, ...look }).find((op) => op.id?.startsWith('cloth/')) })));
const BUILT = ['Cute Prosthetic', 'Robotic', 'Mechanical', 'Prosthetic']; // the kinds of arm and leg that are not the character's own
const ARMS = OUTFITS.flatMap((wardrobe_style) => BUILT.map((kind) => ({ name: `${kind} arm with ${wardrobe_style}`, op: opsOf({ ...HUMAN, wardrobe_style, left_arm: kind }).find((op) => op.id?.startsWith('limb/')), most: 0.5 })));
/** The strips of a bent picture from top to bottom: [source y, source height, its pieces from left to right as [source x, source width, x, width, y, height]]. */
function stripsOf(part) {
  const rows = new Map();
  for (const [sx, sy, sw, sh, x, y, w, h] of part.steps) rows.set(sy, [sh, [...(rows.get(sy)?.[1] || []), [sx, sw, x, w, y, h]]]);
  return [...rows].map(([sy, [sh, pieces]]) => [sy, sh, pieces.sort((a, b) => a[0] - b[0])]).sort((a, b) => a[0] - b[0]);
}

test('a head whose own ears are taken off keeps no row of a lobe', async () => {
  for (const [id, { at: box, ears }] of Object.entries(STAGE_LAYERS)) {
    if (!ears) continue;
    const seen = await solidOf(id, 12), [x, y, w, h] = box, { clip } = stageSteps({ id, x, y, w, h, px: 0, py: 0, sx: 1, sy: 1, trim: ears });
    for (const [side, [, , end, low]] of ears.entries()) for (let out = 4; out < 40; out += 2) for (let down = -2; down < 8; down += 0.5) {
      const point = [end + (side ? out : -out), low + down];
      assert.ok(!seen(...point) || !within(clip, point), `${id}: something is left at ${point}`);
    }
  }
});

test('a picture that is bent to the body has no gaps: each strip starts where the one above it ends', () => {
  for (const { name, op } of [...BENDS, ...ARMS]) {
    const part = stageSteps(op), strips = stripsOf(part);
    assert.ok(part.bent && strips.length > 20, name);
    for (const [i, [sy, , pieces]] of strips.entries()) {
      if (!i) continue;
      const [above, high, over] = strips[i - 1];
      assert.ok(Math.abs(above + high - sy) < 1e-6, `${name}: a gap in the picture at ${sy}`);
      if (pieces.length === over.length) pieces.forEach((piece, k) => assert.ok(Math.abs(over[k][4] + over[k][5] - piece[4]) < 0.01, `${name}: strips do not meet at ${sy}`));
    }
  }
});

test('clothes, arms and hands of any size keep a smooth outline: no edge jumps sideways from one strip to the next', async () => {
  const seen = {};
  const see = (id) => (seen[id] ||= sharp(new URL(`../public${stagePath(id)}`, import.meta.url).pathname).ensureAlpha().extractChannel(3).raw().toBuffer());
  const land = (pieces, x) => { const [sx, sw, to, w] = pieces.find((one) => x <= one[0] + one[1] + 1e-6); return to + ((x - sx) * w) / sw; };
  for (const { name, op, most = 2 } of [...BENDS, ...ARMS]) { // `most` is in stage units, of the 1000 that a figure is tall
    const alpha = await see(op.id), [, , wide, high] = STAGE_LAYERS[op.id].at, strips = stripsOf(stageSteps(op));
    for (let i = 1; i < strips.length; i++) {
      const row = Math.min(high - 1, Math.round(strips[i][0])) * wide, rise = Math.max(strips[i][2][0][5], strips[i - 1][2][0][5]);
      for (let x = 1; x < wide; x++) {
        if (alpha[row + x] > 128 === alpha[row + x - 1] > 128) continue; // not an edge
        const run = Math.abs(land(strips[i][2], x) - land(strips[i - 1][2], x)), out = (run * rise) / Math.hypot(run, rise); // how far the corner of such a stair is from a straight line
        assert.ok(out < most, `${name}: an edge jumps ${run.toFixed(1)} at ${x}, ${strips[i][0].toFixed(0)}`);
      }
    }
  }
});

test('a thing that is held is in the hand, whatever the outfit, the build, the size of the hand or the kind of arm', async () => {
  const held = { distinctive_features: 'Miniature Thermos', accessories: 'Tiny Teacup' };
  const looks = OUTFITS.flatMap((wardrobe_style) => [{}, { proportions: 'Huge Hands' }, { proportions: 'Tiny Hands' }, { body_type: 'Fat' }, { body_type: 'Very Skinny', height: 'Very Short' }, ...BUILT.map((kind) => ({ right_arm: kind, left_arm: kind }))].map((look) => ({ ...look, wardrobe_style })));
  for (const look of looks) {
    const ops = opsOf({ ...HUMAN, ...look, ...held }), things = ops.filter((op) => op.id?.startsWith('prop/')), hand = await paintersOf(ops, look.left_arm === 'Prosthetic' ? /^limb\/arm/ : /^bare\//);
    assert.equal(things.length, 2);
    for (const { id, px, py } of things) assert.ok(hand(px, py), `${JSON.stringify(look)}: ${id} is not in a hand`);
  }
});

/** The limbs of an outfit, each with the two picks that it takes: its pick, its side of the picture, and [height, middle] on the way down. */
const limbsOf = (outfit) => [0, 1].flatMap((side) => {
  const { arms, legs } = PLACES[outfit], [, [inner, outer], [wrist, a, b]] = arms[side], sleeve = (inner + outer) / 2, name = side ? 'left' : 'right', sign = side ? 1 : -1;
  const arm = (y) => sign * (sleeve + (((a + b) / 2 - sleeve) * (y - 276)) / (wrist - 276)), leg = (y) => (sign * along(legs[side], y).reduce((sum, x) => sum + x)) / 2;
  return [{ pick: `${name}_arm`, side, sign, middle: arm, ends: [250, 340], own: [wrist + 16, wrist + 34] }, ...(legs ? [{ pick: `${name}_leg`, side, sign, middle: leg, ends: [620, 740], own: [984, 992] }] : [])];
});
const span = ([from, to], step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);

test('an arm or a leg that is taken off leaves the other limbs, and the clothes beside it, as they were', async () => {
  for (const wardrobe_style of OUTFITS) {
    const whole = opsOf({ ...HUMAN, wardrobe_style }), outfit = whole.find((op) => op.id?.startsWith('cloth/')).id.split('/')[1], limbs = limbsOf(outfit), before = await paintersOf(whole, /^(cloth|bare)\//);
    for (const gone of limbs) {
      const after = await paintersOf(opsOf({ ...HUMAN, wardrobe_style, [gone.pick]: 'None' }), /^(cloth|bare)\//), name = `${wardrobe_style} without the ${gone.pick}`;
      for (const limb of limbs) for (const y of span([limb.ends[1], limb.ends[1] + 80], 10)) assert.equal(after(limb.middle(y), y), limb !== gone && before(limb.middle(y), y), `${name}: ${limb.pick} at ${y}`);
      if (!gone.pick.endsWith('arm')) continue;
      for (const y of span([320, 600], 4)) { const x = gone.sign * (along(PLACES[outfit].arms[gone.side][0], y)[0] - 5); assert.equal(after(x, y), before(x, y), `${name}: the clothes at ${Math.round(x)}, ${y}`); }
    }
  }
});

test('without legs nothing is left of the trousers and the shoes', async () => {
  for (const wardrobe_style of OUTFITS) {
    const ops = opsOf({ ...HUMAN, wardrobe_style, right_leg: 'None', left_leg: 'None' }), outfit = ops.find((op) => op.id?.startsWith('cloth/')).id.split('/')[1], { legs, beside } = PLACES[outfit], left = await paintersOf(ops, /^(cloth|bare)\//);
    if (!legs || beside) continue; // a long skirt hides the legs, and what hangs beside them stays
    for (const y of span([690, 1000], 5)) for (const x of span([-160, 160], 2)) assert.ok(!left(x, y), `${wardrobe_style}: something is left at ${x}, ${y}`);
  }
});

test('a built arm hangs from the end of its sleeve, a built leg comes out of the trousers, and neither leaves a gap', async () => {
  for (const wardrobe_style of OUTFITS) for (const kind of BUILT) for (const build of [{}, { body_type: 'Fat' }, { body_type: 'Very Skinny', height: 'Very Short' }]) {
    const ops = opsOf({ ...HUMAN, wardrobe_style, ...build, right_arm: kind, left_arm: kind, right_leg: kind, left_leg: kind }), ids = ops.map((op) => op.id || ''), clothes = ops.findIndex((op) => op.id?.startsWith('cloth/') && !op.crop), outfit = ids[clothes].split('/')[1], name = `${wardrobe_style}, ${kind}, ${JSON.stringify(build)}`;
    const on = (paints) => (x, y) => paints(...onStage(ops[clothes].warp, x, y)), shown = on(await paintersOf(ops, /^(cloth|bare|limb)\//)), own = on(await paintersOf(ops, /^(cloth|bare)\//));
    for (const { pick, middle, ends, own: part } of limbsOf(outfit)) {
      const places = ids.flatMap((id, i) => (id.startsWith(`limb/${pick.split('_')[1]}-`) ? [i] : []));
      assert.ok(places.length === 2 && places.every((i) => i > clothes === pick.endsWith('arm')), `${name}: ${pick} is on the wrong side of the clothes`);
      for (const y of span(ends, 1)) assert.ok(span(pick.endsWith('arm') ? [-12, 12] : [-36, 36], 3).some((x) => shown(middle(y) + x, y)), `${name}: a gap in the ${pick} at ${y}`); // a rod is thinner than an arm, and the top of a leg can be an open frame
      const keeps = kind !== 'Prosthetic' && (pick.endsWith('arm') || kind === 'Cute Prosthetic');
      assert.equal(span(part, 2).some((y) => span([-20, 20], 4).some((x) => own(middle(y) + x, y))), keeps, `${name}: ${pick} ${keeps ? 'has lost its own hand or shoe' : 'still has a hand or a shoe'}`);
    }
  }
});

test('an arm that is not there holds nothing', () => {
  const held = { distinctive_features: 'Snack Sceptre', accessories: 'Tiny Teacup' }, thingsOf = (picks) => opsOf({ ...HUMAN, ...held, ...picks }).filter((op) => op.id?.startsWith('prop/'));
  assert.deepEqual(thingsOf({ right_arm: 'None' }).map((op) => [op.id, op.px > 0]), [['prop/snack-sceptre', true]]); // the hand on the right of the picture
  assert.deepEqual(thingsOf({ right_arm: 'None', left_arm: 'None' }), []);
});

test('the dark inside of long hair hangs behind the neck and the clothes', () => {
  const styles = optionsOf('hair').filter((hair) => idsOf({ ...HUMAN, hair }).some((id) => id.startsWith('hair-back/')));
  assert.ok(styles.length > 10, `only ${styles.length} styles have an inside`);
  for (const hair of styles) { const ops = opsOf({ ...HUMAN, hair }), inside = ops.findIndex((op) => op.id?.startsWith('hair-back/')); assert.ok(inside < ops.findIndex((op) => op.stretch) && inside < ops.findIndex((op) => op.id?.startsWith('cloth/')), hair); }
});

test('a head in front ends at its jaw, but the hair beside the neck of an elf stays', () => {
  const headOf = (picks) => stageSteps(opsOf(picks).find((op) => op.jaw)).clip, beside = [170, 330], under = [0, 380];
  assert.ok(within(headOf({ character_type: 'Elf' }), beside) && !within(headOf({ character_type: 'Elf' }), under));
  assert.ok(!within(headOf(HUMAN), beside) && !within(headOf(HUMAN), under));
});

test('stubble ends where the head does, whatever its shape, and the styles with shaved sides are worn over it', () => {
  for (const head_shape of optionsOf('head_shape')) for (const hair of ['Undercut', 'Anvil Cut']) {
    const ops = opsOf({ ...HUMAN, head_shape, hair }), long = ops.findIndex((op) => op.id === `hair/${hair === 'Undercut' ? 'undercut' : 'anvil-cut'}`), stubble = ops[long - 1], head = ops.find((op) => op.id?.startsWith('skull/') && !op.stretch);
    assert.equal(stubble.id, 'hair/buzz-cut', `${hair} on ${head_shape}`);
    assert.equal(stubble.on?.id, head.id, `${head_shape}: the stubble is not painted on the head`);
    const [x, y, w, h] = STAGE_LAYERS[ops[long].id].at, end = land(ops[long], x + w / 2, y + h)[1], top = land(head, 0, STAGE_LAYERS[head.id].at[1])[1];
    assert.ok(end > top + 20 * head.sy, `${hair} floats above ${head_shape}`);
  }
});

test('plaits that come from behind the head lie over the clothes and under the head', () => {
  const ids = idsOf({ ...HUMAN, hair: 'Cornrows' }), plaits = at(ids, 'hair-hang/');
  assert.ok(plaits > at(ids, 'cloth/') && plaits < ids.findLastIndex((id) => id.startsWith('skull/')) && at(ids, 'hair/') > plaits);
});

test('face paint and piercings show only where the head is, and lashes may stick out', () => {
  const marks = [...optionsOf('face_features').filter((one) => one !== 'Huge Lashes').map((face_features) => ({ face_features })), { accessories: 'Piercings' }, { accessories: 'Cyber Markings' }, { facial_hair: 'Stubble' }];
  for (const head of [HUMAN, { ...HUMAN, head_shape: 'Heart' }, { character_type: 'Mantis' }, { character_type: 'Amphibian' }]) for (const look of marks) {
    const ops = opsOf({ ...head, ...look }).filter((op) => /^(mark|face-wear|beard)\//.test(op.id || '') && !/hoops$/.test(op.id)), name = JSON.stringify({ ...head, ...look });
    for (const op of ops) { const { on, steps } = stageSteps(op); assert.ok(/^(being|skull|skin|shape|child)\//.test(on.id) && on.steps.length === 1 && steps.length === 1, name); }
  }
  assert.ok(!opsOf({ ...HUMAN, face_features: 'Huge Lashes' }).some((op) => op.on));
});

/** Enough of a canvas for the website painter: whole pixels, each with the first letter of the picture seen there. Pictures are solid. */
function pixelCanvas() {
  const canvas = { width: 6, height: 6, seen: [] }, held = [], nothing = () => {};
  let path = [], outline = null;
  const pen = {
    canvas, globalCompositeOperation: 'source-over', setTransform: nothing, translate: nothing, rotate: nothing, scale: nothing, fillRect: nothing, createRadialGradient: () => ({ addColorStop: nothing }),
    clearRect: () => { canvas.seen = Array(canvas.width * canvas.height).fill('.'); },
    save: () => held.push(outline), restore: () => { outline = held.pop(); }, beginPath: () => { path = []; }, lineTo: (...point) => path.push(point), clip: () => { outline = path; },
    drawImage: (from, ...to) => {
      const [x, y, w, h] = to.length > 2 ? to.slice(-4) : [0, 0, canvas.width, canvas.height];
      canvas.seen = canvas.seen.map((was, i) => {
        const px = (i % canvas.width) + 0.5, py = Math.floor(i / canvas.width) + 0.5;
        if (outline && !within(outline, [px, py])) return was;
        const now = px < x || px > x + w || py < y || py > y + h ? '.' : from.seen ? from.seen[i] : from.name[0];
        return { 'source-over': now === '.' ? was : now, 'source-in': was === '.' ? was : now, 'destination-in': now === '.' ? now : was }[pen.globalCompositeOperation];
      });
    },
  };
  return Object.assign(canvas, { getContext: () => pen });
}

test('on the website, what is painted on the head covers nothing else, not even when its picture did not load', async () => {
  globalThis.document = { createElement: pixelCanvas };
  const { paintStage } = await import('../app/veyrnox/_lib/oddlingStagePaint.js'), part = (id, ...box) => ({ id, steps: [[0, 0, 1, 1, ...box]] });
  const face = part('face', 1, 0, 4, 6), beard = part('beard', 0, 4, 6, 2), stubble = { ...part('stubble', 0, 0, 6, 6), clip: [[0, 0], [6, 0], [6, 2], [0, 2]], on: face };
  const paint = (lost) => { const figure = pixelCanvas(), images = new Map(['face', 'beard', 'stubble'].map((name) => [name, name === lost ? null : { name }])); paintStage(figure, { stage: { feet: 6 }, parts: [face, beard, stubble], images }, [0, 0, 6, 6]); return figure.seen.join('').match(/.{6}/g); };
  assert.deepEqual(paint(), ['.ssss.', '.ssss.', '.ffff.', '.ffff.', 'bbbbbb', 'bbbbbb']);
  assert.deepEqual(paint('stubble'), ['.ffff.', '.ffff.', '.ffff.', '.ffff.', 'bbbbbb', 'bbbbbb']);
});

test('a beard has no pinholes and no loose pieces: its only opening is the mouth', async () => {
  for (const [id, openings] of Object.entries({ 'full-beard': 1, goatee: 0, 'giant-moustache': 0, 'pencil-moustache': 0, 'forked-beard': 1, 'beard-cube': 1, 'single-chin-curl': 0 })) {
    const pieces = (await areasOf(`beard/${id}`, (alpha) => alpha > 128)).filter(({ size }) => size > 40), holes = (await areasOf(`beard/${id}`, (alpha) => alpha <= 128)).filter(({ size, edge }) => !edge && size > 60);
    assert.deepEqual([pieces.length, holes.length], [1, openings], id);
  }
});

test('a hand or shoe size counts as shown only while the character has a hand or shoe of its own', () => {
  for (const [group, [left, right], without, withOwn] of [['hand_size', ['left_arm', 'right_arm'], 'None', 'Robotic'], ['foot_size', ['left_leg', 'right_leg'], 'Robotic', 'Cute Prosthetic']]) {
    const shown = (picks) => oddlingStage({ ...HUMAN, [group]: 'Large', ...picks }).seen.has(group);
    assert.deepEqual([shown({ [left]: without, [right]: without }), shown({ [left]: without }), shown({ [left]: withOwn, [right]: withOwn })], [false, true, true], group);
  }
});

test('big horns come out from behind a hat and small ones up through it', () => {
  for (const headwear of ['Bucket Hat', 'Wide-Brim Hat', 'Baseball Cap', 'Beanie']) {
    const order = (horns) => { const ids = idsOf({ ...HUMAN, headwear, horns }); return [at(ids, 'horns/'), at(ids, 'cloth/'), at(ids, 'hat/')]; };
    for (const horns of ['Big Horns', 'Antlers']) { const [horn, cloth] = order(horns); assert.ok(horn >= 0 && horn < cloth, `${horns}, ${headwear}`); }
    const [small, , hat] = order('Small Horns'); assert.ok(small > hat, headwear);
  }
});

test('every spike from behind the head has a root there, and a hat cuts none of them in two', async () => {
  const pieces = (await areasOf('hair-back/spines', (alpha) => alpha > 90)).map(({ size }) => size).filter((size) => size > 40); // the spikes of one side meet behind the head and are one piece; one that floats is a piece of its own
  assert.ok(pieces.length <= 2, `pieces of ${pieces} pixels`);
  for (const look of [...optionsOf('headwear').filter((hat) => STAGE_LAYERS[`hat/${hat.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`].tuck).map((headwear) => ({ ...HUMAN, headwear })), { character_type: 'Fungus' }]) {
    const spikes = opsOf({ ...look, hair: 'Spines' }).filter((op) => /^hair/.test(op.id));
    assert.deepEqual(spikes.map((op) => [op.id, op.clip, op.top]), [['hair-back/spines', undefined, undefined]], JSON.stringify(look));
  }
});

test('long ears, plaits and the lengths of a mullet lie over a flat collar, and go down inside one that stands up', () => {
  const worn = { 'ears/wing-ears': { ears: 'Wing Ears', ear_size: 'Large' }, 'hair-hang/cornrows': { hair: 'Cornrows' }, 'hair-hang/mullet': { hair: 'Mullet' } };
  for (const look of [HUMAN, { ...HUMAN, head_shape: 'Square' }, { character_type: 'Mantis' }]) for (const neck of ['Ruff', 'Feather Halo', 'Tower Collar']) for (const [part, picks] of Object.entries(worn)) {
    const ids = idsOf({ ...look, ...picks, neck }), front = at(ids, 'neck/'), places = ids.flatMap((id, i) => (id === part ? [i] : [])), name = `${part}, ${neck}, ${JSON.stringify(look)}`;
    assert.ok(places.length, `${name}: not drawn`);
    assert.ok(places.every((i) => (i > front) === (neck !== 'Tower Collar')), name);
  }
});

test('hair and wide heads that go down inside the tall collar do not come out under it', async () => {
  const id = 'neck/tower-collar', collar = await solidOf(id), [, top, , tall] = STAGE_LAYERS[id].at;
  const footAt = (x) => { for (let y = top + tall; y > top; y -= 4) if (collar(x, y)) return y; return top; };
  const hairy = ['Long Hair', 'Braids', 'Cornrows', 'Mullet', 'Pigtails'].flatMap((hair) => [HUMAN, { ...HUMAN, headwear: 'Beanie' }, { character_type: 'Mantis' }, { character_type: 'Mantis', headwear: 'Beanie' }, { character_type: 'Fungus' }].map((look) => ({ ...look, hair })));
  for (const look of [...hairy, { character_type: 'Reptile' }, { character_type: 'Octopus' }]) {
    const ops = opsOf({ ...look, neck: 'Tower Collar' }), front = ops.find((op) => op.id === id);
    for (const op of ops.filter((each) => /^(hair(-hang|-back)?|being)\//.test(each.id) && !each.stretch)) {
      const solid = await solidOf(op.id), { clip } = stageSteps(op), [x0, y0, w, h] = STAGE_LAYERS[op.id].at;
      for (let x = x0; x < x0 + w; x += 9) for (let y = y0; y < y0 + h; y += 9) {
        if (!solid(x, y) || (clip && !within(clip, [x, y]))) continue;
        const [px, py] = land(op, x, y), [cx, cy] = [(px - front.px) / front.sx, (py - front.py) / front.sy];
        assert.ok(cy < footAt(cx) + 12, `${op.id} on ${JSON.stringify(look)} shows at ${Math.round(cx)}, ${Math.round(cy)}`);
      }
    }
  }
});

test('where hair hangs beside the neck, there is no gap between them', () => {
  for (const character_type of ['Elf', 'Fungus']) for (const wardrobe_style of OUTFITS) for (const neck of ['', ...optionsOf('neck').filter((option) => option !== 'Tower Collar')]) {
    const ops = opsOf({ character_type, wardrobe_style, neck }), head = ops.find((op) => op.jaw), [x0, y0, x1, y1] = head.jaw, name = `${character_type}, ${wardrobe_style}, ${neck}`;
    const [left, y] = land(head, x0, Math.max(y0, y1)), [right] = land(head, x1, 0), throats = ops.filter((op) => op.stretch && op.id === head.id);
    assert.ok(throats.length, `${name}: no neck`);
    for (const op of throats) {
      const { steps: [[, , , , x, , w]], clip } = stageSteps(op);
      assert.ok(x < left && x + w > right, `${name}: a neck ${Math.round(w)} wide in a gap of ${Math.round(right - left)}`);
      if (clip) for (const point of [[left, y + 2], [right, y + 2], [left, y + 12], [right, y + 12]]) assert.ok(within(clip, point), `${name}: the neck is cut off at ${point.map(Math.round)}`);
    }
  }
});

test('earrings hang from the ears of a person and from the sides of any other head, and nowhere without ears', () => {
  for (const look of [HUMAN, { ...HUMAN, ear_size: 'Extra Large' }, { ...HUMAN, head_shape: 'Heart' }, { character_type: 'Mantis' }, { character_type: 'Octopus' }]) {
    const ops = opsOf({ ...look, everyday_accessories: 'Jewellery' }), rings = ops.filter((op) => op.id === 'face-wear/earrings'), head = ops.find((op) => op.id && op.id.split('/')[0] === (look.character_type === 'Human' ? 'skull' : 'being') && !op.stretch), layer = STAGE_LAYERS[rings[0].id];
    assert.deepEqual(rings.map((op) => op.side[0] < 0), [true, false], JSON.stringify(look));
    for (const [right, op] of rings.entries()) {
      const edge = land(op, right ? layer.at[0] + layer.at[2] : layer.at[0], 0)[0], { at: box } = STAGE_LAYERS[head.id], side = land(head, right ? box[0] + box[2] : box[0], 0)[0];
      assert.ok(right ? edge < side + 40 * head.sx : edge > side - 40 * head.sx, `${JSON.stringify(look)}: an earring in mid-air`);
    }
  }
  assert.ok(!idsOf({ ...HUMAN, ears: 'No Ears', everyday_accessories: 'Jewellery' }).includes('face-wear/earrings'));
});
