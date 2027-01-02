import { loadCreateFlow } from './helpers/createRuntime.mjs';
import { readCreateSource } from './helpers/createSource.mjs';
import * as ownerProofOverlay from '../lib/ownerProofOverlay.mjs';
import * as imageBatch from '../app/veyrnox/_lib/imageBatch.js';
import * as createSwitchPrice from '../app/veyrnox/_lib/createSwitchPrice.js';
import * as generationSlots from '../lib/generationSourceSlots.mjs';
import * as createLeftOut from '../lib/createLeftOut.mjs';
import * as helperDisplay from '../lib/i18n/helperCopy.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { translator, tOr, pluralKey } from '../lib/i18n/translate.mjs';
import { localeTag } from '../lib/i18n/locales.mjs';
const t = translator('en', await appMessagesFor('en'));
import * as templateDraft from '../app/veyrnox/_lib/templateDraft.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as promptBox from '../app/veyrnox/_lib/promptBox.js';
import { sourceDurationLimit } from '../app/veyrnox/_lib/modelPricing.js';
import * as tokens from '../app/veyrnox/_lib/tokens.js';
import { fallbackCapabilitiesFor } from '../lib/fallbackModelCapabilities.js';

const require = createRequire(import.meta.url);
const image = { id: 'nano-banana', name: 'Nano Banana', kind: 'image', credits: 2, aspects: ['16:9', '9:16'] };
const audio = { id: 'ace-step', name: 'ACE-Step', kind: 'audio', credits: 1 };
const slow = { id: 'slow-video', name: 'Slow Video', kind: 'video', credits: 9 };

function harness(initialJobs, selected = audio, overrides = {}, balance = null) {
  let jobs = initialJobs, cleared = 0, submitted = 0, cursor = 0;
  const models = [image, audio, slow].map(model => model.id === selected.id ? selected : model);
  if (!models.some(model => model.id === selected.id)) models.push(selected);
  const states = [], memos = [];
  let memoCursor = 0;
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in states)) states[index] = index === 0 ? selected.id : typeof initial === 'function' ? initial() : initial;
      return [states[index], next => { states[index] = typeof next === 'function' ? next(states[index]) : next; }];
    },
    useRef: initial => ({ current: initial }), useEffect() {}, useCallback: fn => fn, useSyncExternalStore: () => false,
    // Kept across renders while its inputs are unchanged, as React does: the page compares the form's identity.
    useMemo(fn, deps) {
      const index = memoCursor++, kept = memos[index];
      if (kept && deps && kept.deps.length === deps.length && kept.deps.every((value, i) => Object.is(value, deps[i]))) return kept.value;
      memos[index] = { deps, value: fn() };
      return memos[index].value;
    },
  };
  const stubs = {
    '../../_lib/createSwitchPrice': createSwitchPrice,
    '../../_lib/useSourceFit': { useSourceFit: () => ({ blocked: false, trimmed: false, min: '', max: '' }) },
    '../../_lib/templatePromptDisplay': { useTemplatePromptDisplay: () => ({ hidden: false, revealed: false, unedited: false, reveal() {} }) },
    '../../_lib/templatePromptVisibility': { jobHistoryLabels: (_template, prompt) => ({ prompt: prompt.slice(0, 60), name: prompt.slice(0, 40) }) },
    '../../_lib/templateDraft': templateDraft,
    '../../../../lib/i18n/helperCopy.mjs': helperDisplay,
    '../../../../lib/ownerProofOverlay.mjs': ownerProofOverlay,
    '../../../../lib/createLeftOut.mjs': createLeftOut,
    '../../../../lib/generationSourceSlots.mjs': { ...generationSlots, generationSourceState: () => ({ needsReattach: false, hasSource: false, missingSource: false }) },
    react,
    '../../../../components/I18nProvider': { useI18n: () => ({ t, locale: 'en' }) },
    '../../../../lib/i18n/locales.mjs': { localeTag },
    '../../../../lib/i18n/translate.mjs': { tOr, pluralKey },
    '../../_lib/useOwnerProofModels.js': { useOwnerProofCatalog: models => models },
    '../../_lib/useCatalog': { useCatalog: () => ({ models, live: true, loading: false }) },
    '../../_lib/useCreateDraftRecovery': { __esModule: true, default: () => ({ restoring: false, blocked: false, failed: false, saved: false, status: '', retry() {}, sourceEdited() {} }) },
    '../../_lib/useFreeAllowance': { useFreeAllowance: () => ({}) },
    '../../_lib/useStudioJobs': { useStudioJobs: () => ({ jobs, generating: jobs.some(job => ['queued', 'running'].includes(job.state)), clearJobs: () => { cleared++; jobs = []; } }) },
    '../../_lib/tokens': { ASPECT_RATIOS: ['16:9', '9:16'], modelAspectRatios: model => model?.aspects || [], clipCredits: (unit, seconds) => unit * Math.ceil((Number(seconds) || 5) / 5) },
    '../../_lib/starterModels': { starterModel: () => image, modelsForGoal: models => models },
    '../../_lib/modelTiers': { TIERS: [], filterByTier: models => models },
    '../../_lib/imageBatch': { ...imageBatch, imageCount: () => 1, totalCost: cost => cost, takesImageCount: () => false, IMAGE_COUNTS: [] },
    '../../_lib/freeAllowance': { freeLeftFor: () => 0 },
    '../../_lib/generationSettings': { audioDurationConfig: () => null, audioDurationIsInvalid: () => false, voiceIsMissing: () => false },
    '../../_lib/promptBox': { promptText: () => 'QA prompt', promptIsMissing: () => false, promptPlaceholderDiagnostic: () => null },
    '../../_lib/modelPricing': { sourceDurationLimit, generationCostLabel: cost => `${cost} credits`, creditLabel: cost => `${cost} credits` },
    '../../_lib/studioStates': { jobStateUi: job => ({ label: job?.state?.toUpperCase() }), SLOW_MODEL_WAIT: { 'slow-video': 'This submitted video takes longer.' } },
    '../../_lib/gateway': { gatewayFetch: async () => { submitted++; return {}; }, GatewayError: class extends Error {} },
    '../../_lib/createErrors': { ERROR_COPY: {}, failedJobCopy: () => 'Failed' },
  };
  Object.assign(stubs, overrides);
  const seedBalance = (file, text) => file.endsWith('/useCreateState.js')
    ? text.replace('const [balance, setBalance] = useState(null);', `const [balance, setBalance] = useState(${JSON.stringify(balance)});`)
    : text;
  const output = { exports: loadCreateFlow(id => stubs[id] || new Proxy({}, { get: () => () => null }), seedBalance) };
  return {
    // Gate behavior is covered by templateSwapRender; keep this harness focused on the legacy job UI.
    render() { cursor = 0; memoCursor = 0; const entry = output.exports.default(); return entry.props.children.type(entry.props.children.props); },
    settle() { jobs = jobs.map(job => ({ ...job, state: 'succeeded' })); },
    selectModel(id) { states[0] = id; },
    cleared: () => cleared, submitted: () => submitted,
  };
}

