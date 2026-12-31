import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as React from 'react';
import ts from 'typescript';
import { fixture } from './helpers/publicSiteRender.mjs';
import { LEGAL_DOCUMENTS, legalDocument } from '../lib/i18n/legal/catalogs.mjs';
import { LOCALES, localeInfo, localizedHref, languageAlternates } from '../lib/i18n/locales.mjs';
import { BINDINGS, LEGAL_CHROME } from '../lib/i18n/legal/binding.mjs';
import { candidates } from '../scripts/audit-public-i18n.mjs';

// The catalog files name the object (`const messages = { ... }`) and export it by name, so the
// anonymous-default-export lint rule stays quiet; read the keys from that declaration.
const catalogKeys = tree => tree.statements
  .find(statement => ts.isVariableStatement(statement) && statement.declarationList.declarations.some(declaration => declaration.name.text === 'messages'))
  .declarationList.declarations[0].initializer.properties.map(property => property.name.text);

process.env.LOCALES_ENABLED = 'true';
const moduleMocks = { '../../veyrnox/layout': { __esModule: true, default: ({ children }) => React.createElement('div', { 'data-layout': 'legal' }, children) } };
const baseline = JSON.parse(readFileSync('tests/fixtures/legal-english-main.json', 'utf8'));
const slots = text => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort();
export const numbers = text => {
  const latin = text.replace(/[٠-٩०-९]/g, digit => String(digit.charCodeAt(0) - (digit >= '०' ? 0x0966 : 0x0660)));
  return (latin.match(/\d+(?:[.,]\d+|[ \u00a0\u202f\u066c]\d{3}(?!\d))*(?:%|\+)?/g) || [])
    .map(number => number.replace(/(?<=\d)[,. \u00a0\u202f\u066c](?=\d{3}(?:\D|$))/g, '')).sort();
};
const facts = text => text.match(/https?:\/\/[^\s<>]+|[\w.+-]+@[\w.-]+\.[a-z]+|\b(?:[a-z]+\.)+(?:org|uk|ai|com)\b/g) || [];
const escape = text => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;');
const periods = {
  en: ['one month', 'two further months'], es: ['un mes', 'dos meses adicionales'], zh: ['一个月', '两个月'], hi: ['एक माह', 'दो अतिरिक्त माह'],
  ar: ['شهر واحد', 'شهرين إضافيين'], fr: ['un mois', 'deux mois supplémentaires'], pt: ['um mês', 'dois meses adicionais'],
  ru: ['одного месяца', 'двух дополнительных месяцев'], ja: ['一か月', '二か月'], de: ['eines Monats', 'zwei weitere Monate'], ko: ['한 달', '두 달'],
};
const privacyPeriods = {
  en: ['seven days', 'three days'], es: ['siete días', 'tres días'], zh: ['七天', '三天'],
  hi: ['सात दिन', 'तीन दिन'], ar: ['سبعة أيام', 'ثلاثة أيام'], fr: ['sept jours', 'trois jours'],
  pt: ['sete dias', 'três dias'], ru: ['семи дней', 'трёх дней'], ja: ['七日間', '三日間'],
  de: ['sieben Tage', 'drei Tage'], ko: ['칠 일', '삼 일'],
};

test('numeric parity normalizes grouping and Arabic-Indic/Devanagari digits without merging decimal or section facts', () => {
  for (const grouped of ['2,000', '2.000', '2 000', '2\u00a0000', '2\u202f000', '2\u066c000', '٢٬٠٠٠', '२,०००']) {
    assert.deepEqual(numbers(grouped), ['2000'], grouped);
  }
  assert.deepEqual(numbers('3.1 14 20 10% $2.50'), ['10%', '14', '2.50', '20', '3.1']);
  assert.deepEqual(numbers('1,234,567'), ['1234567']);
  assert.notDeepEqual(numbers('2,000'), numbers('2'));
});

