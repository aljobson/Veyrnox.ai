import { ACTIVE_LOCALES, APP_CATALOGS, CATALOGS, WEB_CATALOGS, LOCALE_CODES, createTranslator, fill, type LocaleCode } from '../src/lib/i18n';
import { LANGUAGES } from '../src/lib/language';
import en from '../src/lib/i18n/messages/en';
import webKeys from '../src/lib/i18n/webKeys.json';
import { PHONE_ENGLISH } from '../src/lib/i18n/phoneEnglish';
import { BINDING_ENGLISH_KEYS } from '../src/lib/i18n/binding';

declare const require: (id: string) => any;
const english: Record<string, string> = en;
const binding = new Set<string>(BINDING_ENGLISH_KEYS);
const appKeys = Object.keys(en).filter(key => !webKeys.includes(key));
const slots = (value: string) => (value.match(/\{\w+\}/g) ?? []).sort();
const complete = Object.entries(APP_CATALOGS) as [LocaleCode, Record<string, string>][];
const studioKeys = ['studio.eyebrow', 'studio.summary', 'studio.projectsBody', 'studio.beatsBody', 'tabs.studio'] as const;
// A suffix alone is not a plural family: share.review.one is an ordinary label.
const bases = Object.keys(en).filter(key => key.endsWith('.one') && Object.hasOwn(en, key.slice(0, -4) + '.other')).map(key => key.slice(0, -4));
const pluralBase = (key: string) => {
    const base = key.replace(/\.(zero|one|two|few|many|other)$/, '');
    return base !== key && bases.includes(base) ? base : null;
};
const sourceFor = (key: string) => english[key] ?? english[`${pluralBase(key)}.other`];

