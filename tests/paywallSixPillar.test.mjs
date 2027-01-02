// PAYWALL-6PILLAR-WEB-01: Lite / Starter / Plus as one radio group that opens on yearly Starter (Recommended), a six-tool guide, a renewal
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
import { visibleText } from './helpers/visibleText.mjs';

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
  const header = transpile(path.join(COMPONENTS, 'OfferHeader.jsx'), shared);
  const { OfferCounts } = transpile(path.join(COMPONENTS, 'OfferExample.jsx'), {
    ...shared, '../_lib/paidOffer.mjs': paidOffer, '../../../lib/i18n/translate.mjs': translate,
  });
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
    './OfferExample': { OfferExample: () => null, useOfferCatalog: () => null, OfferCounts },
    './OfferHeader': header,
    './OfferSummary': transpile(path.join(COMPONENTS, 'OfferSummary.jsx'), { ...shared, './OfferHeader': header }),
    '../../lib/authClient': {}, '../_lib/gateway': {}, '../_lib/celebrateWin': { celebrateWin() {} },
  };
  for (const id of ['next/link', '../../../components/LegalLink', '../../../components/BindingText']) {
    mocks[id] = { __esModule: true, default: ({ children }) => React.createElement('span', null, children) };
  }
  return transpile(path.join(COMPONENTS, 'CreditSubscriptions.js'), mocks);
}
// Billing's own state order: catalog, sub, closed, loaded, selected, agreed, busy, error, notice, cancellation,
// confirmed, refundRetry, plansAt, unread, offerChanged.
const billing = (selected = '', extra = [], { catalog = CATALOG, loaded = true, sub = null } = {}) => {
  const { Billing } = load([catalog, sub, false, loaded, selected, ...extra]);
  return renderToStaticMarkup(React.createElement(Billing, { account: 'owner', recovery: null, setRecovery: () => {} }));
};
const starterKey = (catalog = CATALOG) => paidOffer.offerSnapshot('owner', catalog.plans.find((p) => p.id === 'starter-yearly'), catalog);
const CTA = /<button type="button"[^>]*?(disabled="")?[^>]*>Continue to secure checkout<\/button>/;
// The plan name of the card whose radio is checked. Raw plan ids never reach the page, so the card is read by name.
const checkedRadio = (html) => html.split(/<li /).slice(1).find((card) => /<input type="radio"[^>]*checked=""/.test(card))?.match(/<h3[^>]*>([^<]+)<\/h3>/)[1];