function find(node, predicate) {
  if (node == null || typeof node !== 'object') return null;
  if (Array.isArray(node)) return node.map(item => find(item, predicate)).find(Boolean) || null;
  return predicate(node) ? node : find(node.props?.children, predicate);
}
function text(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(text).join(' ');
  return typeof node === 'object' ? text(node.props?.children) : String(node);
}
const result = tree => find(tree, node => node.props?.['data-assistant-target'] === 'create.result');
const button = tree => find(tree, node => node.props?.['data-assistant-target'] === 'create.generate');

test('Create keeps automatic framing for images and videos that declare it without changing numeric defaults', () => {
  for (const [kind, aspects, expected] of [
    ['image', ['auto', '3:4', '21:9'], ['3:4', '21:9', 'auto']],
    ['image', ['16:9', '3:4'], ['16:9', '3:4']],
    ['video', ['auto', '3:4'], ['3:4', 'auto']],
    ['video', ['16:9', '9:16'], ['16:9', '9:16']],
    ['video', [], []],
    ['image', [], []],
  ]) {
    const page = harness([], { ...image, kind, aspects }, { '../../_lib/tokens': tokens });
    const picker = () => find(page.render(), node => node.props?.assistantTarget === 'create.aspect');
    assert.deepEqual(picker()?.props.options || [], expected);
    if (expected.includes('auto')) {
      picker().props.onChange('auto');
      assert.equal(picker().props.value, 'auto');
    }
  }
});

test('Kling O1 keeps the real Create duration ControlRow for both 5s and 10s', () => {
  const bundled = tokens.MODELS.find(model => model.id === 'kling-o1-reference');
  const capabilities = fallbackCapabilitiesFor(bundled.id);
  for (const selected of [bundled, { ...bundled, media: capabilities.media, presentation: capabilities.presentation }]) {
    const row = find(harness([], selected).render(), node => node.props?.assistantTarget === 'create.duration');
    assert.ok(row, 'Create must render the duration ControlRow');
    assert.deepEqual(row.props.options, ['5s', '10s']);
    assert.equal(row.props.value, '5s');
    assert.equal(typeof row.props.onChange, 'function');
  }
});

test('changing the draft goal cannot relabel the running submitted image as audio', () => {
  const page = harness([{ job_id: 'qa-image', model_id: image.id, state: 'running' }]);
  assert.match(text(result(page.render())), /RUNNING\s+·\s+Nano Banana/);
  assert.doesNotMatch(text(result(page.render())), /ace-step/i);
});

test('the submitted model owns its wait hint even after an audio selection', () => {
  const page = harness([{ job_id: 'qa-video', model_id: slow.id, state: 'running' }]);
  assert.match(find(result(page.render()), node => node.props?.wait)?.props.wait, /This submitted video takes longer/);
});

