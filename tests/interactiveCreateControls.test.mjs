import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';

const t = (key, vars) => vars ? `${key}(${Object.values(vars).join('|')})` : key;
const Icon = ({ name }) => React.createElement('i', { 'data-icon': name });
const i18n = { useI18n: () => ({ t, locale: 'en' }) };
const load = (file, mocks, expose) => hookHarness().load(file, mocks, expose);
const html = tree => renderToStaticMarkup(tree);

function modelList(over) {
  const { CreateModelList } = load('app/veyrnox/app/create/CreateModelList.js', {
    react: React,
    '../../_lib/modelTiers': { TIERS: ['fast', 'best'], TIER_LABEL: {} },
    '../../../../lib/i18n/translate.mjs': { tOr: key => key, pluralKey: () => '' },
    '../../_lib/freeAllowance': { freeLeftFor: () => 0 },
    '../../_components/Icon': { Icon },
    '../../_lib/createModelPicker': { filterModelsForPicker: list => list },
  });
  const models = [{ id: 'a', name: 'Alpha', kind: 'image', credits: 4 }, { id: 'b', name: 'Beta', kind: 'video', credits: 9 }];
  return html(React.createElement(CreateModelList, {
    t, catalogStatus: 'live', goalModels: models, setTier() {}, tier: 'fast', visibleModels: models, modelId: 'a', locale: 'en', number: String,
    modelSwapIssue: model => model.id === 'b' ? 'duration' : null, modelSwapIssueText: () => 'Too long for this model', chooseModel() {}, ...over,
  }));
}

test('a model that cannot use part of the form says why beside it, the button points to that reason, and it can still be chosen', () => {
  const page = modelList();
  const noted = page.match(/<button[^>]*data-model-id="b"[^>]*>/)[0];
  assert.doesNotMatch(noted, /disabled/);
  assert.match(noted, /aria-describedby="create-model-reason-b"/);
  assert.match(page, /<p id="create-model-reason-b"[^>]*>Too long for this model<\/p>/);
  assert.doesNotMatch(page.match(/<button[^>]*data-model-id="a"[^>]*>/)[0], /aria-describedby|disabled=""/);
});

test('the chosen model and price tier carry a check mark and an outline, not only a colour', () => {
  const page = modelList();
  assert.match(page, /data-model-id="a"[^>]*aria-pressed="true"[^>]*border-vx-accent[^>]*>.*?data-icon="check"/);
  assert.equal(page.match(/data-icon="check"/g).length, 2, 'one model and one tier');
});

test('an open chip marks one choice, gives every choice 48 px, and Escape puts focus back', () => {
  const listeners = {}, focused = [];
  const before = globalThis.document;
  globalThis.document = { addEventListener: (type, fn) => { listeners[type] = fn; }, removeEventListener: type => { delete listeners[type]; } };
  try {
    const h = hookHarness();
    const { UpwardChipSelect } = h.load('app/veyrnox/_components/ChipSelect.js', { './Icon': { Icon } }, ['UpwardChipSelect']);
    const chosen = [];
    const draw = () => nodes(h.render(UpwardChipSelect, { 'aria-label': 'Aspect', options: ['1:1', '16:9'], value: '16:9', onChange: value => chosen.push(value) }));
    const trigger = list => list.find(n => n.props?.['aria-haspopup']);
    let list = draw();
    trigger(list).ref.current = { focus: () => focused.push('trigger') };
    trigger(list).props.onClick();
    list = draw();
    const options = list.filter(n => n.type === 'button' && 'aria-pressed' in n.props);
    assert.deepEqual(options.map(n => n.props['aria-pressed']), [false, true]);
    assert.ok(options.every(n => /\bmin-h-12\b/.test(n.props.className)));
    assert.deepEqual(options.map(n => nodes(n).some(child => child.props?.name === 'check')), [false, true]);
    listeners.keydown({ key: 'Escape', preventDefault() {} });
    assert.equal(trigger(draw()).props['aria-expanded'], false);
    assert.deepEqual(focused, ['trigger']);
    assert.deepEqual(chosen, [], 'closing never changes the choice');
  } finally { globalThis.document = before; }
});

