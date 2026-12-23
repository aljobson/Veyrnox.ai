// Synthetic flow: the Wins ring and publishing summary in a real browser, with a stored Wins reply. No database.
import { test, expect } from './fixtures/authenticated-product.mjs';
import { installPublishFixtures } from './fixtures/authenticated-publish.mjs';

const creations = (image, video, audio, other = 0) => ({ total: image + video + audio + other, by_type: { image, video, audio, other } });
const period = value => ({ creations: value, video_seconds: 95, credits_used: 40, posts: 2, views: null });
const WINS = { ok: true, week_start: '2026-12-14T00:00:00Z', week: period(creations(0, 0, 0)), all: period(creations(7, 3, 2)), daily: [{ date: '2026-12-22', posts: 2 }], milestones: [{ key: 'first_image', reached_at: null, progress: 0, target: 1 }] };
const SCREENS = ['/app/account/wins', '/app/editor'];
const chart = page => page.getByTestId('wins-mix');
const type = (page, name) => chart(page).getByRole('button', { name });

async function open(page, path, wins = WINS) {
  const reads = [];
  const fixture = await installPublishFixtures(page, { routes: async ({ url, origin, method, json }) => {
    if (url.origin !== origin || url.pathname !== '/api/v1/wins' || method !== 'GET') return false;
    reads.push(url.search);
    return wins ? json(wins) : json({ error: 'not_found' }, 404);
  } });
  expect((await fixture.open(path)).status()).toBe(200);
  return reads;
}
// The full editor shows one section at a time on a narrow screen; the chart is in Adjust.
async function reveal(page) {
  const adjust = page.getByTestId('editor-stage-inspector');
  if (await adjust.isVisible()) await adjust.click();
}

for (const path of SCREENS) test(`${path} shows the ring with exact figures by pointer and keyboard`, async ({ page, isMobile }) => {
  const reads = await open(page, path);
  if (path === '/app/account/wins') {
    await page.getByRole('button', { name: 'This week' }).click();
    await expect(chart(page)).toContainText('No finished creations in this period yet.');
    await expect(chart(page).getByRole('link', { name: 'Create', exact: true })).toHaveAttribute('href', '/app/create');
    await page.getByRole('button', { name: 'All time' }).click();
  }
  await expect(chart(page)).toBeAttached();
  await reveal(page);
  await expect(type(page, 'Images 7 58.3%')).toBeVisible();
  expect(reads).toContain('?view=detail');
  const detail = page.getByTestId('wins-mix-detail');
  await chart(page).scrollIntoViewIfNeeded();

  // The video slice runs from 58% to 83% of the ring, so its middle is at about nine o'clock.
  const ring = await chart(page).locator('svg').first().boundingBox();
  const at = fraction => [ring.x + ring.width / 2 + 77 * Math.sin(fraction * 2 * Math.PI), ring.y + ring.height / 2 - 77 * Math.cos(fraction * 2 * Math.PI)];
  await (isMobile ? page.touchscreen.tap(...at(0.7)) : page.mouse.click(...at(0.7)));
  await expect(detail).toHaveText('Videos · 3 of 12 · 25% · All time');
  await expect(type(page, /^Videos/)).toHaveAttribute('aria-pressed', 'true');
  await expect(chart(page).getByRole('status')).toHaveText('Videos · 3 of 12 · 25% · All time');

  await page.mouse.move(0, 0);
  await type(page, /^Images/).focus();
  await expect(detail).toHaveText('Images · 7 of 12 · 58.3% · All time');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(detail).toHaveText('Voice and music · 2 of 12 · 16.7% · All time');
  await page.keyboard.press('Enter');
  await expect(type(page, /^Voice and music/)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(chart(page).locator('[aria-pressed="true"]')).toHaveCount(0);

  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await reveal(page);
    for (const button of await chart(page).getByRole('button').all()) expect((await button.boundingBox()).height, `${width}px key button`).toBeGreaterThanOrEqual(48);
    const box = await chart(page).boundingBox();
    expect(box.x, `${width}px left edge`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${width}px right edge`).toBeLessThanOrEqual(width);
  }
});

test('at 320px Create is a full touch target, and a missing total never reads as zero', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await open(page, '/app/account/wins', { ...WINS, all: period({ total: 0, by_type: { image: 6, video: 4, audio: 0, other: 0 } }) });
  await page.getByRole('button', { name: 'This week' }).click();
  const create = await chart(page).getByRole('link', { name: 'Create', exact: true }).boundingBox();
  expect(Math.min(create.height, create.width)).toBeGreaterThanOrEqual(48);
  await page.getByRole('button', { name: 'All time' }).click();
  await expect(chart(page)).toContainText('Total unavailable');
  await expect(chart(page).getByRole('listitem')).toHaveText([/Images\s*6/, /Videos\s*4/, /Voice and music\s*0/]);
  await expect(chart(page)).not.toContainText('0 Creations');
});

test('Publish shows its publishing summary after the tools', async ({ page }) => {
  const reads = await open(page, '/app/publish');
  const summary = page.getByTestId('publishing-wins');
  await expect(summary).toBeAttached();
  await expect(summary.getByRole('heading', { name: 'Publishing wins' })).toBeVisible();
  await expect(summary).toContainText('Posts published · 2 posts published in the last 30 days.');
  expect(reads).toContain('?view=detail');
});

test('with Your wins off, Publish shows no publishing summary', async ({ page }) => {
  const reads = await open(page, '/app/publish', null);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect.poll(() => reads.length).toBeGreaterThan(0);
  await expect(page.getByTestId('publishing-wins')).toHaveCount(0);
});
