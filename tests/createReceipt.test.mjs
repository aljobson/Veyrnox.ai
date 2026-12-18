import { readCreateSource } from './helpers/createSource.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { CREATE_ARTWORK } from '../app/veyrnox/_lib/createArtwork.mjs';
import { faqAnswerKey, priceWordingKey } from '../lib/i18n/priceWordingKeys.mjs';
import { faqCopyKey, priceCopyKey } from '../lib/i18n/serverPriceWording.js';
import { hookHarness, nodes } from './helpers/editorRoundHarness.mjs';

const LOCALES = ['ar', 'de', 'en', 'es', 'fr', 'hi', 'ja', 'ko', 'pt', 'ru', 'zh'];
const source = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const i18n = { '../_lib/createArtwork.mjs': { CREATE_ARTWORK }, '../../../components/I18nProvider': { useI18n: () => ({ t: (key, values) => [key, values?.model].filter(Boolean).join(' '), locale: 'en' }) } };
const load = (path, names) => { const h = hookHarness(); return { h, ...h.load(path, i18n, names) }; };

test('artwork follows the kind and there is none for audio', () => {
  const { h, CreateArtwork, hasCreateArtwork } = load('app/veyrnox/_components/CreateArtwork.js', ['CreateArtwork', 'hasCreateArtwork']);
  for (const kind of ['image', 'video']) {
    const tree = nodes(h.render(CreateArtwork, { kind }));
    const src = tree.find(n => n.type === 'img').props.src;
    const model = kind === 'image' ? 'Nano Banana Pro' : 'Veo 3.1 Fast';
    assert.equal(tree.find(n => n.type === 'figcaption').props.children, `app.create.receipt.artwork ${model}`, 'the caption names the model that made it');
    assert.ok(source('apps/mobile/src/components/create/CreateArtwork.tsx').includes(`first-run-${kind}.webp'), model: '${model}'`));
    assert.equal(src, `/examples/first-run-${kind}.webp`);
    assert.ok(statSync(new URL(`../public${src}`, import.meta.url)).size < 300_000);
    assert.deepEqual(readFileSync(new URL(`../public${src}`, import.meta.url)), readFileSync(new URL(`../apps/mobile/assets/first-run/first-run-${kind}.webp`, import.meta.url)));
  }
  for (const kind of ['audio', undefined, 'toString']) {
    assert.equal(hasCreateArtwork(kind), false);
    assert.equal(h.render(CreateArtwork, { kind }), null);
  }
  h.dispose();
});

test('the receipt prints the given price once and the refund promise only when something can be refunded', () => {
  const { h, CreateReceipt } = load('app/veyrnox/_components/CreateReceipt.js', ['CreateReceipt']);
  const text = props => nodes(h.render(CreateReceipt, props)).map(n => n.props?.children);
  assert.equal(text({ item: 'Veo', price: '338 cr' }).filter(c => c === '338 cr').length, 1);
  assert.ok(text({ item: 'Veo', price: '338 cr' }).includes('app.create.receipt.refund'));
  assert.ok(!text({ item: 'Veo', price: 'Free', refund: false }).includes('app.create.receipt.refund'));
  assert.ok(text({ item: 'Veo', price: null }).includes('—'), 'an unknown price is never shown as zero');
  h.dispose();
});

