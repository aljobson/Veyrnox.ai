import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BROKEN_TEMPLATE_IDS, OWNER_WITHDRAWN_TEMPLATE_IDS } from '../app/veyrnox/_lib/brokenTemplateIds.js';
import { ALL_TEMPLATES, GALLERY_PRESETS, PRESETS, templateById } from '../app/veyrnox/_lib/templates.js';
import { TEMPLATE_SWAP_ROW } from '../app/veyrnox/_lib/templateSwapRow.js';
import { TEMPLATE_SWAP_CLIPS } from '../app/veyrnox/_lib/templateSwapClips.js';
import { fetchSwapRow } from '../app/veyrnox/_lib/swapRowClient.mjs';

const REMOVED = ['community-nightclub-dj-set', 'community-nightclub-duo-recast', 'community-nightclub-sway'];
const publicIds = JSON.parse(readFileSync(new URL('../lib/publicTemplateIds.json', import.meta.url), 'utf8')).video;

test('the three nightclub templates are gone from every public list and direct link', () => {
  assert.deepEqual([...OWNER_WITHDRAWN_TEMPLATE_IDS], REMOVED);
  for (const id of REMOVED) {
    assert.ok(BROKEN_TEMPLATE_IDS.includes(id), id);
    for (const [name, ids] of Object.entries({
      all: ALL_TEMPLATES.map(t => t.id), previews: PRESETS.map(t => t.id), gallery: GALLERY_PRESETS.map(t => t.id),
      edge: publicIds, swaps: TEMPLATE_SWAP_CLIPS, row: TEMPLATE_SWAP_ROW.map(r => r.id),
    })) assert.equal(ids.includes(id), false, `${id} in ${name}`);
    assert.equal(templateById(id) ?? null, null, id);
  }
});

test('the other nightlife templates stay', () => {
  for (const id of ['community-nightlife-dj-set', 'community-nightlife-style-swap', 'community-nightclub-balcony-observer']) {
    assert.ok(ALL_TEMPLATES.some(t => t.id === id), id);
    assert.ok(publicIds.includes(id), id);
  }
});

test('an installed phone build that still carries the old card drops it when the server stops listing it', async () => {
  // The phone bundles this row and shows only the ids the server answers.
  const rows = await fetchSwapRow(async () => ({ status: 200, json: async () => ({ items: TEMPLATE_SWAP_ROW.slice(1).map(r => ({ id: r.id, credits: 47 })) }) }), 'https://x.test');
  assert.equal(rows.some(r => r.id === TEMPLATE_SWAP_ROW[0].id), false);
  assert.equal(rows.length, TEMPLATE_SWAP_ROW.length - 1);
});
