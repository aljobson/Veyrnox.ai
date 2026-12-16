// Owner product rule (MOB-CREATE-COPY-02): text people see says "Create", never "Make".
// This guard fails when any English text the app can show contains make, makes, making or made.
import { CATALOGS, LOCALE_CODES, chooseLocale, t } from '../src/lib/i18n';
import website from '../src/lib/i18n/messages/en';
import { PHONE_ENGLISH } from '../src/lib/i18n/phoneEnglish';
import webKeys from '../src/lib/i18n/webKeys.json';
import { CATALOG_ALLOWED, EXCLUDED_PATHS, SOURCE_ALLOWED } from './helpers/createNotMakeAllowlist';

declare const require: (id: string) => any;
declare const __dirname: string;
const fs = require('fs'), path = require('path');
let ts: any;
try { ts = require('typescript-legacy'); } catch { ts = require('typescript'); }

const FORBIDDEN = /\b(make|makes|making|made)\b/i;
const WHOLE_WORD = /^(make|makes|making|made)$/i;
const root = path.join(__dirname, '..', 'src');
const english = CATALOGS.en as Readonly<Record<string, string>>;

type Found = { file: string; text: string };

// A literal with no space is an id, a catalog key or a route, unless punctuation only wraps one forbidden word.
const looksShown = (text: string) => {
    const trimmed = text.trim();
    const unwrapped = trimmed.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
    return FORBIDDEN.test(trimmed) && (/\s/.test(trimmed) || WHOLE_WORD.test(unwrapped));
};

function sourceLiterals(file: string, source: string): string[] {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const found: string[] = [];
    // Never shown: a type (`'Make' | 'Edit'`), or a value only compared with (`state === 'made'`, `case 'made':`).
    const neverShown = (node: any) => ts.isLiteralTypeNode(node.parent) || ts.isCaseClause(node.parent)
        || (ts.isBinaryExpression(node.parent) && /^[!=]==?$/.test(node.parent.operatorToken.getText()));
    const visit = (node: any) => {
        if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
        // Regular expressions match what a person types; they are not string literals and are not read here.
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) { if (!neverShown(node)) found.push(node.text); }
        else if (ts.isJsxText(node)) found.push(node.text);
        else if (ts.isTemplateExpression(node)) found.push(node.head.text + node.templateSpans.map((span: any) => span.literal.text).join(' '));
        ts.forEachChild(node, visit);
    };
    visit(ast);
    return found;
}

function jsonStrings(value: unknown, out: string[] = []): string[] {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) value.forEach(item => jsonStrings(item, out));
    else if (value && typeof value === 'object') Object.values(value).forEach(item => jsonStrings(item, out));
    return out;
}

const excluded = (file: string) => EXCLUDED_PATHS.some(({ path: start }) => file.startsWith(start));
function walk(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry: any) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return walk(full);
        return /\.(tsx?|json)$/.test(entry.name) ? [full] : [];
    });
}

function hardcoded(): Found[] {
    const found: Found[] = [];
    for (const full of walk(root)) {
        const file = path.relative(root, full).split(path.sep).join('/');
        if (excluded(file)) continue;
        const source = fs.readFileSync(full, 'utf8');
        if (!FORBIDDEN.test(source)) continue;
        const texts = file.endsWith('.json') ? jsonStrings(JSON.parse(source)) : sourceLiterals(file, source);
        for (const text of texts) {
            if (!looksShown(text) || Object.hasOwn(english, text)) continue;
            found.push({ file, text: text.trim() });
        }
    }
    return found;
}

const matches = (entry: (typeof SOURCE_ALLOWED)[number], item: Found) => entry.file === item.file
    && ('is' in entry ? item.text === entry.is : item.text.includes(entry.has));
const sourceAllowed = (item: Found) => SOURCE_ALLOWED.some(entry => matches(entry, item));

test('no English catalog text says make, makes, making or made', () => {
    const found = Object.entries(english)
        .filter(([key, value]) => FORBIDDEN.test(value) && !Object.hasOwn(CATALOG_ALLOWED, key))
        .map(([key, value]) => `${key}: ${value}`);
    expect(found).toEqual([]);
});

test('no English text written in the code or its data files says make, makes, making or made', () => {
    expect(hardcoded().filter(item => !sourceAllowed(item)).map(item => `${item.file}: ${item.text.slice(0, 160)}`)).toEqual([]);
});

test('every allowed exception is still needed and has a reason', () => {
    const staleKeys = Object.keys(CATALOG_ALLOWED).filter(key => !FORBIDDEN.test(english[key] ?? ''));
    const all = hardcoded();
    const staleSources = SOURCE_ALLOWED.filter(entry => !all.some(item => matches(entry, item)))
        .map(entry => `${entry.file}: ${'is' in entry ? entry.is : entry.has}`);
    const stalePaths = EXCLUDED_PATHS.filter(({ path: start }) => !fs.existsSync(path.join(root, start))).map(entry => entry.path);
    const noReason = [...Object.values(CATALOG_ALLOWED), ...SOURCE_ALLOWED.map(entry => entry.reason), ...EXCLUDED_PATHS.map(entry => entry.reason)]
        .filter(reason => reason.trim().length < 20);
    expect({ staleKeys, staleSources, stalePaths, noReason }).toEqual({ staleKeys: [], staleSources: [], stalePaths: [], noReason: [] });
});

// Website text the phone may not edit in place (shared keys, generated help guides) gets phone wording instead.
describe('phone wording for website text', () => {
    const catalog = website as Readonly<Record<string, string>>;
    const slots = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join();
    afterEach(() => { chooseLocale('en'); });

    test('each entry replaces pinned website wording that still says make, and keeps its placeholders', () => {
        const problems = Object.entries(PHONE_ENGLISH).flatMap(([key, text]) => [
            (webKeys as string[]).includes(key) || key.startsWith('helpGuides.content.') ? '' : `${key}: hand-owned English is edited in messages/en, not here`,
            FORBIDDEN.test(catalog[key] ?? '') ? '' : `${key}: the website wording no longer says make; delete this entry`,
            FORBIDDEN.test(text) ? `${key}: the phone wording says make` : '',
            slots(text) === slots(catalog[key] ?? '') ? '' : `${key}: the placeholders differ from the website wording`,
        ].filter(Boolean));
        expect(problems).toEqual([]);
    });

    test('the app shows the phone wording in English', () => {
        chooseLocale('en');
        for (const [key, text] of Object.entries(PHONE_ENGLISH)) expect(t(key)).toBe(text);
    });

    // A4: another language keeps its translations; only literal English left in it is held to the rule.
    test.each(LOCALE_CODES.filter(code => code !== 'en'))('%s shows no English text that says make', code => {
        const shown = CATALOGS[code] as Readonly<Record<string, string>>;
        const found = Object.entries(shown)
            // "Make-up" is the German noun, not English.
            .filter(([key, value]) => FORBIDDEN.test(value.replace(/Make-up/g, '')) && !Object.hasOwn(CATALOG_ALLOWED, key))
            .map(([key, value]) => `${key}: ${value}`);
        expect(found).toEqual([]);
    });
});

test.each([
    'Make an image', 'It makes a video', 'Still making it', 'How this was made', 'MADE FOR YOU', 'Make',
    'Make!', 'Making…', 'Made.', '“Makes”',
])('the guard catches "%s"', text => expect(looksShown(text)).toBe(true));

test.each([
    'Create an image', 'chat.make.title', 'make-clip', 'Maker', 'remake', 'makeup', 'Madeira',
])('the guard accepts "%s"', text => expect(looksShown(text)).toBe(false));
