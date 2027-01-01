// The Publish Plan page opens with the annual plan chosen and recommended. Choosing is not agreeing: the consent box
// stays unticked and names the annual price, so checkout stays closed until the person ticks it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';

const PANEL = 'app/veyrnox/app/publish/plan/PublishPlanPanel.js';
const WEEKLY = { id: 'publish-weekly', billing_interval: 'week', price_usd_cents: 499 };
const MONTHLY = { id: 'publish', billing_interval: 'month', price_usd_cents: 1500 };
const ANNUAL = { id: 'publish-annual', billing_interval: 'year', price_usd_cents: 12599 };

async function page(plans, selectedPlanId = '', search = null) {
  const data = { consent_version: 'fixture', plans, entitlement: { tier: 'free' } };
  const f = fixture('en', '/app/publish/plan', { messages: await appMessagesFor('en'), signedIn: true, expose: { [PANEL]: ['Plan'] },
    states: { [PANEL]: [data, '', false, false, ...(search === null ? [selectedPlanId, false] : [])] } });
  const { Plan } = f.load(PANEL);
  if (search !== null) globalThis.window = { location: { search }, addEventListener() {}, removeEventListener() {} };
  let html;
  try { html = f.render(React.createElement(Plan)); } finally { delete globalThis.window; }
  const cards = html.split(/<li class="relative flex flex-col/).slice(1);
  return { html, chosen: cards.map((card) => /aria-pressed="true"/.test(card)), recommended: cards.map((card) => card.includes('>Recommended<')) };
}

test('annual is chosen and the only plan recommended, with consent still to be given', async () => {
  const { html, chosen, recommended } = await page([WEEKLY, MONTHLY, ANNUAL]);
  assert.deepEqual(chosen, [false, false, true]);
  assert.deepEqual(recommended, [false, false, true]);
  assert.match(html, /Start my Publish Plan at \$125\.99 plus tax every year\. I understand it renews automatically until I cancel\./);
  assert.doesNotMatch(html, /<input type="checkbox"[^>]*checked=""/);
  assert.match(html, /<button type="button" disabled=""[^>]*>/, 'checkout stays closed until the box is ticked');
});

test('a plan the person picks replaces annual, and annual stays the recommended one', async () => {
  const { html, chosen, recommended } = await page([WEEKLY, MONTHLY, ANNUAL], 'publish-weekly');
  assert.deepEqual(chosen, [true, false, false]);
  assert.deepEqual(recommended, [false, false, true]);
  assert.match(html, /Start my Publish Plan at \$4\.99 plus tax every week/);
});

test('without an annual plan monthly is chosen, and a plan that is not sold is never chosen', async () => {
  assert.deepEqual((await page([WEEKLY, MONTHLY])).chosen, [false, true]);
  assert.deepEqual((await page([WEEKLY, MONTHLY, ANNUAL], 'publish-gone')).chosen, [false, false, true]);
  assert.deepEqual((await page([ANNUAL])).recommended, [false], 'a single plan is not recommended over anything');
});

test('a link from the public page opens on the plan the visitor picked there', async () => {
  assert.deepEqual((await page([WEEKLY, MONTHLY, ANNUAL], '', '?plan=publish')).chosen, [false, true, false]);
  assert.deepEqual((await page([WEEKLY, MONTHLY, ANNUAL], '', '')).chosen, [false, false, true]);
});

test('reading the plans again clears the consent tick, so it never passes to another plan or price', () => {
  assert.match(readFileSync(PANEL, 'utf8'), /const load = useCallback\(async \(\) => \{[\s\S]{0,240}setAgreed\(false\);\s*try \{ setData\(await getPublishPlan\(\)\); \}/);
});
