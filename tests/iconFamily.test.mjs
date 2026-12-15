import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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

async function loadSharedIcon() {
  const source = readFileSync(join(ROOT, 'app/veyrnox/_components/Icon.js'), 'utf8');
  const { code } = transformSync(source, { loader: 'jsx', jsx: 'automatic', format: 'esm' });
  const wired = code
    .replace('"react/jsx-runtime"', `"${import.meta.resolve('react/jsx-runtime')}"`)
    .replace('"./phosphorIcons.mjs"', `"${new URL('../app/veyrnox/_components/phosphorIcons.mjs', import.meta.url).href}"`);
  return (await import(`data:text/javascript,${encodeURIComponent(wired)}`)).Icon;
}

function staticNameLiterals(node, out = []) {
  if (!node) return out;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    out.push(node.text);
  } else if (ts.isConditionalExpression(node)) {
    staticNameLiterals(node.whenTrue, out);
    staticNameLiterals(node.whenFalse, out);
  } else if (ts.isParenthesizedExpression(node)) {
    staticNameLiterals(node.expression, out);
  }
  return out;
}

test('Icon renders a valid non-empty Phosphor SVG for "slate"', async () => {
  assert.equal(typeof PHOSPHOR.slate, 'string');
  assert.ok(PHOSPHOR.slate.length > 0, 'PHOSPHOR.slate must be a non-empty SVG path');
  const Icon = await loadSharedIcon();
  const markup = renderToStaticMarkup(React.createElement(Icon, { name: 'slate', size: 20 }));
  assert.match(markup, /^<svg[^>]*viewBox="0 0 256 256"[^>]*width="20"[^>]*height="20"[^>]*><path d="M[^"]+"><\/path><\/svg>$/);
  assert.ok(markup.includes(`d="${PHOSPHOR.slate}"`));
});

test('every static <Icon name="..." /> usage in app/veyrnox/ maps to a defined PHOSPHOR icon', () => {
  const files = sourceFiles(join(ROOT, 'app/veyrnox'));
  const missing = [];
  let checked = 0;

  for (const filePath of files) {
    const source = readFileSync(filePath, 'utf8');
    if (!source.includes('Icon')) continue;
    const sf = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
    let localIconName = null;

    for (const stmt of sf.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
      const spec = stmt.moduleSpecifier.text;
      if (!/(?:^|\/)Icon(?:\.js)?$/.test(spec)) continue;
      const bindings = stmt.importClause?.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) continue;
      for (const el of bindings.elements) {
        const imported = el.propertyName ? el.propertyName.text : el.name.text;
        if (imported === 'Icon') localIconName = el.name.text;
      }
    }
    if (!localIconName) continue;

    (function visit(node) {
      if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node))
        && ts.isIdentifier(node.tagName)
        && node.tagName.text === localIconName) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        const nameAttr = node.attributes.properties.find(
          (prop) => ts.isJsxAttribute(prop) && prop.name.text === 'name',
        );
        if (nameAttr?.initializer && ts.isStringLiteral(nameAttr.initializer)) {
          checked++;
          const name = nameAttr.initializer.text;
          if (!PHOSPHOR[name]) missing.push(`${relative(ROOT, filePath)}:${line} name="${name}"`);
        } else if (nameAttr?.initializer && ts.isJsxExpression(nameAttr.initializer)) {
          const literals = staticNameLiterals(nameAttr.initializer.expression);
          for (const name of literals) {
            checked++;
            if (!PHOSPHOR[name]) missing.push(`${relative(ROOT, filePath)}:${line} name="${name}"`);
          }
        }
      }
      ts.forEachChild(node, visit);
    })(sf);
  }

  assert.ok(checked >= 150, `expected to audit >=150 static Icon usages, audited ${checked}`);
  assert.deepEqual(missing, []);
});
