import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { GENERATION_PROMPT_MAX, NEGATIVE_PROMPT_MAX, VEO_3_1_PROMPT_MAX } from '../lib/generationPromptLimits.js';
import { REGISTRY, capabilityFor, checkInputs } from '../lib/modelCapabilities.js';
import { cleanCreateDraft } from '../lib/createDraftRecovery.js';
import { ALL_TEMPLATES, PRESETS } from '../app/veyrnox/_lib/templates.js';
import { draftForTemplate } from '../app/veyrnox/_lib/templateDraft.js';
import { filmStarterForTemplate } from '../app/veyrnox/_lib/filmTemplateDraft.js';
import { modelIdForName, templateModelId } from '../app/veyrnox/_lib/tokens.js';
import { writeStudioDraft, takeStudioDraft } from '../app/veyrnox/_lib/landingDraft.js';
import { sourcePromptAuditForModel } from '../app/veyrnox/_lib/sourcePromptAudit.js';

import { SOURCE_PROMPT_RECORDS as sourceRecords } from '../app/veyrnox/_lib/sourcePromptRecords.js';

const memoryStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
};

test('positive generation capabilities use 30,000 or an explicit verified provider cap', () => {
  const providerCaps = new Map([
    ['fal-ai/minimax-h3-max-recast', 1000], // Frozen Swap contract (ADR-0329).
    ['market:bytedance/seedance-2', 20000], // Official kie reference contract (ADR-0333).
    ['market:kling-3.0/video-std', 2000], // Staged kie contract (ADR-0342).
    ['market:bytedance/seedance-2-mini', 2000], // Staged kie contract (ADR-0342).
    ['market:wan/2-6-flash-image-to-video', 1500], // Staged kie contract (ADR-0342).
    ['market:seedream/5-flash-text-to-image', 2000], // Staged kie contract (ADR-0342).
    ['market:wan/2-5-text-to-video', 800],
    ['market:kling-2.6/text-to-video', 2500], // kie's published limit (PROMPT-LIMIT-DYNAMIC-01).
    ['market:kling-3.0/video', 2500], // kie's published single-shot limit.
    ['market:hailuo/02-text-to-video-standard', 1500],
    ['market:nano-banana-pro', 20000], // kie's published limit.
    ['market:google/nano-banana', 20000], // kie's published limit.
    ['market:flux-2/pro-text-to-image', 5000], // kie's published limit.
    ['market:seedream/4.5-text-to-image', 3000], // kie's published limit.
    ['fal-ai/kling-video/v3/pro/image-to-video', 2500], // Kling 3.0 image-to-video: inferred from job history, see KLING_V3_PROMPT_MAX.
    ['fal-ai/kling-video/v3/standard/image-to-video', 2500],
    ['crun:kling/v3', 2500],
    ['crun:kling/v3-std', 2500],
    ['crun:kling/v2-6', 2500],
    ['crun:kling/o1-r2v-1080', 2500],
    ['crun:kling/v3-omni-r2v', 2500], // Crun's documented limit for template swaps (ADR-0351 amendment 24).
    ['crun:kling/v4-r2v', 8000], // Crun's documented limit for template swaps (ADR-0351 amendment 24).
    ['crun:kling/o1-r2v-ref', 2500], // Crun's documented limit (0586).
    ['crun:kling/o1-r2v', 2500], // Crun's documented limit for template swaps (ADR-0351 amendment 21).
    ['crun:suno/music-generate', 500], // Our Suno simple-brief cap (Suno allows 3000; ADR-0376).
    ['crun:suno/sounds-generate', 500], // Dedicated CRUN sound-effects prompt bound (docs read 2026-11-24).
    ['crun:flux-2-pro', 5000], // Crun's documented limit (0581).
    ['crun:flux-2-pro-no-seed', 5000], // Same proved Crun model; the alias only removes seed.
    ['crun:google/nano-banana', 20000], // Crun's documented limit.
    ['crun:google/nano-banana-pro', 20000], // Crun's documented limit.
    ['crun:google/nano-banana-pro-edit', 20000], // Same model with documented reference images.
    // Current text contracts for the unlisted models, checked 2026-12-27.
    ['crun:openai/gpt-image-2-5', 20000], ['crun:openai/gpt-image-2-6', 20000],
    ['crun:happywan-prime-t2v', 25000],
    ['crun:google/nano-banana-3', 20000], ['crun:google/nano-banana-3-edit', 20000], // Crun's documented limit, read 2026-12-24.
    ['crun:bytedance/seedream-4', 5000], // Crun's documented limit.
    ['crun:sandai/magi-2-t2v', 15000], // Crun's documented limit.
    ['crun:minimax/hailuo-02', 1500], // Crun's documented limit (0727).
    ['crun:wan/2-5-preview-t2v', 1500], // Crun's documented limit (0727); the kie route's 800 still applies.
    ...['crun:google/veo3-1-lite-t2v', 'crun:google/veo3-1-fast-t2v', 'crun:google/veo3-1-t2v', 'veo:veo3_lite', 'veo:veo3_fast', 'veo:veo3', 'fal-ai/veo3.1', 'fal-ai/veo3.1/fast']
      .map(endpoint => [endpoint, VEO_3_1_PROMPT_MAX]), // Google reads 1,024 tokens; see VEO_3_1_PROMPT_MAX.
    ['fal-ai/ace-step-1.5', 512], // fal's published limits from here down.
    ['fal-ai/elevenlabs/sound-effects/v2', 450],
    ['fal-ai/kling-video/v2.6/pro/text-to-video', 2500],
    ['fal-ai/kling-video/o1/video-to-video/reference', 2500],
    ['fal-ai/minimax/hailuo-02/standard/text-to-video', 2000],
    ['fal-ai/wan-25-preview/text-to-video', 1500],
    ['crun:kling/avatar', 2500], // Crun's documented limit (0581).
    ['higgsfield:kling-video/v3.0/pro/image-to-video', 2500],
    ['higgsfield:kling-video/v2.6/pro/text-to-video', 2500],
  ]);
  for (const [endpoint, record] of Object.entries(REGISTRY)) {
    const prompt = record.inputs?.prompt;
    if (!prompt) continue;
    if (record.kind === 'speech') assert.ok(prompt.max <= 2_000, endpoint);
    else assert.equal(prompt.max, providerCaps.get(endpoint) ?? GENERATION_PROMPT_MAX, endpoint);
  }
  assert.equal(NEGATIVE_PROMPT_MAX, 2_000);
});

