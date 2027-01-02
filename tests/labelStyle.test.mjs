// Section titles, field labels, kickers and chips use sentence case in the body
// font. The old look (capitals, wide letter spacing) reads as decoration and is
// slow to read, so it stays only in the short named lists below.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';

const files = dir => readdirSync(dir, { recursive: true }).map(name => `${dir}/${name}`)
  .filter(path => /\.(js|jsx|mjs)$/.test(path) && !/\/admin(\/|[A-Z])/.test(path));
const customerFiles = [...files('app'), ...files('components')];

// Live status, artwork and codes that a person types. Number = class strings in that file.
const KEPT_CLASSES = {
  'app/veyrnox/_components/GenerationStatusBar.js': 2, // running status
  'app/veyrnox/_components/SmartCutBatchQueue.js': 1, // status of each queued cut
  'app/veyrnox/_components/StudioJobGrid.js': 1, // job status
  'app/veyrnox/_components/TemplateArtwork.js': 3, // artwork
  'app/veyrnox/_components/TemplateGenerate.js': 1, // job status
  'app/veyrnox/_components/TemplateRunResult.js': 1, // job status
  'app/veyrnox/_components/chat/MediaCanvas.js': 1, // job status
  'app/veyrnox/_components/editor/ServerRenderPanel.js': 2, // render status
  'app/veyrnox/_components/music/MusicCandidateProgress.jsx': 2, // running status
  'app/veyrnox/_components/music/MusicCreateResults.jsx': 1, // job status
  'app/veyrnox/_components/music/MusicSourceUploadPanel.jsx': 3, // upload status
  'app/veyrnox/app/create/CreateResults.js': 2, // job status
  'app/veyrnox/app/performance/PerformanceStudioClient.js': 1, // job status
  'app/veyrnox/app/publish/ApprovalRequests.js': 1, // request status
  'app/veyrnox/app/publish/DeviceUploads.js': 3, // upload status
  'app/veyrnox/app/publish/ads/page.js': 1, // currency code box
  'app/veyrnox/app/publish/commerce/page.js': 1, // currency code box
  'app/veyrnox/app/video-agent/page.js': 1, // job status
  'app/veyrnox/m/job/page.js': 1, // running status
  'components/EnvironmentBanner.jsx': 1, // staging marker, never shown in production
  'components/PhoneOtpForm.jsx': 1, // spaced digits of a sign-in code
};

const oldStyle = text => text.split(/\s+/).some(word => /^(?:[\w-]+:)*(?:uppercase|tracking-(?:\[0*\.?[0-9]*[1-9][^\]]*\]|wide|wider|widest))$/.test(word));

// Every string or template piece, so a class list built in a constant counts too.
function classStrings(path, source = readFileSync(path, 'utf8')) {
  const found = [];
  const visit = node => {
    const text = ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node) ? node.text : null;
    // Long prose (prompt records) can hold the plain word "uppercase".
    if (text && text.length < 600 && oldStyle(text)) found.push(text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX));
  return found;
}

test('the check sees the old style in any order, with a screen size prefix, and in a constant', () => {
  const count = source => classStrings('x.js', source).length;
  assert.equal(count('const label = "text-xs tracking-[0.12em] font-vx-mono";'), 1);
  assert.equal(count('const x = <p className="uppercase text-xs">a</p>;'), 1);
  assert.equal(count('const x = <p className={`text-xs sm:tracking-wide ${a}`}>a</p>;'), 1);
  assert.equal(count('const x = <p className="text-xs font-semibold tracking-tight">a</p>;'), 0);
  assert.equal(count('const x = <h1 className="tracking-[-0.02em] normal-case">a</h1>;'), 0);
});

test('no customer-facing label uses capitals or wide letter spacing', () => {
  const actual = {};
  for (const path of customerFiles) {
    const count = classStrings(path).length;
    if (count) actual[path] = count;
  }
  assert.deepEqual(actual, KEPT_CLASSES, 'use text-sm font-semibold for a section title, text-xs font-semibold for a label or chip');
});