test('Escape closes a Create menu before focus has entered it, innermost first', () => {
  const listeners = {}, focused = [], panelListeners = [];
  const saved = { document: globalThis.document, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
  let innerOpen = false, dialogOpen = false;
  globalThis.document = {
    addEventListener: (type, fn) => { listeners[type] = fn; }, removeEventListener: type => { delete listeners[type]; },
    querySelector: selector => selector === 'dialog[open]' && dialogOpen ? {} : null,
  };
  // The frame that moves focus into the panel never runs, as when Escape is pressed on a busy page.
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  try {
    const h = hookHarness();
    const { CreateControlMenu } = h.load('app/veyrnox/_components/create/CreateControlMenu.js', { '../Icon': { Icon } });
    const draw = () => nodes(h.render(CreateControlMenu, { label: 'Images', value: '×4', children: null }));
    const trigger = list => list.find(n => n.props?.['aria-haspopup'] === 'dialog');
    const press = over => {
      const event = { key: 'Escape', defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; }, ...over };
      listeners.keydown?.(event);
      return { event, open: trigger(draw()).props['aria-expanded'] };
    };
    let list = draw();
    trigger(list).ref.current = { focus: () => focused.push('trigger') };
    list.find(n => n.props?.role === 'dialog').ref.current = {
      addEventListener: type => panelListeners.push(type), removeEventListener() {},
      querySelector: () => innerOpen ? {} : null,
    };
    trigger(list).props.onClick();
    assert.equal(trigger(draw()).props['aria-expanded'], true);

    innerOpen = true;
    assert.equal(press().open, true, 'a menu open inside this one closes first');
    innerOpen = false;
    assert.equal(press({ defaultPrevented: true }).open, true, 'one press closes one menu');
    dialogOpen = true;
    assert.equal(press().open, true, 'a dialog over the page keeps its own Escape');
    dialogOpen = false;
    assert.equal(press({ key: 'a' }).open, true);
    assert.deepEqual(focused, []);

    const { event, open } = press();
    assert.equal(open, false);
    assert.deepEqual([event.defaultPrevented, event.stopped], [true, true]);
    assert.deepEqual(focused, ['trigger']);
    assert.equal(listeners.keydown, undefined, 'a closed menu stops listening');
  } finally { globalThis.document = saved.document; globalThis.requestAnimationFrame = saved.raf; globalThis.cancelAnimationFrame = saved.caf; }
});

const waveform = over => {
  const { MusicPreviewWaveform } = load('app/veyrnox/_components/music/MusicPreviewWaveform.jsx', { '../../../../components/I18nProvider.jsx': i18n });
  return nodes(MusicPreviewWaveform({ peaks: [0.2, 0.8, 0.5, 1], progress: 0.5, label: 'Preview', title: 'Sunrise', seconds: 20, ...over }));
};
test('a waveform can be moved only while its own clip plays', () => {
  const sent = [];
  const input = playing => waveform({ playing, onSeek: at => sent.push(at) }).find(n => n.type === 'input').props;
  assert.equal(input(false).tabIndex, -1);
  assert.equal(input(false)['aria-disabled'], true);
  input(false).onChange({ target: { value: '5' } });
  assert.deepEqual(sent, []);
  assert.equal(input(true)['aria-valuetext'], 'app.preview.time(10|20)');
  input(true).onChange({ target: { value: '5' } });
  assert.deepEqual(sent, [0.25]);
  assert.equal(waveform({}).some(n => n.type === 'input'), false, 'a sketch with no clip offers no seek');
});

