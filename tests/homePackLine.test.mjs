import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cheapestPackPrice } from '../app/veyrnox/_lib/creditValue.js';
import { LOCALES } from '../lib/i18n/locales.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const PACKS = [{ credits: 5250, price_usd_cents: 4999 }, { credits: 1050, price_usd_cents: 999 }];

test('the home line quotes the cheapest live pack, whatever order the packs arrive in', () => {
  assert.equal(cheapestPackPrice(PACKS), '$9.99');
  assert.equal(cheapestPackPrice([...PACKS].reverse()), '$9.99');
  assert.equal(cheapestPackPrice([{ credits: 1000, price_usd_cents: 1000 }]), '$10.00');
});

test('with no readable pack price the line quotes none', () => {
  for (const packs of [[], undefined, [{ credits: 10, price_usd_cents: null }], [{ credits: 10, price_usd_cents: 0 }]]) {
    assert.equal(cheapestPackPrice(packs), null);
  }
});

test('every language has the line, with one place for the price and no price typed in', async () => {
  for (const { code } of LOCALES) {
    const { default: messages } = await import(`../lib/i18n/messages/${code}.mjs`);
    const line = messages['home.hero.packs'];
    assert.equal(line?.split('{price}').length, 2, `${code} needs {price} exactly once`);
    assert.doesNotMatch(line.replace('{price}', ''), /\d/, `${code} must not type a price`);
    assert.ok(messages['pricing.packs.lead'], `${code} needs the line shown when the price cannot be read`);
  }
});

test('the English line says it is packs that never expire, because plan credits do', async () => {
  const { default: en } = await import('../lib/i18n/messages/en.mjs');
  assert.match(en['home.hero.packs'], /^Credit packs from \{price\}\. They never\sexpire\./);
});

test('the line sits above the prompt box, links to prices, and falls back without a price', () => {
  const hero = read('app/veyrnox/_sections/hero.js');
  const line = hero.indexOf("t('home.hero.packs', { price: packPrice })");
  assert.ok(line > hero.indexOf("t('home.hero.lead')") && line < hero.indexOf('vx-prompt-ring'));
  assert.match(hero, /packPrice \? t\('home\.hero\.packs', \{ price: packPrice \}\) : t\('pricing\.packs\.lead'\)/);
  assert.match(read('app/veyrnox/page.js'), /<Hero models=\{catalog\} packPrice=\{cheapestPackPrice\(packs\)\} \/>/);
});

test('the Arabic line keeps the dollar sign on the left of the price', async () => {
  const { default: ar } = await import('../lib/i18n/messages/ar.mjs');
  assert.ok(ar['home.hero.packs'].includes('\u2066{price}\u2069'), 'the price needs its own left-to-right run');
});