test('all eleven languages are enabled in LANGUAGES order with complete app catalogs', () => {
    expect(ACTIVE_LOCALES).toEqual(LANGUAGES.map(language => language.code));
    expect(ACTIVE_LOCALES).toEqual(['en', ...complete.map(([locale]) => locale)]);
});
test.each(complete)('%s owns all Studio directory copy without English fallback', (_locale, own) => {
    for (const key of studioKeys) expect(Object.hasOwn(own, key)).toBe(true);
});
test.each(complete)('%s names Clip Finder locally in its 720p blocker', (_locale, own) => {
    expect(own['editorClips.blocker.resolution']).toContain(own['editorClips.title']);
});
test.each(complete)('%s owns the approximate editor preview status', (_locale, own) => {
    expect(own['editor.previewApproximate']).toBeDefined();
    expect(own['editor.previewApproximate']).not.toBe(en['editor.previewApproximate']);
});
test('Studio summary only promises workspaces available in every build', () => {
    expect(en['studio.summary']).not.toMatch(/\bfilm\b/i);
});
test('Japanese omits all unused one forms but retains ordinary one labels', () => {
    const unused = Object.keys(APP_CATALOGS.de).filter(key => key.endsWith('.one') && pluralBase(key));
    expect(unused).toHaveLength(121);
    expect(Object.keys(APP_CATALOGS.ja).sort()).toEqual(Object.keys(APP_CATALOGS.de).filter(key => !unused.includes(key)).sort());
    expect(APP_CATALOGS.ja['share.review.one']).toBeDefined();
    expect(new Intl.PluralRules('ja').resolvedOptions().pluralCategories).toEqual(['other']);
});
test.each(complete)('%s covers English app keys, exact slots, equality exceptions and CLDR plurals', (locale, own) => {
    const allowed: Record<string, string> = require(`../src/lib/i18n/review/${locale}-equal.json`);
    const rules = new Intl.PluralRules(locale);
    const categories = rules.resolvedOptions().pluralCategories;
    const required = appKeys.filter(key => !pluralBase(key));
    for (const base of bases.filter(base => appKeys.includes(`${base}.other`))) {
        required.push(...categories.map(category => `${base}.${category}`));
    }
    expect(required.filter(key => !Object.hasOwn(own, key))).toEqual([]);
    expect(Object.keys(own).filter(key => webKeys.includes(key))).toEqual([]);
    expect(Object.keys(own).filter(key => pluralBase(key) && !categories.includes(key.split('.').at(-1) as Intl.LDMLPluralRule))).toEqual([]);
    expect(Object.keys(own).filter(key => !Object.hasOwn(en, key) && !(pluralBase(key) && categories.includes(key.split('.').at(-1) as Intl.LDMLPluralRule)))).toEqual([]);
    for (const [key, value] of Object.entries(own)) {
        const source = sourceFor(key);
        expect({ key, source: typeof source }).toEqual({ key, source: 'string' });
        expect(value.trim()).not.toBe('');
        expect({ key, slots: slots(value) }).toEqual({ key, slots: slots(source) });
        if (binding.has(key)) expect(value).toBe(source);
        else if (value === source) expect({ key, reason: (allowed[key]?.length ?? 0) > 15 }).toEqual({ key, reason: true });
    }
    for (const key of Object.keys(allowed)) {
        expect(binding.has(key)).toBe(false);
        expect(Object.hasOwn(own, key)).toBe(true);
        expect({ key, value: own[key] }).toEqual({ key, value: sourceFor(key) });
    }
    const tr = createTranslator(locale, { [locale]: own }); // no English fallback available
    for (const base of bases) {
        const merged = CATALOGS[locale]!;
        for (const category of categories) {
            expect({ base, category, present: Object.hasOwn(merged, `${base}.${category}`) }).toEqual({ base, category, present: true });
        }
        if (Object.hasOwn(own, `${base}.other`)) {
            const selected = new Set<string>();
            for (const count of [...Array.from({ length: 201 }, (_, i) => i), 0.1, 0.5, 1.5, 1_000_000]) {
                const category = rules.select(count);
                selected.add(category);
                expect(tr.plural(base, count)).toBe(fill(own[`${base}.${category}`], { count }, locale === 'ar'));
            }
            expect([...selected].sort()).toEqual([...categories].sort());
        }
    }
    for (const key of required) expect(tr.t(key)).toBe(own[key]);
    // Website text wins, except English the website never translated: that gets the phone's wording (phoneEnglish.ts).
    const shown = (key: string, value: string) => (value === english[key] ? PHONE_ENGLISH[key] : undefined) ?? value;
    for (const [key, value] of Object.entries(WEB_CATALOGS[locale]!)) expect(CATALOGS[locale]![key]).toBe(shown(key, value));
});
test.each(LOCALE_CODES)('%s binding keys always remain exact English', locale => {
    const tr = createTranslator(locale, CATALOGS);
    for (const key of BINDING_ENGLISH_KEYS) expect(tr.t(key)).toBe(en[key]);
});
test.each(complete)('%s expanded-copy review includes every string over 1.6x, including added plural forms', (locale) => {
    const rows = Object.entries(CATALOGS[locale]!).filter(([key, value]) => sourceFor(key) && [...value].length > [...sourceFor(key)].length * 1.6)
        .map(([key, value]) => ({ id: key, english: sourceFor(key), translation: value, ratio: Number(([...value].length / [...sourceFor(key)].length).toFixed(2)) }));
    expect(require(`../src/lib/i18n/review/${locale}-length.json`)).toEqual(rows);
});

