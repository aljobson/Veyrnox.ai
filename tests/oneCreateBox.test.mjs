// The one Create box (ADR-0406): same parts as today's Create, and words that are handed on whole or not at all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';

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

function kindTabs({ prompt = '', hidden = false, goal = 'image', model = { kind: 'image' }, typed = prompt } = {}) {
  let refused = null;
  const opened = [], picked = [];
  const { CreateKindTabs } = load('app/veyrnox/app/create/CreateKindTabs.js', {
    react: { ...React, useState: () => [refused, value => { refused = value; }] }, 'next/navigation': { useRouter: () => 'router' },
    '../../_components/PromptCount': { PromptOver: part.PromptOver, promptUse: (text, { promptMax }) => ({ used: [...text].length, max: promptMax, over: [...text].length > promptMax }) },
    '../../_lib/createKinds': { CREATE_KINDS: [['image', 'i'], ['video', 'v'], ['musicVideo', 'm'], ['song', 's']], HANDED_OVER: { musicVideo: { promptMax: 280 }, song: { promptMax: 500 } }, openHandedKind: (...args) => opened.push(args) },
  });
  const draw = () => [...elements(CreateKindTabs({ goal, model, pickGoal: kind => picked.push(kind), prompt, typed, promptDisplay: { hidden }, t: key => key, locale: 'en' }))];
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
