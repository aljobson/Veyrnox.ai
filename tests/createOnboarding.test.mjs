import { readCreateSource } from './helpers/createSource.mjs';
import { resolveI18nSource } from '../scripts/lib/vey-knowledge-i18n.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPromptModelAvailable } from '../app/veyrnox/_lib/templateDraft.js';
import { fromApi } from '../app/veyrnox/_lib/useCatalog.js';
import { readFileSync } from 'node:fs';
import {
  affordableStarterModel,
  affordableVideoModel,
  CREATE_GOALS,
  defaultLengthCredits,
  freeCreditLine,
  modelsForGoal,
  starterModel,
} from '../app/veyrnox/_lib/starterModels.js';
import { MEASURED_SECONDS } from '../app/veyrnox/_lib/measuredModelSpeed.mjs';
import { MODELS } from '../app/veyrnox/_lib/tokens.js';

const read = (path) => resolveI18nSource(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));

const models = [
  { id: 'video-cheap', name: 'Video cheap', kind: 'video', credits: 3, media: {}, takesPrompt: true },
  { id: 'image-expensive', name: 'Image expensive', kind: 'image', credits: 8, media: {}, takesPrompt: true },
  { id: 'image-cheap', name: 'Image cheap', kind: 'image', credits: 1, media: {}, takesPrompt: true },
  { id: 'image-upload', name: 'Image upload', kind: 'image', credits: 0, media: { image: { required: true } }, takesPrompt: true },
  { id: 'image-no-prompt', name: 'Image no prompt', kind: 'image', credits: 0, media: {}, takesPrompt: false },
  { id: 'audio-gated', name: 'Audio gated', kind: 'audio', credits: 0, media: {}, takesPrompt: true, gated: true },
  { id: 'audio-open', name: 'Audio open', kind: 'audio', credits: 2, media: {}, takesPrompt: true },
  { id: 'topaz-upscale', name: 'Upscale', kind: 'image', credits: 4, media: { image: { required: true } }, takesPrompt: false },
  { id: 'kling-3.0-i2v', name: 'Photo to video', kind: 'video', credits: 4, media: { image: { required: true } }, takesPrompt: true },
  { id: 'latentsync', name: 'Lip sync', kind: 'video', credits: 4, media: { video: { required: true }, audio: { required: true } }, takesPrompt: false },
];

test('Create goals expose image and video while the internal audio filter remains available to dedicated tools', () => {
  assert.deepEqual(CREATE_GOALS.map(({ id }) => id), ['image', 'video']);
  assert.deepEqual(modelsForGoal(models, 'video').map(({ id }) => id), ['video-cheap', 'kling-3.0-i2v']);
  assert.deepEqual(modelsForGoal(models, 'all').map(({ id }) => id), ['video-cheap', 'image-expensive', 'image-cheap', 'image-upload', 'image-no-prompt', 'kling-3.0-i2v']);
  assert.deepEqual(modelsForGoal(models, 'audio').map(({ id }) => id), ['audio-gated', 'audio-open']);
});

test('with nothing measured, starter selection chooses the cheapest open prompt-only model without mutating the catalog', () => {
  const before = models.map(({ id }) => id);
  assert.equal(starterModel(models, 'image')?.id, 'image-cheap');
  assert.equal(starterModel(models, 'audio')?.id, 'audio-open');
  assert.equal(starterModel(models, 'all')?.id, 'image-cheap');
  assert.deepEqual(models.map(({ id }) => id), before);
});

test('the start model is the fastest measured one, a tie goes to the lower price, and unmeasured models come last', () => {
  const row = (id, kind, credits) => ({ id, name: id, kind, credits, media: {}, takesPrompt: true });
  const images = [row('new-cheap-image', 'image', 1), row('seedream-4', 'image', 5), row('flux-2-pro', 'image', 8), row('nano-banana-kie', 'image', 5)];
  assert.equal(starterModel(images, 'image').id, 'nano-banana-kie', 'tied with flux-2-pro, and costs less');
  assert.equal(starterModel(images.slice(0, 3), 'image').id, 'flux-2-pro', 'speed beats price');
  const videos = [row('new-cheap-video', 'video', 2), row('kling-2.6-pro-kie', 'video', 20), row('hailuo-02-kie', 'video', 47), row('veo-3.1-lite-kie', 'video', 23)];
  assert.equal(starterModel(videos, 'video').id, 'veo-3.1-lite-kie');
  assert.equal(starterModel(videos.slice(0, 3), 'video').id, 'hailuo-02-kie', 'a dearer model wins when it is faster');
  assert.equal(starterModel([images[0], row('b', 'image', 3)], 'image').id, 'new-cheap-image');
});