test('the pre-debit model contract accepts 30,000 characters and rejects 30,001', () => {
  const record = capabilityFor('bytedance/seedance-2.0-fast');
  assert.equal(checkInputs(record, { prompt: 'x'.repeat(GENERATION_PROMPT_MAX) }).ok, true);
  assert.deepEqual(checkInputs(record, { prompt: 'x'.repeat(GENERATION_PROMPT_MAX + 1) }), { ok: false, error: 'inputs_invalid:prompt' });
});

test('the reported 3,722-character exact prompt reaches Create unchanged despite unsupported references', () => {
  const template = ALL_TEMPLATES.find((item) => item.id === 'event-character-swap');
  const prompt = sourceRecords[template.id].prompt;
  assert.equal(prompt.length, 3_722);
  const exactTemplate = { ...template, prompt, sourcePrompt: prompt, sourcePromptOrigin: 'community-source-exact', sourcePromptRunnable: false };
  assert.equal(draftForTemplate(exactTemplate, modelIdForName(template.model)).prompt, prompt);
  assert.equal(checkInputs(capabilityFor('bytedance/seedance-2.0-fast'), { prompt }).ok, true);
  assert.equal(filmStarterForTemplate({ ...template, prompt }, prompt).prompt, prompt);
  assert.equal(cleanCreateDraft({ modelId: modelIdForName(template.model), prompt }).prompt, prompt);
  const storage = memoryStorage();
  assert.equal(writeStudioDraft(storage, { prompt, model: modelIdForName(template.model) }, 1_000), true);
  assert.equal(takeStudioDraft(storage, modelIdForName(template.model), 1_001).prompt, prompt);
});

test('all recorded exact community prompts fit the new contract without truncation', () => {
  const prompts = Object.values(sourceRecords)
    .filter((record) => record.sourcePromptAvailable && typeof record.prompt === 'string')
    .map((record) => record.prompt);
  assert.equal(prompts.length, 774 + 96 + 30 + 59 + 40 + 54); // Includes 54 exact December Trends image prompts.
  assert.ok(prompts.includes(sourceRecords['flying-elf'].prompt));
  assert.ok(prompts.includes(sourceRecords['christmas-tree-ornament'].prompt));
  assert.ok(Math.max(...prompts.map((prompt) => prompt.length)) <= GENERATION_PROMPT_MAX);
  assert.ok(prompts.some((prompt) => prompt.length > 20_000));
});

