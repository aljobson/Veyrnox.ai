import { readCreateSource } from './helpers/createSource.mjs';
import { resolveI18nSource } from '../scripts/lib/vey-knowledge-i18n.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = resolveI18nSource(await readFile(new URL('../app/veyrnox/_components/OddlingStudio.js', import.meta.url), 'utf8'));
const catalog = resolveI18nSource(await readFile(new URL('../app/veyrnox/_components/OddlingCatalog.js', import.meta.url), 'utf8'));
const actionBar = resolveI18nSource(await readFile(new URL('../app/veyrnox/_components/OddlingActionBar.js', import.meta.url), 'utf8'));
const section = await readFile(new URL('../app/veyrnox/_components/OddlingSection.js', import.meta.url), 'utf8');
const controls = resolveI18nSource(await readFile(new URL('../app/veyrnox/_components/OddlingCatalogControls.js', import.meta.url), 'utf8'));
const preview = resolveI18nSource(await readFile(new URL('../app/veyrnox/_components/OddlingReferencePreview.js', import.meta.url), 'utf8'));

test('Oddling Studio presents a folding catalog and a price-forward action', () => {
  assert.match(source, /<OddlingCatalog picks=\{picks\} onPick=\{setPick\}/);
  assert.match(catalog, /Oddling catalog/);
  assert.match(actionBar, /Generate portrait/);
  assert.match(actionBar, /Animate character/);
  assert.match(actionBar, /cost=\{cost\} disabled=\{cost == null \|\| !!handingOff\}/, 'the button carries the live price and waits for it');
  assert.match(source, /cost=\{generationCost\}/);
  assert.match(actionBar, /no charge until confirmed/);
  assert.match(source, /oddlingPicks: picks/);
  assert.match(source, /router\.push\(destination\)/);
  assert.match(actionBar, /Opening Create/);
  assert.match(source, /freshOddlingPicks/);
  assert.doesNotMatch(source, /useState\(\{ \.\.\.ODDLING_ARCHETYPES\[0\]\.picks \}\)/);
  assert.match(source, /Start fresh/);
});

