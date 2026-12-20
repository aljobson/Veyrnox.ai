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
  new Function('require', 'module', 'exports', code)(id => imports[id] ?? (id === './ControlChip' ? load('create/ControlChip.jsx') : id === '../../_lib/usePriceChange' ? { usePriceChange: () => ({ mark: '', spoken: '' }) } : id === '../Modal' ? load('Modal.js') : id.endsWith('I18nProvider') ? { useI18n: () => ({ t }) } : id.endsWith('/Icon') ? { Icon: () => null } : require(id)), output, output.exports);
  return output.exports;
}
const html = (Component, props) => renderToStaticMarkup(React.createElement(Component, props));

test('the shared button shows the supplied price once, including zero, and blocks busy requests', () => {
  const { PricedCreateButton } = load('create/PricedCreateButton.jsx');
  const paid = html(PricedCreateButton, { label: 'Approve and create it', creditsText: '165 credits', testId: 'agent-approve' });
  assert.equal((paid.match(/165/g) || []).length, 1);
  assert.match(paid, /Approve and create it · /);
  assert.match(paid, /data-testid="agent-approve"/);
  assert.match(html(PricedCreateButton, { label: 'Make', creditsText: '0 credits' }), /Make · 0 credits</);
  assert.doesNotMatch(html(PricedCreateButton, { label: 'Make plan' }), /credits/);
  const busy = html(PricedCreateButton, { label: 'Make', busy: true, busyText: 'Pricing…' });
  assert.match(busy, /disabled=""/); assert.match(busy, /aria-busy="true"/); assert.match(busy, /Pricing…/);
  assert.match(html(PricedCreateButton, { label: 'Create' }), /disabled=""/);
  assert.doesNotMatch(html(PricedCreateButton, { label: 'Plan', nonPayment: true }), /disabled=/);
  let presses = 0;
  const button = PricedCreateButton({ label: 'Make', creditsText: '١٦٥ رصيد', testId: 'video-press', onPress: () => presses++, describedBy: 'price', 'aria-label': 'Approve video', 'aria-live': 'polite' }).props.children[0];
  assert.equal(button.type, 'button');
  assert.equal(button.props['data-testid'], 'video-press');
  assert.equal(button.props['aria-describedby'], 'price');
  assert.equal(button.props['aria-label'], 'Approve video');
  assert.equal(button.props['aria-live'], 'polite');
  button.props.onClick(); assert.equal(presses, 1);
  assert.match(html(PricedCreateButton, { label: 'Make', creditsText: '١٦٥ رصيد' }), /١٦٥ رصيد/);
});

function findElement(node, predicate) {
  if (Array.isArray(node)) return node.map(child => findElement(child, predicate)).find(Boolean);
  if (!React.isValidElement(node)) return null;
  return predicate(node) ? node : findElement(node.props.children, predicate);
}

// Run the component's hooks and document listeners without a browser dependency.
function popoverHarness(context, { small = false, controlled = false, keepMounted = false } = {}) {
  const slots = [], pending = [], listeners = new Map(), changes = [];
  let cursor = 0, open = false, tree;
  const document = { activeElement: null, addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: name => listeners.delete(name) };
  const trigger = { focus() { document.activeElement = trigger; } };
  const field = { tabIndex: 0, matches: () => false, getClientRects: () => [1], focus() { document.activeElement = field; } };
  const panel = { contains: node => node === panel || node === field, focus() { document.activeElement = panel; }, querySelectorAll: () => [field] };
  const priorDocument = globalThis.document, priorWindow = globalThis.window;
  globalThis.document = document;
  globalThis.window = { matchMedia: () => ({ matches: small, addEventListener() {}, removeEventListener() {} }) };
  context.after(() => {
    for (const slot of slots) slot?.cleanup?.();
    if (priorDocument === undefined) delete globalThis.document; else globalThis.document = priorDocument;
    if (priorWindow === undefined) delete globalThis.window; else globalThis.window = priorWindow;
  });
  const same = (a, b) => a && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const hooks = {
    ...React,
    useId: () => 'control-panel',
    useState(initial) { const i = cursor++; slots[i] ??= { value: initial }; return [slots[i].value, value => { slots[i].value = value; }]; },
    useRef(initial) { const i = cursor++; return slots[i] ??= { current: initial }; },
    useCallback(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) slots[i] = { value: fn, deps }; return slots[i].value; },
    useEffect(fn, deps) { const i = cursor++; if (!same(slots[i]?.deps, deps)) pending.push(() => { slots[i]?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; }); },
    useLayoutEffect(fn, deps) { hooks.useEffect(fn, deps); },
  };
  const { ControlPopover } = load('create/ControlPopover.jsx', { react: hooks });
  const child = React.createElement('input', { id: 'persistent-field' });
  const onOpenChange = value => changes.push(value);
  const render = () => {
    cursor = 0;
    tree = ControlPopover({ label: 'More', testId: 'more', wide: true, keepMounted, open: controlled ? open : undefined, onOpenChange, children: child });
    tree.props.ref.current = { contains: node => node === trigger || panel.contains(node) };
    findElement(tree, node => node.props.buttonRef).props.buttonRef.current = trigger;
    const dialog = findElement(tree, node => node.props.role === 'dialog');
    if (dialog) dialog.props.ref.current = panel;
    while (pending.length) pending.shift()();
    return tree;
  };
  render(); render(); // Apply matchMedia's initial state.
  return {
    render, changes, document, trigger, field, panel,
    chip: () => findElement(tree, node => node.props.buttonRef),
    dialog: () => findElement(tree, node => node.props.role === 'dialog'),
    setOpen(value) { open = value; render(); },
    key(key, shiftKey = false) { listeners.get('keydown')?.({ key, shiftKey, preventDefault() {} }); render(); },
    outside() { listeners.get('pointerdown')?.({ target: {} }); render(); },
  };
}