test('product prompt-audit documents keep the recalculated exact-prompt counts', () => {
  const audit = readFileSync('docs/product/template-prompt-audit-2026-10-29.md', 'utf8').replace(/\s+/g, ' ');
  const recipes = readFileSync('docs/product/template-recipes.md', 'utf8').replace(/\s+/g, ' ');
  const compatible = PRESETS.filter(p => p.sourcePromptRunnable).length;
  const incompatible = PRESETS.length - compatible;
  assert.ok(audit.includes(`Audit-compatible: **${compatible}**; incompatible: **${incompatible}**.`));
  assert.ok(recipes.includes(`${compatible} public exact prompts are compatible and ${incompatible} incompatible`));
  assert.match(audit, /No copy-only blocking/);
  assert.match(recipes, /Compatibility flags are informational by owner decision/);
});

test('the formerly clipped 2,077-character exact prompt now fits the product contract whole', () => {
  const template = ALL_TEMPLATES.find((item) => item.id === 'football-showstopper');
  const prompt = sourceRecords[template.id].prompt;
  const audit = sourcePromptAuditForModel(template.id, GENERATION_PROMPT_MAX);
  assert.equal(prompt.length, 2_077);
  assert.equal(audit.characterCount, prompt.length);
  assert.equal(audit.runnable, true);
  assert.equal(audit.modelPromptMax, undefined);
  assert.ok(!audit.issues.includes('model-prompt-limit-exceeded'));
  assert.equal(draftForTemplate({ ...template, prompt, sourcePrompt: prompt, sourcePromptOrigin: 'community-source-exact', sourcePromptRunnable: audit.runnable }, modelIdForName(template.model)).prompt, prompt);
});

