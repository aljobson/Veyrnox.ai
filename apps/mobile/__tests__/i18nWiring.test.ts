import { LANGUAGES } from '../src/lib/language';
import { ACTIVE_LOCALES, WEB_CATALOGS, CATALOGS, applyDeviceLocale, createTranslator, getLocale, LOCALE_CODES } from '../src/lib/i18n';
import en from '../src/lib/i18n/messages/en';
import webKeys from '../src/lib/i18n/webKeys.json';

// The app has no Node type definitions (and takes no new dependency for a test), so the two Node pieces this file
// needs are declared here.
declare const require: (id: string) => any;
declare const __dirname: string;
const { readFileSync } = require('fs') as { readFileSync: (path: string, encoding: 'utf8') => string };
const join = (...parts: string[]): string => (require('path') as { join: (...p: string[]) => string }).join(...parts);

const root = join(__dirname, '..');
const repo = join(root, '..', '..');

const dirname = (path: string): string => (require('path') as { dirname: (p: string) => string }).dirname(path);

// The public site's catalog files are `export default { ... }` modules, optionally after data-only helper imports
// (`import { A, b as c } from '../x.mjs'`, as the shared Music MCP copy). The Publish composer's shared strings live in the
// signed-in app area; scripts/sync-web-i18n.mjs reads the same catalog files in the same order, with the same rules.
function readModule(path: string): Record<string, string> {
    const names: string[] = [];
    const values: unknown[] = [];
    // A whole catalog imported for spreading (`import en from '../en/smart-cut.mjs';` then `...en,`).
    // Some catalogs end `}; export default messages;` on one line.
    const source = readFileSync(path, 'utf8').replace(/\};[ \t]+(export default \w+;\s*)$/, '};\n$1').replace(/^import\s+(\w+)\s+from\s*'(\.{1,2}\/[^']+\.mjs)';[ \t]*\r?\n?/gm, (_match: string, name: string, spec: string) => {
        names.push(name);
        values.push(readModule(join(dirname(path), spec)));
        return '';
    }).replace(/^import\s*\{([^}]*)\}\s*from\s*'(\.{1,2}\/[^']+\.mjs)';[ \t]*\r?\n?/gm, (_match: string, list: string, spec: string) => {
        const body = readFileSync(join(dirname(path), spec), 'utf8');
        const exported = [...body.matchAll(/^export (?:const|function) (\w+)/gm)].map((m) => m[1]);
        const helper = new Function(`${body.replace(/^export (?=const|function)/gm, '')}\nreturn { ${exported.join(', ')} };`)() as Record<string, unknown>;
        for (const part of list.split(',').map((entry) => entry.trim()).filter(Boolean)) {
            const found = part.match(/^(\w+)(?:\s+as\s+(\w+))?$/);
            if (!found || !(found[1] in helper)) throw new Error(`${path}: cannot bind "${part}"`);
            names.push(found[2] ?? found[1]);
            values.push(helper[found[1]]);
        }
        return '';
    });
    return new Function(...names, source.replace(/^export (?:default\s+|const STUDIO_THREEDOT_APP = )/m, 'return '))(...values) as Record<string, string>;
}
function readWebCatalog(code: string): Record<string, string> {
    return {
        ...readModule(join(repo, 'lib', 'i18n', 'messages', `${code}.mjs`)),
        ...(code === 'en' ? readModule(join(repo, 'lib', 'i18n', 'messages', 'app', 'studiothreedot.mjs')) : {}),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'create-studio.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'create-one-screen.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'create-character.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'publish-composer.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'create-sources.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'data-errors.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'create.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'account-mfa.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'music-video.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'music-suno.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'account.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'publish.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'publish-team.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'publish-contact-profile.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'publish-contact-import.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'review-fixes.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'publish-analytics.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'publish-autolists.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'publish-ads.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'publish-workflows.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'publish-inbox.mjs')),
        // Smart Cut locale modules spread the English-first catalog and override what they translate.
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'smart-cut.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'editor-sheet.mjs')),
        ...readModule(join(repo, 'lib', 'i18n', 'messages', 'app', code, 'seedance25.mjs')),
    };
}

const SCOPE = [
    'src/app/sign-in.tsx',
    'src/app/email.tsx',
    'src/app/(app)/(tabs)/index.tsx',
    'src/app/(app)/(tabs)/create.tsx',
    'src/components/create/CreateForm.tsx',
    'src/app/(app)/job/[id].tsx',
    'src/app/(app)/(tabs)/library.tsx',
    'src/components/library/LibraryRow.tsx',
    'src/app/(app)/account.tsx',
    'src/app/(app)/credits.tsx',
    'src/lib/auth/emailForm.ts',
];
const source = (file: string) => readFileSync(join(root, file), 'utf8');
const slots = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('every key a screen asks for exists in the English catalog', () => {
    test.each(SCOPE)('%s', (file) => {
        const text = source(file);
        const asked = [...text.matchAll(/\b(?:t|plural)\(\s*['`]([A-Za-z0-9_.]+)['`]/g)].map((m) => ({ key: m[1], plural: /plural\(\s*['`]$/.test(text.slice(0, (m.index ?? 0) + m[0].length - m[1].length - 1)) }));
        const catalog = en as Record<string, string>;
        for (const { key, plural } of asked) {
            if (plural) expect(`${key}.other` in catalog).toBe(true);
            else expect(key in catalog).toBe(true);
        }
    });

    test('keys named in lookup tables are in the catalog too', () => {
        const catalog = en as Record<string, string>;
        const tables = SCOPE.flatMap((f) => [...source(f).matchAll(/'((?:library|job|email\.err|form|model\.media)\.[A-Za-z_.]+)'/g)].map((m) => m[1] as string));
        // A plural base ('form.costs') is present as its '.other' form.
        for (const key of tables) expect(key in catalog || `${key}.other` in catalog).toBe(true);
    });
});

