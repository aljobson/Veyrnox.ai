// The one Create box (ADR-0406): same parts as today's Create, and words that are handed on whole or not at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { MUSIC_VIDEO_MODEL, promptMaxOf } from '../app/veyrnox/_lib/music/video/model.mjs';

const require = createRequire(import.meta.url);
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
function load(path, imports) {
  const output = { exports: {} };
  const code = ts.transpileModule(read(path), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('require', 'module', 'exports', code)(id => imports[id] ?? require(id), output, output.exports);
  return output.exports;
}
function* elements(node) {
  if (Array.isArray(node)) { for (const child of node) yield* elements(child); return; }
  if (!React.isValidElement(node)) return;
  yield node;
  yield* elements(node.props.children);
  if (node.props.replacement) yield* elements(node.props.replacement);
}

const names = ['PromptBox', 'CreatePromptFooter', 'PromptCount', 'PromptOver', 'TemplatePromptReady', 'SpeechSongNudge', 'CreateSources', 'CreateFileNotice', 'CreateChips', 'CreateKindTabs', 'CreateStatus', 'CreateAction', 'CreateNotices'];
const part = Object.fromEntries(names.map(name => [name, Object.assign(() => null, { displayName: name })]));

function drawForm(extra) {
  const specifiers = [...read('app/veyrnox/app/create/CreateForm.js').matchAll(/from '([^']+)'/g)].map(match => match[1]);
  const stub = { ...part, helperCopy: () => '', promptPlaceholder: () => '', promptPlaceholderDiagnostic: () => '', createInputBlockers: () => [{ id: 'prompt', key: 'missing' }], inputsRefused: () => false, pluralKey: () => 'pending' };
  const { CreateForm } = load('app/veyrnox/app/create/CreateForm.js', Object.fromEntries(specifiers.map(id => [id, stub])));
  const state = { t: key => key, locale: 'en', model: { kind: 'image' }, prompt: '', promptDisplay: { hidden: false } };
  return [...elements(CreateForm({ ...state, state, ...extra }))];
}
const parts = drawn => drawn.map(node => node.type?.displayName).filter(Boolean);

test('the one box holds every part of today\'s form, and adds only the four choices', () => {
  const today = parts(drawForm({ oneBox: false })), box = parts(drawForm({ oneBox: true }));
  assert.ok(today.includes('CreateChips') && today.includes('CreateSources') && today.includes('CreateAction'));
  assert.deepEqual(box.filter(name => name !== 'CreateKindTabs').sort(), today.slice().sort());
  assert.equal(box.filter(name => name === 'CreateKindTabs').length, 1);
  assert.equal(today.includes('CreateKindTabs'), false);
});

test('the prompt, files, choices, settings and price button are inside the ring; what is missing is said in both layouts', () => {
  const drawn = drawForm({ oneBox: true });
  const ring = drawn.find(node => node.props['data-testid'] === 'create-one-box');
  assert.deepEqual(parts([...elements(ring)]).filter(name => name.startsWith('Create')), ['CreateSources', 'CreateFileNotice', 'CreateKindTabs', 'CreateChips', 'CreateAction']);
  for (const oneBox of [true, false]) assert.ok(drawForm({ oneBox }).some(node => node.props['aria-label'] === 'app.create.readiness.aria'));
});

test('an Oddling transfer has no other type to switch to', () => {
  assert.equal(parts(drawForm({ oneBox: true, oddlingTransfer: true })).includes('CreateKindTabs'), false);
});

// `leave` is the Song page's check that typed lyrics are saved before another page opens.
function kindTabs({ prompt = '', hidden = false, goal = 'image', model = { kind: 'image' }, typed = prompt, music = null, leave } = {}) {
  let refused = null;
  const opened = [], picked = [];
  const kinds = { CREATE_KINDS: [['image', 'i'], ['video', 'v'], ['musicVideo', 'm'], ['song', 's']], HANDED_OVER: { musicVideo: { promptMax: 280 }, song: { promptMax: 500 } },
    openHandedKind: (...args) => opened.push(args), openCreateKind: (...args) => opened.push(args) };
  const router = { useRouter: () => 'router' };
  const shared = load('app/veyrnox/_components/create/KindChoices.js', {
    react: { ...React, useState: () => [refused, value => { refused = value; }] }, 'next/navigation': router, '../../_lib/createKinds': kinds,
    '../../../../components/I18nProvider': { useI18n: () => ({ t: key => key, locale: 'en' }) }, '../../_lib/useCatalog': { useCatalog: () => ({ models: 'models' }) },
    '../PromptCount': { PromptOver: part.PromptOver, promptUse: (text, { promptMax }) => ({ used: [...text].length, max: promptMax, over: [...text].length > promptMax }) },
  });
  const { CreateKindTabs } = load('app/veyrnox/app/create/CreateKindTabs.js', { 'next/navigation': router, '../../_components/create/KindChoices': shared, '../../_lib/createKinds': kinds });
  const choices = () => music ? shared.MusicKindTabs({ making: music, words: prompt, beforeLeave: leave })
    : CreateKindTabs({ goal, model, pickGoal: kind => picked.push(kind), prompt, typed, promptDisplay: { hidden }, t: key => key, locale: 'en' });
  const draw = () => [...elements(shared.KindChoices(choices().props))];
  const press = kind => draw().find(node => node.props['data-testid'] === `create-kind-${kind}`).props.onClick();
  return { draw, press, opened, picked };
}

test('Image and Video change the box in place; Song and AI Music Video open their screen with the words', () => {
  const tabs = kindTabs({ prompt: ' rain on neon ' });
  tabs.press('video'); tabs.press('song'); tabs.press('musicVideo');
  assert.deepEqual(tabs.picked, ['video']);
  assert.deepEqual(tabs.opened, [['song', 'rain on neon', 'router'], ['musicVideo', 'rain on neon', 'router']]);
});

test('the choice that lights up is what the model makes, and pressing it again keeps that model', () => {
  const lit = tabs => tabs.draw().filter(node => node.props['aria-pressed']).map(node => node.props['data-testid']);
  assert.deepEqual(lit(kindTabs({ goal: 'all' })), ['create-kind-image'], 'a link to a model sets no type');
  assert.deepEqual(lit(kindTabs({ goal: 'image', model: { kind: 'video' } })), ['create-kind-video']);
  assert.deepEqual(lit(kindTabs({ goal: 'video', model: null })), ['create-kind-video'], 'before the catalog answers');
  const tabs = kindTabs({ goal: 'all' });
  tabs.press('image');
  assert.deepEqual(tabs.picked, []);
});

test('words too long are not cut: nothing opens until the person chooses to go without them', () => {
  const tabs = kindTabs({ prompt: 'a'.repeat(281) });
  tabs.press('musicVideo');
  assert.deepEqual(tabs.opened, []);
  const drawn = tabs.draw();
  assert.ok(parts(drawn).includes('PromptOver'));
  const notice = [...elements(drawn.find(node => node.props['data-testid'] === 'create-kind-refused'))];
  notice.find(node => node.type === 'button').props.onClick();
  assert.deepEqual(tabs.opened, [['musicVideo', '', 'router']]);
});

test('a template\'s hidden prompt is never handed on', () => {
  const tabs = kindTabs({ prompt: 'private words', hidden: true });
  tabs.press('song');
  assert.deepEqual(tabs.opened, [['song', '', 'router']]);
});

test('the sample shown before a person types is not handed on as their words', () => {
  const tabs = kindTabs({ prompt: 'a sample picture', typed: null });
  tabs.press('song');
  assert.deepEqual(tabs.opened, [['song', '', 'router']]);
  assert.match(read('app/veyrnox/app/create/useCreateState.js'), /const \[typed, setPrompt\] = useState\(null\)/);
});

const settled = () => new Promise(resolve => setImmediate(resolve));
test('from Song and AI Music Video every other choice opens with the words so far', async () => {
  const song = kindTabs({ music: 'song', prompt: ' a slow waltz ' });
  song.press('song'); song.press('image'); song.press('musicVideo');
  await settled();
  assert.deepEqual(song.opened, [['image', 'a slow waltz', 'models', 'router'], ['musicVideo', 'a slow waltz', 'router']]);
  const video = kindTabs({ music: 'musicVideo', prompt: 'a'.repeat(300) });
  video.press('song'); await settled();
  assert.deepEqual(video.opened, [['song', 'a'.repeat(300), 'router']]);
});

test('a description too long for a music video stays in the Song box and says so', async () => {
  const song = kindTabs({ music: 'song', prompt: 'a'.repeat(281) });
  song.press('musicVideo'); await settled();
  assert.deepEqual(song.opened, []);
  assert.ok(parts(song.draw()).includes('PromptOver'));
});

test('lyrics that could not be saved are not left behind', async () => {
  for (const [saved, count] of [[false, 0], [true, 1]]) {
    const song = kindTabs({ music: 'song', leave: async () => saved });
    song.press('video'); await settled();
    assert.equal(song.opened.length, count);
  }
});

test('Image and Video open on their starting model, with the words kept out of the address', () => {
  const written = [], pushed = [], before = globalThis.window;
  globalThis.window = { sessionStorage: 'tab' };
  try {
    const { openCreateKind, HANDED_OVER } = load('app/veyrnox/_lib/createKinds.js', {
      './landingDraft': { MUSIC_VIDEO_DRAFT: 'music-video', writeStudioDraft: (storage, draft) => { written.push([storage, draft]); } },
      '../../lib/authClient': {}, '../../lib/songHandoff.mjs': {}, './starterModels': { starterModel: (models, kind) => models[kind] ?? null }, './music/video/model.mjs': { MUSIC_VIDEO_MODEL },
    });
    assert.equal(HANDED_OVER.musicVideo.promptMax, promptMaxOf(MUSIC_VIDEO_MODEL), 'the limit its own page shows');
    const router = { push: href => pushed.push(href) }, models = { image: { id: 'pic' }, video: { id: 'clip' } };
    openCreateKind('video', 'rain on neon', models, router);
    openCreateKind('image', '', models, router);
    openCreateKind('image', 'kept', { all: { id: 'any' } }, router); // no picture model on sale: the one Create falls back to
    openCreateKind('image', 'kept', [{ id: 'first' }], router);
    assert.deepEqual(written.map(([, draft]) => draft), [{ prompt: 'rain on neon', model: 'clip' }, { prompt: 'kept', model: 'any' }, { prompt: 'kept', model: 'first' }]);
    assert.deepEqual(pushed, ['/app/create?model=clip', '/app/create?model=pic', '/app/create?model=any', '/app/create?model=first']);
  } finally { globalThis.window = before; }
});

test('the choices sit above the settings of every Song form, only when the box is on', () => {
  const imports = kinds => ({ '../../../../components/I18nProvider': { useI18n: () => ({ t: key => key, locale: 'en' }) }, '../../../../lib/i18n/translate.mjs': {}, '../Icon': {},
    '../create/ControlChip': { ControlChip: 'chip' }, '../create/ControlPopover': { ControlPopover: 'popover' }, './MusicCreateSession': { useMusicCreateSession: () => ({ kinds }) } });
  const order = kinds => [...elements(load('app/veyrnox/_components/music/MusicCreateControlsRow.jsx', imports(kinds)).MusicCreateControlsRow({ instrumental: true }))].map(node => node.type).filter(type => type === 'kinds' || type === 'chip');
  assert.deepEqual(order(React.createElement('kinds')), ['kinds', 'chip']);
  assert.deepEqual(order(null), ['chip']);
  for (const form of ['SunoSimpleFields', 'MusicSimpleFields', 'SunoCustomDraftFields', 'CustomDraftFields']) assert.match(read(`app/veyrnox/_components/music/${form}.jsx`), /<MusicCreateControlsRow/);
});

test('the Music pages keep their other links when the box takes the place of the side menu', () => {
  const Link = 'a', i18n = { useI18n: () => ({ t: key => key }) };
  const shell = (boxed, path) => {
    const { MusicPreviewShell } = load('app/veyrnox/_components/music/MusicPreviewShell.jsx', {
      react: { ...React, useState: value => [value, () => {}], useEffect: () => {} }, 'next/link': { __esModule: true, default: Link }, 'next/navigation': { usePathname: () => path },
      '../NavBar': { AppNav: 'nav-bar' }, '../Main': { Main: 'main' }, '../../_lib/music/previewStore': {}, '../../../../components/I18nProvider': i18n, '../BrandName': { BrandName: 'b' },
      './MusicMiniPlayer': { MusicPlayerProvider: 'player' }, './MusicCreateIcon': { MusicCreateIcon: 'icon' }, './video/MusicVideoLoader': {}, '../OneCreateBoxFlag': { useOneCreateBox: () => boxed },
    });
    return [...elements(MusicPreviewShell({ serverMode: true, initialEnabled: true, libraryMode: true, videosMode: true, editorMode: true }))].filter(node => node.type === Link).map(node => node.props.href);
  };
  const all = ['/app/music/create', '/app/music/videos/new', '/app/music/beats', '/app/music/library'];
  assert.deepEqual(shell(false, '/app/music/create'), all);
  assert.deepEqual(shell(true, '/app/music/library'), all, 'only the two box pages change');
  for (const path of ['/app/music/create', '/app/music/videos/new']) assert.deepEqual(shell(true, path), all.slice(2));
});

test('the box is off unless the runtime key is exactly true', async () => {
  const { appRuntimeFlag } = await import('../lib/appRuntime.js');
  const before = process.env.APP_RUNTIME_FLAGS;
  try {
    for (const [value, expected] of [['{}', false], ['{"oneCreateBox":"true"}', false], ['{"oneCreateBox":true}', true]]) {
      process.env.APP_RUNTIME_FLAGS = value;
      assert.equal(appRuntimeFlag('oneCreateBox'), expected, value);
    }
  } finally { if (before === undefined) delete process.env.APP_RUNTIME_FLAGS; else process.env.APP_RUNTIME_FLAGS = before; }
});
