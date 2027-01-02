import { fasterFirst } from './measuredModelSpeed.mjs';
import { fitVideo, videoOptions } from './videoDraftFit.js';
// Studio skills (ADR-0073): built-in assistants in LLM Chat that help someone prepare ONE thing to make in the Studio.
// A skill is only instructions, started the same way as a Persona (copied onto a new chat), so it needs no table and
// no flag. It never makes anything and never spends Credits: its result is a "Studio draft", a fenced block the chat
// turns into an Open in Studio button, and only the person's own press of Generate charges anything.

import { FILM_ASSISTANTS } from './filmStudioAssistants.js';
import { modelAspectRatios } from './tokens.js';
import { GENERATION_PROMPT_MAX } from '../../../lib/generationPromptLimits.js';

export const MAX_INSTRUCTIONS = 4000; // the chat's own Instructions limit (ADR-0067)
export const MAX_INSTRUCTION_TOKENS = 1000; // same conservative server limit: ASCII / 4, every other code point / 1
export const MAX_DRAFTS = 6;          // cards for one reply (a storyboard is the most that needs several)
export const MAX_DRAFT_PROMPT = GENERATION_PROMPT_MAX;
export const MAX_SKILL_IDEA = 500;     // short enough for a shareable GET launch URL
export const MAX_SELECTED_SKILLS = 4;  // keeps every chosen specialist complete inside the 4,000-character system prompt

export const SKILL_GROUPS = ['Make', 'Edit', 'Plan', 'Film'];

// 2 Credits, reads images: the cheapest chat model that can look at a picture the person attached.
const SKILL_MODEL = 'chat-gpt-6-luna';

const PREAMBLE = [
  "You are Veyrnox.ai's Studio assistant. Plan ONE job unless Storyboard; never generate or spend Credits.",
  'End with this exact block using a listed model id:',
  '```studio',
  '{"model":"<id>","prompt":"<the prompt>"}',
  '```',
  'Video: copy requested aspect and durationSeconds (actual output number).',
  'Be brief. Ask one question only when essential.',
].join('\n');

/** @type {{id:string, name:string, blurb:string, group:'Make'|'Edit'|'Plan'|'Film', model:string, starter:string, body:string}[]} */
export const SKILLS = [
  {
    id: 'prompt-writer', name: 'Prompt writer', group: 'Make', model: SKILL_MODEL,
    blurb: 'Turn a rough idea into a strong prompt and the right model.',
    starter: 'Describe what you want to create',
    body: 'Skill: Prompt writer. If needed, ask for subject, mood and style. Pick a listed image, video or audio model and say why. Write one plain-language prompt with subject, setting, light, composition, style and one clear video action. Offer one variation.',
  },
  {
    id: 'model-picker', name: 'Model picker', group: 'Plan', model: SKILL_MODEL,
    blurb: 'Find the cheapest model that does the job for your budget.',
    starter: 'What do you want to create, and how many Credits can you spend?',
    body: 'Skill: Model picker. Ask the goal and the budget in Credits if not given. Recommend up to three models from the list, the cheapest that does the job first, preferring ones marked best value when they fit, one line each: what it is good at and its Credits. Say plainly when a cheaper model will do. If they choose one, write a starter prompt for it.',
  },
  {
    id: 'fix-my-photo', name: 'Fix this photo', group: 'Edit', model: SKILL_MODEL,
    blurb: 'Upscale, cut out, expand or change a photo, with the cheapest tool.',
    starter: 'Attach your photo, or say what is wrong with it',
    body: 'Skill: Fix this photo. If they attached an image, look at it. Decide which edit they need: upscale (small or soft), remove the background (cut out the subject), expand (extend beyond the edges) or edit with a prompt (change something). Name the one cheapest tool that does it, by id from the list, and what to expect. Tools that take an image need it chosen in the Studio with From library: say so. For a tool without a text prompt use a short description such as "Remove the background".',
  },
  {
    id: 'edit-with-words', name: 'Edit with words', group: 'Edit', model: SKILL_MODEL,
    blurb: 'Describe a change to a photo as a precise edit.',
    starter: 'Attach your photo and say what to change',
    body: 'Skill: Edit with words. If they attached an image, look at it. Turn the request into a precise edit instruction: what to change, what must stay exactly the same, and how the new part should look. One change at a time works best: if they asked for several, split them and give the order. Use an image-to-image model from the list. Remind them to choose their image in the Studio with From library. Give the draft for the first change.',
  },
  {
    id: 'bring-to-life', name: 'Bring it to life', group: 'Make', model: SKILL_MODEL,
    blurb: 'Turn a still photo into a short moving clip.',
    starter: 'Attach a photo to animate',
    body: 'Skill: Bring it to life. Inspect an attached image; otherwise use the locked passport, or ask for a source. Write simple subject/camera motion, speed and what stays still. Use image-to-video; choose the source in Studio.',
  },
  {
    id: 'add-sound', name: 'Add sound', group: 'Edit', model: SKILL_MODEL,
    blurb: 'Describe the sound that fits a short video.',
    starter: 'What happens in your video?',
    body: 'Skill: Add sound. You cannot see video, so ask what happens in it. Describe the sound that fits in one or two sentences: ambience, effects, rhythm and mood, with no music unless they ask. Use the video-to-audio model from the list. Remind them to choose the clip from their Library in the Studio.',
  },
  {
    id: 'storyboard', name: 'Storyboard', group: 'Plan', model: SKILL_MODEL,
    blurb: 'Plan a short sequence of shots with a consistent look.',
    starter: 'What is the idea, and how long should it be?',
    body: 'Skill: Storyboard. If needed, ask for idea, length and platform. Plan 3-6 shots with subject, camera and mood. Keep character and style consistent. Override ONE: 3-6 ordered blocks, same model, numeric shot (from 1), shotCount and durationSeconds each; repeat the complete character and style because models have no memory.',
  },
  {
    id: 'oddling-continuity', name: 'Oddling continuity', group: 'Plan', model: SKILL_MODEL,
    blurb: 'Keep one Oddling, story and visual theme consistent across every shot.',
    starter: 'What should happen next in this Oddling story?',
    body: 'Skill: Oddling continuity. Preserve the locked passport: name, premise, voice, show and visual canon. Develop the scene without identity changes. Every draft repeats the complete character and visual canon; models have no memory. Without a passport, start in Oddling Studio.',
  },
  {
    id: 'fix-my-prompt', name: 'Fix my prompt', group: 'Make', model: SKILL_MODEL,
    blurb: 'Find out why a prompt went wrong and rewrite it.',
    starter: 'Paste the prompt and say what went wrong',
    body: 'Skill: Fix my prompt. They paste a prompt and say what went wrong, or attach the result. Name the likely cause in one or two lines: too vague, conflicting instructions, too many subjects, or the wrong model for the job. Rewrite the prompt and say what you changed. If a different model would suit better, say which.',
  },
  ...FILM_ASSISTANTS,
];