test('the speed table matches its evidence page, and no listed model has under five samples', () => {
  const page = readFileSync(new URL('../docs/product/create-default-model-speed.md', import.meta.url), 'utf8');
  const rows = [...page.matchAll(/^\| [^|]+ \| (?:Image|Video) \| (\d+) \| ([\d.]+) s \|/gm)].map(([, count, seconds]) => [Number(count), Number(seconds)]);
  assert.deepEqual(rows.filter(([count]) => count >= 5).map(([, seconds]) => seconds).sort((a, b) => a - b), Object.values(MEASURED_SECONDS).sort((a, b) => a - b));
});

test('generic Create hides utility and performance models but Make Video keeps photo animation', () => {
  assert.ok(modelsForGoal(models, 'video').some(({ id }) => id === 'kling-3.0-i2v'));
  assert.ok(!modelsForGoal(models, 'image').some(({ id }) => id === 'topaz-upscale'));
  assert.ok(!modelsForGoal(models, 'video').some(({ id }) => id === 'latentsync'));
});

test('starter selection refuses gated, upload-dependent and non-prompt models', () => {
  assert.equal(starterModel(models.filter((model) => model.id !== 'image-cheap'), 'image')?.id, 'image-expensive');
  assert.equal(starterModel(models.filter((model) => model.kind === 'audio' && model.gated), 'audio'), null);
});

test('affordable starter keeps a preferred live model only while it fits the welcome balance', () => {
  assert.equal(affordableStarterModel(models, 'image-expensive', 10)?.id, 'image-expensive');
  assert.equal(affordableStarterModel(models, 'image-expensive', 5)?.id, 'image-cheap');
  assert.equal(affordableStarterModel(models.filter((model) => model.kind === 'audio'), 'audio-gated', 10)?.id, 'audio-open');
});

test('the affordable video chip is the cheapest open prompt video the grant pays for at its default length', () => {
  const videos = [
    { id: 'video-cheap', name: 'Video cheap', kind: 'video', credits: 3, media: {}, takesPrompt: true },
    { id: 'video-ten-only', name: 'Video ten only', kind: 'video', credits: 2, durations: [10], media: {}, takesPrompt: true },
    { id: 'video-gated', name: 'Video gated', kind: 'video', credits: 1, media: {}, takesPrompt: true, gated: true },
    { id: 'video-upload', name: 'Video upload', kind: 'video', credits: 1, media: { image: { required: true } }, takesPrompt: true },
    { id: 'video-dear', name: 'Video dear', kind: 'video', credits: 17, durations: [5, 10], media: {}, takesPrompt: true },
    { id: 'image-free', name: 'Image free', kind: 'image', credits: 0, media: {}, takesPrompt: true },
  ];
  assert.equal(defaultLengthCredits(videos[1]), 4, 'a 10 s-only model is priced at 10 s');
  assert.equal(affordableVideoModel(videos, 10)?.id, 'video-cheap');
  assert.equal(affordableVideoModel(videos, 3)?.id, 'video-cheap');
  assert.equal(affordableVideoModel(videos, 2), null, 'no fallback past the grant');
  assert.equal(affordableVideoModel(videos.filter((m) => m.id === 'video-dear'), 10), null);
});

test('the free-credit slip line shows what is left, or how much of the price the grant covers', () => {
  assert.deepEqual(freeCreditLine(3, 10), { fits: true, left: 7 });
  assert.deepEqual(freeCreditLine(10, 10), { fits: true, left: 0 });
  assert.deepEqual(freeCreditLine(17, 10), { fits: false, covered: 10, cost: 17 });
});

test('the shipped fallback gives a new creator an image within the 10-credit signup balance', () => {
  const starter = starterModel(MODELS, 'image');
  assert.equal(starter?.kind, 'image');
  assert.ok(starter.credits <= 10, `expected at most 10 credits, received ${starter.credits}`);
});

