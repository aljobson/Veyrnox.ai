import test from 'node:test';
import assert from 'node:assert/strict';
import * as modelIds from '../lib/publicModelIds.js';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import ts from 'typescript';
import { fromFallback } from '../app/veyrnox/_lib/useCatalog.js';
import { canvasWorkspaceFromStarter, emptyCanvasWorkspace, parseCanvasWorkspace, serializeCanvasWorkspace, withCanvasModelDefaults } from '../app/veyrnox/_lib/canvasWorkspace.js';
import * as canvasWorkspace from '../app/veyrnox/_lib/canvasWorkspace.js';
import * as filmCanvas from '../app/veyrnox/_lib/filmCanvas.js';
import { filmAspectCompatible } from '../app/veyrnox/_lib/authenticatedMedia.js';
import { fixture } from './helpers/publicSiteRender.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';

const CANVAS = 'app/veyrnox/_components/canvas/CanvasWorkspace.js';
const FILM = 'app/veyrnox/_components/film/FilmCanvas.js';
const OUTPUT = 'app/veyrnox/_components/film/FilmPromptOutput.js';
const require = createRequire(import.meta.url);
const models = fromFallback();
const FilmCanvas = () => null, Button = 'button', FilmField = 'x-field', FilmPromptOutput = () => null;
const t = (key, values) => (values ? `${key} ${JSON.stringify(values)}` : key);

/** One component with real state, effects and handlers. Children stay as elements. */
function component(path, name, { mocks = {}, refs } = {}) {
  const code = ts.transpileModule(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const slots = [], effects = [];
  let at = 0, dirty = true, tree;
  const moved = (a, b) => !a || a.some((value, i) => !Object.is(value, b[i]));
  const react = {
    ...React,
    useState(initial) { const i = at++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], value => { const next = typeof value === 'function' ? value(slots[i]) : value; if (!Object.is(next, slots[i])) { slots[i] = next; dirty = true; } }]; },
    useRef(initial) { const i = at++; return slots[i] ??= refs?.shift() ?? { current: initial }; },
    useCallback(fn, deps) { const i = at++; if (moved(slots[i]?.deps, deps)) slots[i] = { deps, fn }; return slots[i].fn; },
    useEffect(fn, deps) { const i = at++; if (moved(slots[i]?.deps, deps)) { slots[i] = { deps }; effects.push(fn); } },
  };
  const loaded = { exports: {} };
  const own = { '../../../../lib/publicModelIds.js': modelIds, react, '../../../../components/I18nProvider': { useI18n: () => ({ t, locale: 'en' }) }, '../Button': { Button }, './FilmFields': { FilmField }, './FilmPromptOutput': { FilmPromptOutput }, '../film/FilmCanvas': { FilmCanvas }, 'next/link': { __esModule: true, default: 'a' }, '../../_lib/canvasWorkspace': canvasWorkspace, '../../_lib/filmCanvas': filmCanvas, ...mocks };
  new Function('require', 'module', 'exports', code)(id => own[id] ?? require(id), loaded, loaded.exports);
  return {
    render(props) {
      dirty = true;
      for (let i = 0; i < 30 && (dirty || effects.length); i += 1) { dirty = false; at = 0; tree = loaded.exports[name](props); for (const effect of effects.splice(0)) effect(); }
      return tree;
    },
  };
}
const all = (node, match, found = []) => { if (Array.isArray(node)) node.forEach(item => all(item, match, found)); else if (node?.props) { if (match(node)) found.push(node); all(node.props.children, match, found); } return found; };
const words = node => (Array.isArray(node) ? node.map(words).join('') : node?.props ? words(node.props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : '');

function page(catalog, saved) {
  const store = new Map(saved ? [['veyrnox:canvas:v1:guest', serializeCanvasWorkspace(saved)]] : []);
  globalThis.window = { localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) } };
  const view = component(CANVAS, 'CanvasWorkspace', { mocks: { '../../../lib/authClient': { getStoredUserId: () => '', onSessionChange: () => () => {} }, '../../_lib/useCatalog': { useCatalog: () => catalog } } });
  const canvas = () => all(view.render({}), node => node.type === FilmCanvas)[0].props;
  return { store, canvas, press: label => { all(view.render({}), node => node.type === Button && words(node).includes(label))[0].props.onClick(); return canvas(); } };
}
/** Whether the card's model, length and shape are ones Create accepts now. */
const ready = (film, type) => {
  const node = film.canvas.nodes.find(item => item.type === type), model = models.find(item => item.id === node.model);
  return Boolean(model) && filmAspectCompatible(model, film.stack.aspect) && (type === 'image' || model.durations.includes(Number(film.stack.seconds)));
};

