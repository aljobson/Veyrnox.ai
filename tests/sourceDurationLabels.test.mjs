import { usePromptTextarea } from '../app/veyrnox/_components/chat/usePromptTextarea.js';
import { promptCount } from './helpers/promptCount.mjs';
import { fixture } from './helpers/publicSiteRender.mjs';
import { englishAppImports } from './helpers/appI18nStub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { capabilityFor, publicCapabilities, lengthsFor } from '../lib/modelCapabilities.js';
import * as creditUnit from '../lib/creditUnit.js';
import * as switchPrice from '../app/veyrnox/_lib/createSwitchPrice.js';
import * as pricing from '../app/veyrnox/_lib/modelPricing.js';
import * as chatMedia from '../app/veyrnox/_lib/chatMedia.js';
import * as tokens from '../app/veyrnox/_lib/tokens.js';
import * as starters from '../app/veyrnox/_lib/starterModels.js';
import { attachCapacityAcross } from '../lib/createAttach.mjs';
import * as sourceSlots from '../lib/generationSourceSlots.mjs';
import { translator } from '../lib/i18n/translate.mjs';

const require = createRequire(import.meta.url);
const binding = fixture('en', '/app/chat').load('components/BindingText.jsx');
function component(path, name, stateValues) {
  const output = { exports: {} };
  const code = ts.transpileModule(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  }).outputText;
  let stateIndex = 0;
  const imports = {
    './usePromptTextarea': { usePromptTextarea },
    '../HardPaywallFlag': { usePaidPress: () => (_, send) => send },
    '../../../lib/creditUnit.js': creditUnit,
    ...(stateValues ? { react: { ...require('react'), useState: initial => require('react').useState(stateIndex < stateValues.length ? stateValues[stateIndex++] : initial) } } : {}),
    '../PromptCount': promptCount, './PromptCount': promptCount,
    '../../../../components/BindingText': binding,
    '../../../../lib/generationSourceSlots.mjs': sourceSlots,
    '../../../../lib/generationPromptLimits.js': { GENERATION_PROMPT_MAX: 30_000, NEGATIVE_PROMPT_MAX: 2_000 },
    '../../../lib/generationPromptLimits.js': { GENERATION_PROMPT_MAX: 30_000, NEGATIVE_PROMPT_MAX: 2_000 },
    '../../_lib/chatMedia': chatMedia, '../_lib/chatMedia': chatMedia,
    '../_lib/createSwitchPrice': switchPrice,
    '../../_lib/modelPricing': pricing, '../_lib/modelPricing': pricing,
    '../../_lib/createErrors': { ERROR_COPY: {} }, '../SourcePickers': { SourcePickers: () => null }, '../SpeechSongNudge': { SpeechSongNudge: () => null }, '../PromptTools': { DictateButton: () => null, EnhanceButton: () => null, appendSpoken: (a, b) => a + b }, '../Icon': { Icon: () => null },
    '../AddFilesDialog': { AddFilesDialog: () => null },
    '../LibraryPicker': { LibraryPicker: ({ kind, mimeTypes }) => createElement('span', { 'data-library-kind': kind, 'data-library-mimes': mimeTypes.join(',') }) }, 'next/navigation': { useRouter: () => ({ push() {} }) },
    '../../../components/I18nProvider': { useI18n: () => ({ locale: 'en', t: translator('en'), href: (p) => p }) },
    '../music/MusicSunoControls': { MusicSunoControls: () => null },
    '../music/MusicDraftConflict': { MusicDraftConflict: () => null },
    '../music/MusicOrderNotice': { MusicOrderNotice: () => null },
    '../music/musicSunoForm': { capSunoText: (value, max) => String(value ?? '').slice(0, max), sunoLimit: () => 500 },
    '../_lib/createKinds': { CREATE_KINDS: [['image', 'home.models.image'], ['video', 'home.models.video'], ['musicVideo', 'slip.musicVideo'], ['song', 'slip.song']], HANDED_OVER: { musicVideo: { promptMax: 280 }, song: { promptMax: 500 } }, openHandedKind() {} },
    '../_lib/landingDraft': { MUSIC_VIDEO_DRAFT: 'music-video', writeStudioDraft() {} },
    '../../lib/authClient': { getSession: () => null, getStoredUserId: () => null }, '../../lib/songHandoff.mjs': { stageSong() {}, cancelSongHandoff() {} }, '../_lib/tokens': tokens, '../_lib/starterModels': starters,
  };
  new Function('require', 'module', 'exports', code)((id) => imports[id] || englishAppImports[id] || require(id), output, output.exports);
  return output.exports[name];
}
function modelFor(endpoint) {
  const record = capabilityFor(endpoint), capabilities = publicCapabilities(record);
  return { id: 'test-model', name: 'Test model', kind: record.kind, credits: 10, gated: false,
    takesPrompt: !!capabilities.inputs.prompt,
    durations: lengthsFor(record), capabilities, media: capabilities.media, presentation: capabilities.presentation || {} };
}
const Composer = component('app/veyrnox/_components/chat/MediaComposer.js', 'MediaComposer');
const Slip = component('app/veyrnox/_components/PriceSlip.js', 'PriceSlip');
const renderComposer = (model, { prompt = 'Test prompt', ...overrides } = {}) => renderToStaticMarkup(createElement(Composer, { kind: model.kind, prompt, onPrompt() {}, media: {
  model, availableModels: [model], attachable: attachCapacityAcross([model]), duration: 5, sources: {}, jobs: [], cost: 10, freeLeft: 0, balance: 100, catalogLive: true,
  ...overrides,
} }));

