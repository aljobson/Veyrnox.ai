// The website plan cards hide their examples while the price list is stale, so the hook asks again soon.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const FRESH = { models: [{ id: 'm1' }] };
const STALE = { models: [{ id: 'm1' }], stale: true };

function mount(t, answers) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const shown = [];
  const listeners = {};
  let calls = 0, cleanup;
  const react = { useState: (first) => [first, (next) => shown.push(next)], useRef: () => ({}), useEffect: (run) => { cleanup = run(); } };
  const mocks = { react, '../../../components/I18nProvider': {}, '../_lib/paidOffer.mjs': {}, '../../../lib/i18n/translate.mjs': {} };
  const js = ts.transpileModule(readFileSync('app/veyrnox/_components/OfferExample.jsx', 'utf8'),
    { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const output = { exports: {} };
  const window = { addEventListener: (name, run) => { listeners[name] = run; }, removeEventListener: () => {} };
  const fetch = async () => { const answer = answers[Math.min(calls++, answers.length - 1)]; return { status: answer ? 200 : 502, json: async () => answer }; };
  new Function('require', 'module', 'exports', 'window', 'fetch', js)((id) => mocks[id] ?? require(id), output, output.exports, window, fetch);
  output.exports.useOfferCatalog(true);
  const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
  return { listeners, settle, last: () => shown.at(-1), calls: () => calls, unmount: () => cleanup(),
    tick: async (ms) => { t.mock.timers.tick(ms); await settle(); } };
}

test('a stale price list is followed by a fresh one a few seconds later', async (t) => {
  const page = mount(t, [STALE, FRESH]);
  await page.settle();
  assert.equal(page.last(), null);
  await page.tick(3000);
  assert.deepEqual(page.last(), FRESH);
  assert.equal(page.calls(), 2);
  await page.tick(299999);
  assert.equal(page.calls(), 2, 'a fresh list is kept for five minutes');
  await page.tick(1);
  assert.equal(page.calls(), 3);
});

test('an empty model list is retried even when the server marks it fresh', async (t) => {
  const page = mount(t, [{ models: [], stale: false }, FRESH]);
  await page.settle();
  assert.equal(page.last(), null);
  await page.tick(3000);
  assert.equal(page.calls(), 2);
  assert.deepEqual(page.last(), FRESH);
  page.unmount();
});

test('three quick tries, then the usual five minutes', async (t) => {
  const page = mount(t, [null]);
  await page.settle();
  for (let i = 0; i < 3; i++) await page.tick(3000);
  assert.equal(page.calls(), 4);
  await page.tick(299999);
  assert.equal(page.calls(), 4);
  await page.tick(1);
  assert.equal(page.calls(), 5);
});

test('returning to the page starts the quick tries again, and leaving it stops them', async (t) => {
  const page = mount(t, [STALE]);
  await page.settle();
  for (let i = 0; i < 3; i++) await page.tick(3000);
  page.listeners.pageshow({ type: 'pageshow' });
  await page.settle();
  await page.tick(3000);
  assert.equal(page.calls(), 6);
  page.unmount();
  await page.tick(600000);
  assert.equal(page.calls(), 6);
});
