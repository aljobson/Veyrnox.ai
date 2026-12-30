import ts from 'typescript';
declare const require: (id: string) => any;
declare const __dirname: string;
const fs = require('fs') as { readFileSync(p: string, encoding: string): string; readdirSync(p: string): string[]; existsSync(p: string): boolean };
const path = require('path') as { join(...parts: string[]): string; resolve(...parts: string[]): string };
import {
    ACCENTS,
    DEFAULT_APPEARANCE,
    TEXT_SCALE,
    TEXT_SIZES,
    TYPEFACES,
    THEME_PREFERENCES,
    needsReload,
    paletteForScheme,
    parseAccent,
    parseTextSize,
    parseThemePreference,
    parseTypeface,
    rampFor,
    resolveScheme,
    tokensForScheme,
    space,
    radius,
    type as legacyType,
} from '../src/theme';
import type { AppearanceSettings } from '../src/theme';
const root = path.join(__dirname, '..', 'src');
const migrated = [
    'app/(app)/pricing.tsx', 'app/(app)/developers.tsx',
    ...fs.readdirSync(path.join(root, 'components/credits')).map(name => `components/credits/${name}`),
    'app/(app)/analytics-consent.tsx',
    'app/(app)/privacy-choices.tsx',
    'components/AnalyticsChoices.tsx',
    'app/(app)/pricing.tsx', 'app/(app)/developers.tsx',
    ...fs.readdirSync(path.join(root, 'components/credits')).map(name => `components/credits/${name}`),
    'components/LanguageChoice.tsx',
    'components/LanguageGate.tsx',
    'app/(app)/language.tsx',
    'components/MenuDrawer.tsx',
    'app/(app)/(tabs)/editor.tsx',
    'app/(app)/(tabs)/publish.tsx',
    'app/(app)/account.tsx',
    ...fs.readdirSync(path.join(root, 'components/account')).filter(name => name !== 'shared.tsx').map(name => `components/account/${name}`),
    'app/(app)/legal/[doc].tsx',
    'components/InlineMedia.tsx',
    'components/ReviewMedia.tsx',
    'components/AddressText.tsx',
    'components/ComingToApp.tsx',
    'components/AiConsentHost.tsx',
    ...fs.readdirSync(path.join(root, 'components/legal')).map(name => `components/legal/${name}`),
    'app/sign-in.tsx',
    'app/email.tsx',
    ...['welcome', 'vibe', 'appearance'].map((name) => `app/(app)/${name}.tsx`),
    'app/(app)/(tabs)/index.tsx',
    'app/(app)/(tabs)/_layout.tsx',
    'components/HeaderChips.tsx',
    ...['(tabs)/create', 'job/[id]', '(tabs)/library', 'credits'].map(name => `app/(app)/${name}.tsx`),
    ...['FreeAllowanceCard', 'CameraPanel', 'CharacterPanel', 'CreateOptions', 'AttachFromDevice', 'SourcePicker', 'TemplateBanner', 'VeyCardPeek', 'JobProvenance', 'StemList', 'LibraryItem', 'StaleNote', 'EmptyState', 'OfflineBanner', 'ServiceBanner', 'LowBalanceNote'].map(name => `components/${name}.tsx`),
    ...fs.readdirSync(path.join(root, 'components/create')).map(name => `components/create/${name}`),
    ...fs.readdirSync(path.join(root, 'components/ui')).map((name) => `components/ui/${name}`),
    ...fs.readdirSync(path.join(root, 'components/home')).map((name) => `components/home/${name}`),
    'app/(app)/create/agent.tsx',
    ...fs.readdirSync(path.join(root, 'app/(app)/chat')).filter(name => name.endsWith('.tsx')).map(name => `app/(app)/chat/${name}`),
    ...fs.readdirSync(path.join(root, 'app/(app)/chat/persona')).map(name => `app/(app)/chat/persona/${name}`),
    ...fs.readdirSync(path.join(root, 'components/chat')).map(name => `components/chat/${name}`),
    ...fs.readdirSync(path.join(root, 'components/projects')).map(name => `components/projects/${name}`),
];
// Inspect parsed text, so comments are not icons and escaped string literals cannot bypass the guard.
const iconText = /[\u2190-\u21ff\u25a0-\u27bf\u2039\u203a]/u;
const heavyWeight = /['"]?fontWeight['"]?\s*:\s*(?:['"](?:800|900)['"]|(?:800|900)\b)/;
function textIcons(source: string): string[] {
    const file = ts.createSourceFile('fixture.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const found: string[] = [];
    function visit(node: ts.Node) {
        if ((ts.isStringLiteral(node) || ts.isJsxText(node) || ts.isTemplateLiteralToken(node)) && iconText.test(node.text)) found.push(node.text);
        ts.forEachChild(node, visit);
    }
    visit(file);
    return found;
}
test.each(["const kind = '▣'", "const kind = '♪'", "const star = '☆'", "const up = '↑'", "const down = '↓'", '<Text>›</Text>', '<Text>☐ ☑ ★ ▶ ↗ ‹</Text>', 'const escaped = "\\u2191"'])('rejects text icons: %s', source => {
    expect(textIcons(source).length).toBeGreaterThan(0);
});
test.each(["{ fontWeight: '800' }", '{ fontWeight: "900" }', '{ fontWeight: 800 }', '{ fontWeight: 900 }'])('rejects heavy weights: %s', source => {
    expect(source).toMatch(heavyWeight);
});
test('ordinary punctuation remains valid in JSX, strings and templates', () => {
    expect(textIcons('<Text>… – — “quotes” ‘quotes’ × creator’s</Text>; const s = "… – — × ’"; const t = `… ${n} —`;')).toEqual([]);
    expect(textIcons('// A → B is a comment\nconst value = "Words";')).toEqual([]);
    expect("{ fontWeight: '700' }").not.toMatch(heavyWeight);
});
// Every screen, not only the migrated ones: icons are Phosphor PNGs drawn with <Icon>, never characters typed into text.
// The exceptions are text, not icons: an arrow between two values in a sentence, and the Live Activity widgets, whose
// runtime draws text only and cannot load the PNG icons.
const glyphExceptions: Record<string, string[]> = {
    'components/GenerationEtaLiveActivity.tsx': ['✦', '✦ '],
    'components/smart-cut/SmartCutLiveActivity.tsx': ['✦', '✦ '],
    'components/developer/DeveloperWebhooks.tsx': [' → '],
    'lib/editorAgentPlan.ts': [' → '],
    'app/sign-in.tsx': ['✨', '✉️'],
};
// The owner chose the login screen by picture on 2026-12-12, with these five emoji. They are allowed in that one file only.
const LOGIN_EMOJI = ['📸', '🎬', '✨', '✉️', '🔑'];
// Only these exact five are taken out, each with its own invisible variation mark; anything else left over still fails.
const withoutOwnerEmoji = (file: string, source: string) =>
    file === 'app/sign-in.tsx' ? LOGIN_EMOJI.reduce((text, emoji) => text.split(emoji).join(''), source) : source;
const anyEmoji = /\p{Extended_Pictographic}/u;
test('the login screen keeps exactly the five emoji the owner chose', () => {
    const source = fs.readFileSync(path.join(root, 'app/sign-in.tsx'), 'utf8');
    for (const emoji of LOGIN_EMOJI) expect(source.split(emoji)).toHaveLength(2);
    expect(migrated).toContain('app/sign-in.tsx');
});
test('a sixth emoji on the login screen still fails', () => {
    const owner = LOGIN_EMOJI.map(emoji => `<Emoji>${emoji}</Emoji>`).join('');
    expect(withoutOwnerEmoji('app/sign-in.tsx', owner)).not.toMatch(anyEmoji);
    expect(textIcons(withoutOwnerEmoji('app/sign-in.tsx', owner))).toEqual([]);
    for (const extra of ['🎵', '✏️', '★', '✉']) {
        const left = withoutOwnerEmoji('app/sign-in.tsx', `${owner}<Emoji>${extra}</Emoji>`);
        expect(anyEmoji.test(left) || textIcons(left).length > 0).toBe(true);
    }
});
test.each(LOGIN_EMOJI)('%s in any other file still fails', emoji => {
    for (const file of migrated.filter(name => name !== 'app/sign-in.tsx')) expect(withoutOwnerEmoji(file, `<Text>${emoji}</Text>`)).toMatch(anyEmoji);
    expect(Object.entries(glyphExceptions).filter(([, texts]) => texts.includes(emoji)).map(([file]) => file).filter(file => file !== 'app/sign-in.tsx')).toEqual([]);
});
function sourceFiles(dir: string, base = ''): string[] {
    return fs.readdirSync(path.join(dir, base)).flatMap(name => {
        const rel = base ? `${base}/${name}` : name;
        if (/\.(tsx?|jsx?)$/.test(name)) return [rel];
        if (name.includes('.') || rel === 'lib/i18n/messages') return [];
        return sourceFiles(dir, rel);
    });
}
test('no screen draws an icon with a typed character', () => {
    const offenders = sourceFiles(root).flatMap(file => {
        const allowed = glyphExceptions[file] ?? [];
        return textIcons(fs.readFileSync(path.join(root, file), 'utf8')).filter(text => !allowed.includes(text)).map(text => `${file}: ${JSON.stringify(text)}`);
    });
    expect(offenders).toEqual([]);
});
test('every glyph exception still exists', () => {
    for (const [file, texts] of Object.entries(glyphExceptions)) expect(textIcons(fs.readFileSync(path.join(root, file), 'utf8'))).toEqual(expect.arrayContaining(texts));
});
test.each(migrated)('%s uses tokens, the ramp and real icons', (file) => {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    expect(source).not.toMatch(/#[\da-f]{3,8}\b|rgba?\(/i);
    expect(source).not.toMatch(heavyWeight);
    expect(textIcons(withoutOwnerEmoji(file, source))).toEqual([]);
    expect(source).not.toMatch(/fontSize\s*:\s*\d/);
    expect(withoutOwnerEmoji(file, source)).not.toMatch(anyEmoji);
    expect(source).not.toMatch(/textTransform\s*:\s*['"]uppercase['"]/);
    expect(source.split('\n').length).toBeLessThan(file.includes('components/ui') ? 250 : 500);
});
// ADR-0264: spacing is 2/4/8/12/16/20/24/32/40/56 and radii are 6/10/14/20/28/999 (zero is always allowed).
// Checked on the migrated files already on the scale; the rest of `migrated` joins as each one is brought over.
const onScale = [
    ...['index', 'create', 'editor', 'library', 'publish'].map(name => `app/(app)/(tabs)/${name}.tsx`),
    'app/(app)/account.tsx',
    ...['OfflineBanner', 'ServiceBanner', 'LowBalanceNote', 'LibraryItem'].map(name => `components/${name}.tsx`),
    ...['PresetCard', 'StartOption'].map(name => `components/home/${name}.tsx`),
    ...fs.readdirSync(path.join(root, 'components/ui')).map(name => `components/ui/${name}`),
];
const SPACE_STEPS = [0, 2, 4, 8, 12, 16, 20, 24, 32, 40, 56];
const RADIUS_STEPS = [0, 6, 10, 14, 20, 28, 999];
const sized = /\b(padding\w*|margin\w*|gap|rowGap|columnGap|border\w*Radius)['"]?\s*:\s*(-?\d+(?:\.\d+)?)/g;
function offScale(source: string): string[] {
    return [...source.matchAll(sized)]
        .filter(([, name, value]) => !(name.endsWith('Radius') ? RADIUS_STEPS : SPACE_STEPS).includes(Math.abs(Number(value))))
        .map(([whole]) => whole);
}
test.each(['{ gap: 6 }', '{ padding: 14 }', '{ paddingHorizontal: 10 }', '{ marginTop: -3 }', '{ rowGap: 18 }', '{ columnGap: 2.5 }', "{ 'marginBottom': 5 }", '{ borderRadius: 12 }', '{ borderTopLeftRadius: 8 }'])('rejects off-scale sizes: %s', source => {
    expect(offScale(source)).toHaveLength(1);
});
test('scale steps, zero, negatives of a step and token references remain valid', () => {
    expect(offScale('{ gap: 8, padding: 0, marginTop: -4, columnGap: ds.space.md, paddingBottom: 16 + LIST_END_PADDING, borderRadius: 999, borderTopLeftRadius: ds.radius.md, width: 42, minHeight: 82 }')).toEqual([]);
});
test.each(migrated.filter(file => onScale.includes(file)))('%s keeps spacing and radii on the scale', (file) => {
    expect(offScale(fs.readFileSync(path.join(root, file), 'utf8'))).toEqual([]);
});
test('every file checked for the scale is a migrated file', () => {
    expect(onScale.filter(file => !migrated.includes(file))).toEqual([]);
});
test('parsers accept only the enumerated choices, with defaults for invalid storage', () => {
    for (const [parser, options, fallback] of [
        [parseThemePreference, THEME_PREFERENCES, 'system'],
        [parseAccent, ACCENTS, 'mint'],
        [parseTypeface, TYPEFACES, 'studio'],
        [parseTextSize, TEXT_SIZES, 'm'],
    ] as const) {
        options.forEach((option) => expect(parser(option)).toBe(option));
        [null, undefined, '', '{}', 'LIGHT', 5].forEach((value) => expect(parser(value)).toBe(fallback));
    }
});
test('OLED changes only the specified dark surfaces and resolves native dark', () => {
    const oled = { ...DEFAULT_APPEARANCE, theme: 'oled' as const };
    const p = tokensForScheme('dark', oled);
    expect(resolveScheme('oled', 'light')).toBe('dark');
    expect(p).toMatchObject({ bg: '#000000', bgElevated1: '#0e0e10', bgElevated2: '#17171a', surface: '#1c1c1f', borderSubtle: '#222226' });
    expect(p.textPrimary).toBe(tokensForScheme('dark').textPrimary);
    expect(paletteForScheme('dark', oled).background).toBe('#000000');
});
test.each(ACCENTS)('legacy mapping follows %s', (accent) => {
    for (const scheme of ['light', 'dark'] as const) {
        const settings = { ...DEFAULT_APPEARANCE, accent },
            p = tokensForScheme(scheme, settings);
        expect(paletteForScheme(scheme, settings)).toEqual({
            background: p.bg,
            surface: p.bgElevated1,
            raised: p.bgElevated2,
            border: p.borderSubtle,
            borderStrong: p.borderStrong,
            text: p.textPrimary,
            body: p.textSecondary,
            muted: p.textTertiary,
            accent: p.accent,
            accentInk: p.onAccent,
            accentSoft: p.accentSubtle,
            money: p.warning,
            danger: p.danger,
        });
    }
});
const lum = (hex: string) =>
    [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
test.each(ACCENTS)('%s meets the agreed contrast thresholds', (accent) => {
    for (const scheme of ['light', 'dark'] as const) {
        const p = tokensForScheme(scheme, { ...DEFAULT_APPEARANCE, accent });
        expect(contrast(p.onAccent, p.accent)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.accent, p.bg)).toBeGreaterThanOrEqual(3);
        expect(contrast(p.textSecondary, p.bg)).toBeGreaterThanOrEqual(4.5);
    }
});
test.each(TEXT_SIZES)('the complete ramp scales with %s', (textSize) => {
    const normal = rampFor(DEFAULT_APPEARANCE),
        scaled = rampFor({ ...DEFAULT_APPEARANCE, textSize });
    for (const key of Object.keys(normal) as (keyof typeof normal)[]) {
        expect(scaled[key].fontSize).toBeCloseTo(normal[key].fontSize! * TEXT_SCALE[textSize]);
        expect(scaled[key].lineHeight).toBeCloseTo(normal[key].lineHeight! * TEXT_SCALE[textSize]);
    }
});
test('legacy size contracts remain exact', () => {
    expect(space).toEqual({ xs: 4, sm: 8, md: 12, lg: 16, xl: 24 });
    expect(radius).toEqual({ sm: 6, md: 10, lg: 12, pill: 999 });
    expect(legacyType).toEqual({
        caption: { fontSize: 12 },
        small: { fontSize: 13 },
        footnote: { fontSize: 14 },
        callout: { fontSize: 15 },
        body: { fontSize: 16 },
        titleLarge: { fontFamily: 'Archivo_700Bold', fontSize: 32 },
        label: { fontSize: 16, fontWeight: '600' },
    });
});
const settings = (value: Partial<AppearanceSettings>) => ({ ...DEFAULT_APPEARANCE, ...value });
test.each([
    [{}, { accent: 'iris' }, true],
    [{}, { typeface: 'editorial' }, true],
    [{}, { textSize: 'xl' }, true],
    [{ theme: 'dark' }, { theme: 'oled' }, true],
    [{ theme: 'oled' }, { theme: 'dark' }, true],
    [{ theme: 'oled' }, { theme: 'light' }, true],
    [{ theme: 'light' }, { theme: 'dark' }, false],
    [{ theme: 'dark' }, { theme: 'light' }, false],
    [{ theme: 'system' }, { theme: 'light' }, false],
    [{}, {}, false],
] as [Partial<AppearanceSettings>, Partial<AppearanceSettings>, boolean][])('transition %j → %j', (prev, next, reload) => {
    expect(needsReload(settings(prev), settings(next), 'ios')).toBe(reload);
    expect(needsReload(settings(prev), settings(next), 'android')).toBe(JSON.stringify(settings(prev)) !== JSON.stringify(settings(next)));
});
test('every registered icon file exists, including every host-prep icon', () => {
    const source = fs.readFileSync(path.join(root, 'lib/menuIcons.ts'), 'utf8');
    const paths = [...source.matchAll(/require\('([^']+)'\)/g)].map((match) => match[1]);
    expect(paths.length).toBeGreaterThanOrEqual(55);
    paths.forEach((file) => expect(fs.existsSync(path.resolve(root, 'lib', file))).toBe(true));
});

test.each(['light', 'dark', 'oled'] as const)('%s input boundaries and disabled labels meet 3:1', theme => {
    const p = tokensForScheme(theme === 'light' ? 'light' : 'dark', { ...DEFAULT_APPEARANCE, theme });
    for (const adjacent of [p.bg, p.bgElevated1, p.bgElevated2, p.surface, p.surfacePressed])
        expect(contrast(p.borderStrong, adjacent)).toBeGreaterThanOrEqual(3);
    expect(contrast(p.textTertiary, p.surface)).toBeGreaterThanOrEqual(3);
});

// Selected chip labels and outlines use textPrimary; check every adjacent surface,
// including the previously failing Light Mint combinations and OLED mode.
test.each(ACCENTS)('%s selected chip captions and outlines meet contrast on all surfaces', accent => {
    for (const theme of ['light', 'dark', 'oled'] as const) {
        const p = tokensForScheme(theme === 'light' ? 'light' : 'dark', { ...DEFAULT_APPEARANCE, theme, accent });
        for (const background of [p.bg, p.bgElevated1, p.bgElevated2, p.surface]) {
            const rgba = p.accentSubtle.match(/[\d.]+/g)!.map(Number);
            const selected = '#' + [1, 3, 5].map((offset, i) => Math.round(rgba[i] * rgba[3] + parseInt(background.slice(offset, offset + 2), 16) * (1 - rgba[3])).toString(16).padStart(2, '0')).join('');
            expect(contrast(p.textPrimary, background)).toBeGreaterThanOrEqual(4.5);
            expect(contrast(p.textPrimary, selected)).toBeGreaterThanOrEqual(4.5);
        }
    }
});