// The focused set exposed directly from the Agent composer. The broader Skills
// library remains available from its own page.
export const AGENT_COMPOSER_SKILLS = [
  {
    id: 'audio-creation', name: 'audio-creation', group: 'Make', model: SKILL_MODEL,
    blurb: 'Select an available audio model and prepare a production-ready sound prompt.',
    starter: 'What should the audio sound like?',
    body: 'Skill: Audio creation. Clarify the intended sound, duration and mood only when essential. Select a listed audio model that fits. Write one production-ready prompt covering the sound source, rhythm or pacing, atmosphere, texture and ending. Never claim to generate audio; prepare one Studio draft for review.',
  },
  {
    id: 'image-edit', name: 'image-edit', group: 'Edit', model: SKILL_MODEL,
    blurb: 'Perform natural-language editing on an image while preserving everything else.',
    starter: 'Attach an image and describe the change',
    body: 'Skill: Image edit. Inspect the attached image when present. Turn the request into one precise edit: what changes, how the result should look and what must remain unchanged. Select a listed image-edit or image-to-image model. Remind the person to choose the source image in Studio, then prepare the first edit as a Studio draft.',
  },
  {
    id: 'image-to-video', name: 'image-to-video', group: 'Make', model: SKILL_MODEL,
    blurb: 'Create a controlled video plan from a reference image.',
    starter: 'Attach the image you want to animate',
    body: 'Skill: Image to video. Inspect the attached image when present. Describe subject motion, camera motion, pace and what must stay stable. Select a listed image-to-video model and keep the action achievable in one short clip. Remind the person to choose the source image in Studio, then prepare one Studio draft.',
  },
  {
    id: 'media-generation', name: 'media-generation', group: 'Plan', model: SKILL_MODEL,
    blurb: 'Select the right image, video or audio model and prepare the generation.',
    starter: 'What media do you want to create?',
    body: 'Skill: Media generation. Determine whether the request should become an image, video or audio job. Select the best-fitting listed model, preferring a best-value option when it satisfies the request. Write one generation-ready prompt for that medium and prepare one Studio draft. Never generate or spend Credits in chat.',
  },
];

export const AGENT_COMPOSER_SKILL_IDS = AGENT_COMPOSER_SKILLS.map((skill) => skill.id);
const ALL_SKILLS = [...SKILLS, ...AGENT_COMPOSER_SKILLS];

export function skillById(id) {
  return ALL_SKILLS.find((s) => s.id === id) || null;
}