test('the chosen plan carries the biggest price, and what the plans leave out is said once', () => {
  const html = billing();
  const prices = [...html.matchAll(/id="[^"]*-price" class="[^"]*(text-\dxl)[^"]*"/g)].map((match) => match[1]);
  assert.deepEqual(prices, ['text-4xl', 'text-2xl', 'text-2xl']);
  assert.equal(visibleText(html).split('Not included in this plan').length - 1, 1);
  assert.doesNotMatch(visibleText(html), /✓/);
});

test('annual output uses twelve whole monthly allowances and requires current prices', () => {
  const { Plans } = load([]);
  const models = ['text-to-image', 'text-to-video', 'text-to-audio'].map((modality, i) => ({
    modality, name: 'Clip Model', durations: [5], credits: [7, 20, 5][i], capabilities: { inputs: { lyrics: true } },
  }));
  const cards = (initialCadence, stale = false) => renderToStaticMarkup(React.createElement(Plans, {
    plans: PLANS, packs: [], initialCadence, selected: `starter-${initialCadence}ly`, values: { models, stale },
  }));
  const annual = cards('year');
  assert.match(annual, /Up to 285 images, 100 clips \(5 s\) or 400 songs/);
  assert.match(annual, /Over 12 months, up to 3,420 images, 1,200 clips \(5 s\) or 4,800 songs/);
  assert.match(annual, /Clips are 5 s with Clip Model, at 20 credits each/);
  assert.match(annual, /A 30 s video costs 120 credits \(clips needed: 6\)\. Other models may cost more\./);
  assert.equal((annual.match(/Over 12 months/g) || []).length, 1, 'said for the chosen plan only');
  assert.doesNotMatch(cards('month'), /Over 12 months/);
  assert.doesNotMatch(cards('year', true), /Over 12 months|Clips are/);
});

test('the creation plans are one radio group that opens on yearly Starter, the only plan marked Recommended', () => {
  const html = billing();
  assert.match(visibleText(html), /\$182\.99 \/ year/);
  assert.match(html, /type="radio"[^>]*checked=""[^>]*\/>Yearly/);
  assert.match(html, /role="radiogroup"/);
  assert.equal((html.match(/type="radio"/g) || []).length, 5, 'two billing periods and three yearly plans');
  assert.equal(checkedRadio(html), 'Starter');
  const cards = html.split(/<li /).filter((card) => card.startsWith('data-plan-card'));
  assert.deepEqual(cards.map((card) => card.includes('>Recommended<')), [true, false, false]);
  assert.deepEqual(cards.map((card) => /^data-plan-card="" role="none" class="[^"]*border-\[#FFD184\][^"]*bg-\[#29241B\]/.test(card)), [true, false, false], 'only the selected card is amber on warm charcoal');
  assert.doesNotMatch(html, /-monthly|-yearly/, 'a raw plan id never reaches the page');
  assert.match(html, />Selected</);
});

test('the monthly view recommends no monthly plan and still points to yearly on the period switch', () => {
  const html = billing('starter-monthly');
  const [top, ...cards] = html.split(/<li data-plan-card/);
  assert.equal(cards.length, 3);
  for (const card of cards) assert.doesNotMatch(card, />Recommended</);
  assert.match(top, /\/>Yearly<span[^>]*>Recommended<\/span>/);
  assert.doesNotMatch(top, /\/>Monthly<span/);
});

test('a link from Pricing opens on the plan the visitor picked there, with its own period and price', () => {
  globalThis.window = { location: { search: '?plan=lite-monthly' } };
  try {
    const { Billing } = load([CATALOG, null, false, true]);
    const html = renderToStaticMarkup(React.createElement(Billing, { account: 'owner', recovery: null, setRecovery: () => {} }));
    assert.equal(checkedRadio(html), 'Lite');
    assert.match(html, /type="radio"[^>]*checked=""[^>]*\/>Monthly</);
    assert.match(visibleText(html), /\$10 \/ month/);
  } finally { delete globalThis.window; }
});

test('with no yearly plan on sale the offer opens on monthly Starter and recommends nothing', () => {
  const html = billing('', [], { catalog: { ...CATALOG, plans: PLANS.filter((p) => p.billing_interval === 'month') } });
  assert.equal(checkedRadio(html), 'Starter');
  assert.match(visibleText(html), /\$19 \/ month/);
  assert.doesNotMatch(html, />Recommended</);
});

test('a choice cleared by a cadence change asks for a plan instead of keeping a hidden one', () => {
  const html = billing(null);
  assert.equal(checkedRadio(html), undefined);
  assert.match(html, /Choose a plan for this billing period\./);
  assert.doesNotMatch(html, /Continue to secure checkout/);
});

test('the summary repeats the live row: name, price, period, the server grant and how credits end', () => {
  const monthly = billing('starter-monthly');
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

test('web subscription UI stays paid-only at trial_days 0, shows 3-day trial copy at trial_days 3, and refuses unsupported trial lengths', () => {
  const source = read(path.join(COMPONENTS, 'CreditSubscriptions.js'));
  assert.match(source, /if \(!isAllowedTrialCatalog\(b\)\) throw/);
  assert.match(source, /if \(!isAllowedTrialCatalog\(catalog\)\) \{\s*setError/);
  assert.doesNotMatch(billing(), /free trial|Free for|3 days free|trial/i);
  const trialHtml = billing('', [], { catalog: { ...CATALOG, consent_version_trial: 't', trial_days: 3 } });
  assert.match(trialHtml, /data-paywall-trial-line/);
  assert.match(trialHtml, /Subscribe, 3 days free, cancel any time/);
  assert.match(trialHtml, /Start 3-day free trial/);
  assert.match(trialHtml, /data-paywall-trust-renews[^>]*>Subscribe, 3 days free, cancel any time\. Then \$182\.99 \/ year/);
  assert.match(trialHtml, /data-trial-consent-version="t"/);
  assert.match(trialHtml, /Free for 3 days, then \$182\.99 plus applicable tax every year\. No payment is due now\./);
  assert.doesNotMatch(trialHtml, /I agree to .* after each confirmed/);
  // HardPaywallSteps (the legacy 3-step trial introduction) stays unmounted.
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

test('the offer supports dismissal with the shared modal and keeps legal links', () => {
  const gate = read(path.join(COMPONENTS, 'HardPaywallGate.jsx'));
  assert.match(gate, /bg-\[#101113\]/);
  assert.doesNotMatch(gate, /'Escape'|onKeyDown|app\.hardPaywall\.later|restorePurchases/);
  for (const needle of ['/legal/terms', '/legal/privacy', 'app.credits.paywall.later', '<Modal initialFocusRef={heading} onCancel={onClose}', 'useLockWhileMounted']) assert.ok(gate.includes(needle), needle);
});

test('each card is one radio in a radiogroup with no list items in between, named by its plan, price, period and grant', () => {
  const html = billing();
  const cards = html.split(/<li /).filter((card) => card.startsWith('data-plan-card'));
  assert.equal(cards.length, 3);
  for (const card of cards) assert.match(card, /^data-plan-card="" role="none"/, 'the list item is presentational inside the radiogroup');
  const selected = cards[0];
  const ids = selected.match(/<input type="radio"[^>]*aria-labelledby="([^"]+)"/)[1].split(' ');
  // Plain text, or the price with its period in one small span; any other nested element fails rather than being stripped.
  const text = (id) => selected.match(new RegExp(`id="${id.replace(/[:\]\[]/g, (c) => `\\${c}`)}"[^>]*>([^<]*)(?:<span[^>]*>([^<]*)</span>)?</(?:h3|p|span)>`))?.slice(1).join('').trim();
  const name = ids.map(text).join(' ');
  assert.equal(ids.length, 4);
  for (const part of ['Starter', 'Yearly', '$182.99 / year', '2,000']) assert.ok(name.includes(part), `${part} in "${name}"`);
  assert.doesNotMatch(selected.match(/aria-labelledby="[^"]+"/)[0], /-monthly|-yearly/, 'ids never carry the raw plan id');
  assert.match(selected, /<label class="[^"]*after:absolute after:inset-0/, 'the label covers the whole card, so a click anywhere selects it');
  assert.match(selected, /<input type="radio"[^>]*class="[^"]*focus-visible:outline-\[#FFD184\]/);
});

test('checkout opens only on a consent tick given for exactly the terms on show', () => {
  // A plain true (an old tick) is not consent for these terms.
  assert.match(billing('', [true]), /disabled=""[^>]*>Continue to secure checkout/);
  const fresh = billing('', [starterKey()]);
  assert.doesNotMatch(fresh.match(CTA)[0], /disabled=""/, 'a tick for these exact terms opens checkout');
  assert.match(fresh, /<input type="checkbox"[^>]*checked=""/);
  // The same tick after the price changed: unticked, closed.
  const repriced = { ...CATALOG, plans: CATALOG.plans.map((p) => (p.id === 'starter-yearly' ? { ...p, price_usd_cents: 19000 } : p)) };
  const stale = billing('', [starterKey()], { catalog: repriced });
  assert.match(stale.match(CTA)[0], /disabled=""/);
  assert.doesNotMatch(stale, /<input type="checkbox"[^>]*checked=""/);
});

test('a changed offer says so until a new tick is given', () => {
  const extra = (agreed) => [agreed, false, '', '', '', false, null, null, false, true];
  assert.match(billing('', extra(false)), /data-offer-changed="" class="[^"]*">This offer changed\. Check the new terms and tick the box again to continue\./);
  assert.doesNotMatch(billing('', extra(starterKey())), /data-offer-changed/, 'a fresh tick clears the notice');
  const source = read(path.join(COMPONENTS, 'CreditSubscriptions.js'));
  assert.match(source, /if \(e\.code === 'offer_changed'\) \{[\s\S]*?setAgreedTo\(false\);[\s\S]*?setOfferChanged\(true\);[\s\S]*?await load\(\);/);
  assert.match(source, /const prepared = checkoutRequest\(/);
  assert.match(source, /setAgreedTo\(false\);\n\s+if \(shownTerms\.current !== null/, 'every catalog read clears the tick');
});

test('the sales header stands only above plans that can be bought', () => {
  assert.doesNotMatch(billing('', [], { loaded: false }), /data-offer-surface/, 'not while loading');
  assert.doesNotMatch(billing('', [], { catalog: { ...CATALOG, plans: [] } }), /data-offer-surface/, 'not for an empty catalog');
  assert.doesNotMatch(billing('', [], { catalog: null }), /data-offer-surface/, 'not for an unavailable catalog');
  const subscriber = billing('', [], { sub: { id: 's', plan_id: 'mystery-plan', status: 'active', price_usd_cents: 1900, credits: 2000, billing_interval: 'month' } });
  assert.doesNotMatch(subscriber, /data-offer-surface/);
  assert.match(subscriber, /Your plan/, 'an unknown owned plan gets a generic name');
  assert.doesNotMatch(subscriber, /mystery-plan/, 'never its raw id');
  assert.match(billing(), /data-offer-surface="generation"/);
});

test('text and focus on the dark gate keep their contrast in light, dark and high-contrast themes', () => {
  const gate = read(path.join(COMPONENTS, 'HardPaywallGate.jsx'));
  const locked = gate.slice(gate.indexOf('function PlanDialog'));
  assert.match(locked, /<div className="vx-dark-surface [^"]*bg-\[#101113\]/);
  assert.doesNotMatch(locked, /text-vx-fg-body/, 'no theme-following body text on the fixed dark canvas');
  assert.match(locked, /text-\[#C9CBD1\]">\{t\(planRequired \? 'app.b90.pro' : 'app.paywall.generation.body'\)\}/);
  assert.match(gate, /focus-visible:outline-\[#FFD184\]/);
  const css = read('app/veyrnox/veyrnox.css');
  const scope = css.slice(css.indexOf('.vx-dark-surface {'), css.indexOf('}', css.indexOf('.vx-dark-surface {')));
  assert.match(scope, /--vx-fg-body: 201 201 207;/);
  assert.match(scope, /--vx-fg: 242 242 243;/);
  assert.match(scope, /--vx-accent: 62 230 196;/);
  const summary = read(path.join(COMPONENTS, 'OfferSummary.jsx'));
  assert.match(summary, /\$\{FOCUS_RING\}/);
  assert.match(summary, /border-2 border-\[#85898F\]/);
  assert.match(summary, /'\[&_input:focus-visible\]:outline-\[#FFD184\]'/, 'the pinned consent box still gets the amber focus ring');
  assert.match(summary, /<div className=\{`mt-4 \$\{CONSENT_FOCUS\}`\}>\{children\}<\/div>/);
  assert.match(read(path.join(COMPONENTS, 'OfferHeader.jsx')), /<summary className=\{`[^`]*\$\{FOCUS_RING\}/);
});

test('standalone Credits reserves a review slot after the cards and cadence focus reveals the whole label', () => {
  const source = read(path.join(COMPONENTS, 'CreditSubscriptions.js'));
  const summary = read(path.join(COMPONENTS, 'OfferSummary.jsx'));
  assert.match(source, /<Plans [\s\S]*<OfferSummary[\s\S]*data-credits-review/);
  assert.match(summary, /data-credits-review/);
  assert.match(source, /onFocus=.*currentTarget\.scrollIntoView/);
});

test('standalone sticky review bar reserves its measured height and keeps focused controls above a single-line or wrapped bar', () => {
  const shared = { '../../../components/I18nProvider': { useI18n: () => ({ t, locale: 'en' }) } };
  const header = transpile(path.join(COMPONENTS, 'OfferHeader.jsx'), shared);
  const { scrollAboveBar } = transpile(path.join(COMPONENTS, 'OfferSummary.jsx'), { ...shared, './OfferHeader': header });
  assert.equal(typeof scrollAboveBar, 'function');
  // Single-line bar (72 px, top 595): guide at y543–587 is shifted clear of the bar + focus ring clearance.
  const single = { top: 595, bottom: 667, height: 72 };
  const shiftSingle = scrollAboveBar({ top: 543, bottom: 587, height: 44 }, single);
  assert.ok(shiftSingle > 0 && 587 - shiftSingle <= single.top - 12);
  // Wrapped two-line bar (104 px, top 563): partial obstruction (y543–587) and full obstruction at 90 px offset (y609–653).
  const wrapped = { top: 563, bottom: 667, height: 104 };
  const shiftPartial = scrollAboveBar({ top: 543, bottom: 587, height: 44 }, wrapped);
  assert.equal(shiftPartial, 36);
  assert.ok(587 - shiftPartial <= wrapped.top - 12);
  const shiftCovered = scrollAboveBar({ top: 609, bottom: 653, height: 44 }, wrapped);
  assert.equal(shiftCovered, 102);
  assert.ok(653 - shiftCovered <= wrapped.top - 12);
  // Already clear above the bar, or desktop hidden bar (height 0): no scroll.
  assert.equal(scrollAboveBar({ top: 320, bottom: 364, height: 44 }, wrapped), 0);
  assert.equal(scrollAboveBar({ top: 609, bottom: 653, height: 44 }, { top: 667, bottom: 667, height: 0 }), 0);
  // Tall element never scrolls its top past the top clearance.
  assert.equal(scrollAboveBar({ top: 20, bottom: 640, height: 620 }, wrapped), 8);
  // Standalone effect reserves scrollPaddingBottom for single-line and wrapped bar heights, scrolls obscured focusin targets, ignores bar-internal focus, and restores on cleanup.
  let barRect = { top: 595, bottom: 667, height: 72 };
  const insideBar = { getBoundingClientRect: () => ({ top: 607, bottom: 655, height: 48 }) };
  const slot = { closest: () => null, contains: (el) => el === insideBar, getBoundingClientRect: () => barRect };
  const effects = [];
  const states = [slot, true];
  const { OfferSummary } = transpile(path.join(COMPONENTS, 'OfferSummary.jsx'), {
    ...shared,
    './OfferHeader': header,
    'react-dom': { createPortal: () => null },
    react: { ...React, useState: () => [states.shift(), () => {}], useRef: (v) => ({ current: v }), useEffect: (fn) => effects.push(fn) },
  });
  renderToStaticMarkup(React.createElement(OfferSummary, { plan: PLANS[0], planName: 'Starter', price: '$19', interval: 'month', ctaDisabled: true, onCheckout: () => {} }));
  const listeners = new Map();
  const scrolls = [];
  let resizeCb = null;
  let disconnected = false;
  const saved = { document: globalThis.document, window: globalThis.window, ResizeObserver: globalThis.ResizeObserver };
  try {
    globalThis.document = {
      documentElement: { style: { scrollPaddingBottom: '8px' } },
      addEventListener: (type, fn) => listeners.set(type, fn),
      removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); },
    };
    globalThis.window = { innerHeight: 667, scrollBy: (opts) => scrolls.push(opts) };
    globalThis.ResizeObserver = class { constructor(cb) { resizeCb = cb; } observe() {} disconnect() { disconnected = true; } };
    const cleanup = effects[1]();
    assert.equal(globalThis.document.documentElement.style.scrollPaddingBottom, '84px', 'single-line bar reserves 72 + 12 px');
    // Bar wraps to two lines (104 px, top 563): ResizeObserver updates scrollPaddingBottom.
    barRect = { top: 563, bottom: 667, height: 104 };
    resizeCb();
    assert.equal(globalThis.document.documentElement.style.scrollPaddingBottom, '116px', 'wrapped bar reserves 104 + 12 px');
    const onFocusIn = listeners.get('focusin');
    assert.equal(typeof onFocusIn, 'function');
    // Focus inside the sticky bar itself never triggers a scroll.
    onFocusIn({ target: insideBar });
    assert.equal(scrolls.length, 0);
    // Focus on Explore all six tools (partially covered y543–587 and fully covered y609–653) scrolls clear of the wrapped bar.
    onFocusIn({ target: { getBoundingClientRect: () => ({ top: 543, bottom: 587, height: 44 }) } });
    onFocusIn({ target: { getBoundingClientRect: () => ({ top: 609, bottom: 653, height: 44 }) } });
    assert.deepEqual(scrolls, [{ top: 36, behavior: 'instant' }, { top: 102, behavior: 'instant' }]);
    cleanup();
    assert.equal(disconnected, true);
    assert.equal(listeners.size, 0);
    assert.equal(globalThis.document.documentElement.style.scrollPaddingBottom, '8px', 'restores prior scrollPaddingBottom');
  } finally {
    Object.assign(globalThis, saved);
  }
});

test('the paywall card shows a Stripe lock line above checkout, auto-renewal fine print below, and legal footer links without fake ratings or trial claims', () => {
  const html = billing();
  const lockIndex = html.indexOf('data-paywall-trust-lock');
  const ctaIndex = html.indexOf('Continue to secure checkout');
  const renewsIndex = html.indexOf('data-paywall-trust-renews');
  const linksIndex = html.indexOf('data-paywall-trust-links');
  assert.ok(lockIndex > 0, 'lock line rendered');
  assert.ok(lockIndex < ctaIndex, 'lock line sits above the main CTA');
  assert.ok(ctaIndex < renewsIndex, 'auto-renewal fine print sits under the main CTA');
  assert.ok(renewsIndex < linksIndex, 'footer legal links sit below the fine print');
  assert.match(html, /Secure payment through Stripe/);
  assert.doesNotMatch(html, /Apple or Google|Restore purchases|★|out of 5/i);
  assert.match(html, /Renews automatically\. Cancel anytime on the credits page\./);
  assert.match(html, /Terms of Service/);
  assert.match(html, /Privacy Policy/);
});
