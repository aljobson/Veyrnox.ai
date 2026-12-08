import { readCreateSource } from './helpers/createSource.mjs';
import { resolveI18nSource } from '../scripts/lib/vey-knowledge-i18n.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = resolveI18nSource(await readFile(new URL('../app/veyrnox/_components/OddlingStudio.js', import.meta.url), 'utf8'));
const catalog = resolveI18nSource(await readFile(new URL('../app/veyrnox/_components/OddlingCatalog.js', import.meta.url), 'utf8'));
const preview = resolveI18nSource(await readFile(new URL('../app/veyrnox/_components/OddlingReferencePreview.js', import.meta.url), 'utf8'));

test('Oddling Studio presents a Sims-style catalog and a price-forward action', () => {
  assert.match(source, /<OddlingCatalog picks=\{picks\} onPick=\{setPick\}/);
  assert.match(catalog, /ODDLING CATALOG/);
  assert.match(catalog, /Every choice updates the real generation prompt/);
  assert.match(catalog, /The final picture is made by AI from these choices/);
  assert.match(source, /Generate portrait/);
  assert.match(source, /Animate character/);
  assert.match(source, /LIVE PRICE/);
  assert.match(source, /NO CHARGE UNTIL CONFIRMED/);
  assert.match(source, /oddlingPicks: picks/);
  assert.match(source, /router\.push\(destination\)/);
  assert.match(source, /Opening Create/);
  assert.match(source, /freshOddlingPicks/);
  assert.doesNotMatch(source, /useState\(\{ \.\.\.ODDLING_ARCHETYPES\[0\]\.picks \}\)/);
  assert.match(source, /Start fresh/);
});

test('Create keeps an Oddling handoff focused on the selected pipeline', async () => {
  const create = resolveI18nSource(await readCreateSource());
  assert.match(create, /storedDraft\?\.oddlingPicks/);
  assert.match(create, /setCharacter\(imported\)/);
  assert.match(create, /ODDLING LOADED/);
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
  assert.match(source, /Credits are running low/);
  assert.match(source, /Not enough credits/);
  assert.match(source, /href="\/app\/credits"/);
  assert.doesNotMatch(source, /gatewayFetch\('\/generations'/);
});

test('the catalog cannot widen a phone-sized page: the builder column and the catalog allow themselves to shrink', () => {
  assert.match(source, /<aside data-assistant-target="oddlings\.builder"[^>]*className="order-2 min-w-0 /);
  assert.match(catalog, /grid-cols-\[148px_minmax\(0,1fr\)\]/);
  assert.match(catalog, /aria-label="Oddling catalog" className="min-w-0 max-w-full overflow-hidden/);
  assert.match(catalog, /lg:grid-cols-\[minmax\(260px,340px\)_minmax\(0,1fr\)\]/, 'wide screens put the figure beside the choices, and the choices column may shrink');
  assert.match(catalog, /role="tablist" aria-label="Catalog category" className="flex min-w-0 max-w-full[^"]*overflow-x-auto/);
});

test('character-type tiles lead the builder panel and are not repeated in the catalog', () => {
  assert.match(source, /const LEAD_GROUP_IDS = \['character_type'\]/);
  assert.match(source, /hiddenGroupIds=\{LEAD_GROUP_IDS\}/);
  assert.match(source, /<TileGroup key=\{group\.id\} group=\{group\} picks=\{picks\} value=\{picks\[group\.id\]\} onChange=\{setPick\}/);
  assert.ok(source.indexOf('oddlings.character-type') < source.indexOf("picks.oddling_name || ''"), 'the tiles come before the name field');
  assert.match(catalog, /categoryGroups\(category\)\.filter\(\(group\) => !hiddenGroupIds\.includes\(group\.id\)\)/);
});

test('at xl the action bar sits under the builder column with Generate beside Surprise', () => {
  assert.match(source, /sticky bottom-0 z-20[^"]*xl:w-\[430px\]/, 'bar is as wide as the 430px builder column');
  assert.match(source, /xl:grid xl:w-full xl:grid-cols-\[auto_minmax\(0,1fr\)\]/);
  assert.match(source, /xl:order-1 xl:w-auto">Surprise me/, 'Surprise first');
  assert.match(source, /xl:order-3 xl:col-span-2/, 'the chat action takes its own row');
  assert.match(source, /xl:order-2 xl:w-full/, 'Generate fills the rest of the first row');
  assert.match(source, /ms-auto grid w-full gap-2 sm:flex sm:w-auto/, 'below xl the bar is unchanged');
});

test('at xl the builder is a left pane and the doll lab and library stack in the right pane', () => {
  assert.match(source, /<div className="grid xl:grid-cols-\[430px_minmax\(0,1fr\)\]">\s*\{mode === 'portrait' && <div className="order-1 [^"]*xl:col-start-2 xl:row-start-1"><OddlingCatalog/, 'catalog is the first right-pane row');
  assert.match(source, /<aside [^>]*order-2[^>]*xl:order-none xl:col-start-1 xl:row-span-2 xl:row-start-1/, 'builder spans both rows on the left');
  assert.match(source, /xl:col-start-2 \$\{mode === 'portrait' \? 'xl:row-start-2' : 'xl:row-start-1'\}/, 'library follows the catalog, or moves up when the catalog is absent');
  assert.match(source, /order-1 /, 'below xl the order stays catalog, builder, library');
});