/** Known, unique skill ids from a launch URL. Repeated and comma-separated links both remain shareable. */
export function skillIdsFromSearch(search) {
  const params = new URLSearchParams(String(search || ''));
  const ids = params.getAll('skill').flatMap((value) => value.split(','));
  return [...new Set(ids.map((id) => id.trim()).filter((id) => skillById(id)))].slice(0, MAX_SELECTED_SKILLS);
}

const GROUP_OVERVIEW = {
  Make: {
    bestFor: 'Turning a rough idea into one generation-ready creative brief.',
    output: 'A checked Studio draft with a compatible model and prompt.',
  },
  Edit: {
    bestFor: 'Planning one clear change to a file you already have.',
    output: 'An edit-ready Studio draft plus the source file you need to choose.',
  },
  Plan: {
    bestFor: 'Making the model, budget or shot decisions before spending credits.',
    output: 'A concise plan and, when ready, one or more checked Studio drafts.',
  },
  Film: {
    bestFor: 'Working through one stage of the structured Film Studio workflow.',
    output: 'A stage-specific draft to review and save in Film Studio.',
  },
};

/** Public skill-page copy derived from the instructions the assistant actually follows. */
export function skillOverview(skill) {
  if (!skill) return null;
  const group = GROUP_OVERVIEW[skill.group] || GROUP_OVERVIEW.Make;
  return {
    introduction: skill.blurb,
    bestFor: group.bestFor,
    howTo: [
      skill.starter,
      'Answer one focused question if the specialist needs a missing detail.',
      skill.group === 'Film' ? 'Review and save the result in Film Studio.' : 'Review the prepared draft, then open it in Studio when you are ready.',
    ],
    output: group.output,
  };
}

/**
 * A Skills-library launch may carry one short idea into a new chat. Ignore the
 * idea unless its skill is known, and bound it before it reaches the composer.
 */
export function skillLaunchFromSearch(search) {
  const params = new URLSearchParams(String(search || ''));
  const skill = skillById(skillIdsFromSearch(search)[0]);
  if (!skill) return { skillId: '', idea: '' };
  return {
    skillId: skill.id,
    idea: String(params.get('prompt') || '').trim().slice(0, MAX_SKILL_IDEA),
  };
}

/** A feature-gated personal-skill link may open the saved list or the new-skill form. */
export function personalSkillLaunchFromSearch(search) {
  const mode = new URLSearchParams(String(search || '')).get('personas');
  return mode === 'new' || mode === 'manage' ? mode : '';
}

/** Studio models a draft may name: open (not gated), and not the Library-only editors, Auto Short or the video agent, which take no prompt. */
function draftable(models) {
  return (models || []).filter((m) => m && m.id && !m.gated && !m.isEdit && !m.takesTopic && !m.takesPlan);
}

function needsOf(m) {
  const slots = Object.entries(m.media || {}).filter(([, spec]) => spec && spec.required).map(([slot]) => slot);
  return slots.length ? slots.join('+') : '';
}

/** `id|kind|Credits` per model, plus `|needs image` where a source file is required and `|best value` for our lowest-cost supply. Cheapest first within a kind. */
export function catalogLines(models) {
  const order = { image: 0, video: 1, audio: 2 };
  return draftable(models)
    .slice()
    .sort((a, b) => (order[a.kind] ?? 3) - (order[b.kind] ?? 3) || (a.credits ?? 0) - (b.credits ?? 0) || fasterFirst(a, b) || a.id.localeCompare(b.id))
    .map((m) => `${m.id}|${m.kind}|${m.credits}${needsOf(m) ? `|needs ${needsOf(m)}` : ''}${m.bestValue ? '|best value' : ''}${videoSpec(m)}`);
}

function videoSpec(m) {
  const times = [...new Set(videoOptions(m).map(o => o.seconds))];
  return times.length ? '|' + times.join('/') + 's ' + modelAspectRatios(m).join('/') : '';
}

/** Put one cheapest model of every available media kind first, then the remaining price-sorted catalog. */
export function prioritizedCatalogLines(models) {
  const lines = catalogLines(models);
  const first = [];
  for (const kind of ['image', 'video', 'audio']) {
    const line = lines.find((item) => item.includes(`|${kind}|`));
    if (line) first.push(line);
  }
  const reserved = new Set(first);
  return [...first, ...lines.filter((line) => !reserved.has(line))];
}

