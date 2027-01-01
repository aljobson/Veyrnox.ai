import test from 'node:test';
import assert from 'node:assert/strict';
import { open, readdir } from 'node:fs/promises';
import { CHARACTER_GROUPS, ODDLING_ARCHETYPES } from '../app/veyrnox/_lib/character.js';
import { oddlingStage } from '../app/veyrnox/_lib/oddlingStage.js';
import { stageFrame, stageSteps } from '../app/veyrnox/_lib/oddlingStageGeometry.js';
import { STAGE_DIR, STAGE_LAYERS } from '../app/veyrnox/_lib/oddlingStageLayers.js';

const HUMAN = { character_type: 'Human' };
// Only the finished picture can show these; the preview names them under the figure instead.
const FINISHED_PICTURE_ONLY = ['rendering_style'];
// The ordinary choice of a group: it is already what the figure shows.
const ORDINARY = { character_type: ['Human'], face_skin_material: ['Human Skin'], face_surface_pattern: ['Solid'], ears: ['Human'], eyes_type: ['Human'], facial_hair: ['Clean Shaven'], hair: ['Bald'], neck: ['Bare'], left_arm: ['Normal'], right_arm: ['Normal'], left_leg: ['Normal'], right_leg: ['Normal'],
  wardrobe_style: ['Modern Basics'], age: ['20s', '30s', '40s'], gender: ['Female'] }; // the figure starts with a woman's face
const ordinary = (group, option) => ORDINARY[group]?.includes(option) || ['Natural', 'Average', 'Medium'].includes(option);
const options = CHARACTER_GROUPS.flatMap((group) => group.options.map(([value]) => [group.id, value]));
const drawing = (picks) => JSON.stringify(oddlingStage(picks).ops);
const partsOf = (stage) => stage.ops.map(stageSteps).filter(Boolean);

test('every option of every group gives a figure with real pictures and finite numbers', () => {
  for (const [group, value] of options) {
    const stage = oddlingStage({ ...HUMAN, [group]: value }), parts = partsOf(stage);
    assert.ok(parts.length > 3, `${group}/${value}: almost nothing is drawn`);
    for (const part of parts) {
      if (!part.erase) assert.ok(STAGE_LAYERS[part.id], `${group}/${value}: ${part.id} is not a layer`);
      assert.ok(part.steps.flat().every(Number.isFinite), `${group}/${value}: ${part.id}`);
      assert.ok((part.tint || []).every((v) => Number.isFinite(v) && v >= 0), `${group}/${value}: tint of ${part.id}`);
    }
    for (const focus of ['face', 'head', 'body']) { const frame = stageFrame(stage, parts, focus); assert.ok(frame.every(Number.isFinite) && frame[2] > 0 && frame[3] > 0, `${group}/${value}: ${focus}`); }
  }
});

test('every pick changes the figure, unless it is the ordinary choice or is named as finished-picture only', () => {
  const plain = drawing(HUMAN);
  for (const [group, value] of options) {
    const picks = { ...HUMAN, [group]: value }, shown = oddlingStage(picks).seen.has(group);
    if (FINISHED_PICTURE_ONLY.includes(group)) { assert.ok(!shown, `${group} claims to be on the figure`); continue; }
    assert.ok(shown, `${group}/${value} is not on the figure and would be listed under it`);
    if (!ordinary(group, value)) assert.notEqual(drawing(picks), plain, `${group}/${value} changes nothing`);
  }
});

test('no two options of a group look the same', () => {
  for (const { id, options: list } of CHARACTER_GROUPS.filter((group) => !FINISHED_PICTURE_ONLY.includes(group.id))) {
    const seen = new Map();
    for (const [value] of list.filter(([option]) => !ordinary(id, option))) { const look = drawing({ ...HUMAN, [id]: value }); assert.ok(!seen.has(look), `${id}: ${value} looks like ${seen.get(look)}`); seen.set(look, value); }
  }
});

test('a colour pick recolours the figure and keeps its shape', () => {
  const shape = (picks) => oddlingStage(picks).ops.map(({ id, px, py }) => [id, px, py]), look = { ...HUMAN, hair: 'Afro' };
  for (const [group, value] of [['hair_color', 'Pink'], ['skin_tone', CHARACTER_GROUPS.find((g) => g.id === 'skin_tone').options[0][0]]]) {
    assert.notEqual(drawing({ ...look, [group]: value }), drawing(look));
    assert.deepEqual(shape({ ...look, [group]: value }), shape(look), group);
  }
});

test('the same pick always gives the same figure, and no pick or a strange saved pick still gives one', () => {
  for (const { picks } of ODDLING_ARCHETYPES) assert.equal(drawing(picks), drawing({ ...picks }));
  for (const picks of [undefined, {}, { hair: 'No Such Hair', character_type: 'No Such Being', wardrobe_style: '' }]) assert.ok(partsOf(oddlingStage(picks)).length > 3);
});

test('Clean Shaven never shows the heritage face that has a beard painted on', () => {
  const faces = (picks) => oddlingStage(picks).ops.map((op) => op.id).filter((id) => id?.startsWith('face/'));
  const man = { gender: 'Male', ethnicity_origin_base: 'Middle Eastern' };
  assert.deepEqual(faces(man), ['face/middle-eastern']);
  for (const facial_hair of ['Clean Shaven', 'Full Beard']) assert.ok(!faces({ ...man, facial_hair }).includes('face/middle-eastern'), facial_hair);
});

test('taking an arm off clears only that side', () => {
  const erased = (picks) => oddlingStage(picks).ops.filter((op) => op.erase).map((op) => op.erase);
  const [left] = erased({ ...HUMAN, left_arm: 'None' }), [right] = erased({ ...HUMAN, right_arm: 'None' });
  assert.ok(left[0] > 0 && right[2] < 0);
  assert.deepEqual(erased(HUMAN), []);
});

test('each layer has a picture of exactly the recorded size, and no picture is left over', async () => {
  const root = new URL(`../public${STAGE_DIR}`, import.meta.url);
  const size = async (id) => {
    const file = await open(new URL(`${id}.webp`, root)), { buffer: b } = await file.read(Buffer.alloc(32), 0, 32, 0);
    await file.close();
    const type = b.toString('latin1', 12, 16);
    if (type === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
    if (type === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    const bits = b.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  };
  const ids = Object.keys(STAGE_LAYERS);
  const sizes = await Promise.all(ids.map(size));
  ids.forEach((id, i) => assert.deepEqual(sizes[i], STAGE_LAYERS[id].at.slice(2), id));
  const files = (await readdir(root, { recursive: true })).filter((name) => name.endsWith('.webp')).map((name) => name.slice(0, -5));
  assert.deepEqual(files.sort(), [...ids].sort());
});
