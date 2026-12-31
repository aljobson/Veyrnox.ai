import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { legalDocument } from '../lib/i18n/legal/catalogs.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const wrangler = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
// Production's settings come first in wrangler.jsonc; staging repeats the key further down.
function productionFlags(name) {
  const setting = wrangler.match(new RegExp(`"${name}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`));
  assert.ok(setting, `${name} not found in wrangler.jsonc`);
  return JSON.parse(JSON.parse(setting[1]));
}

// How each language said that we offer no face-swap tools.
const DENIALS = {
  en: /do not offer face-swap/i, ar: /لا نوفر أدوات تبديل الوجوه/, de: /keinen Gesichtstausch/, es: /No ofrecemos herramientas de intercambio de rostros/,
  fr: /ne proposons pas d’outils d’échange de visages/, hi: /चेहरा बदलने के उपकरण नहीं देते/, ja: /顔交換のツールを提供していません/, ko: /얼굴 교체 도구를 제공하지 않습니다/,
  pt: /Não disponibilizamos ferramentas de troca de rostos/, ru: /не предлагаем инструменты замены лиц/, zh: /不提供换脸工具/,
};
// How each language says that the person in the photo has agreed.
const AGREED = {
  en: /yourself or someone who has agreed/, ar: /شخص وافق على ذلك/, de: /Person, die zugestimmt hat/, es: /alguien que haya dado su consentimiento/,
  fr: /personne qui a donné son accord/, hi: /सहमति देने वाले व्यक्ति/, ja: /同意を得た人/, ko: /동의한 사람/, pt: /alguém que tenha concordado/, ru: /человека, давшего согласие/, zh: /已同意者/,
};

test('the Acceptable Use Policy describes the photo templates we offer, in every language', async () => {
  for (const { code } of LOCALES) {
    const { messages } = await legalDocument(code, 'aup');
    assert.doesNotMatch(messages.b011, DENIALS[code], `${code}: says we offer no face-swap tools`);
    assert.match(messages.b011, AGREED[code], `${code}: photo templates need agreement`);
  }
  const { messages } = await legalDocument('en', 'aup');
  assert.match(messages.b011, /Some templates put the person in a photo you upload into a video\. Use them only with a photo of yourself or someone who has agreed, and never to mislead anyone\./);
  assert.match(messages.b011, /The only other exception is the one below/);
});

test('the Terms and Refund Policy say Cinema Pass is not on sale exactly while production does not sell it', async () => {
  const onSale = productionFlags('CINEMA_RUNTIME_FLAGS').subscriptions === 'true';
  for (const [document, heading, notice] of [['terms', 'b045', 'b062'], ['refund', 'b021', 'b039']]) {
    for (const { code } of LOCALES) {
      const { blocks, messages } = await legalDocument(code, document);
      const next = blocks[blocks.findIndex(block => block.key === heading) + 1];
      assert.equal(next.key === notice, !onSale, `${code}/${document}: ${onSale ? 'Cinema Pass is on sale, so remove the notice' : 'the notice opens the Cinema Pass section'}`);
      if (!onSale) assert.match(messages[notice], /Cinema Pass/, `${code}/${document}`);
    }
  }
  if (!onSale) {
    const expected = 'Cinema Pass is not on sale yet. This section applies only if we start selling it.';
    assert.equal((await legalDocument('en', 'terms')).messages.b062, expected);
    assert.equal((await legalDocument('en', 'refund')).messages.b039, expected);
  }
});