const uniqueSkills = (skills) => [...new Map((skills || []).filter(Boolean).map((skill) => [skill.id, skill])).values()].slice(0, MAX_SELECTED_SKILLS);
const boundedContext = (context) => String(context || '').trim().slice(0, 2200);
export function estimateInstructionTokens(text) {
  let ascii = 0; let other = 0;
  for (const ch of String(text || '')) {
    if (ch.codePointAt(0) < 0x80) ascii += 1;
    else other += 1;
  }
  return Math.ceil(ascii / 4) + other;
}
const withinInstructionLimits = (text) => text.length <= MAX_INSTRUCTIONS && estimateInstructionTokens(text) <= MAX_INSTRUCTION_TOKENS;
const contextCandidates = (context) => {
  const full = boundedContext(context);
  return [full];
};
const skillText = (skills) => skills.length === 1
  ? skills[0].body
  : `Active skills — use them together for one result:\n\n${skills.map((skill, index) => `${index + 1}. ${skill.body}`).join('\n\n')}`;
const instructionHead = (skills, context) => {
  const project = String(context || '').trim();
  return `${PREAMBLE}\n\n${skillText(skills)}${project ? `\n\nProject context — preserve it in every result:\n${project}` : ''}\n\nModels (id|kind|Credits per generation):\n`;
};

function fittingContext(skills, models, context) {
  const reserve = prioritizedCatalogLines(models).slice(0, 3).join('\n');
  return contextCandidates(context).find((project) => withinInstructionLimits(`${instructionHead(skills, project)}${reserve}${reserve ? '\n' : ''}`)) ?? null;
}

/** Keep only whole specialists that leave room for one live model of every available media kind. */
export function fittingSkills(skills, models, context = '') {
  const kept = [];
  for (const skill of uniqueSkills(skills)) {
    const candidate = [...kept, skill];
    if (fittingContext(candidate, models, context) !== null) kept.push(skill);
  }
  return kept;
}

/** A locked workflow may name one specialist that must survive the instruction budget.
 * If it cannot fit, return nothing rather than silently keeping shorter optional skills. */
export function fittingSkillsWithRequired(skills, models, context = '', requiredId = '') {
  const selected = uniqueSkills(skills);
  const required = selected.find((skill) => skill.id === requiredId);
  if (!required) return [];
  const ordered = [required, ...selected.filter((skill) => skill.id !== requiredId)];
  const kept = fittingSkills(ordered, models, context);
  return kept[0]?.id === requiredId ? kept : [];
}

/**
 * The text copied onto a new chat when a skill is chosen: the shared preamble, the skill, then the live model list. Never
 * longer than the chat allows; if the list does not fit, whole lines are dropped from the end, never cut mid-line.
 */
export function skillsInstructions(skills, models, context = '') {
  const selected = fittingSkills(skills, models, context);
  if (!selected.length) return '';
  const project = fittingContext(selected, models, context);
  if (project === null) return '';
  const head = instructionHead(selected, project);
  let out = head;
  for (const line of prioritizedCatalogLines(models)) {
    const next = `${out}${line}\n`;
    if (!withinInstructionLimits(next)) break;
    out = next;
  }
  return out.trimEnd();
}

export function skillInstructions(skill, models) {
  return skillsInstructions(skill ? [skill] : [], models);
}