// Wording typed in capitals: live status, file types and names that are written that way.
const KEPT_KEYS = [
  /^app\.library\.status\./, /^app\.credits\.page\.status\./, /^app\.music\.beat\./, /^app\.publish\.uploads\.transfer\./, /^app\.music\.suno\.upload\.status\./,
  /^mobile\.(done|inProgress|failed|generating|rendering)$/,
];
const ABBREVIATION = new Set(['MP4', 'MOV', 'BPM', 'SKU', 'HTTPS', 'HTTP', 'URL', 'PDF', 'PNG', 'JPEG', 'MCP', 'FAQ', 'VFX', 'UGC', 'MIDI', 'CSV', 'SRT', 'VTT', 'WAV', 'MP3', 'API', 'FLAC', 'AI', 'CLI', 'AAC']);
const inCapitals = text => {
  const words = text.replace(/\{[^}]*\}/g, ' ').match(/[\p{L}\d]+/gu) || [];
  const plain = words.filter(word => /\p{Lu}/u.test(word) && !ABBREVIATION.has(word));
  return plain.join('').length >= 3 && !/\p{Ll}/u.test(words.join('')) && plain.some(word => word.length > 1);
};

test('no English catalogue string is typed in capitals', async () => {
  const { CATALOGS } = await import('../lib/i18n/catalogs.mjs');
  const { appMessagesFor } = await import('../lib/i18n/appMessages.mjs');
  const english = { ...CATALOGS.en, ...await appMessagesFor('en') };
  assert.ok(Object.keys(english).length > 3000);
  const typed = Object.entries(english).filter(([key, text]) => typeof text === 'string' && inCapitals(text) && !KEPT_KEYS.some(kept => kept.test(key)));
  assert.deepEqual(typed, []);
});

const LABEL_NAMES = new Set(['label', 'title', 'eyebrow', 'kicker', 'badge', 'tag', 'aria-label']);
// Same rule for wording written straight in the page instead of the catalogue.
const KEPT_PAGE_TEXT = {
  'app/veyrnox/_components/BrandName.js': ['VEYRNOX'],
  'app/veyrnox/_components/Logo.js': ['VEYRNOX'],
  'app/veyrnox/_lib/studioStates.js': ['QUEUED', 'RUNNING', 'DONE', 'FAILED · REFUND PENDING', 'FAILED · REFUNDED'], // job status
  'app/veyrnox/social-cinema/editorialSeries.js': ['ARK-7', 'QAREEN', 'ECHO', 'OVERRIDE', 'AZANIRA'], // series names
  'app/veyrnox/design-system/page.js': ['NEON ALLEY', 'DONE', 'RUNNING', 'FAILED · REFUNDED'], // a template name and the job status samples
};

test('no customer-facing page types a label in capitals', () => {
  const actual = {};
  for (const path of customerFiles) {
    const visit = node => {
      const value = ts.isJsxText(node) ? node
        : (ts.isPropertyAssignment(node) || ts.isJsxAttribute(node)) && LABEL_NAMES.has(node.name.getText()) ? node.initializer : null;
      if (value && (ts.isJsxText(value) || ts.isStringLiteralLike(value))) {
        const text = value.text.trim().replace(/\s+/g, ' ');
        if (inCapitals(text)) (actual[path] ||= []).push(text);
      }
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX));
  }
  assert.deepEqual(actual, KEPT_PAGE_TEXT);
});

test('the addresses on the developer page read left to right in Arabic too', () => {
  const page = readFileSync('app/veyrnox/developers/page.js', 'utf8');
  for (const name of ['API', 'OAUTH_METADATA']) assert.match(page, new RegExp(`<code dir="ltr"[^>]*>\\{${name}\\}</code>`), name);
});

// A box that only scrolls sideways cannot be read from the keyboard in Safari (axe: scrollable-region-focusable).
test('the addresses on the developer and MCP pages wrap instead of scrolling', () => {
  for (const page of ['developers', 'mcp']) assert.doesNotMatch(readFileSync(`app/veyrnox/${page}/page.js`, 'utf8'), /<code[^>]*overflow-x-auto/, page);
});

// A label with no font of its own takes the code font from the box around it.
const INHERITED_KEPT = new Set(['app/veyrnox/_components/ReceiptPrinter.js']); // drawn as a till receipt

test('no label takes the code font from the box around it', () => {
  const found = customerFiles.filter(path => !INHERITED_KEPT.has(path)).flatMap(path => {
    const sourceFile = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
    const hits = [];
    const visit = (node, mono) => {
      let inMono = mono;
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
        const opening = ts.isJsxElement(node) ? node.openingElement : node;
        const classes = opening.attributes.properties.find(item => item.name?.getText() === 'className')?.getText() || '';
        if (/font-vx-(?:body|display)/.test(classes)) inMono = false;
        else if (/font-vx-mono/.test(classes)) inMono = true;
        else if (mono && /text-(?:xs|sm) font-semibold/.test(classes)) hits.push(`${path}: ${classes}`);
      }
      ts.forEachChild(node, child => visit(child, inMono));
    };
    visit(sourceFile, false);
    return hits;
  });
  assert.deepEqual(found, []);
});
