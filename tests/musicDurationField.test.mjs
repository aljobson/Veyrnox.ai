import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import en from '../lib/i18n/messages/app/en/music-suno.mjs';
import sharedControls from '../lib/i18n/messages/app/en/shared-controls.mjs';
import * as liveSlider from '../app/veyrnox/_lib/liveSlider.mjs';
import { translator } from '../lib/i18n/translate.mjs';
import { renderToStaticMarkup } from 'react-dom/server';
import * as pricing from '../app/veyrnox/_lib/music/durationPrice.js';
import { createQuoteGate } from '../lib/quoteRevisionGate.js';
import * as styleDirection from '../app/veyrnox/_components/music/musicStyleDirection.js';

const require = createRequire(import.meta.url);
function load(name, imports = {}, suffix = '') {
  const source = readFileSync(new URL(`../app/veyrnox/_components/music/${name}`, import.meta.url), 'utf8');
  const code = ts.transpileModule(source + suffix, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const loaded = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => imports[id]
    ?? (id === 'react/jsx-runtime' ? require(id) : {}), loaded, loaded.exports);
  return loaded.exports;
}
const i18n = { '../../../../components/I18nProvider': { useI18n: () => ({ t: translator('en', en), locale: 'en' }) } };
const priceImport = { '../../_lib/music/durationPrice.js': pricing };
const sunoForm = load('musicSunoForm.js');
const sliderT = translator('en', { ...en, ...sharedControls });
const { LiveSlider } = load('../LiveSlider.jsx', {
  react: require('react'), '../_lib/liveSlider.mjs': liveSlider,
  '../../../components/I18nProvider': { useI18n: () => ({ t: sliderT, locale: 'en' }) },
});
const { MusicDurationField } = load('MusicDurationField.jsx', { ...priceImport, ...i18n, '../LiveSlider': { LiveSlider } });
function* elements(node) {
  if (Array.isArray(node)) { for (const child of node) yield* elements(child); }
  else if (node?.props) {
    yield node;
    if (node.type === MusicDurationField || node.type === LiveSlider) yield* elements(node.type(node.props));
    else { yield* elements(node.props.children); if (node.type === 'test-controls-row') { yield* elements(node.props.duration); yield* elements(node.props.models); yield* elements(node.props.style); } }
  }
}
const all = node => [...elements(node)];
const text = node => Array.isArray(node) ? node.map(text).join('')
  : node?.type === LiveSlider ? text(LiveSlider(node.props))
  : node?.props ? text(node.props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : '';

test('the price helper module computes no prices (catalog and SQL quote own them)', () => {
  assert.deepEqual(Object.keys(pricing).sort(), ['reconcileMusicDuration']);
});

test('duration reconciliation clamps both bounds and leaves an allowed duration unchanged', () => {
  assert.equal(pricing.reconcileMusicDuration(180, { min: 10, max: 60 }), 60);
  assert.equal(pricing.reconcileMusicDuration(45, { min: 10, max: 60 }), 45);
  assert.equal(pricing.reconcileMusicDuration(5, { min: 10, max: 180 }), 10);
});

for (const [id, label] of [['music-duration', 'Song duration'], ['custom-music-duration', 'Song duration'], ['music-duration', 'المدة']]) {
  test(`${id} ${label}: one named 5-second slider, its value in seconds, a Reset to 60 and only its own hint`, () => {
    const render = over => renderToStaticMarkup(MusicDurationField({ id, label, value: 60, onChange() {}, ...over }));
    const html = render();
    assert.match(html, new RegExp(`<label for="${id}"[^>]*>${label}</label>`));
    assert.match(html, new RegExp(`<output for="${id}" aria-live="off">60 seconds</output>`));
    const input = html.match(/<input[^>]*>/)[0];
    for (const part of [`id="${id}"`, 'type="range"', 'min="10"', 'max="60"', 'step="5"', 'value="60"', 'aria-valuetext="60 seconds"']) assert.ok(input.includes(part), part);
    assert.doesNotMatch(input, /aria-label=/, 'the visible label is the name');
    assert.match(html, new RegExp(`<button type="button" aria-disabled="true" aria-label="Reset ${label}"`));
    assert.doesNotMatch(render({ value: 45 }), /aria-disabled="/);
    assert.equal(html.includes('The quote covers the selected duration.'), id === 'music-duration');
    assert.doesNotMatch(html, /60-second steps|Longer songs/);
  });
}

test('long-song hints describe 60-second price steps without numbers, and warn only above 60 seconds', () => {
  const props = { id: 'music-duration', label: 'Song duration', bounds: { min: 10, max: 180 }, blockSeconds: 60 };
  const long = text(MusicDurationField({ ...props, value: 180 }));
  assert.match(long, /Price changes in 60-second steps\./);
  assert.match(long, /Longer songs take longer to generate\./);
  assert.doesNotMatch(long, /credits per version|Estimate|about \d/);
  assert.doesNotMatch(text(MusicDurationField({ ...props, value: 60 })), /Longer songs/);
  assert.doesNotMatch(text(MusicDurationField({ ...props, value: 60, bounds: { max: 60 }, blockSeconds: undefined })), /60-second steps|Longer songs/);
});

// Use the repository's transpiled-component/hook harness pattern, with actual
// form handlers and effects; unrelated child components and network calls are stubbed.
function formHarness(mode) {
  let cursor = 0, dirty = false, effects = [], clears = 0;
  const slots = [], requests = [], gate = createQuoteGate();
  const memo = (make, deps) => {
    const i = cursor++, old = slots[i];
    if (!old || deps.some((d, n) => !Object.is(d, old.deps[n]))) slots[i] = { deps, value: make() };
    return slots[i].value;
  };
  const hooks = {
    useState(initial) {
      const i = cursor++;
      if (!(i in slots)) {
        const slot = { value: typeof initial === 'function' ? initial() : initial };
        slot.set = next => {
          next = typeof next === 'function' ? next(slot.value) : next;
          if (!Object.is(next, slot.value)) { slot.value = next; dirty = true; }
        };
        slots[i] = slot;
      }
      return [slots[i].value, slots[i].set];
    },
    useMemo: memo,
    useRef: value => memo(() => ({ current: value }), []),
    useEffect: (effect, deps) => memo(() => { effects.push(effect); }, deps),
    useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
  };
  const { useMusicDuration } = load('useMusicDuration.js', { ...priceImport, react: hooks });
  const model = (id, max = 180) => ({ id, name: id, available: true, generation_modes: ['simple', 'custom'], credits_per_candidate: 3,
    controls: { duration_seconds: { min: 10, max, default: 60 }, ...(max > 60 ? { duration_price_block_seconds: 60 } : {}) } });
  const server = {
    entitlements: { available: true, balance: 100, models: [model('ace-step-1.5'), model('ace-step', 60)] },
    generations: [], quote: null, busy: '',
    clearQuote() { clears++; server.quote = null; gate.invalidate(); },
    quoteRevisionNow: () => gate.current(),
    async reviewQuote(request, startedAt) {
      if (startedAt !== undefined && !gate.unchanged(startedAt)) return;
      requests.push(request);
      server.quote = { mode, credits_per_candidate: 13, total_credits: 13, affordable: true, expires_at: new Date().toISOString() };
    },
  };
  const custom = { update(field, value) { custom.draft = { ...custom.draft, [field]: typeof value === 'function' ? value(custom.draft[field]) : value }; }, loaded: true, status: 'saved', draft: { model_id: 'ace-step-1.5', styles: 'Warm piano', lyrics: 'Original words', title: 'Draft', revision: 1 }, saveNow: async () => custom.draft };
  const imports = {
    react: hooks,
    './useMusicDuration': { useMusicDuration },
    './MusicDurationField': { MusicDurationField },
    './useMusicServerState': { useMusicServerState: () => server },
    './useMusicCustomDraft': { useMusicCustomDraft: () => custom },
    '../../../../lib/licensedTrackTemplates.js': { resolveInitialDescription: () => 'Warm piano' },
    '../../../lib/authClient': { getStoredUserId: () => null, onSessionChange: () => () => {} },
    './MusicCreateSession': { MusicCreateSession: { Provider: 'test-provider' }, useMusicCreateSession: () => ({}) },
    '../OneCreateBoxFlag': { useOneCreateBox: () => false },
    './MusicSimpleFields': { MusicSimpleFields: 'test-simple-fields' },
    './MusicCreateControlsRow': { MusicCreateControlsRow: 'test-controls-row', MusicModelChoices: 'test-model-choices' },
    './MusicCreateAction': { MusicCreateAction: 'test-create-action' },
    './useMusicLyricsAssistant': { useMusicLyricsAssistant: () => ({ proposal: null }) },
    './musicLyricHandoff': { readMusicLyricHandoff: () => null },
    './musicSunoForm': sunoForm,
    './MusicAdvancedDirectionFields': {
      EMPTY_MUSIC_DIRECTION: { voice: '', genre: '', mood: '', tempo: '', structure: '' },
      buildMusicDirection: value => value, canMergeMusicStyleDirection: () => true, mergeMusicStyleDirection: value => value,
      MusicAdvancedDirectionFields: () => null,
    },
    './musicStyleDirection': styleDirection,
    '../../../../components/I18nProvider': { useI18n: () => ({ t: (key, vars) => vars?.count ?? key, locale: 'en' }) },
  };
  const compiled = load('MusicServerStudio.jsx', imports);
  const { CustomDraftFields } = load('CustomDraftFields.jsx', imports);
  const { MusicSimpleFields } = load('MusicSimpleFields.jsx', imports);
  return {
    server, custom, gate, requests, get clears() { return clears; },
    render() {
      let tree, attempts = 0;
      do {
        assert.ok(++attempts < 10, 'effects settle'); cursor = 0; dirty = false; effects = [];
        if (mode === 'simple') {
          const root = compiled.MusicServerStudio({});
          const props = all(root).find(node => node.type === 'test-simple-fields').props;
          tree = MusicSimpleFields(props);
        } else tree = CustomDraftFields({ ...server, custom, hasSharedSlot: true });
        for (const effect of effects) effect();
      } while (dirty);
      return tree;
    },
    refresh(max) { server.entitlements = { ...server.entitlements, models: [model('ace-step-1.5', max), model('ace-step', 60)] }; },
    slider(tree) { return all(tree).find(e => e.type === 'input' && e.props.type === 'range'); },
    async review(tree) {
      await all(tree).find(e => e.type === 'test-create-action').props.review();
    },
  };
}

for (const mode of ['simple', 'custom']) {
  test(`${mode}: same-model entitlement refresh reconciles output, request and reviewed/in-flight quotes`, async t => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { search: '' }, setTimeout: () => 1, clearTimeout() {} } });
    t.after(() => { if (previous) Object.defineProperty(globalThis, 'window', previous); else delete globalThis.window; });
    const ui = formHarness(mode);
    let tree = ui.render();
    if (mode === 'simple') {
      all(tree).find(e => e.type === 'test-model-choices').props.onSelect('ace-step-1.5');
      tree = ui.render();
    }
    if (mode === 'custom') {
      all(tree).find(e => e.type === 'test-controls-row').props.onInstrumental(true);
      tree = ui.render();
    }
    ui.slider(tree).props.onChange({ target: { value: '180', type: 'range' } });
    tree = ui.render();
    await ui.review(tree);
    assert.equal(ui.requests.at(-1).duration_seconds, 180);
    ui.render();
    assert.equal(ui.server.quote.total_credits, 13); // Rendering this server price is covered by musicAutoQuote.test.mjs.
    const pending = ui.gate.start(), clearsBefore = ui.clears;
    ui.refresh(60); tree = ui.render();
    assert.equal(ui.slider(tree).props.value, 60);
    assert.equal(ui.slider(tree).props.max, 60);
    assert.equal(text(all(tree).find(e => e.type === 'output')), '60 seconds');
    assert.equal(ui.server.quote, null);
    assert.equal(ui.clears, clearsBefore + 1);
    assert.equal(ui.gate.isCurrent(pending), false);
    tree = ui.render();
    assert.equal(ui.server.quote, null);
    await ui.review(tree);
    assert.equal(ui.requests.at(-1).duration_seconds, 60);
    const quote = ui.server.quote;
    ui.refresh(60); ui.render();
    assert.equal(ui.server.quote, quote);
    assert.equal(ui.clears, clearsBefore + 1);
    ui.refresh(180); tree = ui.render();
    ui.slider(tree).props.onChange({ target: { value: '45', type: 'range' } });
    tree = ui.render(); await ui.review(tree);
    const allowedQuote = ui.server.quote, allowedClears = ui.clears;
    ui.refresh(60); tree = ui.render();
    assert.equal(ui.slider(tree).props.value, 45);
    assert.equal(ui.server.quote, allowedQuote);
    assert.equal(ui.clears, allowedClears);
    // Switching models also updates the effective bounds for either form.
    ui.refresh(180); tree = ui.render();
    ui.slider(tree).props.onChange({ target: { value: '180', type: 'range' } });
    tree = ui.render();
    if (mode === 'simple') all(tree).find(e => e.type === 'test-model-choices').props.onSelect('ace-step');
    else ui.custom.draft = { ...ui.custom.draft, model_id: 'ace-step' };
    tree = ui.render();
    assert.equal(ui.slider(tree).props.value, 60);
    await ui.review(tree);
    assert.equal(ui.requests.at(-1).duration_seconds, 60);
  });
}