// A block that is finished, or still arriving and open to the end. Another code block on its own line also ends it, so that block stays
// whole. A lone beginning of the opening line ("```stu") is hidden too, so nothing raw flashes past while a reply is written.
const BLOCK = /```studio(?![\w-])([\s\S]*?)(?:(?=\n```[\w+#-]+[ \t]*\r?\n)|```|$)/g;
const FENCE = /```studio[ \t]*\r?\n([\s\S]*?)```/g;
const OPENING = /(?:^|\n)```s(?:t(?:u(?:di?)?)?)?$/;
// One to three backticks alone on the last line: while a reply arrives nobody can tell yet whether they open a Studio block.
const LONE_MARKS = /(?:^|\n)[ \t]*`{1,3}$/;
// The same line that starts or ends a code block in lib/chatMarkdown.js, kept to that one line and read in linear time.
const CODE_FENCE = /^[ \t]*```[ \t]*(?:[A-Za-z0-9_+.-]{1,20}[ \t]*)?\r?$/gm;
// The same block without its backticks: the word alone at the start of a line, then one JSON object. Its beginning may still be arriving.
const BARE = /^ {0,3}studio\s*(?=\{)/gm;
const BARE_OPENING = /(?:^|\n) {0,3}(?:st?|stud?|studi|studio\s*)$/;
const DRAFT_FIELDS = ['model', 'prompt', 'aspect'];

/** A code block has begun before `at` and not ended. */
const insideCode = (text, at) => (text.slice(0, at).match(CODE_FENCE)?.length ?? 0) % 2 === 1;

/** The place where an arriving reply ends in the beginning of a block, or null. Marks that end a code block stay. */
function arrivingMarks(rest) {
  const lone = LONE_MARKS.exec(rest);
  return lone && !insideCode(rest, lone.index) ? lone : null;
}

function draftIn(body) {
  try {
    const raw = JSON.parse(body);
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  } catch { return null; }
}

/** The draft in the text of a block, checked against the live catalog, or null. The one place where a card is made. */
function draftOf(body, byId) {
  const raw = draftIn(body);
  const m = raw && typeof raw.model === 'string' ? byId.get(raw.model) : null;
  const prompt = raw && typeof raw.prompt === 'string' ? raw.prompt.trim() : '';
  if (!m || !prompt || prompt.length > MAX_DRAFT_PROMPT) return null;
  return {
    model: m.id, name: m.name, kind: m.kind, credits: m.credits, prompt,
    aspect: typeof raw.aspect === 'string' && modelAspectRatios(m).includes(raw.aspect) ? raw.aspect : null,
    needs: Object.entries(m.media || {}).filter(([, spec]) => spec && spec.required).map(([slot]) => slot),
  };
}

const catalogOf = (models) => new Map(draftable(models).map((m) => [m.id, m]));

/**
 * The Studio drafts in an assistant reply, checked against the live catalog: a known open model, a non-empty prompt, and an
 * aspect only if that model takes it. Anything else in the block is ignored, and a draft that fails is skipped, so a
 * confused or hostile reply can offer nothing the Studio would not accept. Prices are read from the catalog, never the text.
 * `rules` (see `replyRules`) are the stricter ones of a reply that was made without a chosen skill.
 *
 * @returns {{model:string, name:string, kind:string, credits:number, prompt:string, aspect:string|null, needs:string[]}[]}
 */
export function parseStudioDrafts(text, models, rules = {}) {
  if (typeof text !== 'string' || !text.includes('studio')) return [];
  if (rules.strict) return offerBlocks(text, models, rules).flatMap(({ draft }) => (draft ? [draft] : []));
  return cardsIn(text, models).map(({ draft }) => draft);
}

/** The drafts of a skill's reply that get a card, each with the place of its block: the first six that pass the checks. */
function cardsIn(text, models) {
  const byId = catalogOf(models);
  return [...text.matchAll(FENCE)].flatMap((match) => {
    const draft = draftOf(match[1], byId);
    return draft ? [{ index: match.index, draft }] : [];
  }).slice(0, MAX_DRAFTS);
}

const ESCAPES = { n: '\n', t: '\t', r: '' };
const FIELD = /"([\w-]+)"\s*:\s*(?:"((?:[^"\\]|\\[\s\S])*)"?|[^\s,}"]*)[ \t]*,?(?:\s*\})?/g;
const CUT_FIELD = /([{,]\s*)"([a-z]*)"?\s*:?$/;

/** The words in a Studio block that is cut or broken: its prompt and anything written around it, without the block's own marks. */
function wordsIn(body) {
  const text = body.trim();
  if (!text.startsWith('{')) return text;
  return text
    .replace(CUT_FIELD, (all, before, name) => (DRAFT_FIELDS.some((field) => field.startsWith(name)) ? before : all))
    .replace(FIELD, (_, name, value) => (name === 'prompt' && value ? value.replace(/\\([\s\S])/g, (__, c) => ESCAPES[c] ?? c) : ''))
    .replace(/^[\s{]+/, '').replace(/(?<![\s,])[\s,]+$/, '');
}

/**
 * The words of a reply without its Studio blocks: the card under the reply stands for them (the phone's `withoutDrafts`). Only the
 * place of a removed block is tidied; all other text, code blocks included, stays exactly as written. A block that is cut or broken
 * can have no card, so once the reply is finished its words are shown in its place. With `models`, the same goes for the prompt of a
 * whole block that gets no card, because its model is not for sale, it is one too many, or for any other reason.
 */
export function withoutStudioBlocks(text, finished = false, models = null) {
  if (typeof text !== 'string') return '';
  if (!text.includes('```s') && (finished || !LONE_MARKS.test(text))) return text;
  let out = '';
  let from = 0;
  const cards = new Set(finished && models ? cardsIn(text, models).map(({ index }) => index) : []);
  const add = (part) => { if (part.trim()) out = out ? `${out.trimEnd()}\n\n${part}` : part; };
  const literal = (part) => { if (from) add(part.replace(/^[ \t]*(?=\S)|^(?:[ \t]*\r?\n)+/, '')); else out = part; };
  const remove = (start, end, words) => {
    literal(text.slice(from, start));
    out = out.trimEnd();
    add(words);
    from = end;
  };
  for (const match of text.matchAll(BLOCK)) {
    const end = match.index + match[0].length;
    const cut = end === text.length && !match[0].slice('```studio'.length).endsWith('```');
    remove(match.index, end, !finished ? '' : cut || !draftIn(match[1]) ? wordsIn(match[1]) : models && !cards.has(match.index) ? promptIn(match[1]) : '');
  }
  const rest = text.slice(from);
  const opening = OPENING.exec(rest) || (finished ? null : arrivingMarks(rest));
  if (opening) remove(from + opening.index, text.length, '');
  if (!from) return text;
  literal(text.slice(from));
  return out;
}

