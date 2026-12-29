// The subscribe pop-up also says a credit pack can be bought without a plan (ADR-0314 amendment 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cheapestPackPrice } from '../app/veyrnox/_lib/creditValue.js';
import { messagesFor } from '../lib/i18n/catalogs.mjs';
import { LOCALES, localizedHref } from '../lib/i18n/locales.mjs';
import { translator } from '../lib/i18n/translate.mjs';
import appEnglish from '../lib/i18n/messages/app/en.mjs';

const require = createRequire(import.meta.url);
const DIR = 'app/veyrnox/_components';
const PACKS = [{ price_usd_cents: 2499 }, { price_usd_cents: 999 }];
const pass = ({ children }) => children ?? null;
const link = ({ children, href, onClick, className }) => React.createElement('a', { href, className, 'data-closes': typeof onClick === 'function' }, children);

function load(file, mocks, extra = '') {
  const js = ts.transpileModule(readFileSync(`${DIR}/${file}`, 'utf8') + extra,
    { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const out = { exports: {} };
  new Function('require', 'module', 'exports', js)((id) => mocks[id] ?? require(id), out, out.exports);
  return out.exports;
}

/** `state` is what the price read has reached: undefined (still reading), null (failed) or the packs' price. */
function packsLine(state, code = 'en') {
  const t = translator(code, { ...messagesFor(code), ...appEnglish });
  return load('PaywallPacksLine.jsx', {
    react: { ...React, useState: () => [state, () => {}], useEffect: () => {} },
    'next/link': link,
    '../../../components/I18nProvider': { useI18n: () => ({ t, locale: code }) },
    '../_lib/creditValue.js': { cheapestPackPrice },
    '../../../lib/i18n/locales.mjs': { localizedHref },
  });
}

function dialog(props) {
  const t = translator('en', { ...messagesFor('en'), ...appEnglish });
  const { PlanDialog } = load('HardPaywallGate.jsx', {
    '../../../components/I18nProvider': { useI18n: () => ({ t, locale: 'en' }) },
    '../../../components/LegalLink': pass, './Modal': { Modal: pass }, './PaywallPrompt': {},
    './CreditSubscriptions': { CreditSubscriptions: () => 'PLANS' }, './PaywallPacksLine': { PaywallPacksLine: () => 'PACKS' },
    './HardPaywallFlag': { PaidAction: React.createContext(null) }, './HardPaywallFirstRunNote': { HardPaywallFirstRunNote: () => null },
    '../../lib/authClient': {}, '../_lib/gateway': {}, '../_lib/hardPaywallLock': { useLockWhileMounted() {} },
    '../_lib/hardPaywall.mjs': {}, '../_lib/paywallPrompt.mjs': {}, 'next/navigation': {},
  }, '\nexport { PlanDialog };');
  return renderToStaticMarkup(React.createElement(PlanDialog, { onClose() {}, onRetry() {}, ...props }));
}

const render = (state, code) => renderToStaticMarkup(React.createElement(packsLine(state, code).PaywallPacksLine, { onClose() {} }));

test('the pop-up offers packs above the plans', () => {
  const html = dialog({});
  assert.ok(html.includes('PACKS') && html.indexOf('PACKS') < html.indexOf('PLANS'));
});

test('it stays quiet when the feature needs a plan, or when the plan could not be read', () => {
  assert.doesNotMatch(dialog({ planRequired: true }), /PACKS/);
  assert.doesNotMatch(dialog({ unknown: true }), /PACKS/);
});

test('it says the live price and leads to the packs, closing the pop-up on the way', () => {
  const html = render('$9.99');
  assert.match(html, /Credit packs from \$9\.99\. They never\sexpire\. No subscription needed\./);
  assert.match(html, /href="\/pricing#credit-packs"/);
  assert.match(html, /data-closes="true"/);
});

test('no price is quoted when none could be read, and nothing is claimed while reading', () => {
  assert.match(render(null), /<a /);
  assert.doesNotMatch(render(null), /\$|\{price\}/);
  assert.doesNotMatch(render(undefined), /<a /);
});

test('every language shows the line with its price', () => {
  for (const { code } of LOCALES) assert.match(render('$9.99', code), /\$9\.99/, code);
});

test('the price is the cheapest live pack, and a failed read gives none', async () => {
  const { readPackPrice } = packsLine(null);
  assert.equal(await readPackPrice(async () => ({ ok: true, json: async () => ({ packs: PACKS }) })), '$9.99');
  assert.equal(await readPackPrice(async () => ({ ok: false, json: async () => ({}) })), null);
  assert.equal(await readPackPrice(async () => { throw new Error('offline'); }), null);
});

test('packs with no usable price still show the line, and a slow read gives up', async () => {
  const { readPackPrice } = packsLine(null);
  for (const body of [{}, null, { packs: [] }, { packs: 'x' }]) {
    assert.equal(await readPackPrice(async () => ({ ok: true, json: async () => body })), null, JSON.stringify(body));
  }
  const stalled = (_url, { signal } = {}) => new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason));
  });
  const outcome = await Promise.race([
    readPackPrice(stalled, 20),
    new Promise((resolve) => { setTimeout(resolve, 2000, 'still waiting'); }),
  ]);
  assert.equal(outcome, null);
});

test('the packs it leads to need no sign-in, in the reader\'s language', () => {
  assert.match(render('$9.99'), /href="\/pricing#credit-packs"/);
  assert.match(render('$9.99', 'de'), /href="\/de\/pricing#credit-packs"/);
  assert.doesNotMatch(render('$9.99'), /href="\/app\//);
});

test('the pop-up cannot open again over the packs: nothing around pricing mounts it', () => {
  const around = (dirs) => dirs.flatMap((dir) => ['layout.js', 'template.js'].map((file) => `${dir}/${file}`))
    .filter((file) => existsSync(file)).map((file) => readFileSync(file, 'utf8')).join('\n');
  assert.match(around(['app/veyrnox/app']), /HardPaywallGate/, 'the signed-in app is where it lives');
  assert.doesNotMatch(around(['app', 'app/veyrnox', 'app/veyrnox/pricing']) + readFileSync('app/veyrnox/pricing/page.js', 'utf8'), /HardPaywallGate/);
});