// No baseline-regeneration script is defined for legal-english-main.json. Keep its
// historical HTML/provenance intact. ADR-0317 permits only these added blocks and
// the two notice dates; existing text (including retention commitments) still pins.
// Higgsfield updates the privacy provider block and its notice date on 3 November;
// GDPR retains its ADR-0317 date. Copy changes bump dates, as in commits 20e0672c8 and 797884f91.
// 14 November: product naming (Veyrnox.ai) in privacy, terms and cinema-content bumps their dates.
// 30 November: chat messages go to third-party AI providers (b085, b086; ADR-0385). No supplier is named, as on 17 November.
// 30 November: account deletion removes Music content (b087; ADR-0111 amendment 4).
// 3 December: music-video briefs are screened before purchase (b088, b089; ADR-0381).
// 3 December: the signup grant is removed; Terms and Refund now describe paid-only generation.
// 12 December: section 3A of the Terms also describes yearly plans (b019, b020, b023, b024).
// 23 December: the Acceptable Use Policy allows labelled parody of public figures (b005, b011, b034-b041; ADR-0330 amendment 1).
// 26 December: referral rewards cover every payment for credits, not only the first pack (terms b014, refund b011, privacy b067; ADR-0411).
// 26 December: website page views may be counted in hourly totals (privacy b078, b090-b092; ADR-0321 amendment 1).
// 28 December: app purchase records go to the companies that process and measure app sales (privacy b078, b093, b094; ADR-0108 amendment 9). No supplier is named.
// 30 December: Credit Subscriptions also cover weekly plans, and plans bought in the app are stopped in the app store (terms b019-b021, b024; refund b013; ADR-0108 amendments 13 and 15).
// 30 December: Apple or Google handles refunds for purchases made in the app and our own refund steps are for website purchases (refund b009, b015, b020, b023, b033-b038; terms b023, b049; ADR-0108 amendment 18).
// 31 December: the Acceptable Use Policy describes templates that put a person from a photo into a video (aup b011; ADR-0351 amendment 25), and Terms and Refund say Cinema Pass is not on sale yet (terms b062, refund b039).
const amendments0317 = {
  terms: { keys: ['b062'], previousDate: '17 November 2026', currentDate: '31 December 2026' },
  refund: { keys: ['b033', 'b034', 'b035', 'b036', 'b037', 'b039'], previousDate: '17 November 2026', currentDate: '31 December 2026' },
  privacy: { keys: ['b077', 'b078', 'b080', 'b081', 'b082', 'b083', 'b084', 'b085', 'b086', 'b087', 'b088', 'b089', 'b090', 'b092', 'b094'], previousDate: '28 October 2026', currentDate: '28 December 2026' },
  gdpr: { keys: [], previousDate: '18 October 2026', currentDate: '17 November 2026' },
  aup: { keys: ['b034', 'b035', 'b036', 'b037', 'b038', 'b039', 'b040', 'b041'], previousDate: '7 November 2026', currentDate: '31 December 2026' },
};
for (const document of LEGAL_DOCUMENTS) {
  test(`${document}: preserves historical English render ${baseline.commit} outside ADR-0317 additions`, async () => {
    const amendment = amendments0317[document];
    let data = await legalDocument('en', document);
    // The paid-only and yearly-plan changes are intentional. Restore the old fixture copy only for
    // the historical-render comparison; the live catalogs and parity tests use the new text.
    const earlierCopy = {
      terms: {
        b007: 'One account per person. We may suspend accounts that abuse the free-credit grant.',
        b009: 'New accounts receive 10 free credits. Free credits have no cash value, cannot be withdrawn, are used before purchased credits, and expire 90 days after they are granted if unused.',
        b014: 'Referral rewards: if a friend joins through your referral link and buys their first credit pack, you may earn credits worth 10% of that pack, added to your balance 14 days after their purchase if it has not been refunded or disputed. Referral credits have no cash value, never expire and are never paid out as money. If that purchase is refunded or disputed after the reward was added, the reward is taken back, up to the purchased credits you still hold. Rewards are limited to 20 and 13,400 credits per calendar month, and we may withhold or reverse a reward for self-referral or abuse.',
        b019: 'A Credit Subscription supplies the number of Subscription Credits and charges the monthly USD price displayed when you subscribe, plus any tax shown at checkout. It renews automatically every month until you cancel.',
        b020: 'Subscription Credits are added only after each recurring payment is confirmed. They are used before Free Credits and Credit Pack credits, expire at the end of that paid cycle, and do not roll over. Cancelling renewal does not extend their expiry.',
        b021: 'You can stop renewal at any time from {inline1}. You will not be charged for another cycle, and the current paid cycle continues until its displayed end date.',
        b023: 'For the initial paid cycle, you may request a full cooling-off refund within 14 days only while none of that cycle’s Subscription Credits has been used. If any of those Credits has been used, you can still stop the next renewal. The server checks eligibility and the refund status is not complete until it is confirmed.',
        b024: 'Before checkout you must expressly accept the recurring price and interval, the number of Credits supplied after each confirmed payment, and the no-rollover expiry. The final price including tax is shown before payment.',
        b049: "If you cancel within 14 days of the first charge, the Pass ends immediately and the unused share of the current paid period is refunded to the original payment method. The page shows when this option is available and the refund is not complete until confirmed.",
      },
      refund: {
        b006: 'Free credits',
        b007: 'The 10 credits granted on sign-up have no cash value, are not refundable in money, and expire 90 days after they are granted if unused. Purchased credits never expire.',
        b011: 'If you joined through someone’s referral link, refunding your first credit pack also reverses the referral reward that purchase earned for them. It does not change your refund.',
        b013: 'You can stop renewal at any time from {inline1}. Your current Subscription Credits remain available only until the paid cycle ends; they do not roll over.',
        b009: "You can request a full refund of a credit pack within 14 days of purchase, as long as you have not generated anything since that purchase. Once you generate after buying, that purchase can no longer be refunded. Refunds go back to the original payment method, and the credits from that pack are removed from your balance.",
        b015: "Within 14 days of the initial subscription payment, you can request immediate cancellation and a full refund if none of that cycle’s Subscription Credits has been used. The cycle’s Credits are removed before the refund is sent to the original payment method.",
        b020: "For a refund request, contact support with your account email and the payment reference. Your statutory rights are not affected.",
        b023: "If you cancel within 14 days of the first charge, the Pass ends immediately and we refund the unused share of that paid period to the original payment method.",
        b032: 'Refund requests that indicate abuse of the free-credit grant or the service may be declined.',
      },
      privacy: {
        b067: 'If you join through someone’s referral link, we record which account referred yours. That person can see how many friends joined through their link and is never told who you are. If you buy a Credit Pack, they may earn Credits as described in the Terms; the reward is reversed if that purchase is refunded or disputed.',
      },
      aup: {
        b005: "Before you upload a photo, a video or a recording of a voice, you must either own it or have the permission of everyone identifiable in it. No real person’s face, body or voice may be used without their consent, and you must hold the rights to any brand, artwork or recording in it. By uploading a file or attaching it to a generation you confirm this, and we record that confirmation against the generation and your account. Confirming it falsely is a breach of these terms.",
        b011: "{inline1} Using a real person's face, body or voice to make them appear to say or do something they did not, including public figures. We do not offer face-swap or voice-cloning tools, and you may not use the tools we do offer to achieve that result.",
      },
    }[document];
    if (earlierCopy) {
      const referralKey = { terms: 'b014', refund: 'b011', privacy: 'b067' }[document];
      if (referralKey) assert.doesNotMatch(data.messages[referralKey], /first credit pack|\b10%|buy a credit pack/i, 'live referral wording covers every payment for credits');
      if (document === 'terms') assert.match(data.messages.b014, /pays for credits.*20 friends and 13,400 credits per calendar month/);
      if (document === 'terms' || document === 'refund') assert.doesNotMatch(data.messages[{ terms: 'b009', refund: 'b007' }[document]], /\b50\b/);
      data = { ...data, messages: { ...data.messages, ...earlierCopy } };
    }
    // ADR-0386 also raises the monthly referral reward cap stated in the terms.
    if (document === 'terms') {
      data = {...data,messages:{...data.messages,b014:data.messages.b014.replace('13,400','2,000')}};
    }
    const omitAdditions = blocks => blocks.filter(block => !amendment.keys.includes(block.key))
      .map(block => block.children ? { ...block, children: omitAdditions(block.children) } : block)
      .filter(block => !block.children || block.children.length);
    const f = fixture('en', `/legal/${document}`, { moduleMocks: {
      ...moduleMocks,
      '../../../lib/i18n/legal/catalogs.mjs': { legalDocument: async () => amendment
        ? { ...data, blocks: omitAdditions(data.blocks), updated: amendment.previousDate } : data },
    } });
    assert.equal(f.render(await f.load(`app/legal/${document}/page.js`).default()), baseline.documents[document]);
    if (amendment) {
      assert.equal(data.updated, amendment.currentDate);
      const actual = fixture('en', `/legal/${document}`, { moduleMocks });
      const html = actual.render(await actual.load(`app/legal/${document}/page.js`).default());
      const { LegalBlocks } = actual.load('app/legal/_lib/LegalDocument.js');
      const allBlocks = blocks => blocks.flatMap(block => [block, ...allBlocks(block.children || [])]);
      for (const key of amendment.keys) {
        const blocks = allBlocks(data.blocks).filter(block => block.key === key);
        assert.equal(blocks.length, 1, `${document}/${key}: one intentional addition`);
        assert.ok(html.includes(actual.render(React.createElement(LegalBlocks, { blocks, messages: data.messages, locale: 'en' }))), key);
      }
    }
  });
  test(`${document}: every language has identical keys, slots and English numeric/link facts`, async () => {
    const english = await legalDocument('en', document);
    for (const { code } of LOCALES) {
      assert.ok(existsSync(`lib/i18n/messages/legal/${code}/${document}.mjs`), `Missing ${code}/${document}`);
      const translated = await legalDocument(code, document);
      assert.deepEqual(Object.keys(translated.messages).sort(), Object.keys(english.messages).sort(), code);
      for (const [key, value] of Object.entries(english.messages)) {
        const other = translated.messages[key];
        assert.ok(other.trim(), `${code}/${key}`);
        assert.deepEqual(slots(other), slots(value), `${code}/${key} placeholders`);
        assert.deepEqual(numbers(other), numbers(value), `${code}/${key} numeric facts`);
        for (const fact of facts(value)) assert.ok(other.includes(fact), `${code}/${key}: ${fact}`);
      }
      if (document === 'gdpr') for (const period of periods[code]) assert.ok(translated.messages.b017.includes(period), `${code}: ${period}`);
      if (document === 'privacy') {
        const [, referral] = privacyPeriods[code];
        assert.ok(translated.messages.b065.includes(referral), `${code}: referral ${referral}`);
      }
    }
  });
}