/**
 * How a reply is read. A reply made without a chosen skill gets the strict rules of the platform's own offer (ADR-0073 amendment 1): its
 * first block ends what is shown, a block without its backticks counts, and after a file of the person's own there is no picture or video card.
 * A skill's reply, and one that is not known to be without a skill, is read as before: every word around its blocks shows, and a skill can
 * use the person's photo.
 */
export function replyRules(messages, m, withoutSkill = false) {
  return withoutSkill === true ? { strict: true, ownMedia: hasOwnMedia(messages, m.id) } : {};
}

/** The saved instructions of a chat hold no skill: each skill asks for a Studio block, as the server also tells them apart. Unknown is not "no". */
export const hasNoSkill = (instructions) => typeof instructions === 'string' && !instructions.includes('```studio');

/** What the reply shows as text. In a finished reply a block with no card, such as one whose model is closed, shows its prompt. */
export function replyText(text, models, finished, rules = {}) {
  return rules.strict ? offerText(text, models, finished, rules) : withoutStudioBlocks(text, finished, models);
}

/**
 * What Copy gives for a finished reply: the words that show, and the full prompt of every card, in the order of the reply. With no list of
 * models no block has a card, so each prompt stands in the place of its own block.
 */
export function replyCopy(text, models, rules = {}) {
  if (!rules.strict) return withoutStudioBlocks(text, true, []);
  if (typeof text !== 'string') return '';
  const prompts = offerBlocks(text, models, rules).map(({ body, draft }) => draft?.prompt ?? (rules.ownMedia ? '' : promptIn(body)));
  const shown = prompts.filter(Boolean);
  return shown.length ? [wordsBefore(text, true), ...shown].filter((part) => part.trim()).join('\n\n') : wordsBefore(text, true);
}

/**
 * A reply that tried to give a card and could not: a Studio block whose model is unknown or closed, that is cut or broken, or that is one
 * too many. Asked only of a finished reply, where the screen then points to Create. An opening line cut before "```stu" may be any code.
 */