test('Kling O1 price slips and Chat preserve selected 5s/10s clip labels and catalog-based prices', () => {
  const live = { ...modelFor('fal-ai/kling-video/o1/video-to-video/reference'), credits: 47 };
  const bundled = tokens.MODELS.find(model => model.id === 'kling-o1-reference');
  assert.equal(bundled.credits, 203);
  for (const model of [live, bundled]) {
    for (const [seconds, cost] of [[5, model.credits], [10, model.credits * 2]]) {
      const SelectedSlip = component('app/veyrnox/_components/PriceSlip.js', 'PriceSlip', [model.id, seconds, '']);
      const slip = renderToStaticMarkup(createElement(SelectedSlip, { models: [model] }));
      assert.ok(slip.includes(`${seconds}s clip`));
      assert.ok(slip.includes(`${cost} cr`));
      assert.doesNotMatch(slip, /source up to/i);
      const composer = renderComposer(model, { duration: seconds, cost });
      assert.match(composer, /data-testid="chat-media-duration"/);
      assert.match(composer, />5s</);
      assert.match(composer, />10s</);
      assert.doesNotMatch(composer, /Source up to/);
    }
  }
});

test('the prompt box shows no price until the live catalog answers, and names what a failure returns', () => {
  const model = { ...modelFor('fal-ai/kling-video/o1/video-to-video/reference'), credits: 47 };
  const html = (props) => renderToStaticMarkup(createElement(Slip, { models: [model], ...props }));
  assert.doesNotMatch(html({ priceReady: false }), /\b47\b/);
  assert.match(html({}), /47 cr back/);
});

test('the prompt box offers only models that start from words, plus the one already chosen', () => {
  const start = (id, kind, credits, media = {}) => ({ id, name: id, kind, credits, media, gated: false, takesPrompt: true, durations: [5] });
  const models = [start('words-image', 'image', 5), start('needs-photo', 'image', 1, { image: { required: true } }), start('words-video', 'video', 20)];
  const html = renderToStaticMarkup(createElement(Slip, { models }));
  assert.match(html, /<option value="words-image"/);
  assert.doesNotMatch(html, /needs-photo/);
  assert.match(html, />Image<\/button>[\s\S]*>Video<\/button>/);
});

test('prompt-less Chat transforms allow an offer at zero balance and require valid inputs and live prices', () => {
  const model = modelFor('fal-ai/latentsync');
  const generateButton = (html) => html.match(/<button\b[^>]*data-testid="chat-media-generate"[^>]*>[^<]*<\/button>/)[0];
  assert.doesNotMatch(generateButton(renderComposer(model, { prompt: '', missingSource: false, missingConsent: false })), /\sdisabled=/);
  assert.doesNotMatch(generateButton(renderComposer(model, { prompt: '', balance: 0 })), /\sdisabled=/);
  for (const guard of [{ missingSource: true }, { missingConsent: true }, { missingVoice: true }, { catalogLive: false }]) {
    assert.match(generateButton(renderComposer(model, { prompt: '', ...guard })), /\sdisabled=/);
  }
  assert.match(generateButton(renderComposer(modelFor('fal-ai/wan-25-preview/text-to-video'), { prompt: '' })), /\sdisabled=/);
});

test('all eight prompt-driven audio families keep their Chat text guard; source-only Demucs does not', () => {
  const button = html => html.match(/<button\b[^>]*data-testid="chat-media-generate"[^>]*>[^<]*<\/button>/)[0];
  for (const endpoint of ['fal-ai/ace-step', 'fal-ai/ace-step-1.5', 'fal-ai/elevenlabs/sound-effects/v2', 'fal-ai/mmaudio-v2/text-to-audio', 'fal-ai/inworld-tts', 'fal-ai/elevenlabs/tts/turbo-v2.5', 'fal-ai/minimax/speech-2.6-hd', 'fal-ai/elevenlabs/text-to-dialogue/eleven-v3']) {
    const model = modelFor(endpoint);
    assert.match(button(renderComposer(model, { prompt: '' })), /\sdisabled=/, endpoint);
    assert.doesNotMatch(button(renderComposer(model)), /\sdisabled=/, endpoint);
  }
  assert.doesNotMatch(button(renderComposer(modelFor('fal-ai/demucs'), { prompt: '' })), /\sdisabled=/);
});