test('both starters fill the image and video card at once, without a second visit', () => {
  for (const kind of ['film', 'music-video']) {
    const at = page({ models, live: true });
    const { film } = at.press(`starter.${kind}`);
    for (const type of ['image', 'video']) assert.ok(ready(film, type), `${kind}/${type}`);
    assert.ok(parseCanvasWorkspace(at.store.get('veyrnox:canvas:v1:guest')).canvas.nodes.filter(node => ['image', 'video'].includes(node.type)).every(node => node.model), 'saved with its model');
  }
});

test('a card added by hand has a model, also after a starter was replaced by a blank canvas', () => {
  const at = page({ models, live: true });
  at.press('starter.film'); at.press('starter.blank');
  let { film, update } = at.press('replaceConfirm');
  assert.equal(film.canvas.nodes.length, 0);
  const inner = component(FILM, 'FilmCanvas');
  all(inner.render({ film, update, models, live: true }), node => node.type === Button && words(node).includes('nodeType.video'))[0].props.onClick();
  film = at.canvas().film;
  assert.ok(ready(film, 'video'));
});

test('a catalogue that arrives later fills the empty cards, and never a typed model', () => {
  const catalog = { models: [], live: false };
  const saved = canvasWorkspaceFromStarter('film');
  const typed = { ...saved, canvas: filmCanvas.updateFilmCanvasNode(saved.canvas, 'video-1', { model: 'my-own-choice' }) };
  const at = page(catalog, typed);
  assert.equal(at.canvas().film.canvas.nodes.find(node => node.type === 'image').model, '');
  Object.assign(catalog, { models, live: true });
  const { film } = at.canvas();
  assert.ok(ready(film, 'image'));
  assert.equal(film.canvas.nodes.find(node => node.type === 'video').model, 'my-own-choice');
});

test('a model field that the user empties stays empty while they type', () => {
  const at = page({ models, live: true });
  const { film, update } = at.press('starter.film');
  update({ ...film, canvas: filmCanvas.updateFilmCanvasNode(film.canvas, 'video-1', { model: '' }) });
  assert.equal(at.canvas().film.canvas.nodes.find(node => node.type === 'video').model, '');
});

test('a default model works from words alone when the catalogue has one', () => {
  const photo = { ...models.find(model => model.kind === 'video'), id: 'photo-only', media: { image: { required: true } } };
  const next = withCanvasModelDefaults(canvasWorkspaceFromStarter('film'), [photo, ...models]);
  assert.notEqual(next.canvas.nodes.find(node => node.type === 'video').model, 'photo-only');
  assert.equal(withCanvasModelDefaults(canvasWorkspaceFromStarter('film'), [photo]).canvas.nodes.find(node => node.type === 'video').model, 'photo-only');
});

const video = { id: 'video-a', kind: 'video', credits: 1, takesPrompt: true, durations: [5, 10], aspects: ['16:9'] };
const short = { ...video, id: 'video-short', durations: [5] };
async function output(locale, props, drafts = []) {
  const { load, render } = fixture(locale, '/app/canvas', { messages: await appMessagesFor(locale), moduleMocks: { '../../_lib/landingDraft': { writeStudioDraft: (storage, draft) => drafts.push(draft) } } });
  return render(React.createElement(load(OUTPUT).FilmPromptOutput, { title: 'Shot', prompt: 'A lighthouse', access: 'Studio', modelId: video.id, models: [video, short], live: true, aspect: '16:9', ...props }));
}

test('the clip length works as text, and empty means no length', async () => {
  for (const duration of ['10', 10, '', undefined]) assert.match(await output('en', { duration }), /film-open-in-studio/, String(duration));
  assert.doesNotMatch(await output('en', { duration: '12' }), /film-open-in-studio/);
});