for (const document of LEGAL_DOCUMENTS) for (const { code } of LOCALES.filter(item => item.code !== 'en')) {
  test(`${code}/${document}: translated render, English link, notice and metadata`, async () => {
    const f = fixture(code, `/legal/${document}`, { moduleMocks });
    const page = f.load(`app/legal/${document}/page.js`);
    const html = f.render(await page.default());
    assert.ok(html.includes(`data-legal-translation="${document}"`));
    assert.ok(html.includes(escape(LEGAL_CHROME[code].notice)));
    assert.ok(html.includes(`href="/legal/${document}" hrefLang="en"`));
    assert.ok(html.includes(`dir="${localeInfo(code).dir}"`));
    assert.ok(html.includes(`href="${localizedHref(code, '/legal/gdpr')}"`));
    // Shared inline structures must retain all original URL/email targets;
    // internal links gain only the visitor's supported language prefix.
    for (const [, target] of baseline.documents[document].matchAll(/href="([^"]+)"/g)) {
      assert.ok(html.includes(`href="${localizedHref(code, target)}"`), `${code}/${document}: ${target}`);
    }
    assert.doesNotMatch(html, /\{(?:inline\d+|name|office|email|privacyEmail|companyNo)\}/);
    const metadata = await page.generateMetadata();
    assert.equal(metadata.alternates.canonical, `/${code}/legal/${document}`);
    assert.deepEqual(metadata.alternates.languages, languageAlternates(`/legal/${document}`));
    assert.notEqual(metadata.title, (await legalDocument('en', document)).messages.title);
    if (code === 'ar') assert.match(html, /<bdi dir="ltr">17299951<\/bdi>/);
  });
}

