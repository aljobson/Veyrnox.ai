import * as character from '../../app/veyrnox/_lib/character.js';
import { loadCreateFlow } from './createRuntime.mjs';
import { readCreateSource } from './createSource.mjs';
import * as createAttach from '../../lib/createAttach.mjs';
import * as createLeftOut from '../../lib/createLeftOut.mjs';
import * as finishingText from '../../app/veyrnox/_lib/finishingText.js';
import * as createSwitchPrice from '../../app/veyrnox/_lib/createSwitchPrice.js';
import * as ownerProofOverlay from '../../lib/ownerProofOverlay.mjs';
import { IMAGE_TEMPLATES } from '../../app/veyrnox/_lib/imageTemplates.js';
import { registerPhotoArrivalTests, registerSyntxOverrideArrivalTests } from './imageTemplatePhotoChecks.mjs';
import * as imageTemplateModels from '../../app/veyrnox/_lib/imageTemplateModels.js';
import test from 'node:test';
import { fromFallback as imageFallbackCatalog } from '../../app/veyrnox/_lib/useCatalog.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as templateDraft from '../../app/veyrnox/_lib/templateDraft.js';
import * as templateMediaHandoff from '../../app/veyrnox/_lib/templateMediaHandoff.js';
import * as landingDraft from '../../app/veyrnox/_lib/landingDraft.js';
import * as tokens from '../../app/veyrnox/_lib/tokens.js';
import * as generationSettings from '../../app/veyrnox/_lib/generationSettings.js';
import * as imageBatch from '../../app/veyrnox/_lib/imageBatch.js';
import * as freeAllowance from '../../app/veyrnox/_lib/freeAllowance.js';
import * as promptBox from '../../app/veyrnox/_lib/promptBox.js';
import * as generateHint from '../../app/veyrnox/_lib/generateHint.js';
import * as createReadiness from '../../app/veyrnox/_lib/createReadiness.js';
import * as chatMedia from '../../app/veyrnox/_lib/chatMedia.js';
import * as generationSlots from '../../lib/generationSourceSlots.mjs';
import * as aspectShapes from '../../lib/aspectShapes.mjs';
import * as templateStart from '../../lib/templateStartCheck.js';
import * as promptLimits from '../../lib/generationPromptLimits.js';
import * as publicModelIds from '../../lib/publicModelIds.js';

const jsxRuntime = {
  Fragment: Symbol('Fragment'),
  jsx: (type, props, key) => ({ type, key, props: props || {} }),
  jsxs: (type, props, key) => ({ type, key, props: props || {} }),
};
const original = { id: 'kling-2.6-pro-kie', name: 'Kling 2.6 Pro', kind: 'video', modality: 'image-to-video', credits: 17, durations: [5, 10], aspects: ['16:9', '9:16'], takesNegative: true };
const other = { ...original, id: 'wan-2.5-kie', name: 'Wan 2.5', credits: 31, aspects: ['1:1', '4:5'] };
const audio = { ...original, id: 'ace-step-1-5', name: 'ACE-Step 1.5', kind: 'audio', modality: 'text-to-audio', durations: [] };
const preset = { id: 'exact-template', name: 'Exact template', model: original.name, prompt: 'Exact community prompt with reference images.', sourcePromptOrigin: 'community-source-exact', sourcePromptRunnable: false, aspect: '9:16', durationSeconds: 10, negativePrompt: 'No distortion' };
const source = readCreateSource();
assert.match(source, /takeTemplateMediaHandoff\(window, preset\.id, wanted\)/);
assert.match(source, /previewUrl: URL\.createObjectURL\(file\)/);