test('Create receives the length as a number', () => {
  const drafts = [], opened = [];
  globalThis.window = { sessionStorage: {} };
  const view = component(OUTPUT, 'FilmPromptOutput', { mocks: {
    '../../../../lib/i18n/locales.mjs': { localeTag: () => 'en' }, 'next/navigation': { useRouter: () => ({ push: path => opened.push(path) }) },
    '../../_lib/landingDraft': { writeStudioDraft: (storage, draft) => drafts.push(draft) }, '../../_lib/authenticatedMedia': { filmAspectCompatible, eligibleFilmModels: () => [] }, '../../_lib/starterModels': { canStartFromPrompt: () => true }, '../../../../lib/generationPromptLimits.js': { GENERATION_PROMPT_MAX: 1000 },
  } });
  const tree = view.render({ title: 'Shot', prompt: 'A lighthouse', access: 'Studio', modelId: video.id, models: [video], live: true, aspect: '16:9', duration: '10' });
  all(tree, node => node.props['data-testid'] === 'film-open-in-studio')[0].props.onClick();
  assert.deepEqual(drafts, [{ prompt: 'A lighthouse', model: 'video-a', aspect: '16:9', durationSeconds: 10 }]);
  assert.deepEqual(opened, ['/app/create?model=video-a']);
  const image = { id: 'nano-banana-pro-grsai', kind: 'image', aspects: ['16:9'] };
  const canvas = view.render({ title: 'Image', prompt: 'A lighthouse', access: 'Studio', modelId: image.id, models: [image], live: true, aspect: '16:9', onCanvas: true });
  all(canvas, node => node.props['data-testid'] === 'film-open-in-studio')[0].props.onClick();
  assert.equal(opened.at(-1), '/app/create?model=nano-banana-pro-a2');
  assert.equal(modelIds.internalModelId(new URL(opened.at(-1), 'https://local.test').searchParams.get('model')), drafts.at(-1).model);
});

test('on Canvas an unsupported length or shape names models that work, in every language', async () => {
  for (const { code } of LOCALES) {
    const length = await output(code, { modelId: 'video-short', duration: '10', onCanvas: true });
    const shape = await output(code, { models: [video, { ...video, id: 'video-tall', aspects: ['9:16'] }], modelId: 'video-tall', duration: '10', onCanvas: true });
    for (const html of [length, shape]) { assert.match(html, /video-a/, code); assert.match(html, /Model/, code); assert.doesNotMatch(html, /app\.film|\{\w+\}/, code); }
    assert.match(length, /10|١٠|१०/, code);
  }
  assert.match(await output('en', { modelId: 'video-short', duration: '10' }), /in setup/, 'Film Studio has a setup page');
});