// The word each language uses for a yearly plan, in the blocks of section 3A that name it.
const yearlyWords = { en: /yearly/, de: /jährlich|Jahres/, es: /anual/, fr: /annuel/, pt: /anual/, ru: /годов/, zh: /每年|年度/, ja: /年額/, ko: /연간/, hi: /वार्षिक/, ar: /السنوي/ };
// The word each language uses for a weekly plan.
const weeklyWords = { en: /weekly/i, de: /wöchentlich|Wochen/, es: /semanal/, fr: /hebdomadaire/, pt: /semanal/, ru: /недел/, zh: /每周|周度/, ja: /週額|毎週/, ko: /주간|매주/, hi: /साप्ताहिक/, ar: /الأسبوعي/ };
// b020: Credits last until the end of the weekly or monthly period they were added for.
const creditPeriod = { en: 'weekly or monthly period', de: 'wöchentlichen oder monatlichen Zeitraums', es: 'período semanal o mensual', fr: 'période hebdomadaire ou mensuelle', pt: 'período semanal ou mensal', ru: 'недельного или месячного периода', zh: '周度或月度周期', ja: '週単位または月単位の期間', ko: '주간 또는 월간 기간', hi: 'साप्ताहिक या मासिक अवधि', ar: 'الفترة الأسبوعية أو الشهرية' };
// b024: the number of Credits is given per week or month.
const eachPeriod = { en: 'each week or month', de: 'jede Woche oder jeden Monat', es: 'cada semana o cada mes', fr: 'chaque semaine ou chaque mois', pt: 'cada semana ou em cada mês', ru: 'каждую неделю или каждый месяц', zh: '每周或每月', ja: '毎週または毎月', ko: '매주 또는 매월', hi: 'हर सप्ताह या हर महीने', ar: 'كل أسبوع أو كل شهر' };
test('terms: section 3A describes weekly, monthly and yearly plans in every language', async () => {
  assert.deepEqual(Object.keys(yearlyWords).sort(), LOCALES.map(locale => locale.code).sort());
  for (const { code } of LOCALES) {
    const { messages } = await legalDocument(code, 'terms');
    for (const key of ['b019', 'b020', 'b023']) assert.match(messages[key], yearlyWords[code], `${code}/${key}`);
    for (const key of ['b019', 'b020']) assert.match(messages[key], weeklyWords[code], `${code}/${key}`);
    assert.ok(messages.b020.includes(creditPeriod[code]), `${code}/b020`);
    assert.ok(messages.b024.includes(eachPeriod[code]), `${code}/b024`);
  }
  const { messages } = await legalDocument('en', 'terms');
  assert.match(messages.b020, /the monthly number of Credits is added at the start of each month of that year/);
  assert.match(messages.b023, /On a yearly plan, this refunds the whole yearly payment\./);
  assert.match(messages.b019, /Weekly plans are sold only in our mobile app, not on our website\./);
  assert.match(messages.b020, /that week’s Subscription Credits are added once.*expire at the end of that week/);
});

