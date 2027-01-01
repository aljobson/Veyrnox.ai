import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as plans from '../app/veyrnox/_lib/subscriptionPlans.js';
import * as ui from '../app/veyrnox/_lib/creditSubscriptionUi.js';
import * as paidOffer from '../app/veyrnox/_lib/paidOffer.mjs';
import * as locales from '../lib/i18n/locales.mjs';
import * as translate from '../lib/i18n/translate.mjs';
import { messagesFor } from '../lib/i18n/catalogs.mjs';
import appEnglish from '../lib/i18n/messages/app/en.mjs';
const require = createRequire(import.meta.url);
const t = translate.translator('en', { ...messagesFor('en'), ...appEnglish });
const catalog = ['lite', 'starter', 'plus'].map((family, i) => ({ id: `${family}-monthly`, billing_interval: 'month', price_usd_cents: [1000, 1900, 5900][i], credits: [157, 297, 924][i] }));

function load(states) {
  const source = readFileSync('app/veyrnox/_components/CreditSubscriptions.js', 'utf8') + '\nexport { Billing };';
  const js = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const output = { exports: {} };
  const mocks = {
    react: { ...React, useState: initial => [states.length ? states.shift() : initial, () => {}], useRef: current => ({ current }), useEffect: () => {}, useCallback: f => f },
    '../_lib/subscriptionPlans': plans,
    '../../../components/I18nProvider': { useI18n: () => ({ t, locale: 'en' }) },
    '../../../lib/i18n/locales.mjs': locales,
    '../../../lib/i18n/translate.mjs': translate,
    '../../../lib/i18n/rich': { rich: (_t, key) => key },
    '../_lib/creditSubscriptionUi': { ...ui, canCheckCoolingOffRefund: () => false },
    '../_lib/hardPaywall.mjs': { TRIAL_REMINDER_DAYS: 1 },
    './VeyCardPeek': { VeyCardPeek: () => null },
    './Skeleton': { Bones: () => null },
    '../_lib/paidOffer.mjs': paidOffer,
    './OfferExample': { OfferExample: () => null, useOfferCatalog: () => null },
    './OfferHeader': { OfferHeader: ({ children }) => React.createElement('header', null, children), SixToolGuide: () => null },
    './OfferSummary': { OfferSummary: ({ children }) => React.createElement('aside', null, children) },
    '../../lib/authClient': {}, '../_lib/gateway': {}, '../_lib/celebrateWin': { celebrateWin() {} },
  };
  for (const id of ['next/link', '../../../components/LegalLink', '../../../components/BindingText']) {
    mocks[id] = { __esModule: true, default: ({ children }) => React.createElement('span', null, children) };
  }
  new Function('require', 'module', 'exports', js)(id => mocks[id] ?? require(id), output, output.exports);
  return output.exports;
}

test('current Ultra yearly card renders its snapshot price and annual interval with only three catalog plans', () => {
  for (const billing_interval of ['year', undefined]) {
    const sub = { plan_id: 'ultra-yearly', status: 'active', price_usd_cents: 123840, credits: 2411, billing_interval };
    const { Billing } = load([{ plans: catalog, packs: [] }, sub, false, true]);
    const html = renderToStaticMarkup(React.createElement(Billing, { account: 'owner', recovery: null, setRecovery: () => {} }));
    assert.match(html, /Ultra/);
    assert.match(html, /\$1,238\.40 \/ year/);
    assert.doesNotMatch(html, /app\.credits\.subscription\.plan\.ultra/);
  }
});

test('the real plan cards omit stale Ultra monthly and yearly rows', () => {
  const { Plans } = load([]);
  const html = renderToStaticMarkup(React.createElement(Plans, { plans: [...catalog,
    { id: 'ultra-monthly', billing_interval: 'month', price_usd_cents: 12900, credits: 2011 },
    { id: 'ultra-yearly', billing_interval: 'year', price_usd_cents: 123840, credits: 2011 },
  ], packs: [], onSelect: () => {} }));
  assert.doesNotMatch(html, /Ultra|1,238|129/);
  assert.match(html, /Starter/);
  assert.doesNotMatch(html, /Recommended/, 'only a yearly plan is recommended, and none is on sale here');
});

// The state after the four shared values, in the order Billing declares it.
const after = (plansAt, unread) => ['', false, false, '', '', '', false, null, plansAt, unread];
const own = (status, wait = null) => ({ id: 's1', plan_id: 'lite-monthly', status, price_usd_cents: 1000, credits: 157, billing_interval: 'month', checkout_wait_seconds: wait });
function billing({ status, wait = 0, recovery = null, closed = false, plansAt = null, unread = false }) {
  const { Billing } = load([closed ? null : { plans: catalog, packs: [] }, status ? own(status, wait) : null, closed, true, ...after(plansAt, unread)]);
  return renderToStaticMarkup(React.createElement(Billing, { account: 'owner', recovery, setRecovery: () => {} }));
}
const OFFER = /Choose an optional monthly subscription/, UNFINISHED = /Unfinished checkout/, RETRY = /Retry checkout confirmation/;

test('plans return when an unfinished checkout can no longer be paid, and it does not read as an owned plan', () => {
  for (const recovery of [null, { subscription_id: 's1', cancelled: true }, { invalid: true }]) {
    const html = billing({ status: 'pending', recovery });
    assert.match(html, OFFER); assert.match(html, /Starter/); assert.match(html, UNFINISHED);
    assert.match(html, /checkout for Lite but did not finish it\. This plan is not active\./);
    assert.match(html, /choose a plan below/); assert.match(html, /Already paid\? Do not pay again/);
    assert.doesNotMatch(html, /Status:/);
  }
});

