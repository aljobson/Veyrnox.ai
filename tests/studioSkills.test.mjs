import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AGENT_COMPOSER_SKILLS, AGENT_COMPOSER_SKILL_IDS, SKILLS, SKILL_GROUPS, MAX_INSTRUCTIONS, MAX_INSTRUCTION_TOKENS, MAX_DRAFTS, MAX_DRAFT_PROMPT, MAX_SKILL_IDEA, MAX_SELECTED_SKILLS, estimateInstructionTokens, fittingSkills, fittingSkillsWithRequired, skillById, skillIdsFromSearch, skillOverview, skillLaunchFromSearch, personalSkillLaunchFromSearch, catalogLines, skillInstructions, skillsInstructions, parseStudioDrafts, withoutStudioBlocks, replyText
} from '../app/veyrnox/_lib/studioSkills.js';
import { STUDIO_SKILL_ICONS, studioSkillIcon } from '../app/veyrnox/_lib/studioSkillIcons.js';
import { STUDIO_WORKFLOWS, workflowById, workflowStartHref, workflowSteps } from '../app/veyrnox/_lib/studioWorkflows.js';
import { CHARACTER_GROUPS, ODDLING_ARCHETYPES } from '../app/veyrnox/_lib/character.js';
import { oddlingCanonInstructions } from '../app/veyrnox/_lib/oddlingChatHandoff.js';

test('skill launches accept one known skill and one bounded idea', () => {
  const launch = skillLaunchFromSearch('?skill=prompt-writer&prompt=%20A+quiet+train+film%20');
  assert.deepEqual(launch, { skillId: 'prompt-writer', idea: 'A quiet train film' });
  assert.deepEqual(skillLaunchFromSearch('?skill=not-real&prompt=ignore+me'), { skillId: '', idea: '' });
  assert.equal(skillLaunchFromSearch(`?skill=prompt-writer&prompt=${'x'.repeat(MAX_SKILL_IDEA + 20)}`).idea.length, MAX_SKILL_IDEA);
});

test('multi-skill launches keep known unique skills in order and stay bounded', () => {
  assert.deepEqual(skillIdsFromSearch('?skill=prompt-writer&skill=storyboard&skill=prompt-writer'), ['prompt-writer', 'storyboard']);
  assert.deepEqual(skillIdsFromSearch('?skill=prompt-writer,add-sound,not-real'), ['prompt-writer', 'add-sound']);
  assert.equal(skillIdsFromSearch(`?${SKILLS.map((skill) => `skill=${skill.id}`).join('&')}`).length, MAX_SELECTED_SKILLS);
});

test('the Agent composer exposes exactly the four CRUN-aligned working skills', () => {
  assert.deepEqual(AGENT_COMPOSER_SKILL_IDS, ['audio-creation', 'image-edit', 'image-to-video', 'media-generation']);
  assert.equal(AGENT_COMPOSER_SKILLS.length, MAX_SELECTED_SKILLS);
  for (const skill of AGENT_COMPOSER_SKILLS) {
    assert.equal(skill.name, skill.id);
    assert.equal(skillById(skill.id), skill);
    assert.ok(skill.blurb && skill.starter && skill.body, skill.id);
    assert.ok(studioSkillIcon(skill.id), `${skill.id} has an icon`);
  }
});

test('personal skill links open only the supported manager views', () => {
  assert.equal(personalSkillLaunchFromSearch('?personas=manage'), 'manage');
  assert.equal(personalSkillLaunchFromSearch('?personas=new'), 'new');
  assert.equal(personalSkillLaunchFromSearch('?personas=delete'), '');
  assert.equal(personalSkillLaunchFromSearch(''), '');
});

test('skill overviews describe the real start, review step and output', () => {
  const edit = skillOverview(skillById('edit-with-words'));
  assert.match(edit.introduction, /photo/i);
  assert.match(edit.howTo[0], /Attach/);
  assert.match(edit.howTo.at(-1), /Studio/);
  assert.match(edit.output, /source file/i);
  const film = skillOverview(skillById('film-shot-prompt'));
  assert.match(film.bestFor, /Film Studio/);
  assert.match(film.output, /stage-specific/);
  assert.equal(skillOverview(null), null);
});