export function hasBlockWithoutCard(text, models, rules = {}) {
  if (typeof text !== 'string' || !text.includes('stu')) return false;
  const missing = rules.strict ? offerBlocks(text, models, rules).some(({ draft }) => !draft) : [...text.matchAll(BLOCK)].length > parseStudioDrafts(text, models).length;
  return missing || /(?:^|\n)```stu(?:di?)?$/.test(text);
}

// ---- The strict rules, for a reply made without a chosen skill ----

/** Where the object that starts at `from` ends, or -1 when it is cut. Braces inside its texts do not count. */
function objectEnd(text, from) {
  let depth = 0;
  let quoted = false;
  for (let i = from; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) { if (c === '\\') i += 1; else if (c === '"') quoted = false; } else if (c === '"') quoted = true;
    else if (c === '{') depth += 1;
    else if (c === '}') { depth -= 1; if (!depth) return i + 1; }
  }
  return -1;
}

/** An object that can only be meant as a draft; any other JSON after the word "studio" belongs to the reply. */
function meantAsDraft(body) {
  const raw = draftIn(body);
  if (!raw) return new RegExp(`^\\{\\s*"(?:${DRAFT_FIELDS.join('|')})"`).test(body);
  const names = Object.keys(raw);
  return ('model' in raw && 'prompt' in raw) || (names.length > 0 && names.every((name) => DRAFT_FIELDS.includes(name)));
}

/**
 * The first draft written without its backticks, or null. Nothing after it is shown, so one is enough. `whole` is false when it is cut or
 * when another object follows it.
 */
function bareBlock(text, finished) {
  const fences = [];
  for (const match of text.matchAll(BARE)) {
    if (!fences.length) fences.push(...[...text.matchAll(CODE_FENCE)].map((m) => m.index), Infinity);
    if (fences.findIndex((at) => at >= match.index) % 2 === 1) continue;
    const start = match.index + match[0].length;
    const end = objectEnd(text, start);
    const body = text.slice(start, end < 0 ? text.length : end);
    // While it arrives nobody can tell yet what an open object will be, so it waits.
    if (end < 0 && !finished) return { index: match.index, end: text.length, body, whole: false };
    if (meantAsDraft(body)) {
      const rest = end < 0 ? '' : text.slice(end);
      return { index: match.index, end: text.length, body: end < 0 ? body : bareBody(text, start, end), whole: end > 0 && !/^\s*\{/.test(rest) && !rest.match(BARE) };
    }
    if (end < 0) return null;
  }
  return null;
}

/** Every Studio block of a reply, in order. `whole` means that it is complete, so its draft may become a card. */
function studioBlocks(text, finished = true) {
  const blocks = [...text.matchAll(BLOCK)].map((match) => {
    const end = match.index + match[0].length;
    return {
      index: match.index, body: match[1],
      whole: /^[ \t]*\r?\n/.test(match[1]) && (end < text.length || match[0].slice('```studio'.length).endsWith('```')),
    };
  });
  const bare = bareBlock(blocks.length ? text.slice(0, blocks[0].index) : text, finished);
  return bare ? [{ ...bare, whole: bare.whole && !blocks.length }, ...blocks] : blocks;
}

/**
 * The blocks with their draft. One that is too many has none, and so has a picture or video after a file of the person's own: a draft
 * carries words only, so its card would leave that file out.
 */
function offerBlocks(text, models, { ownMedia = false }) {
  const byId = catalogOf(models);
  let cards = 0;
  return studioBlocks(text).map(({ body, whole }) => {
    const found = whole && cards < MAX_DRAFTS ? draftOf(body, byId) : null;
    const draft = found && (!ownMedia || found.kind === 'audio') ? found : null;
    if (draft) cards += 1;
    return { body, draft };
  });
}

const PROMPT_START = /"prompt"\s*:\s*"/;
const NAME = /"([\w-]+)"\s*:\s*/y;
const CUT_NAME = /"([\w-]*)"?\s*(?::\s*)?$/y;
const VALUE = /"((?:[^"\\]|\\[\s\S])*)("?)|[^\s,}"]*/y;
const NEXT_DRAFT = new RegExp(`\\{\\s*"(?:${DRAFT_FIELDS.join('|')})"\\s*:`, 'y');
const PLAIN = { ...ESCAPES, b: '', f: '', '"': '"', '\\': '\\', '/': '/', "'": "'", '\n': '\n' };

function matchAt(pattern, text, at) {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

/** The value reads as that of a field of a draft: no space at its ends, none at all when it is cut, and without marks only null or a shape. */
function fieldValue(name, [bare, quoted, closed]) {
  if (quoted === undefined) return !bare || bare === 'null' || (name === 'aspect' && /^[\d:]+$/.test(bare));
  return closed ? quoted === quoted.trim() : !/\s/.test(quoted);
}

/**
 * What the quote mark at `quote` would leave behind if it closed the prompt: nothing but other fields and the end of the block ('end'), that
 * and more text on the same line ('text') or on a later one ('line'), or a block that is cut there ('cut'). Null means that it is a quote
 * mark in the prompt. A draft has each field once, so a name in `used` is prompt text too. Only the first quote mark may have an unknown
 * field after it.
 */
function afterPrompt(body, quote, used, first) {
  const names = new Set(used);
  const isField = (name) => (first || DRAFT_FIELDS.includes(name)) && !names.has(name);
  const skip = (from, marks) => { let at = from; while (at < body.length && marks.includes(body[at])) at += 1; return at; };
  let at = skip(quote + 1, ' \t\r\n');
  if (at < body.length && body[at] !== ',' && body[at] !== '}') return null;
  while ((at = skip(at, ' \t\r\n,')) < body.length && body[at] !== '}') {
    const name = matchAt(NAME, body, at);
    if (!name) {
      const cut = matchAt(CUT_NAME, body, at);
      return cut && (first || DRAFT_FIELDS.some((field) => isField(field) && field.startsWith(cut[1]))) ? 'cut' : null;
    }
    if (!isField(name[1])) return null;
    names.add(name[1]);
    const value = matchAt(VALUE, body, at + name[0].length);
    if (DRAFT_FIELDS.includes(name[1]) && !fieldValue(name[1], value)) return null;
    at += name[0].length + value[0].length;
    if (!value[0] && at < body.length) return null;
  }
  if (at >= body.length) return 'cut';
  const close = at;
  at = skip(at, ' \t\r\n,}]');
  if (at >= body.length || matchAt(NEXT_DRAFT, body, at)) return 'end';
  return body.slice(close, at).includes('\n') ? 'line' : 'text';
}

/**
 * Where the prompt that starts at `start` ends in a block that is not valid JSON, or -1 when no quote mark closes it. Line breaks and quote
 * marks may stand in the prompt as they are, so the mark that closes it is known by what follows it. Read once, in linear time.
 */
function promptEnd(body, start) {
  const used = ['prompt', ...DRAFT_FIELDS.filter((name) => body.slice(0, start).includes(`"${name}"`))];
  let first = true;
  let open = 0;
  const found = {};
  for (let i = start; i < body.length; i += 1) {
    const c = body[i];
    if (c === '\\') i += 1;
    else if (c === '{') open += 1;
    else if (c === '}') open -= 1;
    else if (c === '"') {
      const after = afterPrompt(body, i, used, first);
      if (after === 'end') return i;
      // With an open brace in the prompt, the brace after this mark belongs to the prompt too.
      if (after === 'cut' || (after === 'line' && open <= 0) || (after === 'text' && first && open <= 0)) found[after] ??= i;
      first = false;
    }
  }
  return found.line ?? found.text ?? found.cut ?? -1;
}

/** A prompt with no end: all of it, without the marks that the block itself left at the end. */
function withoutEndMarks(words) {
  let text = words.trimEnd();
  if (text.endsWith('}') && text.split('}').length > text.split('{').length) text = text.slice(0, -1).trimEnd();
  return text;
}

/** The whole prompt in a block, also when the block is cut or broken. Nothing else that is written in a block is shown. */
function promptIn(body) {
  const raw = draftIn(body);
  if (raw) return typeof raw.prompt === 'string' ? raw.prompt.trim() : '';
  // One or two backticks alone on the last line are the beginning of the end of the block.
  const text = body.trimEnd().replace(/\n[ \t]*`{1,2}$/, '').trimEnd();
  const key = PROMPT_START.exec(text);
  if (!key) return '';
  const start = key.index + key[0].length;
  const end = promptEnd(text, start);
  return (end < 0 ? withoutEndMarks(text.slice(start)) : text.slice(start, end))
    .replace(/\\(?:u([0-9a-fA-F]{4})|u[0-9a-fA-F]{0,3}$|([\s\S])|$)/g, (_, code, c) => (code ? String.fromCharCode(parseInt(code, 16)) : c ? PLAIN[c] ?? `\\${c}` : '')).trim();
}

/** The text of a draft without its backticks. If it breaks off inside the prompt, a brace there was taken for its end: then all that follows. */
function bareBody(text, start, end) {
  const body = text.slice(start, end);
  const key = draftIn(body) ? null : PROMPT_START.exec(body);
  return key && promptEnd(body, key.index + key[0].length) < 0 ? text.slice(start) : body;
}

/** The words before the first block, as written. Nothing after it is shown, because a model may put notes to itself there. */
function wordsBefore(text, finished) {
  const [first] = studioBlocks(text, finished);
  if (first) return text.slice(0, first.index).trimEnd();
  const opening = OPENING.exec(text);
  if (opening) return text.slice(0, opening.index).trimEnd();
  const arriving = finished ? null : LONE_MARKS.exec(text) || BARE_OPENING.exec(text);
  return arriving && !insideCode(text, arriving.index) ? text.slice(0, arriving.index).trimEnd() : text;
}

/** The words, then the prompt of each block with no card. Not after a file of the person's own: the prompt leaves that file out. */
function offerText(text, models, finished, rules) {
  if (typeof text !== 'string') return '';
  const words = wordsBefore(text, finished);
  if (!finished || rules.ownMedia) return words;
  const prompts = offerBlocks(text, models, rules).filter(({ draft }) => !draft).map(({ body }) => promptIn(body)).filter(Boolean);
  return prompts.length ? [words, ...prompts].filter((part) => part.trim()).join('\n\n') : words;
}

/** The person added a file of their own before this reply, in the same message or an earlier one. */
export function hasOwnMedia(messages, replyId) {
  const at = messages.findIndex((m) => m.id === replyId);
  return (at < 0 ? messages : messages.slice(0, at)).some((m) => m.role === 'user' && m.attachments?.length > 0);
}

export function turnContexts(messages) {
  const contexts = new Map();
  let previous = '';
  for (const message of messages) {
    if (message.role === 'user') {
      const text = String(message.content || '');
      previous = /^(?:now )?(?:make it|same (?:shot|video)|keep that|try again|continue\b)/i.test(text.trim())
        ? (previous + '\n' + text).slice(0,12001) : text;
    } else if (message.role === 'assistant') contexts.set(message, previous);
  }
  return contexts;
}

export function videoPlan(text, models, rules, request, live) {
  const cards = parseStudioDrafts(text, models, rules);
  const first = cards.find(d => d.kind === 'video');
  if (!first) return { cards };
  const blocks = studioBlocks(text);
  const raw = blocks.map(b => b.whole ? draftIn(b.body) : null);
  const prose = rules.strict ? text.slice(0, blocks[0]?.index) : text.replace(BLOCK, ' ');
  return fitVideo(request || '', raw, cards, live && models.find(m => m.id === first.model), prose);
}