test('plans stay hidden while an unfinished checkout can still be paid, with the time they return', () => {
  const at = new Date(2026, 11, 12, 14, 10).getTime();
  for (const wait of [7800, 1]) {
    const html = billing({ status: 'pending', wait, plansAt: at });
    assert.match(html, UNFINISHED); assert.doesNotMatch(html, OFFER); assert.doesNotMatch(html, /choose a plan below/);
    assert.match(html, /Plans are available again after 0?2:10/); assert.match(html, /Already paid\? Do not pay again/);
  }
});

test('plans stay hidden when the server gives no readable waiting time or the subscription cannot be read', () => {
  for (const wait of [null, undefined, '0', NaN, -1]) {
    const { Billing } = load([{ plans: catalog, packs: [] }, { ...own('pending'), checkout_wait_seconds: wait }, false, true, ...after(null, false)]);
    const html = renderToStaticMarkup(React.createElement(Billing, { account: 'owner', recovery: null, setRecovery: () => {} }));
    assert.match(html, UNFINISHED); assert.doesNotMatch(html, OFFER, String(wait)); assert.match(html, /Refresh billing to check when plans are available/);
  }
  assert.doesNotMatch(billing({ status: null, unread: true }), OFFER);
});

test('the page rechecks once when the waiting time ends, never more than every 30 seconds', () => {
  assert.equal(ui.checkoutRecheckDelay({ status: 'pending', checkout_wait_seconds: 600 }), 601_000);
  assert.equal(ui.checkoutRecheckDelay({ status: 'pending', checkout_wait_seconds: 1 }), 30_000);
  assert.equal(ui.checkoutRecheckDelay({ status: 'pending', checkout_wait_seconds: 9e9 }), 7_801_000);
  for (const sub of [null, { status: 'active', checkout_wait_seconds: 600 }, { status: 'pending', checkout_wait_seconds: 0 }, { status: 'pending', checkout_wait_seconds: null }, { status: 'pending' }])
    assert.equal(ui.checkoutRecheckDelay(sub), null);
  const source = readFileSync('app/veyrnox/_components/CreditSubscriptions.js', 'utf8');
  assert.match(source, /setTimeout\(load, delay\)/); assert.match(source, /clearTimeout\(timer\)/); assert.doesNotMatch(source, /setInterval/);
});

test('a refused repeat drops the old attempt and reloads the plan', () => {
  const source = readFileSync('app/veyrnox/_components/CreditSubscriptions.js', 'utf8');
  assert.match(source, /e\.code === 'checkout_expired_attempt'\) \{\s*attempt\.current = null;\s*await load\(\);/);
});

test('plans stay hidden while a completed payment is confirmed and for a running plan', () => {
  const confirming = billing({ status: 'pending', recovery: { subscription_id: 's1', session_id: 'cs_test_1' } });
  assert.doesNotMatch(confirming, OFFER); assert.doesNotMatch(confirming, UNFINISHED);
  for (const status of ['active', 'past_due', 'flagged']) {
    const html = billing({ status }); assert.doesNotMatch(html, OFFER, status); assert.doesNotMatch(html, UNFINISHED, status);
  }
  for (const status of [null, 'ended']) assert.match(billing({ status }), OFFER, String(status));
});

test('closed sales do not tell the reader to choose a plan that is not shown', () => {
  const html = billing({ status: 'pending', closed: true });
  assert.match(html, UNFINISHED); assert.doesNotMatch(html, OFFER); assert.doesNotMatch(html, /choose a plan below/);
});

test('the confirmation retry is offered only when there is a payment to confirm', () => {
  assert.match(billing({ status: 'pending', recovery: { subscription_id: 's1', session_id: 'cs_test_1' } }), RETRY);
  for (const recovery of [{ subscription_id: 's1', cancelled: true }, { invalid: true }, null]) assert.doesNotMatch(billing({ status: 'pending', recovery }), RETRY);
});

test('a confirmed payment reloads the plan before it leaves the confirming state', () => {
  const source = readFileSync('app/veyrnox/_components/CreditSubscriptions.js', 'utf8');
  const recover = source.slice(source.indexOf('const recover = useCallback'), source.indexOf('[load, setRecovery]'));
  assert.ok(recover.indexOf('await load()') > 0 && recover.indexOf('setRecovery(null)') > recover.indexOf('await load()'));
});

test('every language has the unfinished checkout texts', () => {
  for (const locale of locales.LOCALES) {
    const code = locale.code ?? locale;
    const text = readFileSync(`lib/i18n/messages/app/${code}/credits-subscription.mjs`, 'utf8');
    for (const key of ['title', 'body', 'wait', 'waitUnknown', 'restart', 'paid']) assert.match(text, new RegExp(`"app\\.credits\\.subscription\\.unfinished\\.${key}": ".+"`), `${code} ${key}`);
    assert.match(text, /unfinished\.body": ".*\{plan\}/, code); assert.match(text, /unfinished\.wait": ".*\{time\}/, code);
    assert.match(text, /subscription\.error\.checkout_expired_attempt": ".+"/, code);
  }
});
