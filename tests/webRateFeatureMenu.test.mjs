import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { messagesFor } from '../lib/i18n/catalogs.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';
import { FEATURE_BOARD, feedbackLinks, storeListingUrl } from '../app/veyrnox/_lib/feedbackLinks.mjs';

// Comments are stripped so a test passes on the markup, not on its explanation.
const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  .replace(/^\s*\/\/.*$/gm, '');
const APPLE = 'https://apps.apple.com/app/veyrnox/id1234567890';

test('only an https App Store or Google Play listing counts as a store link', () => {
  assert.equal(storeListingUrl(APPLE), APPLE);
  assert.equal(storeListingUrl(' https://play.google.com/store/apps/details?id=ai.example '), 'https://play.google.com/store/apps/details?id=ai.example');
  for (const bad of [undefined, null, '', '  ', 'not a url', 'http://apps.apple.com/app/id1', 'https://apps.apple.com.evil.test/app',
    'https://example.com/rate', 'javascript:alert(1)', 'https://user:pw@apps.apple.com/app/id1', 6824181474]) {
    assert.equal(storeListingUrl(bad), null, String(bad));
  }
});

test('Rate the app is hidden with no configured store listing; Request a feature always shows', () => {
  assert.deepEqual(feedbackLinks(null), [{ key: 'feature', href: FEATURE_BOARD }]);
  assert.deepEqual(feedbackLinks('https://example.com/rate').map((l) => l.key), ['feature']);
  // No listing is configured in this build, and none is derived from the app id.
  assert.equal(process.env.NEXT_PUBLIC_APP_STORE_URL ?? null, null);
  assert.deepEqual(feedbackLinks().map((l) => l.key), ['feature']);
});

test('with a configured listing, Rate the app comes first and opens that listing', () => {
  assert.deepEqual(feedbackLinks(APPLE), [
    { key: 'rate', href: APPLE },
    { key: 'feature', href: FEATURE_BOARD },
  ]);
});

test('the feature request reuses the existing public feature board', () => {
  assert.equal(FEATURE_BOARD, 'https://veyrnoxai.featurebase.app');
  const settings = source('app/veyrnox/_components/chat/SettingsPanel.js');
  assert.match(settings, /import \{ FEATURE_BOARD \} from '..\/..\/_lib\/feedbackLinks.mjs'/);
  assert.doesNotMatch(settings, /featurebase\.app/);
});

test('the desktop account menu lists both entries in a new tab, after the existing links', () => {
  const nav = source('app/veyrnox/_components/NavAuthButtons.js');
  assert.match(nav, /const ACCOUNT_LINKS = \[\n  \{ href: '\/app', label: 'Open Studio' \},\n  \{ href: '\/app\/credits', label: 'Credits' \},\n  \{ href: '\/app\/account', label: 'Account & security' \},\n\];/);
  const menu = nav.slice(nav.indexOf('if (account) {'), nav.indexOf('return (\n    <>'));
  const links = menu.indexOf('links.map'), feedback = menu.indexOf('feedbackLinks().map'), signOut = menu.indexOf("t('public.account.signOut')");
  assert.ok(links > 0 && feedback > links && signOut > feedback, 'between account links and sign out');
  const entry = menu.slice(feedback, signOut);
  assert.match(entry, /target="_blank"/);
  assert.match(entry, /rel="noopener noreferrer"/);
  assert.match(entry, /data-menu-feedback=\{l\.key\}/);
  assert.match(entry, /min-h-11/);
  assert.match(entry, /t\('public\.account\.newTab'\)/);
  assert.match(entry, /l\.key === 'rate' \? t\('public\.account\.rateApp'\) : t\('public\.account\.requestFeature'\)/);
  // Signed out shows only Log in and Sign up.
  assert.doesNotMatch(nav.slice(nav.indexOf('return (\n    <>')), /feedbackLinks/);
});

test('the phone menu shows both entries only when the studio nav has a signed-in account', () => {
  const mobile = source('app/veyrnox/_components/MobileMenu.js');
  assert.match(mobile, /languageMenu = false, feedback = false \}\)/);
  const at = mobile.indexOf('{feedback && feedbackLinks().map');
  assert.ok(at > 0 && at < mobile.indexOf('data-menu-contact'), 'before the contact row');
  const entry = mobile.slice(at, mobile.indexOf('data-menu-contact'));
  assert.match(entry, /target="_blank"/);
  assert.match(entry, /rel="noopener noreferrer"/);
  assert.match(entry, /onClick=\{closeMenu\}/);
  assert.match(entry, /l\.key === 'rate' \? t\('public\.account\.rateApp'\) : t\('public\.account\.requestFeature'\)/);
  const navBar = source('app/veyrnox/_components/NavBar.js');
  assert.equal(navBar.match(/feedback=\{Boolean\(account\)\}/g)?.length, 1, 'only the studio menu');
  const marketing = navBar.slice(0, navBar.indexOf('export function AppNav'));
  assert.doesNotMatch(marketing, /feedback=/);
});

test('every language names both entries, in plain words', () => {
  const en = messagesFor('en');
  assert.equal(en['public.account.rateApp'], 'Rate the app');
  assert.equal(en['public.account.requestFeature'], 'Request a feature');
  assert.equal(en['public.account.newTab'], '(opens in a new tab)');
  assert.equal(LOCALES.length, 11);
  for (const { code: locale } of LOCALES) {
    const m = messagesFor(locale);
    for (const key of ['public.account.rateApp', 'public.account.requestFeature', 'public.account.newTab']) {
      assert.equal(typeof m[key], 'string', `${locale} ${key}`);
      assert.ok(m[key].trim(), `${locale} ${key}`);
      if (locale !== 'en') assert.notEqual(m[key], en[key], `${locale} ${key} is translated`);
    }
    assert.doesNotMatch(m['public.account.rateApp'] + m['public.account.requestFeature'], /\bMake\b/);
  }
});