test('the running result retains its submitted aspect when the draft model changes', () => {
  const page = harness([{ job_id: 'qa-image', model_id: image.id, aspect_ratio: '9:16', state: 'running' }]);
  const canvas = find(result(page.render()), node => node.props?.style?.aspectRatio);
  assert.equal(canvas.props.style.aspectRatio, '9/16');
});

test('a model absent from the refreshed catalog uses the job name, never the draft model', () => {
  const page = harness([{ job_id: 'qa-retired', model_id: 'retired', model_name: 'Submitted model', state: 'running' }]);
  assert.match(text(result(page.render())), /RUNNING\s+·\s+Submitted model/);
});

test('Create another remains a non-billable reset if the job finishes before the click', async () => {
  const page = harness([{ job_id: 'qa-image', model_id: image.id, state: 'running' }]);
  assert.match(text(button(page.render())), /Create another/);
  page.settle();
  const settledButton = button(page.render());
  assert.match(text(settledButton), /Create another/);
  assert.doesNotMatch(text(settledButton), /No charge|cr\b/, 'the reset shows no price; the Ready card holds the receipt');
  assert.equal(settledButton.props.disabled, false, 'reset does not require a priced, valid draft');
  await settledButton.props.onClick();
  assert.equal(page.cleared(), 1);
  assert.equal(page.submitted(), 0);
  assert.doesNotMatch(text(button(page.render())), /Create another/);
});

// Paid QA 2026-12-06: after a result, a changed model kept "New generation · No charge" beside a Total of 9.
test('after a result, changing the model makes the primary button Generate at the new price', () => {
  const page = harness([{ job_id: 'qa-image', model_id: image.id, state: 'succeeded' }], image);
  page.render();
  const before = button(page.render());
  assert.match(text(before), /Create another/);
  assert.doesNotMatch(text(before), /No charge/);
  page.selectModel(slow.id);
  page.render();
  const after = button(page.render());
  assert.doesNotMatch(text(after), /Create another|No charge/);
  assert.match(text(after), /Create · 9 credits/, "the price the Total shows");
});

test('a model changed while the job runs still settles on the no-charge reset, never a paid Generate', async () => {
  const page = harness([{ job_id: 'qa-image', model_id: image.id, state: 'running' }], image);
  page.render();
  page.selectModel(slow.id);
  page.render();
  page.settle();
  page.render();
  const settled = button(page.render());
  assert.match(text(settled), /Create another/);
  assert.doesNotMatch(text(settled), /No charge/);
  await settled.props.onClick();
  assert.equal(page.submitted(), 0);
});

test('the running clock starts at the click, not when the server answers after the uploads', () => {
  const source = readCreateSource();
  const submit = source.slice(source.indexOf('async function onSubmit()'), source.indexOf('function cancel()'));
  assert.ok(submit.indexOf('const clickedAt = Date.now()') > 0);
  assert.ok(submit.indexOf('const clickedAt = Date.now()') < submit.indexOf('await mediaGenerationSources'));
  assert.match(submit, /pushJobHistory\(\{[^}]*submitted_at: clickedAt/);
});

test('the untouched box offers the sample under the picture only while first run is on', () => {
  const box = firstRun => find(harness([], image, {
    '../../_lib/promptBox': promptBox,
    '../../_lib/useReceiptLayout': { useReceiptLayout: () => firstRun },
  }).render(), node => node.type === 'textarea').props.value;
  assert.equal(box(false), '', 'off: an empty box with its placeholder (paid QA 2026-12-06)');
  assert.equal(box(true), t('app.create.firstGoal.example.image'));
});

test('every accepted job snapshots submitted presentation before any upload or request', () => {
  const source = readCreateSource();
  const submit = source.slice(source.indexOf('async function onSubmit()'), source.indexOf('function cancel()'));
  assert.match(submit, /const submittedPresentation = \{\s*model_name: model\.name,\s*duration_seconds: model\.kind === 'video' \? Number\(duration\.replace\('s', ''\)\) : undefined,\s*\.\.\.\(isShort \? \{ aspect_ratio: '9:16' \} : aspectOptions\.length \? \{ aspect_ratio: aspect \} : \{\}\),\s*\};/);
  assert.ok(submit.indexOf('const submittedPresentation') < submit.indexOf('await mediaGenerationSources'));
  assert.match(submit, /model_id: modelId, \.\.\.submittedPresentation/);
});
for (const prompt of ['', '   ', 'a'.repeat(21)]) {
  test(`Create submit reports the right prompt error for ${JSON.stringify(prompt)}`, async () => {
    const page = harness([], { ...image, promptMax: 20 }, {
      '../../_lib/promptBox': { ...promptBox, promptText: () => prompt },
    }, 100);
    await button(page.render()).props.onClick();
    assert.match(text(page.render()), prompt.trim()
      ? /That prompt is too long for this model \(up to 20 characters\). Nothing was charged\./
      : /Write a prompt first\. Nothing was charged\./);
    assert.equal(page.submitted(), 0);
  });
}