describe('strings shared with the public site keep its key and its exact English', () => {
    const web = readWebCatalog('en');
    test.each(webKeys)('%s', (key) => {
        expect((en as Record<string, string>)[key]).toBe(web[key]);
    });
});

describe('the generated language catalogs are the site translations, verbatim', () => {
    const codes = LOCALE_CODES.filter((c) => c !== 'en');
    test.each(codes)('%s', (code) => {
        const own = WEB_CATALOGS[code] as Record<string, string>;
        const web = readWebCatalog(code);
        const english = en as Record<string, string>;
        for (const [key, value] of Object.entries(own)) {
            expect(webKeys).toContain(key);
            expect(value).toBe(web[key]);
            expect(slots(value)).toEqual(slots(english[key] ?? ''));
        }
        // Everything the site translates for these keys is carried over.
        expect(Object.keys(own).sort()).toEqual(webKeys.filter((k) => typeof web[k] === 'string').sort());
    });
});

describe('all complete languages use their app and website translations', () => {
    test('all eleven languages are active in language-list order', () => {
        expect(ACTIVE_LOCALES).toEqual(LANGUAGES.map(language => language.code));
        expect(applyDeviceLocale()).toBe('en');
        expect(getLocale()).toBe('en');
    });
    test('an active language reads both website and app translations', () => {
        const es = createTranslator('es', CATALOGS);
        expect(es.t('label.Library')).toBe(readWebCatalog('es')['label.Library']);
        expect(es.t('home.chat')).toBe(CATALOGS.es!['home.chat']);
        expect(es.t('home.chat')).not.toBe(en['home.chat']);
        expect(es.plural('home.credits', 1)).toBe(CATALOGS.es!['home.credits.one'].replace('{count}', '1'));
        expect(es.plural('home.credits', 5)).toBe(CATALOGS.es!['home.credits.other'].replace('{count}', '5'));
    });
});

describe('no visible English is left hardcoded in the wired screens', () => {
    const screens = SCOPE.filter((f) => f.endsWith('.tsx'));
    test.each(screens)('%s', (file) => {
        // JSX text between tags that starts with a capital letter and reads as words; code and {expressions} are not text.
        const text = source(file).replace(/\/\/.*$/gm, '');
        const stray = [...text.matchAll(/>\s*([A-Z][a-z]+(?:\s+[A-Za-z][a-z']+)+[^<>{}\n]*)\s*</g)].map((m) => m[1]);
        expect(stray).toEqual([]);
    });
});

describe('the list for the localization process is current', () => {
    test('every app-only key in the English catalog is built into the in-memory localization list', () => {
        const { execFileSync } = require('child_process');
        const doc = execFileSync('node', ['--input-type=module', '-e',
            `import { buildAppOnlyRows, readEnglishCatalog } from './scripts/sync-web-i18n.mjs';
             import { readFileSync } from 'node:fs';
             const webKeys = JSON.parse(readFileSync('src/lib/i18n/webKeys.json', 'utf8'));
             console.log(buildAppOnlyRows(readEnglishCatalog(), webKeys).join('\\n'));`,
        ], { cwd: root, encoding: 'utf8' });
        for (const key of Object.keys(en)) if (!webKeys.includes(key)) expect(doc).toContain(`\`${key}\``);
    });
});

test('English values contain rendered punctuation, never HTML entities copied from JSX', () => {
    expect(Object.entries(en).filter(([, value]) => /&(apos|quot|amp|lt|gt|nbsp|#\d+);/.test(value))).toEqual([]);
});

describe('resend translations exist in English and every active locale', () => {
    const keys = ['resendEmail', 'resendIn', 'emailResent', 'resendLimit', 'changeAddress', 'resendReady', 'resendEmailTo'];
    test.each(LOCALE_CODES)('%s', locale => {
        for (const name of keys) {
            const key = `email.${name}`;
            const english = (en as Record<string, string>)[key];
            expect(typeof english).toBe('string');
            const value = CATALOGS[locale]![key];
            expect(typeof value).toBe('string');
            expect(slots(value!)).toEqual(slots(english!));
            expect(createTranslator(locale, CATALOGS).t(key, { seconds: 12, email: 'person@example.test' })).not.toBe(key);
        }
    });
});