// French/Portuguese fractions below two select singular; Russian fractions use секунды.
// Unit abbreviations avoid those inflections. Arabic ثانية already agrees with fractions.
test.each([
    ['ru', '{value} с'], ['fr', '{value} s'], ['pt', '{value} s'], ['ar', '{value} ثانية'],
    ['de', '{value} Sekunden'], ['es', '{value} segundos'], ['hi', '{value} सेकंड'],
    ['ja', '{value}秒'], ['ko', '{value}초'], ['zh', '{value}秒'], ['en', '{value} seconds'],
] as const)('%s freeze duration supports fractional seconds with the value slot intact', (locale, template) => {
    const key = 'editorTools.secondsValue', tr = createTranslator(locale, CATALOGS);
    expect(CATALOGS[locale]![key]).toBe(template);
    expect(slots(template)).toEqual(['{value}']);
    for (const seconds of [.1, .5, 1.5, 2.5, 13.3]) {
        const value = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(seconds);
        expect(tr.t(key, { value })).toBe(fill(template, { value }, locale === 'ar'));
    }
});


test('Portuguese dialogue copy uses the Brazilian catalog register', () => {
    expect(APP_CATALOGS.pt['dialogue.resetCast']).toBe('Redefinir vozes');
    expect(APP_CATALOGS.pt['dialogue.accepted']).toBe('Seu diálogo está na biblioteca.');
    expect(APP_CATALOGS.pt['dialogue.tooLong']).toBe('O roteiro completo deve ter no máximo 1000 caracteres.');
    expect(APP_CATALOGS.pt['dialogue.characters.other']).toBe('{count} de {max} caracteres');
    const copy = Object.entries(APP_CATALOGS.pt).filter(([key]) => key.startsWith('dialogue.')).map(([, value]) => value).join(' ');
    expect(copy).not.toMatch(/guião|Repor|carateres|hífenes/);
});
test('Korean shortened sound announcement preserves both name particle forms and slots', () => {
    const template = '{time}에 {name}을(를) 추가하고 동영상과 함께 끝나도록 줄였습니다.';
    expect(CATALOGS.ko!['editorAudioTools.addedTrimmed']).toBe(template);
    expect(slots(template)).toEqual(['{name}', '{time}']);
});
test('HSL labels include the channel in every catalog, and Tint differs from Hue in French and Portuguese', () => {
    for (const [locale, catalog] of [['en', english], ...complete] as [string, Record<string, string>][]) {
        for (const key of ['hue', 'saturation', 'luminance']) {
            expect(catalog[`editorLook.hsl.${key}`]).toContain('{channel}');
            expect(createTranslator(locale as LocaleCode, CATALOGS).t(`editorLook.hsl.${key}`, { channel: 'CHANNEL' })).toContain('CHANNEL');
        }
    }
    for (const locale of ['fr', 'pt'] as const) {
        expect(APP_CATALOGS[locale]['editorLook.parameter.tint']).not.toBe(APP_CATALOGS[locale]['editorLook.parameter.hue']);
    }
});
test.each([['es', 'Imagen'], ['fr', 'Image'], ['pt', 'Imagem'], ['ru', 'Изображение']])('background Image is capitalized in %s', (locale, label) => {
    expect(APP_CATALOGS[locale as keyof typeof APP_CATALOGS]['editorLook.background.image']).toBe(label);
});

test('French HSL labels avoid elision errors and Hindi hue uses रंगत', () => {
    const fr = createTranslator('fr', CATALOGS), hi = createTranslator('hi', CATALOGS);
    for (const [key, label] of [['hue', 'teinte'], ['saturation', 'saturation'], ['luminance', 'luminance']]) {
        expect(APP_CATALOGS.fr[`editorLook.hsl.${key}` as keyof typeof APP_CATALOGS.fr]).toBe(`{channel} : ${label}`);
        for (const channel of ['red', 'orange']) {
            expect(fr.t(`editorLook.hsl.${key}`, { channel: fr.t(`editorLook.channel.${channel}`) }))
                .toBe(`${fr.t(`editorLook.channel.${channel}`)} : ${label}`);
        }
    }
    expect(APP_CATALOGS.hi['editorLook.hsl.hue']).toBe('{channel} की रंगत');
    expect(hi.t('editorLook.hsl.hue', { channel: hi.t('editorLook.channel.red') })).toBe(`${hi.t('editorLook.channel.red')} की रंगत`);
});
