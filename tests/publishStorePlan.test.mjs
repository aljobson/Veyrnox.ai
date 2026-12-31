import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { translator } from '../lib/i18n/translate.mjs';
import { CATALOGS } from '../lib/i18n/catalogs.mjs';

const PANEL = 'app/veyrnox/app/publish/plan/PublishPlanPanel.js';
const escape = (value) => String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;');

// The Publish Plan page as a paying account sees it, with the plan managed where `source` says (ADR-0109).
async function planPage(locale, source, status = 'active') {
  const messages = await appMessagesFor(locale);
  const data = { consent_version: 'fixture', plans: [], entitlement: { tier: 'publish', account_limit: 5,
    subscription: { id: 'plan', plan_id: 'publish-monthly', status, price_usd_cents: 1499, current_period_end: '2027-01-30T00:00:00Z',
      cancel_at_period_end: false, source } } };
  const f = fixture(locale, '/app/publish/plan', { messages, signedIn: true, expose: { [PANEL]: ['Plan'] },
    states: { [PANEL]: [data, '', false, false, '', false] } });
  const words = translator(locale, { ...CATALOGS[locale], ...messages });
  const t = (key) => { assert.notEqual(words(key), key, `${key} has no wording`); return words(key); };
  return { html: f.render(React.createElement(f.load(PANEL).Plan)), says: (key) => escape(t(key)) };
}

for (const locale of ['en', 'de', 'ja', 'ar']) {
  test(`a Publish Plan bought in a store says where to change it and offers no action that would fail: ${locale}`, async () => {
    for (const status of ['active', 'past_due']) {
      const { html, says } = await planPage(locale, 'store', status);
      assert.ok(html.includes(says('app.publish.plan.storeBilled')), status);
      assert.doesNotMatch(html, /app\.publish\.plan\./);
      assert.ok(!html.includes(says('cinema.passPanel.manageBilling')), status);
      assert.ok(!html.includes(says('app.publish.plan.cancel')), status);
    }
  });
}

test('a Publish Plan bought on the website keeps Manage billing and Cancel plan', async () => {
  const { html, says } = await planPage('en', 'stripe');
  assert.ok(html.includes(says('cinema.passPanel.manageBilling')));
  assert.ok(html.includes(says('app.publish.plan.cancel')));
  assert.ok(!html.includes(says('app.publish.plan.storeBilled')));
});

test('a complimentary Publish Plan is managed nowhere, so it shows neither', async () => {
  const { html, says } = await planPage('en', 'complimentary');
  for (const key of ['cinema.passPanel.manageBilling', 'app.publish.plan.cancel', 'app.publish.plan.storeBilled']) assert.ok(!html.includes(says(key)), key);
});
