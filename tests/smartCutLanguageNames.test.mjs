import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { localeTag } from '../lib/i18n/locales.mjs';

// Smart Cut crashed for every English user: localeTag('en') is undefined without a fallback,
// and new Intl.DisplayNames([undefined]) throws while the language picker renders.
test('English needs an explicit fallback for Intl.DisplayNames', () => {
  assert.throws(() => new Intl.DisplayNames([localeTag('en')], { type: 'language' }));
  assert.equal(new Intl.DisplayNames([localeTag('en', 'en')], { type: 'language' }).of('fr'), 'French');
});

for (const file of ['SmartCutPlanner', 'SmartCutAnalyse']) {
  test(`${file} gives its language names an English fallback`, () => {
    const src = readFileSync(new URL(`../app/veyrnox/_components/${file}.js`, import.meta.url), 'utf8');
    const calls = src.match(/Intl\.DisplayNames\(\[[^\]]*\]/g) || [];
    assert.ok(calls.length > 0);
    for (const c of calls) assert.match(c, /localeTag\(locale, 'en'\)/);
  });
}

test('no component builds DisplayNames from a bare localeTag', () => {
  for (const file of ['SmartCutPlanner', 'SmartCutAnalyse']) {
    const src = readFileSync(new URL(`../app/veyrnox/_components/${file}.js`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /DisplayNames\(\[localeTag\(locale\)\]/);
  }
});
