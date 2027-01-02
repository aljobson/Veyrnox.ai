// On a phone the template lists show two cards per row, as the phone app does. Wider screens keep their layout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { MODELS } from '../app/veyrnox/_lib/tokens.js';
import { fixture } from './helpers/publicSiteRender.mjs';

const DIR = 'app/veyrnox/_components/';
const swaps = new Map();
const preset = { id: 'community-midnight-sports-drive', name: 'Midnight Sports Drive', kind: 'video', category: 'DANCE', isNew: true, modelId: 'kling-3.0-i2v', durationSeconds: 10,
  clip: { poster: '/poster.webp', video: '/clip.mp4', aspectRatio: '9 / 16' } };
const catalog = readFileSync(new URL(`../${DIR}TemplateCatalog.js`, import.meta.url), 'utf8');
const classesOf = (html, marker) => html.match(new RegExp(`${marker}[^>]*class="([^"]*)"`))[1].split(' ');

function site({ near = false } = {}) {
  const f = fixture('en', '/presets', { moduleMocks: { '../_lib/useTemplateSwapPrices.js': { useTemplateSwapPrices: () => swaps } },
    states: near ? { [`${DIR}MediaTile.js`]: [false, false, true] } : {} });
  return { f, card: (props = {}) => f.render(React.createElement(f.load(`${DIR}PresetCard.js`).PresetCard, { preset, catalog: MODELS, ...props })) };
}

test('the public gallery is two per row on a phone and keeps its columns from 640 px', () => {
  const { f } = site();
  const html = f.render(React.createElement(f.load(`${DIR}PresetGallery.js`).PresetGallery, { initial: { templates: [preset], categories: ['ALL', 'NEW'] } }));
  const classes = classesOf(html, 'id="preset-gallery-results"');
  for (const name of ['max-sm:grid', 'max-sm:grid-cols-2', 'sm:columns-2', 'lg:columns-3']) assert.ok(classes.includes(name), name);
  assert.ok(!classes.includes('columns-1'));
});

test('a narrow card gives the name two lines and moves New out of the picture', () => {
  const html = site().card();
  const title = html.match(/<div class="([^"]*)">Midnight Sports Drive<\/div>/)[1].split(' ');
  assert.ok(title.includes('line-clamp-2') && title.includes('sm:truncate') && !title.includes('truncate'));
  const flags = [...html.matchAll(/<span class="([^"]*)">New<\/span>/g)].map(([, name]) => name.split(' '));
  assert.equal(flags.length, 2);
  assert.ok(flags[0].includes('hidden') && flags[0].includes('sm:block'), 'the chip over the picture is for wider cards');
  assert.ok(flags[1].includes('sm:hidden'), 'the word in the caption is for phones');
});

test('a wide clip gets a tall frame on a phone, whole over a blurred copy, so its row has no hole', () => {
  const tall = site().card();
  const wide = site().card({ preset: { ...preset, clip: { ...preset.clip, aspectRatio: '600 / 338' } } });
  const frame = /<div class="([^"]*)" style="--tile-ratio:([^"]*)"/;
  assert.match(tall.match(frame)[1], /aspect-\(--tile-ratio\)/);
  assert.doesNotMatch(tall, /max-sm:aspect-\[9\/16\]|blur-2xl/);
  assert.match(wide.match(frame)[1], /max-sm:aspect-\[9\/16\]/);
  assert.equal(wide.match(frame)[2], '600 / 338');
  assert.equal(wide.match(/<img /g).length, 1);
  assert.doesNotMatch(wide, /blur-2xl/);
  const near = site({ near: true }).card({ preset: { ...preset, clip: { ...preset.clip, aspectRatio: '600 / 338' } } });
  assert.equal(near.match(/<img /g).length, 1);
  // From 640 px up the frame is the clip's own shape, so the blurred copy and its tint would only be hidden work.
  assert.match(near, /class="sm:hidden[^"]*blur-2xl[^"]*" style="background-image:url\(&quot;\/poster\.webp&quot;\)/);
  assert.match(near, /class="sm:hidden absolute inset-0 bg-black\/30"/);
  // Three columns from 1024 px: a quarter-screen hint would load a softer picture than the card shows.
  assert.match(wide, /sizes="\(max-width: 1023px\) 50vw, 33vw"/);
});

test('a phone card asks for a half-width picture', () => {
  assert.match(site().card(), /sizes="\(max-width: 1023px\) 50vw/);
});

test('the signed-in catalogue and its placeholder are two per row, with upright pictures', () => {
  const lists = [...catalog.matchAll(/<ul data-testid="template-catalog-ready" className="([^"]+)"|visibleRemote\.length \? <ul className="([^"]+)"/g)].map((m) => m[1] || m[2]);
  const placeholder = readFileSync(new URL(`../${DIR}HomeTemplateCatalog.js`, import.meta.url), 'utf8').match(/<Bones count=\{8\} className="([^"]+)"/)[1];
  assert.equal(lists.length, 2);
  for (const name of [...lists, placeholder]) assert.match(name, /\bgrid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4\b/);
  assert.equal(catalog.match(/aspect-\[3\/4\] overflow-hidden bg-vx-base sm:aspect-\[4\/3\]/g).length, 2);
});
