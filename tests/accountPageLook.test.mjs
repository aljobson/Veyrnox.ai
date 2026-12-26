// The Account page reads like the phone app's: who you are first, then sections with icons and rows you can press.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { CATALOGS } from '../lib/i18n/catalogs.mjs';
import appEnglish from '../lib/i18n/messages/app/en.mjs';
import { fixture } from './helpers/publicSiteRender.mjs';

const PAGE = 'app/veyrnox/app/account/page.js';
const en = { ...CATALOGS.en, ...appEnglish };
const draw = (signedIn) => {
  const f = fixture('en', '/app/account', { signedIn, messages: en, states: { [PAGE]: [] } });
  return f.render(React.createElement(f.load(PAGE).default)).replaceAll('&amp;', '&');
};

test('the page opens with who is signed in and a way out', () => {
  const html = draw(true);
  const profile = html.slice(html.indexOf('data-testid="account-profile"'), html.indexOf(en['ui.themeAppearance']));
  assert.ok(html.includes('data-testid="account-profile"'));
  assert.ok(profile.includes(en['public.account.signOut']));
});

test('a signed-out visitor sees no profile card', () => {
  assert.doesNotMatch(draw(false), /account-profile/);
});

test('every section heading on the page has its own icon', () => {
  // A heading directly above a group of rows is a label: the rows carry the icons.
  const headings = [...draw(true).matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>(?!<p class="mb-3)/g)].map(([, body]) => body);
  assert.ok(headings.length >= 4, `${headings.length} headings`);
  const icons = headings.map((body) => body.match(/<svg aria-hidden="true"[\s\S]*?<path d="([^"]+)"/)?.[1]);
  assert.ok(icons.every(Boolean), 'a heading has no icon');
  assert.equal(new Set(icons).size, icons.length, 'two sections share an icon');
});

test('the places to go are full-width rows, not underlined words', () => {
  const html = draw(true);
  for (const href of ['/app/credits#credit-subscriptions', '/app/account/appeals', '/app/account/report', 'mailto:privacy@veyrnox.com?subject=Veyrnox.ai%20data%20export%20request', '/legal/privacy']) {
    const row = html.match(new RegExp(`<a[^>]*href="${href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>[\\s\\S]*?</a>`))?.[0];
    assert.ok(row, href);
    assert.match(row, /\bmin-h-13\b/, href);
    assert.equal(row.split('<svg').length - 1, 2, `${href}: an icon and an arrow`);
    assert.doesNotMatch(row, /\bunderline\b/, href);
  }
});
