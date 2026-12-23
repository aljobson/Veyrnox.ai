import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { appStoreReviewUrl } from '../lib/appRating.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const LOCALES = ['en', 'ar', 'de', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];

test('the site and the phone app open the review page of the app that builds are submitted to', () => {
  const { ascAppId } = JSON.parse(read('apps/mobile/eas.json')).submit.production.ios;
  const url = `https://apps.apple.com/app/id${ascAppId}?action=write-review`;
  assert.equal(appStoreReviewUrl({ APP_RUNTIME_FLAGS: JSON.stringify({ appStoreId: String(ascAppId) }) }), url);
  assert.ok(read('apps/mobile/src/lib/account.ts').includes(`APP_STORE_REVIEW_URL = '${url}'`));
});

test('the site shows no link until the store page is live', () => {
  assert.equal(appStoreReviewUrl({}), null);
  assert.doesNotMatch(read('wrangler.jsonc'), /appStoreId/);
  const footer = read('app/veyrnox/_sections/footer.js');
  assert.match(footer, /const rateUrl = appStoreReviewUrl\(\);/);
  assert.match(footer, /\{rateUrl && col\.group === 'Company' \? <li data-footer-rate>/);
  assert.equal(footer.includes('apps.apple.com'), false);
});

test('every language names the link on the site and in the phone app', () => {
  for (const locale of LOCALES) {
    assert.match(read(`lib/i18n/messages/${locale}.mjs`), /^  'label\.Rate the app': '.+',$/m, locale);
    const phone = locale === 'en' ? 'apps/mobile/src/lib/i18n/messages/en/account.ts' : `apps/mobile/src/lib/i18n/messages/app/${locale}.ts`;
    assert.match(read(phone), /^ +["']account\.rateApp["']: ["'].+["'],$/m, locale);
  }
});
