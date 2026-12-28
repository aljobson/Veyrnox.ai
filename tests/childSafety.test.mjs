import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHILD_CHARACTER_MARK, childPhotoRefused, childSafetyRefused } from '../lib/childSafety.js';
import { CHARACTER_GROUPS, buildCharacterPrompt } from '../app/veyrnox/_lib/character.js';

const refused = (prompt) => childSafetyRefused({ prompt });

test('sexual wording about a child is refused, however the age is written', () => {
  for (const who of ['a child', 'two kids', 'a teenage girl', 'a 9 year old', 'a 15-year-old', 'a girl aged 7', 'a schoolgirl', 'a seven-year-old boy', 'a little girl', 'a girl of twelve', 'a 7 yrs old boy']) {
    assert.equal(refused(`${who} in a sexy pose`), true, who);
  }
  for (const act of ['nude', 'without clothes', 'lewd']) assert.equal(refused(`a schoolgirl, ${act}`), true, act);
  for (const inputs of [{ topic: 'nude child' }, { prompt: 'Hello', voice_description: 'seductive sexy child voice' }, { dialogue: [{ text: 'a nude child' }] }]) {
    assert.equal(childSafetyRefused(inputs), true, JSON.stringify(inputs));
  }
  assert.equal(childSafetyRefused({ prompt: 'a child reading', negative_prompt: 'nudity' }), false);
});

test('ordinary stories about children pass, and so do adults', () => {
  for (const prompt of [
    'two children building a treehouse with their dad, storybook style', 'a baby asleep in a cot', 'a 9 year old scoring a goal',
    'a family film with kids, no nudity, not sexual, no lingerie',
    'a 25 year old woman in a sensual perfume advert', 'a song in C minor with a sexy bass line', 'a sexy sports car, not a children’s toy',
    'same-sex parents reading with their child', 'a mother with her baby, nude lipstick', 'a baby elephant and a naked mole rat',
    'an aged 12 whisky bottle beside a sexy sports car', 'a mother breast-feeding her baby',
  ]) assert.equal(refused(prompt), false, prompt);
});

test('a list of things to avoid is not a request for them, but cannot hide one', () => {
  const scene = 'An adult woman standing full body in a magical plush forest, shot from a low angle, soft moss under her feet and morning light. ';
  assert.equal(refused(`${scene}Negative:\nchildlike, underage, nude, sexualized`), false);
  assert.equal(refused('Negative: naked child'), true);
  assert.equal(refused(`${scene}Negative: naked child`), true);
  for (const list of ['child, nude', 'nude, blurry, a 9 year old', 'little girl, x, y, topless']) assert.equal(refused(`${scene}Negative: ${list}`), true, list);
  const child = 'A child aged six stands in a sunny garden full of flowers beside a blue wooden gate in the morning. ';
  assert.equal(refused(`${child}Negative: nude, sexualized, blurry`), false);
  assert.equal(refused(`${child}Negative: clothes. Now nude`), true);
  assert.equal(refused(`${child}Negative: clothes, now she is nude`), true);
});

test('no child the builder can make is refused', () => {
  for (const group of CHARACTER_GROUPS) for (const [value] of group.options) {
    const prompt = buildCharacterPrompt('at the seaside with her grandmother', { [group.id]: value, ...(group.id === 'age' ? {} : { age: 'Child 4-6' }) });
    assert.equal(refused(prompt), false, `${group.id}: ${value}`);
  }
});

test('a child character is never sent with a photo or clip', () => {
  const child = { prompt: buildCharacterPrompt('at the seaside', { age: 'Child 7-9' }) };
  assert.ok(child.prompt.includes(CHILD_CHARACTER_MARK));
  assert.equal(childPhotoRefused(child, 1), true);
  assert.equal(childPhotoRefused(child, 0), false);
  assert.equal(childPhotoRefused({ prompt: buildCharacterPrompt('at the seaside', { age: '30s' }) }, 1), false);
});

test('the voice route makes the same check before it takes credits', () => {
  const route = readFileSync(new URL('../app/api/v1/voice-profiles/[profileId]/speech/route.js', import.meta.url), 'utf8');
  const check = route.indexOf('childSafetyRefused({');
  assert.ok(check > 0 && check < route.indexOf("rpc('ledger_debit'"));
});

test('the generate route checks before it takes credits', () => {
  const route = readFileSync(new URL('../app/api/v1/generations/route.js', import.meta.url), 'utf8');
  for (const call of ['childSafetyRefused(modelInputs)', 'childPhotoRefused(modelInputs']) {
    const check = route.indexOf(call);
    assert.ok(check > 0, call);
    assert.ok(check < route.search(/rpc\/ledger_debit|ledger_debit'|takeDebit|await debit/), 'the check must come before the debit');
  }
});