test('terms and refund: a plan bought in the app is stopped in the app store, in every language', async () => {
  for (const { code } of LOCALES) for (const [document, key] of [['terms', 'b021'], ['refund', 'b013']]) {
    const text = (await legalDocument(code, document)).messages[key];
    for (const part of ['{inline1}', 'App Store', 'Google Play']) assert.ok(text.includes(part), `${code}/${document}: ${part}`);
  }
});

test('binding and chrome catalogs have identical keys/slots/numbers and no duplicates', () => {
  for (const [area, catalogs] of [['binding', BINDINGS], ['chrome', LEGAL_CHROME]]) for (const { code } of LOCALES) {
    assert.deepEqual(Object.keys(catalogs[code]).sort(), Object.keys(catalogs.en).sort());
    for (const [key, value] of Object.entries(catalogs.en)) {
      assert.deepEqual(slots(catalogs[code][key]), slots(value), `${code}/${area}/${key}`);
      assert.deepEqual(numbers(catalogs[code][key]), numbers(value), `${code}/${area}/${key}`);
    }
    const source = readFileSync(`lib/i18n/messages/legal/${code}/${area}.mjs`, 'utf8');
    const tree = ts.createSourceFile('catalog.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const keys = catalogKeys(tree);
    assert.equal(new Set(keys).size, keys.length);
    assert.ok(source.split('\n').length < 500);
  }
});

test('all document catalogs reject duplicate keys and stay within the area-file limit', () => {
  for (const document of LEGAL_DOCUMENTS) for (const { code } of LOCALES) {
    const source = readFileSync(`lib/i18n/messages/legal/${code}/${document}.mjs`, 'utf8');
    const tree = ts.createSourceFile('catalog.mjs', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const keys = catalogKeys(tree);
    assert.equal(new Set(keys).size, keys.length, `${code}/${document}: duplicate key`);
    assert.ok(source.split('\n').length < 500, `${code}/${document}: file length`);
  }
});

for (const locale of ['en', 'de', 'ja', 'ar']) test(`${locale}: BindingText preserves English element and checkbox identity/handler`, () => {
  let checked = false;
  const input = React.createElement('input', { type: 'checkbox', checked, onChange: event => { checked = event.target.checked; }, 'data-version': 'unchanged-version' });
  const english = React.createElement('span', { lang: 'en', dir: 'ltr' }, BINDINGS.en.pass);
  const f = fixture(locale, '/social-cinema/pass');
  const BindingText = f.load('components/BindingText.jsx').default;
  const html = f.render(React.createElement(BindingText, { id: 'pass' }, React.createElement('label', null, input, english)));
  assert.ok(html.includes(`<span lang="en" dir="ltr">${BINDINGS.en.pass}</span>`));
  assert.ok(html.includes('data-version="unchanged-version"'));
  input.props.onChange({ target: { checked: true } });
  assert.equal(checked, true);
  if (locale === 'en') {
    assert.equal(html, f.render(React.createElement('label', null, input, english)));
    assert.doesNotMatch(html, /data-binding-translation/);
  } else {
    assert.ok(html.includes('data-binding-translation="pass"'));
    assert.ok(html.includes(escape(LEGAL_CHROME[locale].notice)));
    assert.ok(html.includes(escape(LEGAL_CHROME[locale].agree)));
    assert.doesNotMatch(html.match(/<label[^>]*>(.*?)<\/label>/s)[1], /data-binding-translation/);
    const description = html.match(/aria-describedby="([^"]+)"/)[1];
    assert.ok(html.includes(`</label><span id="${description}"`));
    assert.ok(html.includes(`lang="${localeInfo(locale).hreflang}" dir="${localeInfo(locale).dir}"`));
    if (locale === 'ar') assert.match(html, /<bdi dir="ltr">14<\/bdi>/);
  }
});

test('audit refuses changed English, missing binding ids and unpaired English literals', () => {
  const file = 'app/veyrnox/social-cinema/pass/PassPanel.js';
  const source = readFileSync(file, 'utf8');
  assert.ok(candidates(file, source).some(row => row.kind === 'binding' && row.status === 'translated'));
  for (const changed of [source.replace('14 days', '15 days'), source.replace('id="pass"', 'id="unknown"'), '<span lang="en" dir="ltr">Missing translation</span>']) {
    assert.ok(candidates(file, changed).some(row => row.status === 'unresolved'));
  }
});

for (const locale of ['de', 'ja', 'ar']) test(`${locale}: actual Cinema Pass and subscription checkout show binding translation`, async () => {
  const { appMessagesFor } = await import('../lib/i18n/appMessages.mjs');
  const { scenarios, renderScenario } = await import('./helpers/appI18nRound3.mjs');
  const checkout = renderScenario(scenarios.find(scenario => scenario.area === 'billing'), locale, await appMessagesFor(locale));
  assert.match(checkout, /data-binding-translation="subscription"/);
  assert.match(checkout, /I agree to/);
  assert.match(checkout, /at \$10 plus applicable tax/);
  assert.match(checkout, /1200/);
  assert.ok(checkout.includes(escape(LEGAL_CHROME[locale].agree)));
  const file = 'app/veyrnox/social-cinema/pass/PassPanel.js';
  const f = fixture(locale, '/social-cinema/pass', { signedIn: true, states: {
    [file]: [[{ id: 'p', billing_interval: 'month', price_usd_cents: 500 }], 'version', null, '', false, true, false],
  }, expose: { [file]: ['Pass'] } });
  const pass = f.render(React.createElement(f.load(file).Pass, { salesOpen: true }));
  assert.match(pass, /data-binding-translation="pass"/);
  assert.ok(pass.includes(BINDINGS.en.pass));
  assert.ok(pass.includes(escape(LEGAL_CHROME[locale].notice)));
});

test('binding wrappers retain every baseline version identifier and gateway request', () => {
  const baseline = JSON.parse(readFileSync('tests/fixtures/legal-binding-contracts-main.json', 'utf8'));
  for (const [file, expected] of Object.entries(baseline)) {
    const source = readFileSync(file, 'utf8');
    const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
    const calls = [], versions = [];
    function visit(node) {
      if (ts.isCallExpression(node) && /^(?:gatewayFetch|fetch)$/.test(node.expression.getText(tree))) calls.push(node.getText(tree));
      if (ts.isVariableDeclaration(node) && /VERSION$/.test(node.name.getText(tree))) versions.push(node.getText(tree));
      ts.forEachChild(node, visit);
    }
    visit(tree);
    assert.deepEqual({ calls, versions }, expected, file);
  }
});

test('refund: Apple or Google handles refunds for purchases made in the app, in every language', async () => {
  for (const { code } of LOCALES) {
    const { messages, blocks } = await legalDocument(code, 'refund');
    for (const part of [/App Store/, /Google Play/, /Apple/, /Google(?! Play)/]) assert.match(messages.b034, part, `${code}/b034`);
    for (const part of ['reportaproblem.apple.com', 'Google Play']) assert.ok(messages.b035.includes(part), `${code}/b035: ${part}`);
    const keys = blocks.map(block => block.key);
    assert.equal(keys.indexOf('b033') + 2, keys.indexOf('b008'), `${code}: the section comes before the website refund steps`);
  }
});

const websitePurchases = { "en": "Website purchases: ", "de": "Käufe auf der Website: ", "es": "Compras en el sitio web: ", "fr": "Achats sur le site web : ", "pt": "Compras no site: ", "ru": "Покупки на сайте: ", "zh": "网站购买：", "ja": "ウェブサイトでの購入：", "ko": "웹사이트 구매: ", "hi": "वेबसाइट पर की गई खरीद: ", "ar": "المشتريات من الموقع الإلكتروني: " };
test('terms and refund: our own refund steps are for website purchases, in every language', async () => {
  for (const { code } of LOCALES) for (const [document, keys] of [['refund', ['b009', 'b015', 'b020', 'b023']], ['terms', ['b023', 'b049']]]) {
    const { messages } = await legalDocument(code, document);
    for (const key of keys) assert.ok(messages[key].startsWith(websitePurchases[code]), `${code}/${document}/${key}`);
  }
});
