// /leaving-higgsfield: our side is priced from the live catalog and packs, their side from a dated record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareCosts, cheapestPacks, HIGGSFIELD, WORK } from '../app/veyrnox/_lib/leavingHiggsfield.js';
import { isLocalizedPath } from '../lib/i18n/locales.mjs';
import { fixture } from './helpers/publicSiteRender.mjs';
import { visibleText } from './helpers/visibleText.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const packs = [
  { id: 'web-1050', credits: 1050, price_usd_cents: 999 },
  { id: 'web-2620', credits: 2620, price_usd_cents: 2499 },
  { id: 'web-7870', credits: 7870, price_usd_cents: 7499 },
];
const credits = { veo: 23, image: 3, kling: 135 };
const compare = (amounts) => compareCosts({ veo: 0, image: 0, kling: 0, ...amounts }, credits, packs);

test('light Veo use costs one pack for three months, against Plus on Higgsfield', () => {
  const result = compare({ veo: 10, image: 30 });
  assert.deepEqual(result.ours, { cents: 999, packs: 1, left: 90 });
  assert.equal(result.theirs.plan.name, 'Plus');
  assert.equal(result.theirs.cents, (47 + 59 + 59) * 100);
  assert.equal(result.verdict, 'ours');
});

test('pictures alone fit the Starter plan, but Veo or Kling needs Plus', () => {
  assert.equal(compare({ image: 30 }).theirs.plan.name, 'Starter');
  assert.equal(compare({ image: 30, veo: 1 }).theirs.plan.name, 'Plus');
  assert.equal(compare({ image: 30, kling: 1 }).theirs.plan.name, 'Plus');
});

test('the page says Higgsfield is cheaper when it is, monthly or only when paid yearly', () => {
  assert.equal(compare({ kling: 100 }).verdict, 'theirs');
  const middle = compare({ kling: 30 });
  assert.equal(middle.verdict, 'ours-monthly');
  assert.ok(middle.ours.cents < middle.theirs.cents && middle.ours.cents >= middle.theirs.yearlyCents);
});

test('no work costs nothing on either side', () => {
  assert.equal(compare({}).verdict, 'nothing');
});

test('packs always cover the credits needed, whichever packs are on sale', () => {
  for (const list of [packs, packs.slice(0, 1), [...packs].reverse()]) {
    for (const need of [1, 1050, 1051, 2620, 9999, 66690]) {
      const best = cheapestPacks(need, list);
      assert.ok(best.left >= 0, `${need}`);
      assert.ok(best.cents > 0 && best.packs > 0);
    }
  }
  assert.deepEqual(cheapestPacks(7870, packs), { cents: 7499, packs: 1, left: 0 });
});

test('the most a visitor can ask for still fits a Higgsfield plan on record', () => {
  const most = Object.fromEntries(WORK.map((item) => [item.key, item.max]));
  assert.ok(compare(most).theirs.plan);
});

const catalog = [
  { id: 'veo-3.1-lite-kie', credits: 24 },
  { id: 'gpt-image-2.6', credits: 3 },
  { id: 'kling-3.0-i2v-kie', credits: 135 },
];
async function render({ readCatalog = async () => catalog, livePacks = packs } = {}) {
  const page = fixture('en', '/leaving-higgsfield', { moduleMocks: {
    '../../../lib/publicCatalog.js': { readPublicCatalog: readCatalog },
    '../../../lib/publicCreditPacks.js': { readPublicCreditPacks: async () => livePacks },
  } });
  const html = page.render(await page.load('app/veyrnox/leaving-higgsfield/page.js').default());
  return html.slice(html.indexOf('<main'), html.indexOf('</main>'));
}

test('the page quotes the live pack, not a typed price', async () => {
  const main = await render({ livePacks: [{ id: 'web-900', credits: 900, price_usd_cents: 1234 }] });
  const text = visibleText(main);
  assert.match(text, /\$12\.34 buys 900 credits/);
  assert.doesNotMatch(text, /\$9\.99|1,050/);
  assert.equal((main.match(/type="range"/g) || []).length, 3);
});

test('with no live prices the calculator is left out and nothing is guessed', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const options of [
    { readCatalog: async () => { throw new Error('down'); } },
    { readCatalog: async () => catalog.slice(1) },
    { livePacks: [] },
  ]) {
    const main = await render(options);
    assert.doesNotMatch(main, /type="range"/);
    assert.match(main, /href="\/pricing"/);
    assert.doesNotMatch(visibleText(main), /NaN|undefined|null/);
  }
});

test('the page dates its Higgsfield figures, links the sources and denies any connection', async () => {
  const main = await render();
  const text = visibleText(main);
  assert.match(text, /28 December 2026/);
  assert.match(text, /not connected with Higgsfield/);
  for (const url of Object.values(HIGGSFIELD.sources)) assert.ok(main.includes(`href="${url}"`), url);
  assert.match(text, /When you should stay/);
  assert.match(text, /Our Veo price is for 720p, and 1080p costs more here/);
});

test('the route is public, in the sitemap, and English only', () => {
  const config = read('next.config.mjs');
  assert.match(config, /source: '\/leaving-higgsfield', destination: '\/veyrnox\/leaving-higgsfield'/);
  assert.match(config, /source: '\/veyrnox\/leaving-higgsfield', destination: '\/leaving-higgsfield', permanent: true/);
  assert.match(read('app/sitemap.js'), /page\('\/leaving-higgsfield'/);
  assert.equal(isLocalizedPath('/leaving-higgsfield'), false);
});
