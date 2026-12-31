// Posting is part of the Publish Plan (ADR-0063, amendment of 31 December 2026): no page offers it for free.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { CATALOGS } from '../lib/i18n/catalogs.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const COMPOSER = 'app/veyrnox/app/publish/Composer.js';
const account = { id: 'acc-1', network: 'twitter', display_name: '@VeyrnoxAI', status: 'active', publishingEnabled: true, supportedMedia: ['image', 'video'] };

async function composer(locale, postEnabled) {
  const f = fixture(locale, '/app/publish', { messages: await appMessagesFor(locale), signedIn: true });
  return f.render(React.createElement(f.load(COMPOSER).Composer, { accounts: [account], postEnabled }));
}

test('without the plan the composer offers the plan and no way to post, in every language', async () => {
  for (const { code } of LOCALES) {
    const html = await composer(code, false);
    assert.doesNotMatch(html, /data-testid="publish-submit-/, code);
    assert.match(html, /href="[^"]*\/app\/publish\/plan"/, code);
  }
});

test('with the plan the composer can post now and schedule', async () => {
  const html = await composer('en', true);
  assert.match(html, /data-testid="publish-submit-now"/);
  assert.match(html, /data-testid="publish-submit-schedule"/);
});

test('the Publish page sells three plans and no free one, in every language', async (t) => {
  const previous = process.env.LOCALES_ENABLED;
  process.env.LOCALES_ENABLED = 'true';
  t.after(() => { if (previous === undefined) delete process.env.LOCALES_ENABLED; else process.env.LOCALES_ENABLED = previous; });
  for (const { code } of LOCALES) {
    const f = fixture(code, '/publish');
    const html = f.render(await f.load('app/veyrnox/publish/page.js').default());
    const prices = [...html.matchAll(/<h3[^>]*>([^<]*\d[^<]*)</g)].map(([, price]) => Number(price.replace(/[^\d]/g, '')));
    assert.deepEqual(prices, [499, 1500, 12599], code);
    assert.ok(html.includes(CATALOGS[code]['publish.ctaNote']), code);
  }
});