test('neither new component computes a price', () => {
  for (const path of ['app/veyrnox/_components/CreateArtwork.js', 'app/veyrnox/_components/CreateReceipt.js', 'apps/mobile/src/components/create/PriceReceipt.tsx']) {
    assert.doesNotMatch(source(path), /clipCredits|estimateCredits|credits_5s|multiplier|gatewayFetch|fetch\(|credits \*/, path);
  }
});

test('the studio shows the catalog price once on the button in either experiment state', () => {
  const page = readCreateSource();
  assert.match(page, /const receiptLayout = useReceiptLayout\(\);/);
  assert.equal((page.match(/<PricedGenerateButton\b/g) || []).length, 1);
  assert.match(page, /price=\{offerNew \? null : model && catalogStatus === 'live' \? payable === 0 \? generationCostLabel\(0\) : creditLabel\(payable\)/);
  assert.doesNotMatch(page, /<CreateReceipt|app\.create\.totalCost/);
  assert.match(page, /const showArtwork = receiptLayout && !jobs\.length && !job && /, 'never over a job');
  assert.match(page, /model\?\.gated \? t\("app.create.premiumClosed"\) : t\("mobile.refund"\)/);
  assert.doesNotMatch(page, /app\.create\.noCharge|newNoCharge/, 'after a result the button shows no cost');
  assert.match(page, /ariaLabel=\{[^\n]*offerNew \? t\("app.create.newGeneration"\) : undefined/, 'the accessible name keeps the price');
  assert.match(source('app/veyrnox/_lib/useReceiptLayout.js'), /useReceiptLayout = useFirstRunEnabled/);
});

test('wording that places the price on the button has a receipt variant in every language', async () => {
  const on = { APP_RUNTIME_FLAGS: '{"firstRun":true}' };
  const before = process.env.APP_RUNTIME_FLAGS;
  try {
    delete process.env.APP_RUNTIME_FLAGS;
    assert.equal(priceCopyKey('pricing.lead'), 'pricing.lead');
    assert.equal(faqCopyKey(0), 'home.faq.0.a');
    process.env.APP_RUNTIME_FLAGS = on.APP_RUNTIME_FLAGS;
    assert.equal(priceCopyKey('pricing.lead'), 'pricing.lead.receipt');
    assert.deepEqual([0, 1, 2].map(faqCopyKey), ['home.faq.0.a.receipt', 'home.faq.1.a', 'home.faq.2.a.receipt']);
  } finally { if (before === undefined) delete process.env.APP_RUNTIME_FLAGS; else process.env.APP_RUNTIME_FLAGS = before; }
  assert.equal(priceWordingKey('x', false), 'x');
  assert.equal(faqAnswerKey(1, true), 'home.faq.1.a');
  for (const locale of LOCALES) {
    const site = (await import(`../lib/i18n/messages/${locale}.mjs`)).default;
    const meta = (await import(`../lib/i18n/messages/app/${locale}/meta.mjs`)).default;
    const create = (await import(`../lib/i18n/messages/app/${locale}/create.mjs`)).default;
    for (const key of ['home.ledger.a.body', 'home.faq.0.a', 'home.faq.2.a', 'pricing.lead']) {
      assert.ok(site[`${key}.receipt`] && site[`${key}.receipt`] !== site[key], `${locale} ${key}`);
    }
    assert.ok(meta['app.meta.create.description.receipt'] !== meta['app.meta.create.description'], locale);
    for (const key of ['title', 'artwork', 'refund']) assert.ok(create[`app.create.receipt.${key}`], `${locale} ${key}`);
    assert.match(create['app.create.receipt.artwork'], /\{model\}/, locale);
  }
});

test('every FAQ answer that places the price on the button is one with a receipt variant', async () => {
  const { FAQ } = await import('../app/veyrnox/_lib/tokens.js');
  const onButton = FAQ.flatMap((row, i) => /\bbutton\b/i.test(row.a) ? [i] : []);
  assert.deepEqual(onButton, [0, 2]);
  for (const i of onButton) assert.equal(faqAnswerKey(i, true), `home.faq.${i}.a.receipt`);
});

test('no page copy a person reads with the switch on still puts the price on the button', async () => {
  const siteKeys = ['footer.tagline', 'home.models.lead', 'models.lead'];
  for (const locale of LOCALES) {
    const site = (await import(`../lib/i18n/messages/${locale}.mjs`)).default;
    const credits = (await import(`../lib/i18n/messages/app/${locale}/credits-page.mjs`)).default;
    for (const key of siteKeys) assert.ok(site[`${key}.receipt`], `${locale} ${key}`);
    // The English footer already names the receipt.
    for (const key of siteKeys.slice(locale === 'en' ? 1 : 0)) assert.notEqual(site[`${key}.receipt`], site[key], `${locale} ${key}`);
    assert.ok(credits['app.credits.page.priceRule.receipt'] !== credits['app.credits.page.priceRule'] && credits['app.credits.page.priceRule.receipt'], locale);
    if (locale === 'en') for (const text of [...siteKeys.map(key => site[`${key}.receipt`]), credits['app.credits.page.priceRule.receipt']]) assert.doesNotMatch(text, /button\b(?!.*press)/i);
  }
  assert.match(source('app/veyrnox/_sections/footer.js'), /t\(priceCopyKey\('footer\.tagline'\)\)/);
  assert.match(source('app/veyrnox/_sections/showcase.js'), /t\(priceCopyKey\('home\.models\.lead'\), \{ total \}\)/);
  assert.match(source('app/veyrnox/models/page.js'), /t\(priceCopyKey\('models\.lead'\), \{ n: models\.length \}\)/);
  assert.match(source('app/veyrnox/app/credits/page.js'), /t\(priceWordingKey\("app\.credits\.page\.priceRule", receiptLayout\)\)/);
});

test('client files never ask the server for the wording, and the flag reaches every client that needs it', () => {
  for (const path of ['app/veyrnox/pricing/page.js', 'app/veyrnox/_components/SiteSearch.js']) {
    assert.match(source(path), /useReceiptLayout\(\)/, path);
    assert.doesNotMatch(source(path), /serverPriceWording|appRuntimeFlag/, `${path} runs in the browser, which has no runtime flags`);
  }
  for (const path of ['app/veyrnox/page.js', 'app/veyrnox/_sections/footer.js', 'app/veyrnox/app/create/layout.js']) {
    assert.doesNotMatch(source(path), /^['"]use client/m, path);
    assert.match(source(path), /serverPriceWording/, path);
  }
  assert.match(source('app/veyrnox/layout.js'), /<FirstRunFlagProvider enabled=\{appRuntimeFlag\('firstRun'\)\}>/);
});
