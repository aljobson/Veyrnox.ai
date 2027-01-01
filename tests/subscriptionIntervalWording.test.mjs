// The words around a plan must match how it is paid: by the month or by the year.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as React from 'react';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { CATALOGS } from '../lib/i18n/catalogs.mjs';
import en from '../lib/i18n/messages/en.mjs';
import { LOCALES, localeTag } from '../lib/i18n/locales.mjs';
import { subscriptionSavingPercent, yearlySaving } from '../app/veyrnox/_lib/subscriptionPlans.js';
import { renderScenario, visibleText } from './helpers/appI18nRound3.mjs';
import { fixture } from './helpers/publicSiteRender.mjs';

const FILE = 'app/veyrnox/_components/CreditSubscriptions.js';
// The app's test (apps/mobile/__tests__/planPrices.test.tsx) reads the same file, so the two cannot show different numbers unnoticed.
const PRICES = JSON.parse(fs.readFileSync(new URL('./fixtures/planPrices.json', import.meta.url), 'utf8'));
const PLANS = PRICES.plans.flatMap((p) => [{ id: `${p.family}-monthly`, billing_interval: 'month', credits: p.credits, price_usd_cents: p.monthlyCents },
  { id: `${p.family}-yearly`, billing_interval: 'year', credits: p.credits, price_usd_cents: p.yearlyCents }]);
const PACKS = PRICES.packs.map((p) => ({ id: `web-${p.credits}`, credits: p.credits, price_usd_cents: p.cents }));
const CATALOG = { plans: PLANS, packs: PACKS, consent_version: 'm', consent_version_yearly: 'y', trial_days: 0 };
const YEARLY = PLANS.filter((p) => p.billing_interval === 'year');
const OWNED = (id, status) => { const { id: plan_id, ...plan } = PLANS.find((p) => p.id === id); return { ...plan, id: 'row', plan_id, status, checkout_wait_seconds: status === 'pending' ? 60 : null }; };
// Billing's own fourteen states, then the Monthly/Yearly choice inside Plans.
const billing = (locale, messages, sub, cadence = 'month') => visibleText(renderScenario({ area: 'billing', name: 'Billing', props: { account: 'test-user' },
  states: [CATALOG, sub, false, true, '', false, false, '', '', '', false, null, null, false, false, null, null, cadence] }, locale, messages));
const pricing = (locale, ...cadence) => {
  const f = fixture(locale, '/pricing', { states: { [FILE]: [{ phase: 'open', catalog: { plans: PLANS }, packs: PACKS }, ...cadence] } });
  return visibleText(f.render(React.createElement(f.load(FILE).CreditSubscriptionOffer))).replaceAll('&amp;', '&');
};

test('the sentence above the plans follows the Monthly/Yearly choice on the billing page, in every language', async () => {
  for (const { code } of LOCALES) {
    const messages = await appMessagesFor(code), month = messages['app.credits.subscription.intro'], year = messages['app.credits.subscription.introYearly'];
    assert.ok(year && year !== month, code);
    const monthly = billing(code, messages, null), yearly = billing(code, messages, null, 'year');
    assert.ok(monthly.includes(month) && !monthly.includes(year), `${code} monthly`);
    assert.ok(yearly.includes(year) && !yearly.includes(month), `${code} yearly`);
  }
});

test('the same on the public pricing page; the first render is the yearly one', () => {
  for (const { code } of LOCALES) {
    const messages = code === 'en' ? en : CATALOGS[code], month = messages['public.subscription.terms'], year = messages['public.subscription.termsYearly'];
    assert.ok(year && year !== month, code);
    const first = pricing(code), monthly = pricing(code, 'month');
    assert.ok(first.includes(year) && !first.includes(month), `${code} first render`);
    assert.ok(monthly.includes(month) && !monthly.includes(year), `${code} monthly`);
  }
});

test('the yearly sentences say what the Terms say: renews every year, credits each month, unused ones end with that month', async () => {
  const app = await appMessagesFor('en');
  for (const text of [app['app.credits.subscription.introYearly'], en['public.subscription.termsYearly']]) {
    assert.match(text, /every year until cancelled/);
    assert.match(text, /Credits are granted each month/);
    assert.match(text, /expire at the end of that month/);
    assert.doesNotMatch(text, /every month|monthly/);
  }
});

test('an unfinished checkout and a running plan name the credits for the right period, with a readable number', async () => {
  for (const { code } of LOCALES) {
    const messages = await appMessagesFor(code), count = (1050).toLocaleString(localeTag(code, 'en-US'));
    const yearlyLine = messages['app.credits.subscription.yearlyCredits'].replace('{count}', count);
    const monthlyLine = messages['app.credits.subscription.cycle.other'].replace('{count}', count);
    for (const status of ['pending', 'active']) {
      const yearly = billing(code, messages, OWNED('lite-yearly', status)), monthly = billing(code, messages, OWNED('lite-monthly', status));
      assert.ok(yearly.includes(yearlyLine), `${code} ${status}: ${yearlyLine}`);
      if (code === 'en') {
        assert.match(yearly, /\$96\.99 \/ year · 1,050 Credits each month, billed yearly/);
        assert.doesNotMatch(yearly, /per paid cycle/);
        assert.match(monthly, /\$10 \/ month · 1,050 Credits per paid cycle/);
        assert.ok(monthly.includes(monthlyLine));
      }
    }
  }
});

test('the nine prices: monthly amount to the nearest cent, every saving rounded down, credits with a comma', () => {
  assert.deepEqual(YEARLY.map((p) => yearlySaving(p, PLANS).pct), PRICES.plans.map((p) => p.savingOnMonthly));
  assert.deepEqual(YEARLY.map((p) => subscriptionSavingPercent({ ...p, credits: p.credits * 12 }, PACKS)), PRICES.plans.map((p) => p.savingOnBestPack));
  const yearly = pricing('en', 'year'), monthly = pricing('en', 'month'), usd = (cents) => `$${(cents / 100).toFixed(2).replace('.00', '')}`;
  for (const p of PRICES.plans) {
    assert.ok(yearly.includes(`$${p.perMonth} a month, billed yearly`), p.perMonth);
    for (const text of [p.creditsText, usd(p.yearlyCents)]) assert.ok(yearly.includes(text), `yearly ${text}`);
    for (const text of [p.creditsText, usd(p.monthlyCents)]) assert.ok(monthly.includes(text), `monthly ${text}`);
  }
  assert.doesNotMatch(yearly, /20%/);
  // An exact percentage stays exact: no step down from a rounding error inside the computer.
  const exact = (pct) => yearlySaving({ id: 'a-yearly', billing_interval: 'year', price_usd_cents: 1200 * (100 - pct) / 100 }, [{ id: 'a-monthly', billing_interval: 'month', price_usd_cents: 100 }]).pct;
  const packRate = (pct) => subscriptionSavingPercent({ credits: 100, price_usd_cents: 100 - pct }, [{ credits: 100, price_usd_cents: 100 }]);
  for (let pct = 1; pct < 100; pct += 1) assert.deepEqual([exact(pct), packRate(pct)], [pct, pct]);
});