function samplePreview() {
  const audios = [];
  class FakeAudio {
    constructor(src) { this.src = src; this.duration = 20; this.currentTime = 0; this.on = {}; this.paused = false; audios.push(this); }
    addEventListener(type, fn) { this.on[type] = fn; }
    removeEventListener(type) { delete this.on[type]; }
    play() { return new Promise((_, reject) => { this.reject = reject; }); }
    pause() { this.paused = true; }
    removeAttribute() { this.src = ''; }
    load() {}
  }
  const source = readFileSync(new URL('../app/veyrnox/_lib/music/samplePreview.js', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  new Function('require', 'exports', 'window', code)(id => id.includes('musicDiscover')
    ? { normalizeMusicSampleMix: mix => ({ tempo: 1, ...mix }) } : { musicPreviewClipFor: () => ({ src: '/clip.mp3' }) }, exports, { Audio: FakeAudio });
  const seen = [];
  const stop = exports.startMusicSamplePreview({ id: 'x' }, {}, at => seen.push(at), () => seen.push('ended'), () => seen.push('failed'));
  return { stop, seen, audio: audios[0] };
}
test('seeking moves the real clip, stays inside it and does nothing after stop', () => {
  const { stop, seen, audio } = samplePreview();
  stop.seek(0.25); stop.seek(7);
  assert.deepEqual(seen, [0.25, 1]);
  assert.equal(audio.currentTime, 20);
  stop(); stop.seek(0);
  assert.equal(audio.currentTime, 20);
  assert.equal(audio.paused, true);
});
test('a broken clip reports one failure; a stopped one reports none', async () => {
  const broken = samplePreview();
  const { error } = broken.audio.on;
  error(); broken.audio.reject(new Error('no source')); await new Promise(setImmediate);
  assert.deepEqual(broken.seen, ['failed']);
  const stopped = samplePreview();
  stopped.stop(); stopped.audio.reject(new Error('AbortError')); await new Promise(setImmediate);
  assert.deepEqual(stopped.seen, []);
});

test('a failed preview says so beside its item and offers a named, 48 px Retry', () => {
  let retries = 0;
  const { PreviewFailed } = load('app/veyrnox/_components/PreviewFailed.jsx', { '../../../components/I18nProvider.jsx': i18n });
  const list = nodes(PreviewFailed({ name: 'Sunrise', onRetry: () => { retries += 1; } }));
  assert.equal(list.find(n => n.props?.role === 'status').props.children, 'app.preview.failed');
  const button = list.find(n => n.type === 'button');
  assert.equal(button.props['aria-label'], 'app.templates.retry: Sunrise');
  assert.match(button.props.className, /min-h-12 min-w-12/);
  button.props.onClick();
  assert.equal(retries, 1);
});

test('shared chips are 48 px, a pressed one is checked and outlined, and an unusable song model says why', () => {
  const chip = load('app/veyrnox/_components/create/ControlChip.jsx', { '../Icon': { Icon } });
  const pressed = html(React.createElement(chip.ControlChip, { icon: 'musicNote', label: 'Instrumental', pressed: true }));
  assert.match(pressed, /min-h-12/); assert.match(pressed, /border-vx-accent/); assert.match(pressed, /data-icon="check"/);
  const idle = html(React.createElement(chip.ControlChip, { icon: 'musicNote', label: 'Instrumental', pressed: false }));
  assert.doesNotMatch(idle, /data-icon="check"|border-vx-accent/);
  const { MusicModelChoices } = load('app/veyrnox/_components/music/MusicCreateControlsRow.jsx', {
    react: React, '../Icon': { Icon }, '../create/ControlChip': chip, '../create/ControlPopover': { ControlPopover: () => null },
    '../../../../components/I18nProvider': i18n, '../../../../lib/i18n/translate.mjs': { pluralKey: (_t, _l, key) => key },
  });
  const list = html(React.createElement(MusicModelChoices, { custom: true, selected: 'a', onSelect() {}, models: [
    { id: 'a', name: 'A', generation_modes: ['custom'] }, { id: 'b', name: 'B', generation_modes: ['simple'] }, { id: 'c', name: 'C', available: false, requires_paid_plan: true }, { id: 'd', name: 'D', available: false, requires_paid_plan: false },
  ] }));
  assert.equal(list.match(/data-icon="check"/g).length, 1);
  assert.match(list, /disabled=""[^>]*>.*B.*hint\.custom_unavailable/); assert.match(list, /C.*hint\.plan_required/); assert.match(list, /D<.*?hint\.custom_unavailable/);
});

test('a floating control panel is moved back onto the page in both reading directions', () => {
  const { panelShift } = load('app/veyrnox/_components/create/ControlPopover.jsx', {
    react: React, '../Modal': { Modal: 'dialog' }, '../Icon': { Icon }, './ControlChip': { ControlChip: 'button' },
  });
  assert.equal(panelShift({ left: 100, right: 700 }, 1280, false), 0);
  assert.equal(panelShift({ left: 700, right: 1372 }, 1280, false), -100);
  assert.equal(panelShift({ left: -153, right: 519 }, 1280, true), 161);
});
