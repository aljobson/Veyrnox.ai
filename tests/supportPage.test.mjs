// The public support page: the address the App Store and Google Play listings give customers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fixture } from './helpers/publicSiteRender.mjs';
import { LOCALES, LOCALES_FLAG, isLocalizedPath, localizedHref } from '../lib/i18n/locales.mjs';
import { CATALOGS } from '../lib/i18n/catalogs.mjs';
import { ENTITY } from '../app/legal/_lib/entity.js';
import { MORE_FEATURES, SITE_PAGES } from '../app/veyrnox/_lib/tokens.js';

process.env[LOCALES_FLAG] = 'true';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

async function renderSupport(locale) {
  const page = fixture(locale, '/support');
  return page.render(await page.load('app/veyrnox/support/page.js').default());
}

test('a signed-out visitor sees the support address first, as an email link', async () => {
  const html = await renderSupport('en');
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  assert.match(main, new RegExp(`href="mailto:${ENTITY.supportEmail}"`));
  assert.ok(main.indexOf(ENTITY.supportEmail) < main.indexOf('<h2'), 'the address comes before the questions');
  assert.match(main, /Never send your password or card details/);
});

test('the support address is the one the phone app already uses', () => {
  assert.equal(ENTITY.supportEmail, 'support@veyrnox.ai');
  assert.match(read('apps/mobile/src/lib/account.ts'), /SUPPORT_EMAIL = 'support@veyrnox\.ai'/);
});

test('nothing a customer reads gives the old support address', () => {
  // git grep, because reading every file here takes far longer. --untracked also covers files not committed yet.
  const filesWith = (address) => {
    const search = spawnSync('git', ['grep', '--untracked', '-lF', address, '--',
      'app', 'lib', 'components', 'public/.well-known', 'apps/mobile/src', 'wrangler.jsonc'],
    { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
    assert.ok(search.status === 0 || search.status === 1, `git grep could not run: ${search.error?.message ?? search.stderr}`);
    return search.stdout.split('\n').filter(Boolean);
  };
  assert.ok(filesWith(ENTITY.supportEmail).includes('app/legal/_lib/entity.js'), 'the search finds the current address');
  assert.deepEqual(filesWith('support@veyrnox.com'), []);
});

test('each question links to the page that answers it', async () => {
  const html = await renderSupport('en');
  for (const href of ['/legal/refund', '/app/credits', '/app/account', '/app/account/report', '/guides']) {
    assert.ok(html.includes(`href="${href}"`), href);
  }
});

test('subscription help says store purchases are cancelled in the store', () => {
  for (const { code } of LOCALES) {
    const answer = CATALOGS[code]['support.plan.a'];
    assert.match(answer, /App Store/, code);
    assert.match(answer, /Google Play/, code);
  }
});

test('every language renders its own copy and keeps the address', async () => {
  const english = CATALOGS.en['support.lead'];
  for (const { code } of LOCALES) {
    const html = await renderSupport(code);
    assert.ok(html.includes(`mailto:${ENTITY.supportEmail}`), code);
    assert.doesNotMatch(html, />support\.[a-z.]+</, `${code} shows no raw key`);
    if (code !== 'en') assert.ok(!html.includes(english), `${code} is translated`);
  }
});

test('the page is reachable: route, sitemap, search, footer and language prefix', () => {
  const config = read('next.config.mjs');
  assert.match(config, /source: '\/support', destination: '\/veyrnox\/support'/);
  assert.match(config, /source: '\/veyrnox\/support', destination: '\/support', permanent: true/);
  assert.match(read('app/sitemap.js'), /page\('\/support'/);
  assert.match(read('public/llms.txt'), /https:\/\/veyrnox\.ai\/support/);
  assert.ok(SITE_PAGES.some((page) => page.href === '/support'));
  assert.ok(MORE_FEATURES.find(({ group }) => group === 'Company').items.some((item) => item.href === '/support'));
  assert.equal(isLocalizedPath('/support'), true);
  assert.equal(localizedHref('de', '/support'), '/de/support');
});
