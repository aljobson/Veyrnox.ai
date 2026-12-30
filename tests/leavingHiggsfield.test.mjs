// /leaving-higgsfield: our side is priced from the live catalog and packs, their side from a dated record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { CLIPS, HIGGSFIELD, PERIODS, PUBLISH_MONTHLY_CENTS, WORK, cheapestPacks, compareCosts, packLeft } from '../app/veyrnox/_lib/leavingHiggsfield.js';
import { SEQUENCE_LIMITS } from '../app/veyrnox/_lib/editorSequence.mjs';
import { readPublicCreditPacks } from '../lib/publicCreditPacks.js';
import { networkMedia } from '../lib/social/networks.js';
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
const compare = (amounts, months = 3) => compareCosts({ veo: 0, image: 0, kling: 0, ...amounts }, credits, packs, months);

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
  for (const { months } of PERIODS) assert.ok(compare(most, months).theirs.plan);
});

test('the first month offer is counted once, however long the period', () => {
  const plus = (months) => compare({ veo: 10 }, months).theirs;
  assert.equal(plus(1).cents, 4700);
  assert.equal(plus(12).cents, (47 + 59 * 11) * 100);
  assert.equal(plus(12).yearlyCents, 360 * 100);
});

test('an unused pack ends on Higgsfield after its last day and stays with us', () => {
  assert.equal(HIGGSFIELD.packDays, 90);
  assert.deepEqual(packLeft(90, 10), { ours: { used: 30, left: 70 }, theirs: { used: 30, left: 70, ended: 0 } });
  assert.deepEqual(packLeft(91, 10), { ours: { used: 30, left: 70 }, theirs: { used: 30, left: 0, ended: 70 } });
  assert.deepEqual(packLeft(180, 10), { ours: { used: 60, left: 40 }, theirs: { used: 30, left: 0, ended: 70 } });
});

test('a pack used up in time costs nobody anything', () => {
  assert.deepEqual(packLeft(180, 50), { ours: { used: 100, left: 0 }, theirs: { used: 100, left: 0, ended: 0 } });
});

test('every clip is our own Veo 3.1 Lite example, never a template preview', () => {
  const record = read('docs/product/example-media-provenance.md');
  const original = record.slice(record.indexOf('## Original example videos'), record.indexOf('## Ellis dance trio'));
  assert.match(original, /veo-3\.1-lite-a1/);
  assert.equal(CLIPS.length, 6);
  for (const clip of CLIPS) {
    assert.ok(original.includes(`\`${clip.id}\``), clip.id);
    for (const type of ['mp4', 'jpg']) assert.ok(existsSync(new URL(`../public/examples/${clip.id}.${type}`, import.meta.url)), clip.id);
  }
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
  assert.equal((main.match(/id="work-/g) || []).length, 3);
});

test('with no live prices the calculator is left out and nothing is guessed', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const options of [
    { readCatalog: async () => { throw new Error('down'); } },
    { readCatalog: async () => catalog.slice(1) },
    { livePacks: [] },
  ]) {
    const main = await render(options);
    assert.doesNotMatch(main, /id="work-/);
    assert.match(main, /href="\/pricing"/);
    assert.doesNotMatch(visibleText(main), /NaN|undefined|null/);
  }
});

test('a failed credit pack read gives an empty list, so the page still renders', async (t) => {
  const saved = { SUPABASE_URL: process.env.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY };
  t.after(() => { for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  Object.assign(process.env, { SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_SERVICE_ROLE_KEY: 'test' });
  t.mock.method(console, 'error', () => {});
  const read = t.mock.method(globalThis, 'fetch', async () => { throw new Error('down'); });
  assert.deepEqual(await readPublicCreditPacks(), []);
  assert.ok(read.mock.callCount() > 0);
});

test('the search title says Higgsfield alternative', () => {
  const { metadata } = fixture('en', '/leaving-higgsfield').load('app/veyrnox/leaving-higgsfield/page.js');
  assert.match(metadata.title, /^Higgsfield alternative/);
  assert.equal(metadata.openGraph.title, metadata.title);
});

test('the clips show without live prices, and quote the live price when there is one', async (t) => {
  t.mock.method(console, 'error', () => {});
  const live = await render({ readCatalog: async () => catalog, livePacks: [{ id: 'web-900', credits: 900, price_usd_cents: 1234 }] });
  assert.match(visibleText(live), /24 credits/);
  assert.match(visibleText(live), /makes 37 clips/);
  const down = await render({ readCatalog: async () => { throw new Error('down'); } });
  assert.match(down, /\/examples\/product-video-generator\.mp4/);
  assert.doesNotMatch(visibleText(down), /makes \d+ clips/);
});

test('nothing on the page plays by itself', async () => {
  assert.doesNotMatch(await render(), /autoplay/i);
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

test('the page shows the editors and Publish, and credits Higgsfield with its own', async () => {
  const main = await render();
  const text = visibleText(main);
  for (const href of ['/editors', '/publish']) assert.ok(main.includes(`href="${href}"`), href);
  assert.match(text, /Editing and exporting use no credits/);
  assert.match(text, /Higgsfield can edit and post too/);
});

test('the editor limits on the page are the editor\u2019s own', async () => {
  const text = visibleText(await render());
  assert.ok(text.includes(`Up to ${SEQUENCE_LIMITS.maxTracks} tracks and ${SEQUENCE_LIMITS.maxSeconds / 60} minutes`));
});

test('the Publish price matches the Publish page', async () => {
  assert.match(read('app/veyrnox/publish/page.js'), new RegExp(`id: 'publish', billingInterval: 'month', priceUsdCents: ${PUBLISH_MONTHLY_CENTS}\\b`));
  assert.match(visibleText(await render()), /Scheduling needs the Publish Plan, \$15 a month/);
});

test('the page promises video posting only where production allows it', async () => {
  const flags = read('wrangler.jsonc').match(/"PUBLISH_RUNTIME_FLAGS": ("(?:[^"\\]|\\.)*")/)[1];
  // The media proxy key is a Worker secret, so the test supplies one.
  const env = { PUBLISH_RUNTIME_FLAGS: JSON.parse(flags), PUBLIC_HOST: 'https://veyrnox.ai', SOCIAL_MEDIA_PROXY_SECRET: 'test' };
  for (const network of ['youtube', 'tiktok', 'instagram', 'facebook', 'twitter']) assert.ok(networkMedia(network, env).includes('video'), network);
  // LinkedIn video is on, but the page names it only after a checked live post (ADR-0093 amendment 5).
  assert.deepEqual([...networkMedia('linkedin', env)].sort(), ['image', 'video']);
  const released = read('wrangler.jsonc').match(/"PUBLISH_RELEASED_NETWORKS": "([^"]*)"/)[1].split(',');
  assert.ok(!released.includes('threads'));
  const text = visibleText(await render());
  assert.match(text, /Video to YouTube, TikTok, Instagram, Facebook and X\. Pictures to LinkedIn\./);
  assert.match(text, /We do not post to Threads yet/);
});

test('the route is public, in the sitemap, and English only', () => {
  const config = read('next.config.mjs');
  assert.match(config, /source: '\/leaving-higgsfield', destination: '\/veyrnox\/leaving-higgsfield'/);
  assert.match(config, /source: '\/veyrnox\/leaving-higgsfield', destination: '\/leaving-higgsfield', permanent: true/);
  assert.match(read('app/sitemap.js'), /page\('\/leaving-higgsfield'/);
  assert.equal(isLocalizedPath('/leaving-higgsfield'), false);
});