test('Chat renders Library with source-slot type and MIME restrictions', () => {
  for (const [slot, kind] of [['image', 'image'], ['endImage', 'image'], ['video', 'video'], ['audio', 'audio']]) {
    const html = renderComposer(modelFor('fal-ai/latentsync'), { libraryFor: slot });
    assert.ok(html.includes(`data-library-kind="${kind}"`), slot);
    assert.ok(html.includes(`data-library-mimes="${sourceSlots.generationMimeTypes(kind).join(',')}"`), slot);
  }
});

test('Chat describes uploaded-source limits and never offers a 5s source duration', () => {
  for (const [endpoint, max] of [['fal-ai/kling-video/ai-avatar/v2/standard', 10], ['fal-ai/latentsync', 40], ['fal-ai/demucs', 120]]) {
    const html = renderComposer(modelFor(endpoint));
    assert.ok(html.includes(`Source up to ${max}s`), endpoint);
    assert.match(html, /Follows your uploaded source/);
    assert.doesNotMatch(html, /data-testid="chat-media-duration"|>5s</);
  }
});

test('landing price slips describe source limits rather than internal 5s units', () => {
  for (const [endpoint, max] of [['fal-ai/kling-video/ai-avatar/v2/standard', 10], ['fal-ai/latentsync', 40]]) {
    const html = renderToStaticMarkup(createElement(Slip, { models: [modelFor(endpoint)] }));
    assert.ok(html.includes(`source up to ${max}s`), endpoint);
    assert.doesNotMatch(html, /5s clip/);
  }
});

test('Chat retains generated video durations for fixed and selectable output models', () => {
  const veo = renderComposer(modelFor('veo:veo3_lite'));
  assert.match(veo, /data-testid="chat-media-duration"/);
  assert.match(veo, />8s</);
  assert.doesNotMatch(veo, /Source up to/);
  const wan = renderComposer(modelFor('fal-ai/wan-25-preview/text-to-video'));
  assert.match(wan, />5s</);
  assert.match(wan, />10s</);
});

test('the prompt box also offers AI Music Video and Song, which show no model and no price of their own', () => {
  const start = (id, kind, credits) => ({ id, name: id, kind, credits, media: {}, gated: false, takesPrompt: true, durations: [5] });
  const models = [start('words-image', 'image', 5), start('words-video', 'video', 20)];
  const html = renderToStaticMarkup(createElement(Slip, { models }));
  for (const name of ['Image', 'Video', 'AI Music Video', 'Song']) assert.ok(html.includes(`>${name}</button>`), name);
  for (const kind of ['musicVideo', 'song']) {
    const Handed = component('app/veyrnox/_components/PriceSlip.js', 'PriceSlip', ['words-image', 5, 'a sea shanty', kind]);
    const page = renderToStaticMarkup(createElement(Handed, { models }));
    assert.doesNotMatch(page, /<select|\d+ cr\b/);
    assert.match(page, /The price is shown before you create/);
  }
  const Long = component('app/veyrnox/_components/PriceSlip.js', 'PriceSlip', ['words-image', 5, 'x'.repeat(501), 'song']);
  assert.match(renderToStaticMarkup(createElement(Long, { models })), /<button type="submit" disabled=""/);
});

test('words for a music video wait for that form only, and each form reads its own', async () => {
  const { MUSIC_VIDEO_DRAFT, takeLandingDraft, writeStudioDraft } = await import('../app/veyrnox/_lib/landingDraft.js');
  const kept = new Map();
  const storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) };
  writeStudioDraft(storage, { prompt: 'neon rooftop dance', model: MUSIC_VIDEO_DRAFT });
  assert.equal(takeLandingDraft(storage, MUSIC_VIDEO_DRAFT), 'neon rooftop dance');
  assert.equal(takeLandingDraft(storage, MUSIC_VIDEO_DRAFT), null, 'read once');
  writeStudioDraft(storage, { prompt: 'neon rooftop dance', model: MUSIC_VIDEO_DRAFT });
  assert.equal(takeLandingDraft(storage, 'nano-banana-a1'), null, 'Create never picks it up');
  const slip = readFileSync(new URL('../app/veyrnox/_components/PriceSlip.js', import.meta.url), 'utf8');
  const kinds = readFileSync(new URL('../app/veyrnox/_lib/createKinds.js', import.meta.url), 'utf8');
  assert.match(slip, /openHandedKind\(handedKind, prompt\.trim\(\), router\)/);
  assert.match(kinds, /stageSong\(words, getStoredUserId\(\)\)/);
  assert.match(slip, /useEffect\(\(\) => cancelSongHandoff, \[\]\)/);
});