test('web, API, MCP and mobile boundaries all reference the shared 30,000 contract', () => {
  const api = readFileSync('app/api/v1/generations/route.js', 'utf8');
  const validation = readFileSync('lib/generationInputValidation.js', 'utf8');
  const mcp = readFileSync('lib/veyrnoxMcp.js', 'utf8');
  const mobile = readFileSync('apps/mobile/src/lib/promptLimits.ts', 'utf8');
  const mobileCreate = readFileSync('apps/mobile/src/components/create/CreateForm.tsx', 'utf8');
  const mobileTemplate = readFileSync('apps/mobile/src/app/(app)/templates/[id].tsx', 'utf8');
  const mobileMake = readFileSync('apps/mobile/src/components/chat/MakePanel.tsx', 'utf8');
  const mobileChat = readFileSync('apps/mobile/src/app/(app)/chat/[id].tsx', 'utf8');
  const webMediaComposer = readFileSync('app/veyrnox/_components/chat/MediaComposer.js', 'utf8');
  const webEditor = readFileSync('app/veyrnox/_components/editor/GenerationPanel.js', 'utf8');
  const mobileFilm = readFileSync('apps/mobile/src/lib/filmStudio.ts', 'utf8');
  const mobileFilmBreakdown = readFileSync('apps/mobile/src/components/film/FilmBreakdownStage.tsx', 'utf8');
  const mobileFilmOutput = readFileSync('apps/mobile/src/components/film/FilmPromptOutput.tsx', 'utf8');
  const mobileFilmPrompts = readFileSync('apps/mobile/src/components/film/FilmPromptsStage.tsx', 'utf8');
  const webFilmPrompts = readFileSync('app/veyrnox/_components/film/FilmPrompts.js', 'utf8');
  const mcpRoute = readFileSync('app/api/v1/mcp/route.js', 'utf8');
  const webCreate = readCreateSource();
  const webTemplate = readFileSync('app/veyrnox/_components/TemplateRecipe.js', 'utf8');
  const priceSlip = readFileSync('app/veyrnox/_components/PriceSlip.js', 'utf8');
  assert.match(validation, /prompt: \{ kind: 'string', max: GENERATION_PROMPT_MAX \}/);
  assert.match(validation, /const MAX_INPUTS_BYTES = 256 \* 1024/);
  assert.match(validation, /const MAX_NON_PROMPT_INPUTS_BYTES = 8 \* 1024/);
  assert.match(validation, /nonPromptInputs[\s\S]*MAX_NON_PROMPT_INPUTS_BYTES/);
  assert.match(api, /const MAX_REQUEST_BYTES = 512 \* 1024/);
  assert.match(mcp, /prompt: z\.string\(\)\.min\(1\)\.max\(GENERATION_PROMPT_MAX\)/);
  assert.match(mobile, /GENERATION_PROMPT_MAX = 30_000/);
  assert.doesNotMatch(mobileCreate, /presetPrompt\.slice\(0, (?:2000|4000|GENERATION_PROMPT_MAX)\)/);
  assert.doesNotMatch(mobileCreate, /maxLength=\{text_\.max\}/);
  assert.match(mobileCreate, /promptTooLong[\s\S]*public\.TemplateRecipe\.promptTooLong/);
  assert.doesNotMatch(webCreate, /maxLength=\{isShort \? 200/);
  assert.match(webCreate, /const preparedPromptLength/);
  assert.match(webCreate, /promptOverText\(/);
  assert.doesNotMatch(priceSlip, /maxLength=\{promptLimit\}/);
  assert.match(priceSlip, /over: promptTooLong \} = promptUse\(/);
  assert.match(priceSlip, /<PromptOver /);
  assert.doesNotMatch(webTemplate, /maxLength=/);
  assert.doesNotMatch(mobileTemplate, /maxLength=/);
  assert.doesNotMatch(webTemplate, /sourcePromptModelLimitCopyOnly/);
  assert.match(webTemplate, /TEMPLATE_PROMPT_MAX/);
  assert.doesNotMatch(mobileTemplate, /sourcePromptModelLimitCopyOnly|sourcePromptCopyOnly/);
  assert.doesNotMatch(mobileMake, /prompt\.trim\(\)\.slice|<TextField[^>]*maxLength=/);
  assert.match(mobileMake, /const promptTooLong/);
  assert.match(mobileMake, /public\.TemplateRecipe\.promptTooLong/);
  assert.doesNotMatch(mobileChat, /initialPrompt=\{draft\.trim\(\)\.slice/);
  for (const source of [webMediaComposer, webEditor]) assert.doesNotMatch(source, /maxLength=\{(?:model\?\.promptMax|textInput\(model\)\?\.max)/);
  assert.ok([webMediaComposer, webEditor].every((source) => source.includes('promptTooLong')));
  assert.match(mobileFilm, /\['script', 'content'\]\.includes\(key\) \? GENERATION_PROMPT_MAX/);
  assert.match(mobileFilmBreakdown, /maxLength=\{GENERATION_PROMPT_MAX\}/);
  assert.match(mobileFilmOutput, /maxLength = 24_000/);
  assert.match(mobileFilmPrompts, /maxLength=\{GENERATION_PROMPT_MAX\}/);
  assert.match(webFilmPrompts, /maxLength=\{FILM_SCRIPT_MAX\}/);
  assert.match(mcpRoute, /maxRequestBodySize: 512 \* 1024/);
});

test('database admission and dispatch storage use the same 256 KiB prompt envelope', () => {
  const migration = readFileSync('packages/db/schema/supabase/0406_generation_prompt_payload_bounds.sql', 'utf8');
  assert.match(migration, /fal_dispatch_payload_check[\s\S]*262144/);
  assert.match(migration, /admit_fal_dispatch[\s\S]*replace\(definition, '16384', '262144'\)/);
  assert.match(migration, /provider_spend_admit_model[\s\S]*replace\(definition, '16384', '262144'\)/);
  assert.equal((migration.match(/ELSIF position\('262144' IN definition\) = 0/g) || []).length, 2, 're-applying 0406 accepts the already widened functions');
});

test('handoffs reject an over-limit prompt instead of silently shortening it', () => {
  const tooLong = 'x'.repeat(GENERATION_PROMPT_MAX + 1);
  assert.equal(cleanCreateDraft({ modelId: 'model', prompt: tooLong }), null);
  assert.equal(filmStarterForTemplate({ id: 'template', name: 'Template', model: 'Model' }, tooLong).prompt, '');
  assert.equal(writeStudioDraft(memoryStorage(), { model: 'model', prompt: tooLong }), false);
});

test('direct Create handoff accepts exact prompts and leaves reference validation to Create', () => {
  const seedance = ALL_TEMPLATES.find((item) => item.id === 'seedance-birthday-morning');
  assert.equal(seedance.promptOrigin, 'community-source-exact');
  assert.equal(draftForTemplate(seedance, templateModelId(seedance)).prompt, seedance.prompt);
  const adapted = ALL_TEMPLATES.find((item) => item.id === 'event-character-swap');
  const exact = { ...adapted, prompt: sourceRecords[adapted.id].prompt, sourcePromptOrigin: 'community-source-exact', sourcePromptRunnable: false };
  assert.equal(draftForTemplate(exact, templateModelId(exact)).prompt, exact.prompt);
});