test('bare Create starts from the start image model while deep links remain authoritative', () => {
  const page = resolveI18nSource(readCreateSource());
  assert.match(page, /useState\(\(\) => starterModel\(catalogModels, 'image'\)\?\.id \|\| ''\)/);
  // A2: a template's route is its effective model (templateModelId), not the legacy catalog label.
  assert.match(page, /const requested = internalModelId\(params\.get\('model'\)\) \|\| replay\?\.model_id \|\| \(preset && templateModelId\(preset\)\);/);
  assert.match(page, /const arrival = preset \? templateArrival\(preset, arrivalModels \|\| \[\], params, storedDraft\) : null;/);
  assert.match(page, /const wanted = arrival \? arrival\.modelId : requested;/);
  assert.match(page, /const models = catalogModels\.filter\(\(m\) => createPromptModelAvailable\(m, autoShortOn\)\);/);
  assert.match(page, /if \(wanted\) \{[\s\S]*setModelId\(wanted\);[\s\S]*setGoal\(catalogModels\.find\(\(m\) => m\.id === wanted\)\?\.kind \|\| 'all'\);[\s\S]*\}/);
  assert.doesNotMatch(page, /DEFAULT_MODEL = 'wan-2\.5-kie'/);
  // Exercise the API capability mapping as well as the shared picker rule.
  for (const input of ['clips', 'plan_id', 'topic']) {
      const [model] = fromApi([{ id: input, capabilities: { inputs: { [input]: {} } } }]);
      assert.equal(createPromptModelAvailable(model), false, `${input} is hidden by default`);
      assert.equal(createPromptModelAvailable(model, false), false, `${input} is hidden with the flag off`);
      assert.equal(createPromptModelAvailable(model, true), input === 'topic', 'only topic models can opt in');
  }
  const [ordinary] = fromApi([{ id: 'ordinary', capabilities: { inputs: { prompt: {} } } }]);
  assert.equal(createPromptModelAvailable(ordinary, false), true);
  assert.equal(createPromptModelAvailable(ordinary, true), true);
});

test('goal picker is free, filters the shortlist and selects its starter', () => {
  const page = resolveI18nSource(readCreateSource());
  const picker = read('app/veyrnox/_components/CreateGoalPicker.js');
  assert.match(page, /<CreateGoalPicker goal=\{goal\} onChange=\{pickGoal\} \/>/);
  assert.match(page, /const goalModels = modelsForGoal\(models, goal, \{ withPhoto: /, "the goal filters the list, and an attached photo adds the models that take one");
  assert.match(page, /const next = starterModel\(models, nextGoal\);/);
  assert.doesNotMatch(picker, /gatewayFetch|onSubmit|goal.help/, 'the browsing switch has no charge action or help paragraph');
  assert.doesNotMatch(page, /chat\?skill=model-picker/);
});

test('Create workflow shortcuts navigate on demand without background route prefetches', () => {
  const workflow = read('app/veyrnox/_components/CreateGoalPicker.js');
  assert.match(workflow, /<Link href="\/app\/music\/videos\/new" prefetch=\{false\}/);
  assert.match(workflow, /href="\/app\/music\/videos\/new"/);
});

test('catalog quote state is tri-state and stale prices cannot submit', () => {
  const page = resolveI18nSource(readCreateSource());
  const submit = page.slice(page.indexOf('async function onSubmit()'), page.indexOf('function cancel()'));
  assert.match(page, /const catalogStatus = catalogLoading \? 'loading' : catalogLive \? 'live' : 'unavailable';/);
  assert.match(submit, /catalogStatus !== 'live'/);
  assert.match(page, /disabled=\{videoBlocked \|\| draftRecovery.restoring \|\| draftRecovery.blocked \|\| sending \|\| attachConverting \|\| sourcesConverting \|\| \(!offerNew && \(balance == null \|\| !Number\.isFinite\(payable\)\)\) \|\| \(\(!hasJobs \|\| editedAfterResult\) && \(catalogStatus !== 'live' \|\|/);
  assert.match(page, /The price did not load/);
  assert.match(page, /onClick=\{reloadCatalog\}/);
});

test('Create does not repeat the Terms under the Create button and keeps the refund line', () => {
  const page = resolveI18nSource(readCreateSource());
  assert.doesNotMatch(page, /Commercial use depends on|Check the Terms before publishing/);
  assert.doesNotMatch(readCreateSource(), /href="\/legal\/terms"/);
  assert.match(readCreateSource(), /t\("mobile\.refund"\)/);
});