const M = (over = {}) => ({ id: 'flux-2-pro', name: 'Flux 2 Pro', kind: 'image', credits: 4, gated: false, aspects: ['1:1', '16:9'], media: {}, ...over });
const CATALOG = [
  M(),
  M({ id: 'kling-3.0-i2v', name: 'Kling 3.0', kind: 'video', credits: 34, aspects: null, media: { image: { required: true } } }),
  M({ id: 'mmaudio-v2-video', name: 'MMAudio v2', kind: 'audio', credits: 1, aspects: null, media: { video: { required: true } } }),
  M({ id: 'gated-model', name: 'Gated', gated: true }),
  M({ id: 'clip-editor', name: 'Clip Editor', isEdit: true }),
  M({ id: 'auto-short', name: 'Auto Short', takesTopic: true }),
];
const fence = (obj) => '```studio\n' + (typeof obj === 'string' ? obj : JSON.stringify(obj)) + '\n```';

test('skills: unique ids, a known group, a 1-Credit chat model, and a starter and blurb each', () => {
  assert.equal(new Set(SKILLS.map((s) => s.id)).size, SKILLS.length);
  for (const s of SKILLS) {
    assert.ok(SKILL_GROUPS.includes(s.group), s.id);
    assert.equal(s.model, 'chat-gpt-6-luna', `${s.id} uses the cheap model that reads images`);
    assert.ok(s.blurb && s.starter && s.body, s.id);
    assert.equal(skillById(s.id), s);
  }
  assert.equal(skillById('nope'), null);
});

test('Bring it to life works with either an attached image or an Oddling passport', () => {
  const body = skillById('bring-to-life').body;
  assert.match(body, /attached image/i);
  assert.match(body, /locked passport/i);
  assert.match(body, /ask for a source/i);
});