test('the note names models that start from words alone, and one that needs a picture only when there is no other', async () => {
  const photos = ['one', 'two', 'three'].map(id => ({ ...video, id: `needs-picture-${id}`, media: { image: { required: true } } }));
  for (const props of [{ modelId: 'video-short', models: [short, ...photos, video] }, { modelId: 'video-tall', models: [{ ...video, id: 'video-tall', aspects: ['9:16'] }, ...photos, video] }]) {
    const note = (await output('en', { ...props, duration: '10', onCanvas: true })).match(/<p class="text-xs[^>]*>([^<]*)/)[1];
    assert.match(note, /video-a/);
    assert.doesNotMatch(note, /needs-picture/);
    const without = { ...props, models: props.models.filter(model => model !== video) };
    assert.match(await output('en', { ...without, duration: '10', onCanvas: true }), /needs-picture-one, needs-picture-two/);
  }
  const real = await output('en', { modelId: 'not-long-enough', models: [{ ...video, id: 'not-long-enough', durations: [5] }, ...models], duration: '10', onCanvas: true });
  const named = models.filter(model => model.kind === 'video' && real.includes(modelIds.publicModelId(model.id)) && !models.some(other => other.id !== model.id && other.id.includes(model.id) && real.includes(modelIds.publicModelId(other.id))));
  assert.ok(named.length && named.every(model => !model.media?.image?.required), named.map(model => model.id).join());
});

const spread = (() => { let canvas = filmCanvas.emptyFilmCanvas(); for (const [x, y] of [[0, 0], [5720, 3824]]) canvas = filmCanvas.addFilmCanvasNode(canvas, 'prompt', { x, y }); return canvas; })();
test('Fit shows every card, from a phone to a wide screen', () => {
  const canvases = [canvasWorkspaceFromStarter('film').canvas, canvasWorkspaceFromStarter('music-video').canvas, spread];
  for (const canvas of canvases) for (const [width, height] of [[288, 560], [343, 560], [358, 574], [900, 700], [1500, 900]]) {
    const { zoom, left, top, margin } = filmCanvas.fitFilmCanvas(canvas, width, height);
    const scrollX = Math.max(0, left * zoom - margin), scrollY = Math.max(0, top * zoom - margin);
    for (const node of canvas.nodes) assert.ok((node.x + 280) * zoom - scrollX <= width && (node.y + 176) * zoom - scrollY <= height, `${width}: ${node.id}`);
  }
  assert.equal(filmCanvas.fitFilmCanvas(filmCanvas.emptyFilmCanvas(), 343, 560), null);
});

const fitted = (size = { clientWidth: 343, clientHeight: 560 }) => {
  globalThis.requestAnimationFrame = callback => callback();
  const saves = [], viewport = { current: { ...size, scrollLeft: 0, scrollTop: 0 } };
  let film = canvasWorkspaceFromStarter('film');
  const view = component(FILM, 'FilmCanvas', { refs: [viewport] });
  const tree = () => view.render({ film, models, live: true, update: next => { film = next; saves.push(next); } });
  const button = label => all(tree(), node => node.type === Button && (node.props['aria-label'] === label || words(node) === label))[0];
  const percent = () => Number(words(all(tree(), node => /min-w-12/.test(node.props.className || ''))[0]).replace('%', ''));
  return { tree, button, percent, saves, viewport, film: () => film };
};

/** A scroll box as browsers do it: right to left it starts at the far right, and its scrollLeft is never above 0. */
function scrollBox(at, clientWidth, page) {
  const box = () => all(at.tree(), node => node.props.tabIndex === 0)[0], world = () => box().props.children.props.style;
  const limit = () => world().width - clientWidth, rtl = () => (box().props.dir || page) === 'rtl';
  let left = 0;
  return {
    clientWidth, clientHeight: 560, scrollTop: 0,
    get scrollLeft() { return left; },
    set scrollLeft(value) { left = rtl() ? Math.max(-limit(), Math.min(0, value)) : Math.max(0, Math.min(limit(), value)); },
    inView: node => { const x = node.x * at.percent() / 100 - left - (rtl() ? limit() : 0); return x >= 0 && x + 280 * at.percent() / 100 <= clientWidth + 2; },
  };
}
test('Fit brings every card into view on a right-to-left page too, and each text keeps its direction', () => {
  for (const pageDirection of ['rtl', 'ltr']) for (const width of [343, 358, 1100]) {
    const at = fitted();
    const box = scrollBox(at, width, pageDirection);
    at.viewport.current = box;
    at.button('app.film.canvas.fit').props.onClick();
    for (const node of at.film().canvas.nodes) assert.ok(box.inView(node), `${pageDirection} ${width}: ${node.id}`);
  }
  const at = fitted(), card = all(at.tree(), node => node.type === 'article')[0], node = at.film().canvas.nodes[0];
  assert.equal(all(card, item => item.type === 'span' && item.props.dir === 'auto' && [node.title, node.body].includes(words(item)) && words(item)).length, node.body ? 2 : 1);
});

test('Fit goes below 40 percent on a phone, zoom out goes on from there, and the saved canvas stays readable', () => {
  const at = fitted();
  at.button('app.film.canvas.fit').props.onClick();
  assert.ok(at.percent() < 40, `${at.percent()}`);
  const before = at.percent();
  assert.equal(at.button('app.film.canvas.zoomOut').props.disabled, false);
  at.button('app.film.canvas.zoomOut').props.onClick();
  assert.ok(at.percent() < before);
  for (const saved of at.saves) assert.ok(saved.canvas.zoom >= 0.4 && filmCanvas.validFilmCanvas(saved.canvas));
  assert.equal(parseCanvasWorkspace(serializeCanvasWorkspace({ ...emptyCanvasWorkspace(), ...at.film() })).canvas.nodes.length, 4);
  for (let i = 0; i < 25; i += 1) at.button('app.film.canvas.zoomIn').props.onClick();
  assert.equal(at.percent(), 180);
});

test('with Pan off a swipe on the canvas belongs to the page; the card header and Pan still hold the finger', () => {
  const at = fitted();
  const world = () => all(at.tree(), node => node.props.onPointerDown && node.props.style?.transform)[0];
  const viewport = () => all(at.tree(), node => node.props.tabIndex === 0)[0];
  assert.doesNotMatch(world().props.className, /touch-none/);
  assert.match(viewport().props.className, /pointer-coarse:overflow-hidden/);
  assert.match(all(at.tree(), node => /cursor-grab touch-none/.test(node.props.className || '') && node.type === 'button')[0].props.className, /touch-none/);
  at.button('app.film.canvas.pan').props.onClick();
  assert.match(world().props.className, /touch-none/);
  assert.doesNotMatch(viewport().props.className, /overflow-hidden/);
});

test('a card dragged in the wide view lands under the finger', () => {
  const at = fitted();
  at.button('app.film.canvas.fit').props.onClick();
  const zoom = at.percent() / 100, header = () => all(at.tree(), node => node.type === 'button' && /cursor-grab touch-none/.test(node.props.className || ''))[0].props;
  const event = (clientX, clientY) => ({ button: 0, pointerId: 1, clientX, clientY, stopPropagation() {}, currentTarget: { setPointerCapture() {}, releasePointerCapture() {} } });
  header().onPointerDown(event(50, 50)); header().onPointerMove(event(70, 60)); header().onPointerUp(event(70, 60));
  const moved = at.film().canvas.nodes[0];
  assert.deepEqual([moved.x, moved.y], [Math.round(120 + 20 / zoom), Math.round(180 + 10 / zoom)]);
});
