import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import EDITORS_ENGLISH from '../lib/i18n/editorsEnglish.mjs';
import { SEQUENCE_LIMITS } from '../app/veyrnox/_lib/editorSequence.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the public editors page is routed, discoverable and indexed', () => {
  const config = read('next.config.mjs');
  const tokens = read('app/veyrnox/_lib/tokens.js');
  const sitemap = read('app/sitemap.js');

  assert.match(config, /source: '\/editors', destination: '\/veyrnox\/editors'/);
  assert.match(tokens, /PRIMARY_NAV_CATEGORIES = \[[\s\S]*href: '\/editors',\s+label: 'Editors'/);
  assert.match(tokens, /href: '\/editors',\s+label:\s+'Editors',\s+description:/);
  assert.match(sitemap, /page\('\/editors'/);
});

test('the page documents real editor boundaries and launches the existing tools', () => {
  const page = read('app/veyrnox/editors/page.js');
  const copy = read('lib/i18n/editorsEnglish.mjs');

  for (const heading of ['Video Editor', 'Music Studio', 'Smart Cut']) assert.match(copy, new RegExp(heading));
  assert.match(copy, /up to 10 clips and 60 seconds/);
  assert.match(copy, /deterministic local preview/);
  assert.match(copy, /does not claim to detect mistakes, repeated lines, picture quality, or the best performance/);
  assert.match(page, /href: '\/app\/library#smart-cut'/);
  assert.match(page, /href: '\/app\/music'/);
  assert.match(copy, /exact credit price/);
  assert.match(page, /<Main>/);
  assert.match(page, /<FooterForest locale=\{locale\} t=\{t\} flush \/>/);
});

test('the Video Editor card opens the timeline editor and states its own limits', () => {
  const page = read('app/veyrnox/editors/page.js');
  const sheet = read('app/veyrnox/_components/EditSheet.js');
  const minutes = SEQUENCE_LIMITS.maxSeconds / 60;
  const note = EDITORS_ENGLISH['editors.card.video.note'];

  assert.match(page, /id: 'video', number: '01', href: '\/app\/editor'/);
  assert.ok(note.includes(`up to ${SEQUENCE_LIMITS.maxTracks} tracks and ${minutes} minutes`), note);
  assert.equal(EDITORS_ENGLISH['editors.stat.video.value'], `Up to ${minutes} minutes`);
  // The Library's quick Clip Editor is a separate tool with smaller limits.
  const [, seconds] = sheet.match(/const MAX_OUTPUT_S = (\d+);/);
  const [, clips] = sheet.match(/const MAX_CLIPS = (\d+);/);
  assert.ok(note.includes(`up to ${clips} clips and ${seconds} seconds`), note);
});

test('Vey documents the editor choice and telemetry recognizes the public route', () => {
  const knowledge = read('lib/productKnowledge.js');
  const migration = read('packages/db/schema/supabase/0603_editors_route_telemetry.sql');

  assert.match(knowledge, /id: 'editor-suite'.*routes: \['\/editors'\]/);
  assert.match(knowledge, /default Smart Cut is a deterministic local preview/);
  assert.ok(knowledge.includes(`up to ${SEQUENCE_LIMITS.maxTracks} tracks and ${SEQUENCE_LIMITS.maxSeconds / 60} minutes`));
  assert.match(migration, /SELECT p_path = '\/editors'/);
});
