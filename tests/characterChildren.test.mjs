import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHARACTER_BASE, CHARACTER_GROUPS, ODDLING_ARCHETYPES, buildCharacterPrompt, sanitizeOddlingPicks } from '../app/veyrnox/_lib/character.js';
import { CHILD_AGES, CHILD_OPTIONS, childPhrase, childSafePicks, isChildPicks, offeredGroup } from '../app/veyrnox/_lib/characterChildren.js';
import { CHILD_BASE, changeCharacterPick } from '../app/veyrnox/_lib/characterOptions.js';
import { randomizeOddlingAll, randomizeOddlingStyle } from '../app/veyrnox/_lib/oddlingStudio.js';

const optionsOf = (id) => CHARACTER_GROUPS.find((group) => group.id === id)?.options.map(([value]) => value) || [];
const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

test('Age offers three child ages, then the adult ones', () => {
  assert.deepEqual(optionsOf('age'), [...CHILD_AGES, '20s', '30s', '40s', '50s', '60s', '70+']);
});

test('every option listed for children is a real option', () => {
  for (const [id, rule] of Object.entries(CHILD_OPTIONS)) {
    assert.ok(optionsOf(id).length, id);
    if (Array.isArray(rule)) for (const value of rule) assert.ok(optionsOf(id).includes(value), `${id}: ${value}`);
  }
});

test('a child is never offered body shape, make-up, tattoos, adult clothes or a photographic finish', () => {
  const child = { age: 'Child 7-9' };
  const offered = Object.fromEntries(CHARACTER_GROUPS.map((group) => [group.id, offeredGroup(group, child)?.options.map(([value]) => value) || []]));
  for (const id of ['body_type', 'proportions', 'torso_size', 'height', 'lips', 'face_features', 'facial_hair', 'accessories', 'neck']) assert.deepEqual(offered[id], [], id);
  assert.deepEqual(offered.rendering_style, ['Cartoon', '2D Illustration']);
  for (const value of ['Modern Basics', 'Goth', 'Business Suit', 'Tiny Formalwear']) assert.ok(!offered.wardrobe_style.includes(value), value);
  for (const group of CHARACTER_GROUPS) assert.equal(offeredGroup(group, { age: '30s' }), group);
});

test('whatever was picked before, a child prompt is the child base, drawn, and never says adult', () => {
  const everything = CHARACTER_GROUPS.flatMap((group) => group.options.map(([value]) => ({ [group.id]: value })));
  for (const age of CHILD_AGES) for (const picks of [...everything, ...ODDLING_ARCHETYPES.map((item) => item.picks)]) {
    if (picks.age && Object.keys(picks).length === 1) continue;
    const prompt = buildCharacterPrompt('reading under a tree', { ...picks, age });
    assert.ok(prompt.startsWith(CHILD_BASE), prompt);
    assert.match(prompt, /cartoon illustration style|2D flat illustration style/);
    assert.doesNotMatch(prompt, /\badult|photograph|muscular|curvy|tattoo|skinny|continuity lock|visual canon/i);
  }
});

test('every "adult" goes from a child phrase, not only the first, and combined picks stay clean', () => {
  assert.equal(childPhrase('anthropomorphic adult cat beside one adult dog, adult styling, with polished adult styling'), 'anthropomorphic cat beside one dog');
  for (let seed = 1; seed <= 200; seed += 1) {
    assert.doesNotMatch(buildCharacterPrompt('', randomizeOddlingAll({ age: CHILD_AGES[seed % 3] }, seeded(seed))), /\badult/i);
  }
});

test('picking a child age removes an attached photo and its note, on the web and in the app', () => {
  for (const file of ['../app/veyrnox/_components/OddlingStudio.js', '../apps/mobile/src/app/(app)/oddlings/build.tsx']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(source, /if \(child && \(attached\.length \|\| typedNote\)\) \{ setReferences\(\[\]\); setReferenceNote\(''\); \}/, file);
  }
});

test('an adult prompt is unchanged, and an adult age brings the earlier choices back', () => {
  const adult = { character_type: 'Human', body_type: 'Muscular', age: '30s', rendering_style: 'Hyper-Realistic' };
  assert.ok(buildCharacterPrompt('', adult).startsWith(CHARACTER_BASE));
  assert.equal(childSafePicks(adult), adult);
  const child = changeCharacterPick(adult, 'age', 'Child 4-6');
  assert.deepEqual(childSafePicks(child), { character_type: 'Human', age: 'Child 4-6', rendering_style: 'Cartoon' });
  assert.deepEqual(changeCharacterPick(child, 'age', '30s'), adult);
});

test('a saved child keeps the story words the person wrote', () => {
  const picks = { character_type: 'Dog', age: 'Child 10-12', rendering_style: '2D Illustration', oddling_name: 'Pip', oddling_rule: 'red wellies and a tin whistle' };
  assert.deepEqual(sanitizeOddlingPicks({ ...picks, body_type: 'Curvy' }), picks);
  const prompt = buildCharacterPrompt('', picks);
  assert.match(prompt, /named Pip/);
  assert.match(prompt, /red wellies and a tin whistle/);
});

test('a saved cast character whose gender option was removed is not told its gender changed', () => {
  const atlas = ODDLING_ARCHETYPES.find((item) => item.id === 'pocket-atlas').picks;
  const saved = sanitizeOddlingPicks({ ...atlas, gender: 'Non-binary' });
  assert.equal(saved.gender, undefined);
  assert.doesNotMatch(buildCharacterPrompt('', saved), /change only these selected attributes/);
});

test('Surprise me never turns an adult into a child and never ages a child', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    assert.ok(!isChildPicks(randomizeOddlingAll({ character_type: 'Human' }, seeded(seed))));
    for (const roll of [randomizeOddlingAll, randomizeOddlingStyle]) {
      const next = roll({ character_type: 'Human', age: 'Child 7-9' }, seeded(seed));
      assert.equal(next.age, 'Child 7-9');
      assert.deepEqual(childSafePicks(next), next);
    }
  }
});
