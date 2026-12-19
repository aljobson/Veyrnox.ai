import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
const root = 'app/veyrnox/_components/create/';
function load(name) {
  const source = readFileSync(new URL('../' + root + name + '.js', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  new Function('require', 'exports', code)(id => {
    if (id === 'react') return React;
    if (id === 'react/jsx-runtime') return jsx;
    if (id.includes('/Icon')) return { Icon: () => null };
    if (id.includes('ParticleButton')) return { ParticleButton: props => React.createElement('button', props) };
    if (id === 'next/link') return { __esModule: true, default: props => React.createElement('a', props) };
    if (id.endsWith('/I18nProvider')) return { useI18n: () => ({ t: key => key, locale: 'en' }) };
    if (id.endsWith('/usePriceChange')) return { usePriceChange: () => ({ mark: '', spoken: '' }) };
    throw Error(`Unexpected import: ${id}`);
  }, module.exports);
  return module.exports[name];
}
const html = (name, props) => renderToStaticMarkup(React.createElement(load(name), props));
test('CreateControlMenu is initially closed and announces the selected value', () => {
  const output = html('CreateControlMenu', { label: 'Aspect', value: '16:9', icon: 'frameCorners', children: 'Options' });
  assert.match(output, /aria-expanded="false"/);
  assert.match(output, /aria-label="Aspect: 16:9"/);
  assert.match(output, /role="dialog"[^>]*hidden=""/);
});
test('PricedGenerateButton prints the supplied price exactly once and omits unknown prices', () => {
  assert.match(html('PricedGenerateButton', { label: 'Generate', price: '9 cr' }), /Generate · 9 cr/);
  const unknown = html('PricedGenerateButton', { label: 'Generate', price: null });
  assert.match(unknown, />Generate</);
  assert.doesNotMatch(unknown, / · |null/);
});
test('BalanceChip shows unknown and localized balances', () => {
  assert.match(html('BalanceChip', { balance: null, locale: 'en-US' }), /—/);
  assert.match(html('BalanceChip', { balance: 7083, locale: 'en-US' }), /7,083/);
  assert.match(html('BalanceChip', { balance: 7083, locale: 'de-DE' }), /7\.083/);
});
test('StatusLine is absent without a message and errors are announced', () => {
  assert.equal(html('StatusLine', {}), '');
  assert.match(html('StatusLine', { message: 'Try again', tone: 'danger' }), /role="alert"/);
  const live = html('StatusLine', { message: 'Over by 3', announce: 'Over the limit', tone: 'danger' });
  assert.equal(live.match(/role="/g).length, 1);
  assert.match(live, /<span role="alert" class="sr-only">Over the limit<\/span>/, 'only the fixed words are spoken');
});
