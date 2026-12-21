import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { renderToStaticMarkup } from 'react-dom/server';
import en from '../lib/i18n/messages/app/en/music-suno.mjs';
import { translator } from '../lib/i18n/translate.mjs';
import { crunEntitlement, parseCrunMusicQuote } from '../lib/musicCrunContract.js';

// MUSIC-SONG-TITLE-WEB-01: Make a Song shows Title at the top of the prompt box,
// editable for vocal and instrumental songs alike; the Style popover keeps no
// second Title input and no "For a title..." lock text.
const require = createRequire(import.meta.url);
const i18n = { useI18n: () => ({ t: translator('en', en), locale: 'en' }) };
function load(name, imports = {}) {
  const source = readFileSync(new URL(`../app/veyrnox/_components/music/${name}`, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', code)((id) => imports[id]
    ?? (id === 'react/jsx-runtime' ? require(id) : id === '../../../../components/I18nProvider' ? i18n : {}),
  loaded, loaded.exports);
  return loaded.exports;
}

const styleDirection = load('musicStyleDirection.js');
const sunoForm = load('musicSunoForm.js', { './musicStyleDirection.js': styleDirection });
const premium = { id: 'ace-step-1.5', name: 'Premium', ...crunEntitlement({ id: 'ace-step-1.5' }) };
const basic = { id: 'ace-step', name: 'Basic', ...crunEntitlement({ id: 'ace-step' }) };

const stubs = { MusicPromptBox: () => null, MusicCreateControlsRow: () => null, MusicCreateAction: () => null };
const hooks = { useState: (initial) => [initial, () => {}], useEffect: () => {} };
const { SunoSimpleFields } = load('SunoSimpleFields.jsx', {
  react: hooks,
  '../../../../lib/musicDiscover': { buildMusicSamplePrompt: (seed, text) => text },
  './MusicDescribeRestoredNotice': { MusicDescribeRestoredNotice: () => null },
  './MusicSampleSeedCard': { MusicSampleSeedCard: () => null },
  './LicensedTemplateCard': { LicensedTemplateCard: () => null },
  './MusicPromptBox': { MusicPromptBox: stubs.MusicPromptBox },
  './MusicCreateControlsRow': { MusicCreateControlsRow: stubs.MusicCreateControlsRow, MusicModelChoices: () => null },
  './MusicCreateAction': { MusicCreateAction: stubs.MusicCreateAction },
  './MusicDurationField': { MusicDurationField: () => null },
  './MusicCreateSession': { useMusicCreateSession: () => ({ pendingConfirmation: null, busy: '' }) },
  './musicSunoForm': sunoForm,
  './MusicAdvancedDirectionFields': { buildMusicDirection: (text) => text, EMPTY_MUSIC_DIRECTION: { voice: '' }, MusicAdvancedDirectionFields: () => null },
  './MusicSongLanguageField': { MusicSongLanguageField: () => null },
});

function* walk(node) {
  if (Array.isArray(node)) { for (const child of node) yield* walk(child); return; }
  if (!node?.props) return;
  yield node;
  yield* walk(node.props.children);
}
const find = (tree, type) => [...walk(tree)].find((node) => node.type === type);
const markup = (node) => renderToStaticMarkup(node);

function renderFields({ model = premium, instrumental = false, title = '' } = {}) {
  const calls = { title: [], clear: 0 };
  const tree = SunoSimpleFields({
    describeRestored: false, setDescribeRestored() {}, entitlements: { models: [model] }, model, modelId: model.id,
    setModelId() {}, description: 'Harbour song', setDescription() {}, sampleSeed: null, sampleMix: null,
    onRemoveSample() {}, instrumental, setInstrumental() {}, clearQuote: () => { calls.clear += 1; },
    reviewQuote() {}, canQuote: true, hasSharedSlot: true, title, setTitle: (value) => calls.title.push(value),
    activeTemplate: null, onRemoveTemplate() {},
  });
  return { tree, calls, prompt: find(tree, stubs.MusicPromptBox), controls: find(tree, stubs.MusicCreateControlsRow), action: find(tree, stubs.MusicCreateAction) };
}

test('Describe + Vocals: the prompt box carries an editable Title, capped at the model title limit', () => {
  const { prompt, calls } = renderFields({ instrumental: false, title: 'Harbour Lights' });
  assert.ok(prompt.props.title, 'Title is passed to the prompt box for vocal songs');
  assert.equal(prompt.props.title.value, 'Harbour Lights');
  assert.equal(prompt.props.title.max, sunoForm.sunoLimit(premium, 'title'));
  assert.equal(prompt.props.title.disabled, undefined, 'no vocal lock on Title');
  prompt.props.title.onChange('x'.repeat(200));
  assert.equal(Array.from(calls.title[0]).length, 80, 'the typed title is bounded by the title limit');
  assert.equal(calls.clear, 1, 'editing Title clears a stale quote');
});

test('Describe + Instrumental and a model with no title counter still get the top Title', () => {
  for (const [model, instrumental] of [[premium, true], [basic, true]]) {
    const { prompt } = renderFields({ model, instrumental, title: 'Night Drive' });
    assert.equal(prompt.props.title.value, 'Night Drive');
    assert.equal(prompt.props.title.max, 80, `${model.id} keeps an 80-character bound`);
  }
});

test('the Style popover holds no Title input and no "For a title" lock text', () => {
  for (const instrumental of [false, true]) {
    const { controls } = renderFields({ instrumental });
    const style = markup(controls.props.style);
    assert.doesNotMatch(style, /<input/, 'no duplicate Title input in Style');
    assert.doesNotMatch(style, />Title</);
    assert.doesNotMatch(style, /For a title/i);
  }
  const vocals = markup(renderFields({ instrumental: false }).controls.props.style);
  assert.match(vocals, /For an exact duration with vocals, use Lyrics\./, 'duration-only guidance stays for vocals');
  assert.doesNotMatch(markup(renderFields({ instrumental: false, model: basic }).controls.props.style), /exact duration/,
    'no duration hint on a model without a duration control');
});

test('the typed title reaches the create receipt context for a vocal song', () => {
  const { action } = renderFields({ instrumental: false, title: '  Harbour Lights  ' });
  assert.equal(action.props.context.title, 'Harbour Lights');
});

test('MusicPromptBox renders Title above the description with a real label, counter and no disabled state', () => {
  const { MusicPromptBox } = load('MusicPromptBox.jsx', {
    './MusicCreateIcon': { MusicCreateIcon: () => null },
    './musicWriting': { nextMusicPrompt: (value) => value },
    react: { useEffect: () => {}, useRef: () => ({ current: null }) },
  });
  const html = markup(MusicPromptBox({ value: 'Harbour song', onChange() {}, max: 500, title: { value: 'Harbour', onChange() {}, max: 80 } }));
  assert.ok(html.indexOf('id="music-song-title"') < html.indexOf('id="music-brief"'), 'Title sits at the top of the box');
  assert.match(html, /<label for="music-song-title"[^>]*>Title<\/label>/);
  assert.match(html, /<input id="music-song-title"[^>]*aria-describedby="music-song-title-count"/);
  assert.doesNotMatch(html.match(/<input id="music-song-title"[^>]*>/)[0], /disabled/);
  assert.match(html, /id="music-song-title-count"[^>]*>7\/80</);
  assert.doesNotMatch(markup(MusicPromptBox({ value: '', onChange() {}, max: 500 })), /music-song-title/, 'other prompt boxes are unchanged');
});

test('Describe requests keep the typed title: vocals stay simple, instrumental titles stay custom (UAT 2026-12-21 C-4)', () => {
  const vocals = sunoForm.sunoDescribeQuoteRequest({ model: premium, prompt: 'Harbour song', instrumental: false, title: ' Harbour Lights ', durationSeconds: 120 });
  assert.equal(vocals.title, 'Harbour Lights', 'the typed title names the vocal song');
  assert.equal(vocals.duration_seconds, undefined, 'vocals still take no duration');
  const vocalParsed = parseCrunMusicQuote(vocals);
  assert.equal(vocalParsed.ok, true);
  assert.equal(vocalParsed.title, 'Harbour Lights', 'the title reaches the quote (p_title) and the saved song');
  assert.equal(vocalParsed.providerMode, 'simple', 'Suno still gets the simple brief, never the title (0697)');
  const untitled = sunoForm.sunoDescribeQuoteRequest({ model: premium, prompt: 'Harbour song', instrumental: false, title: '   ', durationSeconds: 120 });
  assert.equal('title' in untitled, false, 'a blank title sends nothing');
  const instrumental = sunoForm.sunoDescribeQuoteRequest({ model: premium, prompt: 'Harbour song', instrumental: true, title: ' Night Drive ', durationSeconds: 120 });
  const parsed = parseCrunMusicQuote(instrumental);
  assert.equal(parsed.ok, true); assert.equal(parsed.title, 'Night Drive'); assert.equal(parsed.providerMode, 'custom');
});
