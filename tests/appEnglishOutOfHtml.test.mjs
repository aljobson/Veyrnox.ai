import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { fixture } from './helpers/publicSiteRender.mjs';
import { keepAppEnglish } from '../lib/i18n/appEnglish.mjs';
import english from '../lib/i18n/messages/app/en.mjs';
import german from '../lib/i18n/messages/app/de.mjs';

const PHRASE = 'app.library.title';

async function inLocale(locale, work, { browser = false } = {}) {
  keepAppEnglish(undefined);
  const flag = process.env.LOCALES_ENABLED, before = globalThis.window;
  process.env.LOCALES_ENABLED = 'true';
  if (browser) globalThis.window = { location: { search: '' }, localStorage: { getItem: () => null } };
  try {
    const f = fixture('en', '/app', { moduleMocks: { 'next/headers': { headers: async () => new Map([['x-site-locale', locale], ['x-site-path', '/app']]) } } });
    const { useI18n } = f.load('components/I18nProvider.jsx');
    const Phrase = () => React.createElement('p', null, `${useI18n().t(PHRASE)}|${useI18n().t('ui.language')}`);
    const page = await f.load('app/veyrnox/app/template.js').default({ children: React.createElement(Phrase) });
    return await work({ f, page });
  } finally {
    if (flag === undefined) delete process.env.LOCALES_ENABLED; else process.env.LOCALES_ENABLED = flag;
    if (before === undefined) delete globalThis.window; else globalThis.window = before;
  }
}

test('an English app page sends no app phrases in its HTML; another language still sends its own', async () => {
  const sent = await inLocale('en', ({ page }) => JSON.stringify(page.props.messages) ?? '');
  assert.equal(sent.length, 0, 'the props of a client component are written into every page');
  const sentInGerman = await inLocale('de', ({ page }) => page.props.messages);
  assert.equal(sentInGerman[PHRASE], german[PHRASE]);
});

for (const browser of [false, true]) test(`English app phrases are there ${browser ? 'in the browser, from its own script' : 'while the server draws the page'}`, async () => {
  const html = await inLocale('en', ({ f, page }) => f.render(page), { browser });
  assert.ok(html.includes(`<p>${english[PHRASE]}|Language</p>`), html.slice(-300));
});

test('every component under a provider shares one translator', () => {
  const f = fixture('de', '/pricing');
  const { useI18n } = f.load('components/I18nProvider.jsx');
  const seen = [];
  const Reader = () => { seen.push(useI18n()); return null; };
  f.render(React.createElement(React.Fragment, null, React.createElement(Reader), React.createElement(Reader)));
  assert.equal(seen.length, 2);
  assert.equal(seen[0], seen[1], 'merging the phrases once per component kept /app/use-cases from sending its first byte for over 7 s');
});
