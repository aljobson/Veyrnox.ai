// PAYWALL-6PILLAR-WEB-01: Lite / Starter (Recommended) / Plus as one radio group, a six-tool guide, a renewal
// summary with one checkout button, paid-only terms, and Generation, packs and Publish kept apart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as plans from '../app/veyrnox/_lib/subscriptionPlans.js';
import * as paidOffer from '../app/veyrnox/_lib/paidOffer.mjs';
import * as ui from '../app/veyrnox/_lib/creditSubscriptionUi.js';
import * as locales from '../lib/i18n/locales.mjs';
import * as translate from '../lib/i18n/translate.mjs';
import { messagesFor } from '../lib/i18n/catalogs.mjs';
import appEnglish from '../lib/i18n/messages/app/en.mjs';

const require = createRequire(import.meta.url);
const t = translate.translator('en', { ...messagesFor('en'), ...appEnglish });
const read = (file) => readFileSync(file, 'utf8');
const COMPONENTS = 'app/veyrnox/_components';
// Review fixtures only (design spec): never used as display defaults.
const PLANS = [['lite', 1000, 9699, 1050], ['starter', 1900, 18299, 2000], ['plus', 5900, 56900, 6200]].flatMap(([family, month, year, credits]) => [
  { id: `${family}-monthly`, billing_interval: 'month', price_usd_cents: month, credits },
  { id: `${family}-yearly`, billing_interval: 'year', price_usd_cents: year, credits },
]);
const CATALOG = { plans: PLANS, packs: [], consent_version: 'm', consent_version_yearly: 'y', trial_days: 0 };