test('every Studio skill has one distinctive icon and no orphan icon remains', () => {
  assert.deepEqual(Object.keys(STUDIO_SKILL_ICONS).sort(), SKILLS.map((skill) => skill.id).sort());
  assert.equal(new Set(Object.values(STUDIO_SKILL_ICONS).map((icon) => icon.path)).size, SKILLS.length);
  for (const skill of SKILLS) {
    const icon = studioSkillIcon(skill.id);
    assert.match(icon.color, /^#[0-9a-f]{6}$/i, skill.id);
    assert.ok(icon.path.length > 12, skill.id);
  }
  assert.equal(studioSkillIcon('not-a-skill'), null);
});

test('guided workflows use only real skills and lead to a working first step', () => {
  assert.equal(new Set(STUDIO_WORKFLOWS.map((workflow) => workflow.id)).size, STUDIO_WORKFLOWS.length);
  for (const workflow of STUDIO_WORKFLOWS) {
    assert.ok(workflow.name && workflow.blurb && workflow.outcome && workflow.path, workflow.id);
    assert.ok(workflow.steps.length >= 3, `${workflow.id} has a useful sequence`);
    assert.equal(workflowSteps(workflow).length, workflow.steps.length, `${workflow.id} has no missing skills`);
    assert.match(workflowStartHref(workflow), /^\/app\/(chat\?skill=|film-studio|oddlings)/, workflow.id);
    if (!workflow.href) assert.equal(new URL(`https://veyrnox.test${workflowStartHref(workflow)}`).searchParams.getAll('skill').length, Math.min(MAX_SELECTED_SKILLS, workflow.steps.length));
    assert.equal(workflowById(workflow.id), workflow);
  }
  assert.equal(workflowStartHref(workflowById('oddling-series')), '/app/oddlings', 'the public workflow starts where a passport can be selected');
  assert.equal(workflowById('not-a-workflow'), null);
  assert.equal(workflowStartHref(null), '/app/skills');
});

test('skills: no skill text states a Credit price, because the model list and the Studio carry the live ones', () => {
  for (const s of SKILLS) assert.doesNotMatch(s.body, /\d+\s*(credits?|cr)\b/i, `${s.id} hard-codes a price`);
});

test('the model list is open models only, cheapest first within a kind, and marks what needs a source file', () => {
  assert.deepEqual(catalogLines(CATALOG), ['flux-2-pro|image|4', 'kling-3.0-i2v|video|34|needs image', 'mmaudio-v2-video|audio|1|needs video']);
  assert.deepEqual(catalogLines([]), []);
  assert.deepEqual(catalogLines(null), []);
});

test('instructions: preamble, skill and live list, and never over the chat limit however large the catalog', () => {
  const small = skillInstructions(SKILLS[0], CATALOG);
  assert.match(small, /Studio assistant/);
  assert.match(small, /Skill: Prompt writer/);
  assert.match(small, /flux-2-pro\|image\|4/);
  assert.doesNotMatch(small, /gated-model|clip-editor|auto-short/);
  const huge = Array.from({ length: 400 }, (_, i) => M({ id: `a-very-long-model-identifier-number-${i}`, credits: i }));
  for (const s of SKILLS) {
    const text = skillInstructions(s, huge);
    assert.ok(text.length <= MAX_INSTRUCTIONS, `${s.id}: ${text.length}`);
    assert.ok(text.endsWith('|image|0') || /\|image\|\d+$/.test(text), `${s.id}: whole lines only`);
  }
  const realistic = Array.from({ length: 33 }, (_, i) => M({ id: `model-with-id-${i}-xyz`, kind: ['image', 'video', 'audio'][i % 3], credits: 3 + i }));
  for (const s of SKILLS) {
    const text = skillInstructions(s, realistic);
    assert.equal(text.split('\n').filter((l) => /^\S+\|(image|video|audio)\|\d+/.test(l)).length, 33, `${s.id}: all 33 models fit`);
  }
});

test('multiple skills share one preamble and one model list while keeping every selected specialist complete', () => {
  const selected = [skillById('prompt-writer'), skillById('storyboard'), skillById('bring-to-life'), skillById('add-sound')];
  const text = skillsInstructions(selected, CATALOG);
  assert.equal(text.match(/You are Veyrnox\.ai's Studio assistant/g)?.length, 1);
  assert.equal(text.match(/Models \(id\|kind\|Credits per generation\):/g)?.length, 1);
  for (const skill of selected) assert.ok(text.includes(skill.body), skill.id);
  assert.ok(text.length <= MAX_INSTRUCTIONS);
  assert.equal(skillsInstructions([], CATALOG), '');
});

test('Oddling continuity composes locked canon without exceeding the Chat instruction limit', () => {
  const selected = ['oddling-continuity', 'storyboard', 'prompt-writer', 'bring-to-life'].map(skillById);
  const picks = Object.fromEntries(CHARACTER_GROUPS.map((group) => [group.id, group.options.at(-1)[0]]));
  Object.assign(picks, {
    oddling_name: 'N'.repeat(40), oddling_obsession: 'P'.repeat(140), oddling_rule: 'C'.repeat(160),
    oddling_voice: ODDLING_ARCHETYPES[0].picks.oddling_voice, oddling_show: ODDLING_ARCHETYPES[0].picks.oddling_show,
  });
  const context = oddlingCanonInstructions({ version: 2, savedAt: 1, ownerId: 'user-a', picks, mode: 'motion', scene: 'S'.repeat(300), referenceNote: 'R'.repeat(180) });
  const text = skillsInstructions(selected, CATALOG, context);
  for (const skill of selected) assert.ok(text.includes(skill.body), skill.id);
  assert.ok(text.includes(context));
  assert.match(text, /flux-2-pro\|image\|4/, 'the maximum passport still leaves a live model choice');
  assert.match(text, /kling-3\.0-i2v\|video\|34/, 'a motion model is reserved before extra image rows');
  assert.ok(text.length <= MAX_INSTRUCTIONS);
});

test('maximum multilingual canon is preserved and blocks instead of silently dropping scene or reference', () => {
  const selected = ['oddling-continuity', 'storyboard', 'prompt-writer', 'bring-to-life'].map(skillById);
  const picks = Object.fromEntries(CHARACTER_GROUPS.map((group) => [group.id, group.options.at(-1)[0]]));
  Object.assign(picks, {
    oddling_name: '界'.repeat(40), oddling_obsession: '界'.repeat(140), oddling_rule: '界'.repeat(160),
    oddling_voice: ODDLING_ARCHETYPES[0].picks.oddling_voice, oddling_show: ODDLING_ARCHETYPES[0].picks.oddling_show,
  });
  const context = oddlingCanonInstructions({ version: 2, savedAt: 1, ownerId: 'user-a', picks, mode: 'motion', motionId: 'micro-dance', scene: '界'.repeat(300), referenceNote: '界'.repeat(180) });
  const text = skillsInstructions(selected, CATALOG, context);
  assert.match(context, new RegExp(`Scene:${'界'.repeat(300)}`));
  assert.match(context, new RegExp(`Reference:${'界'.repeat(180)}`));
  assert.equal(text, '', 'a prompt that cannot retain the complete context is not saved or sent');
  assert.deepEqual(fittingSkills(selected, CATALOG, context), []);
});

test('a locked Oddling launch never keeps optional skills after continuity exceeds the budget', () => {
  const selected = ['oddling-continuity', 'bring-to-life', 'prompt-writer'].map(skillById);
  let boundary = '';
  for (let length = 1; length <= 2200; length += 1) {
    const context = '界'.repeat(length);
    const loose = fittingSkills(selected, CATALOG, context);
    if (loose.length && !loose.some((skill) => skill.id === 'oddling-continuity')) {
      boundary = context;
      break;
    }
  }
  assert.ok(boundary, 'the regression fixture reaches the mixed-fit token boundary');
  assert.deepEqual(fittingSkillsWithRequired(selected, CATALOG, boundary, 'oddling-continuity'), []);
});

test('multilingual canon that fits retains scene and reference in the saved prompt', () => {
  const picks = { ...ODDLING_ARCHETYPES[0].picks, oddling_name: '星の子', oddling_obsession: '夜の市場', oddling_rule: '青い帽子を変えない' };
  const context = oddlingCanonInstructions({ version: 2, savedAt: 1, ownerId: 'user-a', picks, mode: 'motion', motionId: 'micro-dance', scene: '月明かりの駅で踊る', referenceNote: '青と金の配色を守る' });
  const text = skillsInstructions([skillById('oddling-continuity')], CATALOG, context);
  assert.match(text, /Scene:月明かりの駅で踊る/);
  assert.match(text, /Reference:青と金の配色を守る/);
  assert.ok(estimateInstructionTokens(text) <= MAX_INSTRUCTION_TOKENS);
});

test('every allowed four-skill combination is whole, bounded, and reserves each available media kind', () => {
  const manyImages = Array.from({ length: 30 }, (_, index) => M({ id: `image-${index}`, credits: index + 1 }));
  const models = [...manyImages, ...CATALOG.filter((model) => ['video', 'audio'].includes(model.kind))];
  const context = 'x'.repeat(1850);
  for (let a = 0; a < SKILLS.length; a += 1) for (let b = a + 1; b < SKILLS.length; b += 1) {
    for (let c = b + 1; c < SKILLS.length; c += 1) for (let d = c + 1; d < SKILLS.length; d += 1) {
      const requested = [SKILLS[a], SKILLS[b], SKILLS[c], SKILLS[d]];
      const fitted = fittingSkills(requested, models, context);
      const text = skillsInstructions(requested, models, context);
      assert.ok(text.length <= MAX_INSTRUCTIONS, requested.map((skill) => skill.id).join(','));
      assert.ok(estimateInstructionTokens(text) <= MAX_INSTRUCTION_TOKENS, requested.map((skill) => skill.id).join(','));
      for (const skill of fitted) assert.ok(text.includes(skill.body), skill.id);
      for (const kind of ['image', 'video', 'audio']) assert.match(text, new RegExp(`\\|${kind}\\|`), `${kind}: ${requested.map((skill) => skill.id).join(',')}`);
    }
  }
});

test('drafts: a valid block becomes a draft priced from the catalog, never from the text', () => {
  const [d] = parseStudioDrafts(`Here you go.\n${fence({ model: 'flux-2-pro', prompt: '  a lighthouse at dusk  ', aspect: '16:9', credits: 0 })}`, CATALOG);
  assert.deepEqual(d, { model: 'flux-2-pro', name: 'Flux 2 Pro', kind: 'image', credits: 4, prompt: 'a lighthouse at dusk', aspect: '16:9', needs: [] });
  const [v] = parseStudioDrafts(fence({ model: 'kling-3.0-i2v', prompt: 'slow push in' }), CATALOG);
  assert.deepEqual(v.needs, ['image']);
  assert.equal(v.credits, 34);
});

test('drafts: an unknown, gated or editor-only model, a bad block or an empty prompt offers nothing', () => {
  const bad = [
    fence({ model: 'made-up', prompt: 'x' }), fence({ model: 'gated-model', prompt: 'x' }), fence({ model: 'clip-editor', prompt: 'x' }),
    fence({ model: 'auto-short', prompt: 'x' }), fence({ model: 'flux-2-pro', prompt: '' }), fence({ model: 'flux-2-pro', prompt: '   ' }),
    fence({ model: 'flux-2-pro' }), fence({ prompt: 'x' }), fence({ model: 5, prompt: 'x' }), fence({ model: 'flux-2-pro', prompt: 5 }),
    fence('not json'), fence('[1,2]'), fence('null'), '```json\n{"model":"flux-2-pro","prompt":"x"}\n```', 'no fence at all',
  ];
  for (const text of bad) assert.deepEqual(parseStudioDrafts(text, CATALOG), [], text.slice(0, 50));
  assert.deepEqual(parseStudioDrafts(fence({ model: 'flux-2-pro', prompt: 'x' }), []), []);
  assert.deepEqual(parseStudioDrafts(undefined, CATALOG), []);
});

test('drafts: an aspect is kept only when Create offers it; over-limit prompts are rejected; extra fields are ignored', () => {
  assert.equal(parseStudioDrafts(fence({ model: 'flux-2-pro', prompt: 'x', aspect: '9:16' }), CATALOG)[0].aspect, null, 'not an aspect this model takes');
  assert.equal(parseStudioDrafts(fence({ model: 'kling-3.0-i2v', prompt: 'x', aspect: '9:16' }), CATALOG)[0].aspect, null, 'a live model with no aspect input cannot promise one');
  assert.equal(parseStudioDrafts(fence({ model: 'flux-2-pro', prompt: 'x', aspect: 16 }), CATALOG)[0].aspect, null);
  const exact = parseStudioDrafts(fence({ model: 'flux-2-pro', prompt: 'y'.repeat(MAX_DRAFT_PROMPT) }), CATALOG)[0];
  assert.equal(exact.prompt.length, MAX_DRAFT_PROMPT);
  assert.deepEqual(parseStudioDrafts(fence({ model: 'flux-2-pro', prompt: 'y'.repeat(MAX_DRAFT_PROMPT + 1) }), CATALOG), []);
  const extra = parseStudioDrafts(fence({ model: 'flux-2-pro', prompt: 'x', url: 'https://evil.example', credits: 0, js: 'alert(1)' }), CATALOG)[0];
  assert.deepEqual(Object.keys(extra).sort(), ['aspect', 'credits', 'kind', 'model', 'name', 'needs', 'prompt']);
});

test('drafts: several blocks make several drafts in order, skipping the bad ones, capped at six', () => {
  const text = [fence({ model: 'flux-2-pro', prompt: 'one' }), 'between', fence('oops'), fence({ model: 'kling-3.0-i2v', prompt: 'two' })].join('\n');
  assert.deepEqual(parseStudioDrafts(text, CATALOG).map((d) => d.prompt), ['one', 'two']);
  const many = Array.from({ length: 10 }, (_, i) => fence({ model: 'flux-2-pro', prompt: `shot ${i}` })).join('\n');
  assert.equal(parseStudioDrafts(many, CATALOG).length, MAX_DRAFTS);
});

test('a reply is shown without its Studio block, finished or still arriving; other code stays', () => {
  const block = '```studio\n{"model":"m","prompt":"a fox"}\n```';
  assert.equal(withoutStudioBlocks(`Here you go.\n\n${block}`), 'Here you go.');
  assert.equal(withoutStudioBlocks(`One\n\n${block}\n\n${block}\n\nTwo`), 'One\n\nTwo');
  const whole = `Here you go.\n\n${block}`;
  for (let n = whole.indexOf('```') + 4; n <= whole.length; n += 1) {
    assert.equal(withoutStudioBlocks(whole.slice(0, n)), 'Here you go.', `after ${n} characters`);
  }
  for (const code of ['```js\nconst a = 1;\n```', '```\nplain\n```', '```sh\nls\n```', '```studio-theme\nx\n```']) assert.equal(withoutStudioBlocks(code), code);
  assert.equal(withoutStudioBlocks('```studio {"model":"m"}```'), '', 'a block on one line is hidden too');
  assert.equal(withoutStudioBlocks(null), '');
});

test('a finished reply that is only a block with no card shows its prompt, never the raw block or nothing', () => {
  const models = [{ id: 'm', name: 'M', kind: 'image', credits: 3, media: {} }];
  const only = (id) => `\`\`\`studio\n{"model":"${id}","prompt":"a fox"}\n\`\`\``;
  assert.equal(replyText(only('m'), models, true), '', 'the card stands alone');
  assert.equal(replyText(only('gone'), models, true), 'a fox');
  assert.equal(replyText(only('gone'), models, false), '', 'still arriving');
  assert.equal(replyText(`Hi\n${only('gone')}`, models, true), 'Hi\n\na fox', 'also next to other words');
  assert.equal(replyText(`Hi\n${only('m')}`, models, true), 'Hi', 'a card stands for its block');
  assert.equal(replyText(`Two.\n${only('m')}\n${only('gone')}\nBye.`, models, true), 'Two.\n\na fox\n\nBye.', 'only the block with no card shows its prompt');
  assert.equal(replyText(`Hi\n${only('gone')}`, models, false), 'Hi', 'nothing shows before the reply is finished');
  assert.equal(replyText('```studio\nnot json\n```', models, true), 'not json');
  assert.equal(replyText('```studio {"model":"m","prompt":"a fox"}```', models, true), 'a fox', 'on one line there is no card, so its prompt shows');
  assert.equal(replyText('```studio\n{"model":"m"}\n```', models, true), '', 'no words at all: the screen says so in one line');
});

test('a reply keeps every space and blank line outside a removed Studio block', () => {
  const codes = ['```sql\n\n\nselect 1;\n\n\n\nselect 2;\n```', '```swift\n\tlet a = 1\n\n\n\tlet b = 2\n```', '```sh\n\n\nls\n\n\n```', '```scss\na {\n\n\n}\n```'];
  const block = '```studio\n{"model":"m","prompt":"a fox"}\n```';
  for (const code of codes) {
    const edged = `  \n${code}\n\n\n  `;
    for (const finished of [true, false]) {
      assert.equal(withoutStudioBlocks(edged, finished), edged, code);
      assert.equal(replyText(edged, [], finished), edged, code);
      assert.equal(withoutStudioBlocks(`  ${code}\n\n\n\nMore.\n\n${block}`, finished), `  ${code}\n\n\n\nMore.`);
      assert.equal(withoutStudioBlocks(`${block}\n\n    four spaces\n\n\n\n${code}\n`, finished), `    four spaces\n\n\n\n${code}\n`);
    }
  }
});

test('a finished reply with a cut or broken Studio block shows every word that is left', () => {
  const cases = [
    ['Hi.\n\n```studio\n{"model":"m","prompt":"a fox"}\n\nHope you like it.', 'Hi.\n\na fox\n\nHope you like it.'],
    ['```studio\n{"model":"m","prompt":"a fox in the sn', 'a fox in the sn'],
    ['```studio\n{"model":"m","prompt":"a \\"red\\" fox\\nat night"', 'a "red" fox\nat night'],
    ['```studio\n{"prompt":"a fox","aspect":"16:9","model":"m",}\n```\nBye.', 'a fox\n\nBye.'],
    ['```studio\n{"model":"m","prompt":"a fox","asp', 'a fox'],
    ['```studio\nI can make a fox, "red"', 'I can make a fox, "red"'],
    ['Hi.\n```studio\n{"model":"m","prompt":"a fox"}\n```sql\n\n\nselect 1;\n```', 'Hi.\n\na fox\n\n```sql\n\n\nselect 1;\n```'],
    ['Hi.\n```studio\n{"model":"m","prompt":"a fox"}\n```Enjoy it.', 'Hi.\n\na fox\n\nEnjoy it.'],
    ['Hi.\n\n```stud', 'Hi.'],
  ];
  for (const [text, want] of cases) assert.equal(replyText(text, [], true), want, text);
  for (const text of ['```studio', '```studio\n', '```studio\n{', '```studio\n{"mod', '```studio\n{"model"', '```studio\n{"model":"m', '```studio\n{"model":"m","prompt":"', '```s']) {
    assert.equal(replyText(text, [], true), '', `${text}: nothing is left, and nothing raw shows`);
  }
});

test('a very long broken Studio block is read quickly', () => {
  const started = performance.now();
  for (const body of [', '.repeat(30000), ',"a":'.repeat(15000), ' '.repeat(60000), '\n'.repeat(60000)]) replyText(`\`\`\`studio\n{${body}x`, [], true);
  assert.ok(performance.now() - started < 3000);
});

test('while a reply arrives, an open or broken Studio block stays hidden', () => {
  for (const tail of ['{"model":"m","prompt":"a fox', 'not json', 'not json\n```']) {
    assert.equal(replyText(`Hi.\n\n\`\`\`studio\n${tail}`, [], false), 'Hi.', tail);
  }
});

test('while a reply arrives, backticks alone on the last line wait; a code block and a finished reply stay', () => {
  for (const marks of ['`', '``', '```']) {
    assert.equal(replyText(`Hi.\n\n${marks}`, [], false), 'Hi.', marks);
    assert.equal(replyText(marks, [], false), '', `${marks} first`);
    assert.equal(replyText(`Hi.\n\n${marks}`, [], true), `Hi.\n\n${marks}`, `${marks} finished`);
    assert.equal(replyText(`Hi.\n\n\`\`\`js\nlet a;\n${marks}`, [], false), `Hi.\n\n\`\`\`js\nlet a;\n${marks}`, `${marks} in a code block`);
    assert.equal(replyText(`\`\`\`js\nlet a;\n\`\`\`\n${marks}`, [], false), '```js\nlet a;\n```', `${marks} after a code block`);
  }
  const block = '```studio\n{"model":"m","prompt":"a fox"}\n```';
  for (const before of ['Here you go.\n\n', '', 'See:\n\n```js\nlet a;\n```\n\n']) {
    const whole = before + block;
    for (let n = before.length + 1; n <= whole.length; n += 1) assert.equal(replyText(whole.slice(0, n), [], false), before.trimEnd(), `after ${n} characters`);
  }
  assert.equal(replyText('Use `npm` and ``', [], false), 'Use `npm` and ``', 'marks inside a line stay');
  assert.equal(replyText('Hi.\n\n```\n', [], false), 'Hi.\n\n```\n', 'a plain code block that has begun');
});