for (const small of [false, true]) for (const controlled of [false, true]) {
  test(`persistent ${small ? 'phone sheet' : 'desktop panel'} supports ${controlled ? 'controlled' : 'local'} open, dismissal and focus`, context => {
    const view = popoverHarness(context, { small, controlled, keepMounted: true });
    assert.equal(view.dialog().props.hidden, true);
    assert.equal(view.chip().props['aria-controls'], view.dialog().props.id);
    assert.equal(view.chip().props.testId, 'more');
    view.chip().props.onClick(); view.render();
    assert.deepEqual(view.changes, [true]);
    if (controlled) { assert.equal(view.dialog().props.hidden, true); view.setOpen(true); }
    assert.equal(view.dialog().props.hidden, false);
    assert.equal(view.document.activeElement, view.panel);
    if (small) {
      assert.equal(view.dialog().props['aria-modal'], true);
      view.key('Tab', true); assert.equal(view.document.activeElement, view.field);
      view.key('Tab'); assert.equal(view.document.activeElement, view.field);
    } else assert.ok(view.dialog().props.className.includes('w-[min(42rem,calc(100vw-2rem))]'));
    view.key('Escape');
    assert.equal(view.changes.at(-1), false);
    if (controlled) view.setOpen(false);
    assert.equal(view.dialog().props.hidden, true);
    assert.equal(view.document.activeElement, view.trigger);
    view.chip().props.onClick(); view.render(); if (controlled) view.setOpen(true);
    view.outside(); if (controlled) view.setOpen(false);
    assert.equal(view.changes.at(-1), false);
    assert.equal(view.dialog().props.hidden, true);
    assert.ok(findElement(view.dialog(), node => node.props.id === 'persistent-field'));
  });
}

test('default desktop popovers unmount and remove aria-controls after Escape', context => {
  const view = popoverHarness(context);
  assert.equal(view.dialog(), undefined); assert.equal(view.chip().props['aria-controls'], undefined);
  view.chip().props.onClick(); view.render(); assert.ok(view.dialog());
  view.key('Escape'); assert.equal(view.dialog(), undefined);
  assert.equal(view.chip().props['aria-controls'], undefined);
  assert.equal(view.document.activeElement, view.trigger);
});

test('the shell owns one heading, shows no second balance (the app top bar has it), with results after the form', () => {
  const { CreatePageLayout } = load('create/CreatePageLayout.jsx');
  const output = html(CreatePageLayout, { title: 'Speech', balance: 203, children: 'Form', results: 'Results' });
  assert.equal((output.match(/<h1/g) || []).length, 1);
  assert.match(output, /data-balance="203"/);
  assert.doesNotMatch(output, /203 cr|Balance:/);
  assert.ok(output.indexOf('Form') < output.indexOf('Results'));
  assert.doesNotMatch(html(CreatePageLayout, { title: 'Speech', balance: null }), /data-balance/);
  assert.doesNotMatch(output, /<main|<nav/);
});

test('closed persistent controls keep the same content hidden and named dialogs announce their value', () => {
  const { ControlPopover } = load('create/ControlPopover.jsx');
  const content = React.createElement('input', { id: 'video-character' });
  const closed = html(ControlPopover, { icon: 'sliders', label: 'More', keepMounted: true, open: false, children: content });
  assert.match(closed, /aria-controls="[^"]+"/);
  assert.match(closed, /hidden=""/); assert.match(closed, /id="video-character"/); assert.match(closed, /aria-expanded="false"/);
  const open = html(ControlPopover, { icon: 'microphone', label: 'Voice', value: 'Aster', open: true, children: content });
  assert.match(open, /aria-label="Voice: Aster"/); assert.match(open, /role="dialog"[^>]*aria-label="Voice"/);
  assert.doesNotMatch(open, /hidden=""/);
  assert.doesNotMatch(html(ControlPopover, { label: 'More', open: false, children: content }), /video-character|aria-controls/);
  const source = read('create/ControlPopover.jsx');
  for (const pattern of [/max-width: 639px/, /event.key === 'Escape'/, /event.key !== 'Tab'/, /trigger.current\?\.focus/, /pointerdown/]) assert.match(source, pattern);
});

test('advanced music effects stay mounted and refusal focus opens More', () => {
  const page = read('music/video/VideoNew.jsx'), more = read('music/video/VideoMoreControls.jsx');
  assert.match(page, /keepMounted open=\{moreOpen\}/);
  assert.match(more, /<VideoBeatPanel key=\{`\$\{song.versionId\}:\$\{part.startMs\}:\$\{part.lengthSeconds\}:\$\{shotSeconds\}`\}/);
  assert.doesNotMatch(more, /moreOpen/);
  // A refused look opens More to show the style choices.
  assert.match(page, /if \(fresh.at !== 'unknown'\) setMoreOpen\(true\)/);
  // A refused look focuses the style group; a refused shot focuses its own box by number; nothing sets 'character' any more.
  assert.match(page, /fresh.at === 'look' \? 'video-style' : typeof fresh.at === 'number' \? `video-shot-\$\{fresh.at \+ 1\}`/);
  assert.doesNotMatch(page, /at: 'character'|at = 'character'/);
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
