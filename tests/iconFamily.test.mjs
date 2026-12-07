import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { PHOSPHOR } from '../app/veyrnox/_components/phosphorIcons.mjs';

// One icon family on the web: Phosphor regular, drawn by <Icon> from app/veyrnox/_components/phosphorIcons.mjs.
// A character typed in place of an icon (✓ ✕ ★ ✦ ▶ ▾) is drawn by whatever symbol font the device has, so its
// weight and centring vary and some become colour emoji. Text is read from the parsed source, so comments do not count.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ICON_TEXT = /[←-⇿■-➿‹›⧉⬢]/u;

// Text that is content rather than an icon, or a file another change owns. Each entry says why.
const EXCEPTIONS = [
  // Prompt templates and catalogue copy: words sent to a model or read as prose.
  [/^app\/veyrnox\/_lib\/\w*(Records|Expansion)\w*\.js$/, 'prompt template records'],
  [/^app\/veyrnox\/_lib\/tokens\.js$/, 'catalogue prose'],
  // Keyboard keys are named by their arrows; note names are written C♯.
  [/^app\/veyrnox\/_lib\/music\/beat\/beatShortcuts\.mjs$/, 'keyboard key names'],
  [/^app\/veyrnox\/_components\/editor\/ShortcutGuide\.js$/, 'keyboard key names'],
  [/^app\/veyrnox\/_components\/music\/MusicStudioMidi\.jsx$/, 'note names'],
  // The shape catalogue's thumbnails are the shapes a person adds to a video, not interface icons.
  [/^app\/veyrnox\/_components\/editor\/CatalogPanel\.js$/, 'shape thumbnails'],
  // Owned by the floating-chrome change; listed in the icon PR for that change.
  [/^app\/veyrnox\/_components\/MascotAssistant\.jsx$/, 'owned by the floating-chrome change'],
];

// An arrow written between two values in a sentence ("balance 23 → 13", "TEXT→VIDEO") is punctuation, not an icon.
// In these files only that arrow is allowed; any other icon character still fails.
const PROSE_ARROW_FILES = new Set([
  'app/veyrnox/_components/editor/TrackTimeline.js',
  'app/veyrnox/_components/music/MusicAddSectionDialog.jsx',
  'app/veyrnox/_components/music/MusicCoverDialog.jsx',
  'app/veyrnox/_components/music/MusicExtendDialog.jsx',
  'app/veyrnox/_components/music/MusicRemixDialog.jsx',
  'app/veyrnox/_components/music/MusicReplaceSectionDialog.jsx',
  'app/veyrnox/_components/music/MusicServerSongDetail.jsx',
  'app/veyrnox/_components/music/MusicStemDialog.jsx',
  'app/veyrnox/_components/music/MusicTargetStemDialog.jsx',
  'app/veyrnox/_components/music/MusicTrackAddDialog.jsx',
  'app/veyrnox/_components/music/beat/BeatAiActionSheet.jsx',
  'app/veyrnox/_components/music/beat/BeatMagicBar.jsx',
  'app/veyrnox/_lib/editorProject.mjs',
  'app/veyrnox/_lib/modelSummaries.js',
]);

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name.startsWith('.')) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(m?jsx?)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

function iconTexts(path) {
  const source = readFileSync(path, 'utf8');
  if (!ICON_TEXT.test(source)) return [];
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
  const found = [];
  (function visit(node) {
    const text = ts.isStringLiteral(node) || ts.isJsxText(node) || ts.isNoSubstitutionTemplateLiteral(node)
      || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) ? node.text : null;
    const proseArrow = PROSE_ARROW_FILES.has(relative(ROOT, path)) && !ICON_TEXT.test(text?.replaceAll('→', '') ?? '');
    if (text && ICON_TEXT.test(text) && !proseArrow) found.push(`${relative(ROOT, path)}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${JSON.stringify(text.trim().slice(0, 40))}`);
    ts.forEachChild(node, visit);
  })(file);
  return found;
}

test('no web screen draws an icon with a typed character', () => {
  const files = ['app', 'components'].flatMap((dir) => sourceFiles(join(ROOT, dir)))
    .filter((path) => !EXCEPTIONS.some(([pattern]) => pattern.test(relative(ROOT, path))));
  assert.deepEqual(files.flatMap(iconTexts), []);
});

test('the shared icon components draw Phosphor paths only, never a stroke of their own', () => {
  for (const file of ['app/veyrnox/_components/Icon.js', 'app/veyrnox/_components/NavBar.js', 'app/veyrnox/_components/music/MusicCreateIcon.jsx']) {
    assert.doesNotMatch(readFileSync(join(ROOT, file), 'utf8'), /strokeWidth|<path d="|stroke="currentColor"/, file);
  }
});

function nameMap(file, constant) {
  const source = readFileSync(join(ROOT, file), 'utf8');
  const start = source.indexOf(`const ${constant} = {`);
  return Object.fromEntries([...source.slice(start, source.indexOf('};', start)).matchAll(/(\w+): '(\w+)'/g)].map((match) => [match[1], match[2]]));
}

for (const [file, constant] of [['app/veyrnox/_components/NavBar.js', 'SIDE_ICONS'], ['app/veyrnox/_components/music/MusicCreateIcon.jsx', 'MUSIC_ICONS']]) {
  test(`${constant} names real Phosphor icons, one glyph per meaning`, () => {
    const map = nameMap(file, constant);
    assert.ok(Object.keys(map).length > 10);
    for (const [name, icon] of Object.entries(map)) assert.ok(PHOSPHOR[icon], `${name} -> ${icon}`);
    const glyphs = Object.values(map);
    assert.deepEqual(glyphs.filter((icon, index) => glyphs.indexOf(icon) !== index), []);
  });
}

test('every studio destination has a sidebar icon', () => {
  const navigation = readFileSync(join(ROOT, 'app/veyrnox/_lib/studioNavigation.js'), 'utf8');
  const map = nameMap('app/veyrnox/_components/NavBar.js', 'SIDE_ICONS');
  for (const [, icon] of navigation.matchAll(/icon: '(\w+)'/g)) assert.ok(map[icon], icon);
});

test('favourites and the home FAQ never regain retired text icons in any locale', async () => {
  const { LOCALES } = await import('../lib/i18n/locales.mjs');
  for (const { code } of LOCALES) {
    const library = (await import(`../lib/i18n/messages/app/${code}/library.mjs`)).default;
    const home = (await import(`../lib/i18n/messages/${code}.mjs`)).default;
    assert.doesNotMatch(library['app.library.favourites'], /[★◆]/u, code);
    assert.doesNotMatch(home['home.faq.1.a'], /[★◆]/u, code);
  }
  assert.match(readFileSync('app/veyrnox/app/library/page.js', 'utf8'), /<Icon name="star"[^>]*\/>\{t\("app.library.favourites"\)\}/);
});
