import test from 'node:test';
import assert from 'node:assert/strict';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { renderScenario, scenarios } from './helpers/appI18nRound4.mjs';

const LABEL = 'app.chat.settings.requestFeature', NEW_TAB = 'app.chat.settings.newTab';
const settings = scenarios.find((scenario) => scenario.area === 'settings');
const boardLinks = (html) => (html.match(/<a\b.*?<\/a>/gs) || []).filter((link) => link.includes('featurebase'));

test('Settings has one Request a feature link, to the public board, in a safe new tab', async () => {
  const links = boardLinks(renderScenario(settings, 'en', await appMessagesFor('en')));
  assert.equal(links.length, 1);
  assert.match(links[0], /href="https:\/\/veyrnoxai\.featurebase\.app"/, 'the public board, never the owner dashboard');
  assert.match(links[0], /target="_blank"/);
  assert.match(links[0], /rel="noopener noreferrer"/);
  assert.match(links[0], /Request a feature/);
  assert.match(links[0], /class="[^"]*\bmin-h-12\b/, 'a 48px target');
  assert.match(links[0], /sr-only[^>]*>[^<]*opens in a new tab/, 'a screen reader hears that it leaves the page');
});

test('the Request a feature link is worded in every language', async () => {
  const english = await appMessagesFor('en');
  for (const { code } of LOCALES.map((locale) => (typeof locale === 'string' ? { code: locale } : locale))) {
    const messages = await appMessagesFor(code);
    for (const key of [LABEL, NEW_TAB]) {
      assert.ok(messages[key], `${code} ${key}`);
      if (code !== 'en') assert.notEqual(messages[key], english[key], `${code} ${key} is translated`);
    }
    assert.ok(boardLinks(renderScenario(settings, code, messages))[0].includes(messages[LABEL]), code);
  }
});
