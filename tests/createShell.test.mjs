import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';
const require = createRequire(import.meta.url);
const root = '../app/veyrnox/_components/';
const read = path => readFileSync(new URL(root + path, import.meta.url), 'utf8');
const t = (key, values) => key === 'create.oneScreen.balance' ? `Balance: ${values.balance} cr` : key;
function load(path, imports = {}) {
  const output = { exports: {} };
  const code = ts.transpileModule(read(path), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  new Function('require', 'module', 'exports', code)(id => imports[id] ?? (id.endsWith('I18nProvider') ? { useI18n: () => ({ t }) } : id.endsWith('/Icon') ? { Icon: () => null } : require(id)), output, output.exports);
  return output.exports;
}
const html = (Component, props) => renderToStaticMarkup(React.createElement(Component, props));

test('the shared button shows the supplied price once, including zero, and blocks busy requests', () => {
  const { PricedCreateButton } = load('create/PricedCreateButton.jsx');
  const paid = html(PricedCreateButton, { label: 'Approve and make it', credits: 165, testId: 'agent-approve' });
  assert.equal((paid.match(/165/g) || []).length, 1);
  assert.match(paid, /Approve and make it · /);
  assert.match(paid, /data-testid="agent-approve"/);
  assert.match(html(PricedCreateButton, { label: 'Make', credits: 0 }), />0 cr</);
  assert.doesNotMatch(html(PricedCreateButton, { label: 'Make plan' }), / cr</);
  const busy = html(PricedCreateButton, { label: 'Make', busy: true, busyLabel: 'Pricing…' });
  assert.match(busy, /disabled=""/); assert.match(busy, /aria-busy="true"/); assert.match(busy, /Pricing…/);
});

test('the shell owns one heading and one balance, with results after the form', () => {
  const { CreateShell } = load('create/CreateShell.jsx');
  const output = html(CreateShell, { title: 'Speech', balance: 203, children: 'Form', results: 'Results' });
  assert.equal((output.match(/<h1/g) || []).length, 1);
  assert.match(output, /aria-label="Balance: 203 cr"/);
  assert.ok(output.indexOf('Form') < output.indexOf('Results'));
  assert.match(html(CreateShell, { title: 'Speech', balance: null }), /—/);
  assert.doesNotMatch(output, /<main|<nav/);
});

test('closed persistent controls keep the same content hidden and named dialogs announce their value', () => {
  const { ControlChip } = load('create/ControlChip.jsx');
  const content = React.createElement('input', { id: 'video-character' });
  const closed = html(ControlChip, { icon: 'sliders', label: 'More', keepMounted: true, open: false, children: content });
  assert.match(closed, /aria-controls="[^"]+"/);
  assert.match(closed, /hidden=""/); assert.match(closed, /id="video-character"/); assert.match(closed, /aria-expanded="false"/);
  const open = html(ControlChip, { icon: 'microphone', label: 'Voice', value: 'Aster', open: true, children: content });
  assert.match(open, /aria-label="Voice: Aster"/); assert.match(open, /role="dialog" aria-label="Voice"/);
  assert.doesNotMatch(open, /hidden=""/);
  assert.doesNotMatch(html(ControlChip, { label: 'More', open: false, children: content }), /video-character|aria-controls/);
  const source = read('create/ControlChip.jsx');
  for (const pattern of [/max-width: 639px/, /event.key === 'Escape'/, /event.key !== 'Tab'/, /button\?\.focus/, /pointerdown/]) assert.match(source, pattern);
});

test('advanced music effects stay mounted and refusal focus opens More', () => {
  const page = read('music/video/VideoNew.jsx'), more = read('music/video/VideoMoreControls.jsx');
  assert.match(page, /keepMounted open=\{moreOpen\}/);
  assert.match(more, /<VideoBeatPanel key=\{`\$\{song.versionId\}:\$\{part.startMs\}:\$\{part.lengthSeconds\}`\}/);
  assert.doesNotMatch(more, /moreOpen/);
  assert.match(page, /if \(fresh.at !== 'look'\) setMoreOpen\(true\)/);
  assert.match(page, /fresh.at === 'character' \? 'video-character'/);
  assert.match(page, /quoted.body === body/);
  assert.match(page, /autoQuoted.current.has\(body\)/); assert.match(page, /}, 1200\)/);
  assert.match(page, /if \(!quote \|\| !complete \|\| press.held \|\| press.busy\) return/);
  assert.doesNotMatch(page + more, /MusicCreateIcon|radial-gradient|Fine-tune scenes/);
  const receipt = read('music/video/VideoReceipt.jsx');
  assert.match(receipt, /if \(oneScreen\)/); assert.match(receipt, /quote.reused/);
});

test('all new copy is present in all eleven locales', async () => {
  const keys = Object.keys((await import('../lib/i18n/messages/app/en/create-one-screen.mjs')).default);
  assert.equal(LOCALES.length, 11);
  for (const { code } of LOCALES) {
    const messages = await appMessagesFor(code);
    for (const key of keys) assert.ok(messages[key] && messages[key] !== key, `${code}: ${key}`);
  }
});