class RefusedRequest extends Error {}
const HandoffCard = () => null;
const TemplatePicker = () => null;
const SourcePickers = () => null;
const AddFilesDialog = () => null;
function find(tree, predicate) {
  if (Array.isArray(tree)) return tree.map(node => find(node, predicate)).find(Boolean);
  if (!tree || typeof tree !== 'object') return undefined;
  return predicate(tree) ? tree : find(tree.props?.children, predicate);
}
const control = (tree, name) => find(tree, node => node.props?.assistantTarget === `create.${name}`);
const generate = tree => find(tree, node => node.props?.['data-assistant-target'] === 'create.generate');
const prompt = tree => find(tree, node => node.type === 'textarea');
// The explanation region is always mounted (a polite live region); empty text means there is nothing to fix.
const text = node => Array.isArray(node) ? node.map(text).join(' ') : node && typeof node === 'object' ? text(node.props?.children) : String(node ?? '');
const why = tree => text(find(tree, node => node.props?.id === 'vx-generate-why'));
const card = tree => find(tree, node => node.type === HandoffCard);
const sourcePickers = tree => find(tree, node => node.type === SourcePickers);
const addFilesDialog = tree => find(tree, node => node.type === AddFilesDialog);

// Execute the real page's hooks/effects and event handlers offline. Only I/O
// and unrelated child components are stubbed; recipe and submit logic is real.
function harness(params, { saved, handoff, handoffModelId, handoffTemplateId = preset.id, fetchedPreset = preset, blocked = false, models = [original, other], loading = false, upload, receiptLayout = false, refuse = null, freeMap = {} } = {}) {
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
  if (saved) landingDraft.writeStudioDraft(storage, saved);
  const previousWindow = globalThis.window;
  const previousFrame = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = callback => callback();
  globalThis.window = { location: { search: `?${new URLSearchParams({ preset: preset.id, ...params })}` },
    get sessionStorage() { if (blocked) throw Error('storage blocked'); return storage; },
    dispatchEvent() {}, addEventListener() {}, removeEventListener() {},
  };
  if (handoff) templateMediaHandoff.writeTemplateMediaHandoff(globalThis.window, { templateId: handoffTemplateId, modelId: handoffModelId || params.model || original.id, image: handoff });
  const slots = [], effects = [], requests = [], navigations = [];
  let draftActions;
  let cursor = 0, dirty = true, tree, catalog = { models, loading, live: !loading };
  const changed = (before, after) => !before || !after || before.length !== after.length || before.some((value, index) => !Object.is(value, after[index]));
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], value => { const next = typeof value === 'function' ? value(slots[index]) : value; if (!Object.is(slots[index], next)) { slots[index] = next; dirty = true; } }];
    },
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial }; },
    useEffect(fn, deps) { const index = cursor++; if (changed(slots[index]?.deps, deps)) { effects.push(() => { slots[index]?.cleanup?.(); slots[index] = { deps, cleanup: fn() }; }); } },
    useCallback(fn, deps) { const index = cursor++; if (changed(slots[index]?.deps, deps)) slots[index] = { deps, fn }; return slots[index].fn; },
    useMemo(fn, deps) { const index = cursor++; if (changed(slots[index]?.deps, deps)) slots[index] = { deps, value: fn() }; return slots[index].value; },
    useSyncExternalStore: () => false,
  };
  const stubs = {
    '../../_lib/useSourceFit': { useSourceFit: () => ({ blocked: false, trimmed: false, min: '', max: '' }) },
    '../../_lib/templatePromptDisplay': { useTemplatePromptDisplay: () => ({ hidden: false, revealed: false, unedited: false, reveal() {} }) },
    '../../_lib/templatePromptVisibility': { jobHistoryLabels: (_template, prompt) => ({ prompt: prompt.slice(0, 60), name: prompt.slice(0, 40) }) },
    react,
    '../../_lib/useReceiptLayout': { useReceiptLayout: () => receiptLayout },
    '../../_lib/useOnlineStatus': { useOnlineStatus: () => true },
    '../../../../lib/i18n/locales.mjs': { localeTag: () => 'en-GB' },
    '../../../../components/I18nProvider': { useI18n: () => ({ t: (key, values) => values ? `${key}:${JSON.stringify(values)}` : key, locale: 'en' }) },
    '../../../../lib/i18n/translate.mjs': { tOr: (t, key, fallback) => fallback, pluralKey: (t, locale, key) => key },
    '../../../../lib/ownerProofOverlay.mjs': ownerProofOverlay,
    '../../../../lib/generationSourceSlots.mjs': generationSlots,
    '../../../../lib/generationPromptLimits.js': promptLimits,
    '../../../../lib/aspectShapes.mjs': aspectShapes,
    '../../../../lib/templateStartCheck': templateStart,
    '../../_lib/templateDraft': templateDraft,
    '../../_lib/imageTemplateModels.js': imageTemplateModels,
    '../../_lib/templateMediaHandoff': templateMediaHandoff,
    '../../_lib/landingDraft': landingDraft,
    '../../_lib/character': character,
    '../../../../lib/publicModelIds.js': publicModelIds,
    '../../_lib/tokens': tokens,
    '../../_lib/generationSettings': generationSettings,
    '../../_lib/imageBatch': imageBatch,
    '../../_lib/freeAllowance': freeAllowance,
    '../../_lib/promptBox': promptBox,
    '../../_lib/generateHint': generateHint,
    '../../_lib/createReadiness': createReadiness,
    '../../_lib/useOwnerProofModels.js': { useOwnerProofCatalog: models => models },
    '../../_lib/useCatalog': { useCatalog: () => catalog },
    '../../_lib/useTemplates': { fetchTemplate: async () => fetchedPreset },
    '../../_lib/useCreateDraftRecovery': { __esModule: true, default: options => { draftActions = options; return { restoring: false, blocked: false, sourceEdited() {} }; } },
    '../../../../lib/createAttach.mjs': createAttach,
    '../../../../lib/createLeftOut.mjs': createLeftOut,
    '../../_lib/finishingText.js': finishingText,
    '../../_lib/createSwitchPrice': createSwitchPrice,
    '../../_lib/useFreeAllowance': { useFreeAllowance: () => freeMap },
    '../../_lib/useStudioJobs': { useStudioJobs: () => ({ jobs: [], generating: false, startJobs() {}, addJob() {} }) },
    '../../_lib/starterModels': { starterModel: () => original, modelsForGoal: models => models },
    '../../_lib/modelTiers': { TIERS: [], filterByTier: models => models },
    '../../_lib/gateway': { gatewayFetch: async (path, options) => {
      if (path === '/balance') return { balance: 1000 };
      assert.equal(path, '/generations'); requests.push(JSON.parse(options.body));
      if (refuse) throw Object.assign(new RefusedRequest(refuse), { code: refuse });
      return { job_id: 'test-job' };
    }, makeIdempotencyKey: () => 'test-key', notifyBalanceChanged() {}, GatewayError: RefusedRequest },
    '../../_lib/chatMedia': { ...chatMedia, mediaGenerationSources: upload ? (model, sources, _uploadSource, options) => chatMedia.mediaGenerationSources(model, sources, upload, options) : async () => ({ references: [], source_keys: [], source_assets: [] }) },
    '../../_lib/veyJourneyStore': { getJourney: () => ({}), trackJourneyJob() {} },
    '../../_components/TemplatePicker': { TemplatePicker },
    '../../_components/TemplateHandoffCard': { TemplateHandoffCard: HandoffCard },
    '../../_components/SourcePickers': { SourcePickers },
    '../../_components/AddFilesDialog': { AddFilesDialog },
    'next/navigation': { useRouter: () => ({ push: path => navigations.push(path) }) },
  };
  const output = { exports: {} };
  output.exports = loadCreateFlow(id => stubs[id] || new Proxy({}, { get: () => () => null }));
  return {
    requests,
    navigations,
    restore(saved, sources) { draftActions.apply(saved, sources); },
    async settle() {
      for (let i = 0; i < 20; i++) {
        if (dirty) { cursor = 0; dirty = false; // The availability boundary is covered by templateSwapRender; this harness exercises its legacy child.
          const entry = output.exports.default(); tree = entry.props.children.type(entry.props.children.props); }
        while (effects.length) effects.shift()();
        await new Promise(resolve => setImmediate(resolve));
        if (!dirty && !effects.length) return tree;
      }
      throw Error('Page failed to settle');
    },
    catalogReady(nextModels = models) { models = nextModels; catalog = { models, live: true, loading: false }; dirty = true; },
    close() { for (const slot of slots) slot?.cleanup?.(); globalThis.window = previousWindow; globalThis.requestAnimationFrame = previousFrame; },
  };
}


export { TemplatePicker, harness, find, control, generate, prompt, why, card, sourcePickers, addFilesDialog, original, other, audio, preset };