test('Create keeps an Oddling handoff focused on the selected pipeline', async () => {
  const create = resolveI18nSource(await readCreateSource());
  assert.match(create, /storedDraft\?\.oddlingPicks/);
  assert.match(create, /setCharacter\(imported\)/);
  assert.match(create, /Oddling loaded/);
  assert.match(create, /is linked to this generation/);
  assert.match(create, /\{oddlingTransfer && \(/, 'motion drafts keep a visible read-only passport summary');
  assert.match(create, /data-testid="oddling-generation-pipeline"/);
  assert.match(create, /!oddlingTransfer && <CreateGoalPicker/);
  assert.match(create, /model\?\.kind === 'image' && !oddlingTransfer/);
  assert.doesNotMatch(create, /handoffPicks=\{oddlingTransfer\}/, 'the duplicate template editor is not mounted for a linked Oddling');
});

test('an uploaded Oddling image is uploaded and handed to the recommended edit model', () => {
  assert.match(source, /oddlingPortraitModel\(models, \{ reference: !!reference \}\)/);
  assert.match(source, /gatewayFetch\('\/uploads'/);
  assert.match(source, /sources: \{ image: uploadedReferences \}/);
  assert.match(source, /hasReference: !!reference/);
  assert.match(source, /for \(const item of references\) uploadedReferences.push/);
  assert.match(source, /references.length > referenceMax/);
  assert.match(preview, /createImageBitmap\(file/);
  assert.match(preview, /context\.drawImage/);
  assert.match(preview, /previewState !== 'ready'/);
  assert.match(preview, /data-testid="oddling-reference-fallback"/);
  assert.match(preview, /\.catch\(\(\) => \{ if \(!cancelled\) setPreviewState\('failed'\); \}\)/);
  assert.doesNotMatch(preview, /\.src\s*=|src=\{blobUrl\(/, 'picked file data never enters an HTML URL sink');
  assert.match(source, /Sign in to securely hand this image to Create/);
});

test('balance lookup is gated by a stored session and warns before Create', () => {
  assert.match(source, /if \(!session\) \{ setBalance\(null\); return; \}/);
  assert.match(source, /gatewayFetch\('\/balance'\)/);
  assert.match(source, /creditWarning=\{creditWarning\}/);
  assert.match(actionBar, /\{creditWarning && <CreditWarning /);
  assert.match(actionBar, /Credits are running low/);
  assert.match(actionBar, /Not enough credits/);
  assert.match(actionBar, /href="\/app\/credits"/);
  assert.doesNotMatch(source + actionBar, /gatewayFetch\('\/generations'/);
});

test('the builder cannot widen a phone-sized page: its columns allow themselves to shrink', () => {
  assert.match(source, /<aside data-assistant-target="oddlings\.builder"[^>]*className="flex min-w-0 flex-col /);
  assert.match(source, /lg:grid-cols-\[340px_minmax\(0,1fr\)\] /);
  assert.match(source, /xl:grid-cols-\[400px_minmax\(0,1fr\)\]/);
  assert.match(source, /<section aria-label="Oddling library" className="min-w-0 /);
  assert.match(catalog, /aria-label="Oddling catalog" className="min-w-0 /);
});

test('the cast count and headline come first, above the builder on a phone and above the cast on a desktop', () => {
  const headline = source.indexOf('Your original character, your recurring hit.');
  assert.ok(headline > 0 && headline < source.indexOf('<aside '), 'a phone stacks in source order');
  assert.ok(source.indexOf('{humanCount} · {beingCount}') < headline, 'the count leads the headline');
  assert.match(source, /<header className="[^"]*lg:col-start-2 lg:row-start-1/);
  assert.match(source, /<section aria-label="Oddling library" className="[^"]*lg:col-start-2 lg:row-start-2"/);
  assert.equal(source.match(/<h1/g).length, 1);
});

test('character type leads the catalog as its own open section and is not repeated', () => {
  assert.match(catalog, /const LEAD_GROUP_ID = 'character_type'/);
  assert.match(catalog, /const SECTIONS = \[\s*LEAD_SECTION,/);
  assert.match(catalog, /groupIds: category\.groupIds\.filter\(\(id\) => id !== LEAD_GROUP_ID\)/);
  assert.match(catalog, /useState\(\[LEAD_GROUP_ID\]\)/, 'it is the section open on arrival');
  assert.ok(source.indexOf('<OddlingCatalog ') < source.indexOf('<OddlingStorySections '), 'the look comes before the name and voice');
});

test('a folded section is announced and does not mount its pictures', () => {
  assert.match(section, /aria-expanded=\{open\} aria-controls=\{bodyId\}/);
  assert.match(section, /hidden=\{!open\}>\{open && /);
});

test('a picture tile names its option and says whether it is chosen; pressing it again clears it', () => {
  assert.match(controls, /onClick=\{\(\) => onChange\(group\.id, on \? '' : name\)\} aria-pressed=\{on\}/);
  assert.match(controls, /\$\{tileLabel\}[^>]*>\{label\}<\/span>/, 'the name stays in the button even while it is faded out');
  assert.match(controls, /pointer-coarse:!opacity-100/, 'a touch screen has no hover, so it always shows the name');
});

test('the action bar stays reachable: pinned on a phone, at the foot of the panel on a wide screen, clear of the storage notice', () => {
  assert.match(actionBar, /sticky bottom-0 z-20[^"]*lg:static/);
  assert.match(source, /lg:h-\[calc\(100dvh-5\.5rem-var\(--vx-notice-room,0px\)\)\]/);
  assert.match(source, /lg:min-h-0 lg:flex-1 lg:overflow-y-auto/, 'the choices scroll, the bar does not');
  assert.match(actionBar, /flex flex-wrap items-center gap-2/, 'a long translation moves Generate to its own row');
});

test('Motion says the scene text belongs to the portrait, and the no-charge line is never cut short', async () => {
  const story = resolveI18nSource(await readFile(new URL('../app/veyrnox/_components/OddlingStorySections.js', import.meta.url), 'utf8'));
  assert.match(story, /mode === 'motion' \? "Portrait scene · not used for photo animation" : "First scene"/);
  assert.match(source, /<OddlingStorySections mode=\{mode\}/);
  assert.doesNotMatch(actionBar.slice(actionBar.indexOf('no charge until confirmed') - 200), /truncate/);
});