function transpile(file, mocks) {
  const js = ts.transpileModule(read(file) + (file.endsWith('CreditSubscriptions.js') ? '\nexport { Billing };' : ''),
    { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const output = { exports: {} };
  new Function('require', 'module', 'exports', js)((id) => mocks[id] ?? require(id), output, output.exports);
  return output.exports;
}

function load(states) {
  const shared = { '../../../components/I18nProvider': { useI18n: () => ({ t, locale: 'en' }) } };
  const mocks = {
    ...shared,
    react: { ...React, useState: (initial) => [states.length ? states.shift() : initial, () => {}], useRef: (current) => ({ current }), useEffect: () => {}, useCallback: (f) => f },
    '../_lib/subscriptionPlans': plans,
    '../_lib/paidOffer.mjs': paidOffer,
    '../../../lib/i18n/locales.mjs': locales,
    '../../../lib/i18n/translate.mjs': translate,
    '../../../lib/i18n/rich': { rich: (_t, key) => key },
    '../_lib/creditSubscriptionUi': { ...ui, canCheckCoolingOffRefund: () => false },
    './VeyCardPeek': { VeyCardPeek: () => null },
    './Skeleton': { Bones: () => null },
    './OfferHeader': transpile(path.join(COMPONENTS, 'OfferHeader.jsx'), shared),
    './OfferSummary': transpile(path.join(COMPONENTS, 'OfferSummary.jsx'), shared),
    '../../lib/authClient': {}, '../_lib/gateway': {},
  };
  for (const id of ['next/link', '../../../components/LegalLink', '../../../components/BindingText']) {
    mocks[id] = { __esModule: true, default: ({ children }) => React.createElement('span', null, children) };
  }
  return transpile(path.join(COMPONENTS, 'CreditSubscriptions.js'), mocks);
}
// Billing's own state order: catalog, sub, closed, loaded, selected, agreed, busy.
const billing = (selected = '', extra = []) => {
  const { Billing } = load([CATALOG, null, false, true, selected, ...extra]);
  return renderToStaticMarkup(React.createElement(Billing, { account: 'owner', recovery: null, setRecovery: () => {} }));
};
// The plan name of the card whose radio is checked. Raw plan ids never reach the page, so the card is read by name.
const checkedRadio = (html) => html.split(/<li /).find((card) => /<input type="radio"[^>]*checked=""/.test(card))?.match(/<h3[^>]*>([^<]+)<\/h3>/)[1];

test('the creation plans are one radio group with Starter preselected and the only one marked Recommended', () => {
  const html = billing();
  assert.match(html, /role="radiogroup"/);
  assert.equal((html.match(/type="radio"/g) || []).length, 3, 'monthly is shown first: Lite, Starter, Plus');
  assert.equal(checkedRadio(html), 'Starter');
  assert.equal((html.match(/>Recommended</g) || []).length, 1);
  const cards = html.split(/<li /).filter((card) => card.startsWith('data-plan-card'));
  assert.deepEqual(cards.map((card) => /^data-plan-card="" class="[^"]*border-\[#FFD184\][^"]*bg-\[#29241B\]/.test(card)), [false, true, false], 'only the selected card is amber on warm charcoal');
  assert.doesNotMatch(html, /-monthly|-yearly/, 'a raw plan id never reaches the page');
  assert.match(html, />Selected</);
});

test('a choice cleared by a cadence change asks for a plan instead of keeping a hidden one', () => {
  const html = billing(null);
  assert.equal(checkedRadio(html), undefined);
  assert.match(html, /Choose a plan for this billing period\./);
  assert.doesNotMatch(html, /Continue to secure checkout/);
});

test('the summary repeats the live row: name, price, period, the server grant and how credits end', () => {
  const monthly = billing();
  assert.match(monthly, /data-offer-summary/);
  assert.match(monthly, /lg:sticky/);
  assert.match(monthly, /\$19 \/ month/);
  assert.match(monthly, /2,000 credits each month/);
  assert.match(monthly, /Unused credits expire at the end of each grant month\. Unused credits don’t roll over\./);
  assert.match(monthly, /<button type="button"[^>]*disabled=""[^>]*>Continue to secure checkout<\/button>/, 'unticked consent keeps checkout closed');
  assert.match(monthly, /Terms|terms/);
  const yearly = billing('plus-yearly');
  assert.match(yearly, /\$569 \/ year/);
  assert.match(yearly, /6,200 credits each month/);
  assert.match(yearly, /Billed once a year\. Credits arrive monthly and expire one month after each grant\./);
});

test('the header is drawn in CSS with the generation words and a six-tool guide, and no media or icons', () => {
  const html = billing();
  assert.match(html, /Choose your creation plan/);
  assert.match(html, /Get credits each month for AI tools\. The cost depends on the model and settings\./);
  assert.match(html, /Publishing is a separate subscription\./);
  assert.match(html, /<details data-six-tool-guide/);
  assert.match(html, /Explore all six tools/);
  for (const tool of ['AI Video', 'AI Song / Audio', 'AI Image', 'Editing', 'Music Studio', 'AI Streaming and Publishing']) assert.ok(html.includes(tool), tool);
  assert.match(html, /Costs vary by action/);
  const header = read(path.join(COMPONENTS, 'OfferHeader.jsx'));
  assert.match(header, /#101113/);
  assert.doesNotMatch(header, /glass-record|\.mp4|<video|<img|<svg|Icon/);
});

test('no trial path is left in the web subscription UI, and a trial catalog is refused on load and on submit', () => {
  const source = read(path.join(COMPONENTS, 'CreditSubscriptions.js'));
  assert.doesNotMatch(source, /trial_days > 0|checkoutTrial|trialTerms|consent_version_trial|TRIAL_REMINDER_DAYS/);
  assert.match(source, /if \(!isPaidOnlyCatalog\(b\)\) throw/);
  assert.match(source, /if \(!isPaidOnlyCatalog\(catalog\)\) \{\s*setError/);
  assert.doesNotMatch(billing(), /free trial|Free for|trial/i);
  // HardPaywallSteps (the trial introduction) stays unmounted.
  assert.doesNotMatch(read(path.join(COMPONENTS, 'HardPaywallGate.jsx')), /HardPaywallSteps/);
});

test('packs and Publish keep their own headers and wording, and never promise that nothing was charged', () => {
  const credits = read('app/veyrnox/app/credits/page.js');
  assert.match(credits, /<OfferHeader surface="packs" id="credit-packs-heading" \/>/);
  const publish = read('app/veyrnox/app/publish/plan/PublishPlanPanel.js');
  assert.match(publish, /<OfferHeader surface="publish">\s*<h2 id="choose-plan" className=\{HEADING\}>\{t\("publish\.plan\.colPlan"\)\}<\/h2>\s*<\/OfferHeader>/, 'Publish keeps its own Publish Plan heading');
  assert.match(publish, /app\.paywall\.publish\.noCredits/);
  for (const file of ['app/veyrnox/app/publish/plan/PublishPlanPanel.js', path.join(COMPONENTS, 'TopUpPacks.js')]) {
    const src = read(file);
    assert.doesNotMatch(src, /checkoutCancelledNothingWasCharged/, file);
    assert.match(src, /app\.paywall\.checkoutClosed/, file);
  }
  assert.equal(appEnglish['app.paywall.packs.title'], 'Buy credits once');
  assert.equal(appEnglish['app.paywall.publish.note'], 'Publishing doesn’t add AI generation credits.');
});

test('the web gate stays blocking: no Later, no Escape, legal and account links remain', () => {
  const gate = read(path.join(COMPONENTS, 'HardPaywallGate.jsx'));
  assert.match(gate, /bg-\[#101113\]/);
  assert.doesNotMatch(gate, /'Escape'|onKeyDown|app\.hardPaywall\.later|restorePurchases/);
  for (const needle of ['/legal/terms', '/legal/privacy', 'signOut', 'DeleteAccountPanel', 'useLockWhileMounted']) assert.ok(gate.includes(needle), needle);
});
