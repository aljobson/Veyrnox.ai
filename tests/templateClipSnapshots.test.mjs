import { promptCount, withoutPromptCount } from './helpers/promptCount.mjs';
import test from 'node:test';
import { previousTemplateSurfaceLayout } from './helpers/templateSurfaceLayout.mjs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import * as promptHelpers from '../lib/templateClipPrompt.mjs';
import * as templateGenerate from '../app/veyrnox/_lib/templateGenerate.js';
import * as offeredDurations from '../app/veyrnox/_lib/templateOfferedDurations.js';

const preset = { id: 'medieval-runway-look', name: 'Medieval Runway Look', model: 'Seedance', modelId: 'seedance', prompt: 'Exact words', sourcePrompt: 'Exact words', sourcePromptOrigin: 'community-source-exact', clip: { video: '/showcase/example.mp4' }, durationSeconds: 5, aspect: '9:16', available: true };
const model = { id: 'seedance', name: 'Seedance', kind: 'video', modality: 'image-to-video', credits: 85, durations: [5], media: { image: { required: true } } };
const t = key => key;
function load(file, source, mocks) {
  const compiled = { exports: {} };
  const output = ts.transpileModule(source, { fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  new Function('require', 'module', 'exports', output)(name => {
    if (name === 'react/jsx-runtime') return jsxRuntime;
    return mocks[name] || {};
  }, compiled, compiled.exports);
  return compiled.exports;
}
// Web snapshots include the reference-first layout, with the prompt and settings collapsed. mock translations, catalog and imported child components are stable.
// The mobile baseline includes the keyboard-safe screen/form wrappers added for
// landscape reachability. The feature-off content beneath those wrappers is unchanged.
const FROZEN = { TemplateRecipe: '4283c1cbd32fdfb21808b788e5969d1efdb6915ee762d17bf98c5daebc209826', UseTemplate: '8dce4022e7033c11d5054f9c584dc2b7dc1b160e049c8ab1634d87e05c445ef4', mobile: '50e80ffb1240e87921e72e05aa2a31e2502fc3197ece801eb3242d979e8b6789' };
const digest = text => createHash('sha256').update(text).digest('hex');
const versions = file => [readFileSync(file, 'utf8')];
const webMocks = {
  './TemplateSwapBoundary.js': { useResolvedSwap: () => ({ offer: null, loading: false }) },
  './SwapAttemptStatus.js': { SwapAttemptStatus: () => null },
  // The frozen markup is the revealed prompt; the hidden state has its own tests.
  '../_lib/templatePromptDisplay': { useTemplatePromptDisplay: () => ({ hidden: false, revealed: false, unedited: false, reveal() {} }) },
  './TemplatePromptReady': { TemplatePromptReady: 'template-prompt-ready' },
  react: React, 'next/link': { __esModule: true, default: 'a' }, 'next/navigation': { useRouter: () => ({}) },
  '../../../components/I18nProvider.jsx': { useI18n: () => ({ t }) },
  '../../../lib/i18n/rich': { rich: value => value },
  '../../../lib/templateClientContract': { templatePhotoHints: () => [], templatePhotosUnavailable: () => false, templateContract: () => null,
    templatePhotoError: () => null, templateBoundPrompt: (_contract, value) => value, fidelityTemplateId: () => undefined, fidelityBlocked: () => false },
  '../../../lib/templateClipPrompt.mjs': promptHelpers,
  '../_lib/useTemplateClipAvailable': { useTemplateClipAvailable: () => null },
  '../_lib/useSwapSceneAvailable': { useSwapSceneAvailable: () => false },
  '../_lib/templateSourceBlock': { templateSourceUnsupported: () => false },
  '../_lib/templateDraft': { TEMPLATE_PROMPT_MAX: 2000, createPromptModelAvailable: () => true, templateModelEligible: () => true },
  '../_lib/useCatalog': { useCatalog: () => ({ models: [model], live: true }) },
  '../_lib/templateOfferedDurations.js': offeredDurations,
  '../_lib/filmStudioSwitch': { FILM_STUDIO_ENABLED: false },
  '../_lib/tokens': { MODELS: [model], templateModelId: () => model.id, modelAspectRatios: () => ['9:16'], clipCredits: () => 85, presetCredits: () => 85, presetHref: () => '/create' },
  '../_lib/templateGenerate': templateGenerate,
  '../_lib/imageTemplateModels.js': { imageTemplateNeedsPhoto: () => false, imageTemplateModelAvailable: () => true },
  '../../../lib/aspectShapes.mjs': { nearestOption: () => '9:16' },
  '../../../lib/chatLimits.js': { CHAT_USER_TEXT_MAX: 2000 },
  '../../../lib/i18n/presetSteps.mjs': { presetStep: value => value },
  './PromptCount': promptCount,
  './UseTemplate': { UseTemplate: 'use-template' }, './TemplateGenerate': { TemplateGenerate: 'template-generate' },
  './TemplatePhotoSlots': { TemplatePhotoSlots: 'template-photo-slots' }, './TemplateClipComposer': { TemplateClipComposer: 'template-clip-composer' },
};
for (const name of ['TemplateRecipe', 'UseTemplate']) test(`${name}: flag-off markup keeps the prompt and controls collapsed`, () => {
  const file = `app/veyrnox/_components/${name}.js`;
  const snapshots = versions(file).map(source => {
    const Component = load(file, source, webMocks)[name];
    return renderToStaticMarkup(React.createElement(Component, { preset }));
  });
  if (name === 'UseTemplate') assert.match(snapshots[0], /class="col-span-2 min-w-0"/);
  assert.equal(digest(previousTemplateSurfaceLayout(withoutPromptCount(snapshots[0]))), FROZEN[name]);
});

// Compare the complete render tree without a device or native event assumptions.
test('mobile template: flag-off render tree matches the frozen checkout', () => {
  const file = 'apps/mobile/src/app/(app)/templates/[id].tsx';
  const trees = versions(file).map(source => {
    let state = 0;
    const Component = load(file, source, {
      react: { useEffect() {}, useRef: current => ({ current }), useState(initial) { const values = [preset, false, false, 0, preset.prompt, promptHelpers.templateClipPhotoPrompt(promptHelpers.TEMPLATE_CLIP_PROMPT, false), null, 0, null, [model], {}]; const i = state++; return [i < values.length ? values[i] : typeof initial === 'function' ? initial() : initial, () => {}]; } },
      'react-native': { ScrollView: 'scroll', View: 'view' }, 'expo-router': { Stack: { Screen: 'screen' }, useLocalSearchParams: () => ({ id: preset.id }), useRouter: () => ({}) },
      '../../../lib/i18n': { t }, '../../../lib/i18n/translate': { rawText: value => value },
      '../../../components/ui': { Button: 'button', Card: 'card', Chip: 'chip', Text: 'text', TextField: 'field', themedStyles: () => ({}), useThemedStyles: () => ({}) },
      '../../../lib/templateClips': { useTemplateClipAvailable: () => null },
      // The frozen tree is the revealed prompt; the hidden state has its own tests.
      '../../../lib/templatePromptVisibility': { isVideoPreset: () => false, isOwnTemplatePrompt: () => false },
      '../../../lib/templateSwap/availability': { useSwapAvailability: () => null },
      '../../../lib/templateFidelity': { templateContract: () => undefined, templatePhotosUnavailable: () => false, templatePhotoHints: () => [] },
      '../../../lib/templateChoices': { templateModelEligible: () => true, templateOptions: () => ({ aspects: [], durations: [5], duration: 5 }) },
      '../../../lib/templateGenerate': { sourceUnsupported: () => false, photoSlot: () => null, inlineBlockReason: () => null, templateRequest: () => ({}) },
      '../../../lib/useTemplateGenerate': { useTemplateGenerate: () => ({ ready: false }) },
      '../../../lib/templateFilters': { templatePrice: () => '85' }, '../../../lib/presets': { themeTitle: () => 'theme' },
      '../../../lib/media': { estimateCredits: () => 85 }, '../../../lib/promptLimits': { GENERATION_PROMPT_MAX: 2000 },
      '../../../../../../lib/templateClipPrompt.mjs': promptHelpers,
    }).default;
    const clean = value => {
      if (value == null || typeof value === 'boolean' || typeof value === 'function') return undefined;
      if (Array.isArray(value)) return value.map(clean).filter(v => v !== undefined);
      if (typeof value !== 'object') return value;
      if (value.$$typeof) return { type: typeof value.type === 'symbol' ? 'fragment' : value.type, props: clean(value.props) };
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v)]).filter(([, v]) => v !== undefined));
    };
    return clean(Component());
  });
  assert.equal(digest(JSON.stringify(trees[0])), FROZEN.mobile);
});
