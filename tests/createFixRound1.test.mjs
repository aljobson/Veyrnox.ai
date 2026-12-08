import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';

// Visible text of server-rendered markup: characters outside tags. A test helper, not a sanitizer.
function textOf(markup) {
  let text = '', inTag = false;
  for (const char of markup) {
    if (char === '<') inTag = true;
    else if (char === '>') inTag = false;
    else if (!inTag) text += char;
  }
  return text;
}

function load(path, mocks = {}) {
  const source = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function('require', 'exports', code)(id => {
    if (id in mocks) return mocks[id];
    if (id === 'react') return React;
    if (id === 'react/jsx-runtime') return jsx;
    if (id.endsWith('/Icon')) return { Icon: ({ name, size }) => React.createElement('i', { 'data-icon': name, 'data-size': size }) };
    if (id.endsWith('/I18nProvider')) return { useI18n: () => ({ t: key => key }) };
    throw Error(`Unexpected import: ${id}`);
  }, module.exports);
  return module.exports;
}

test('legacy chips retain closed text, a small chevron and no leading icon; Create opts into the sheet', () => {
  const { CreateControlMenu } = load('app/veyrnox/_components/create/CreateControlMenu.js');
  const { ChipSelect } = load('app/veyrnox/_components/ChipSelect.js', { './create/CreateControlMenu': { CreateControlMenu } });
  const props = { 'aria-label': 'Aspect', value: '16:9', options: ['16:9', '9:16'], onChange() {} };
  const old = renderToStaticMarkup(React.createElement(ChipSelect, props));
  assert.equal(textOf(old), '16:9');
  assert.match(old, /data-icon="chevronDown" data-size="10"/);
  assert.equal((old.match(/data-icon=/g) || []).length, 1);
  assert.doesNotMatch(old, /role="dialog"/);
  const modern = renderToStaticMarkup(React.createElement(ChipSelect, { ...props, placement: 'down', icon: 'frameCorners' }));
  assert.match(modern, /data-icon="frameCorners" data-size="20"/);
  assert.match(modern, /role="dialog"[^>]*hidden/);
});

test('Vey refuses hidden or disabled targets but can reveal enabled nested chips', () => {
  const { canShowCreateTarget } = load('app/veyrnox/_lib/useVeyPointer.js', {
    '../../../lib/mascotDom': {}, '../../../lib/productHelp': {}, '../../../lib/veyPointer': {},
  });
  const original = globalThis.getComputedStyle;
  globalThis.getComputedStyle = node => ({ visibility: node.visibility || 'visible' });
  const node = (kind = '', parentElement = null, width = 44) => ({
    hidden: false, disabled: false, parentElement,
    matches: selector => selector === `[data-create-chip${kind === 'panel' ? '-panel' : ''}]` && ['panel', 'chip'].includes(kind),
    getBoundingClientRect: () => ({ width, height: width }),
    querySelector() { return this.trigger; },
  });
  try {
    const visible = node();
    assert.equal(canShowCreateTarget(visible), true);
    assert.equal(canShowCreateTarget(node('', null, 0)), false);
    const outer = node('chip'); outer.trigger = node();
    const panel = node('panel', outer, 0); panel.hidden = true;
    const inner = node('chip', panel, 0); inner.trigger = node('', null, 0);
    const nestedPanel = node('panel', inner, 0); nestedPanel.hidden = true;
    const target = node('', nestedPanel, 0);
    assert.equal(canShowCreateTarget(target), true);
    inner.trigger.disabled = true;
    assert.equal(canShowCreateTarget(target), false);
    inner.trigger.disabled = false; outer.trigger.disabled = true;
    assert.equal(canShowCreateTarget(target), false);
    outer.trigger.disabled = false; outer.parentElement = node(); outer.parentElement.hidden = true;
    assert.equal(canShowCreateTarget(target), false);
    visible.visibility = 'hidden';
    assert.equal(canShowCreateTarget(visible), false);
  } finally { globalThis.getComputedStyle = original; }
});

test('Create first-goal card replaces its preview only while visible and uses neutral styling', () => {
  for (const [enabled, remote, showsCard] of [[false, { kind: 'none' }, true], [false, { kind: 'goal' }, false], [true, null, false]]) {
    let state = 0;
    const { FirstGoalCard } = load('app/veyrnox/_components/FirstGoalCard.js', {
      react: { ...React, useState: initial => [state++ === 0 ? remote : initial, () => {}], useSyncExternalStore: () => 'ask' },
      './FirstRunFlag': { useFirstRunEnabled: () => enabled },
      'next/navigation': { useRouter: () => ({}) },
      '../../../lib/i18n/translate.mjs': { tOr: (t, key) => t(key) },
      '../_lib/firstGoal': { FIRST_GOALS: [], FIRST_GOAL_EXAMPLES: [] },
      '../_lib/firstGoalSync': { homeStartRecorded: () => false },
      '../_lib/firstProfile': {}, '../_lib/firstProfileSync': {},
    });
    const html = renderToStaticMarkup(React.createElement(FirstGoalCard, { neutral: true, fallback: React.createElement('div', { 'data-testid': 'preview' }, 'Preview') }));
    assert.equal(html.includes('data-testid="first-goal-card"'), showsCard);
    assert.equal(html.includes('data-testid="preview"'), !showsCard);
    if (showsCard) { assert.match(html, /border-vx-border bg-vx-panel/); assert.doesNotMatch(html, /border-vx-accent\/40|bg-vx-accent/); }
  }
});
