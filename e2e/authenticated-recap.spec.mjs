// Synthetic flow: the recap (ADR-0407) in a real browser, with a stored reply. No database.
import { test, expect } from './fixtures/authenticated-product.mjs';
import { installPublishFixtures } from './fixtures/authenticated-publish.mjs';

const RECAP = { ok: true, status: 'ready', period: { start: '2026-11-01', end: '2026-12-01' }, figures: { total: 107, favourite: { kind: 'video', count: 69 }, best: { kind: 'day', count: 14, date: '2026-11-17' }, type: 'night_owl' } };
const HEADLINES = ['Video was my go-to', 'My biggest day of creating', 'The Night Owl'];

async function open(page, reply, status = 200) {
  const sent = [];
  // The share sheet is outside the page, so it is stood in for; what it is handed is the real picture.
  await page.addInitScript(() => {
    window.shared = []; window.events = [];
    window.addEventListener('veyrnox:analytics-event', event => { if (event.detail.name.startsWith('recap_')) window.events.push(event.detail); });
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async ({ files, title, text, url }) => {
      const picture = await createImageBitmap(files[0]);
      window.shared.push({ title, text, url, type: files[0].type, width: picture.width, height: picture.height });
    } });
  });
  const fixture = await installPublishFixtures(page, { routes: async ({ url, origin, method, json, body }) => {
    if (url.origin !== origin || url.pathname !== '/api/v1/recap' || method !== 'POST') return false;
    sent.push(body);
    return json(reply, status);
  } });
  expect((await fixture.open('/app/account/recap')).status()).toBe(200);
  return sent;
}

test('one card at a time, by tap and keyboard, with a picture to share from each', async ({ page, isMobile }) => {
  const sent = await open(page, RECAP);
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(HEADLINES[0]);
  expect(Object.keys(sent[0])).toEqual(['time_zone']);
  await expect(page.getByRole('button', { name: 'Back' })).toBeDisabled();
  for (const [i, words] of HEADLINES.entries()) {
    await expect(heading).toHaveText(words);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll').toBe(true);
    await expect(page.getByRole('button', { name: 'Share' })).toBeInViewport();
    await page.getByRole('button', { name: 'Share' }).click();
    await expect.poll(() => page.evaluate(() => window.shared.length)).toBe(i + 1);
    await expect(page.getByRole('button', { name: 'Share' }), 'the keyboard keeps its place').toBeFocused();
    if (i < 2) await (isMobile ? heading.tap() : heading.click());
  }
  expect(await page.evaluate(() => window.shared)).toEqual(HEADLINES.map(() => ({ title: 'My November 2026 on Veyrnox.ai', type: 'image/png', width: 1080, height: 1920 })));
  await expect(page.getByRole('link', { name: 'Done' })).toHaveAttribute('href', '/app/account/wins');
  await heading.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(heading).toHaveText(HEADLINES[1]);
  await expect(heading).toBeFocused();

  // Analytics gets the name of the card and nothing that is written on it.
  const events = await page.evaluate(() => window.events);
  expect(events.map(e => e.name).filter(name => name === 'recap_share_completed')).toHaveLength(3);
  for (const { properties } of events) for (const [key, value] of Object.entries(properties)) expect({ cards: [3], card: ['favourite', 'best', 'type'], way: ['shared'] }[key]).toContain(value);
});

test('without a share sheet the picture is downloaded, and closing the sheet says nothing', async ({ page }) => {
  await open(page, RECAP);
  await page.evaluate(() => { navigator.share = undefined; Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { throw new DOMException('closed', 'AbortError'); } }); });
  await page.getByRole('button', { name: 'Share' }).click();
  await expect(page.getByRole('button', { name: 'Share' })).toBeEnabled();
  expect(await page.evaluate(() => window.events.filter(e => e.name === 'recap_share_completed').length)).toBe(0);
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: () => false, configurable: true }));
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Share' }).click();
  expect((await download).suggestedFilename()).toBe('veyrnox-recap.png');
  await expect(page.getByText('Picture saved to your downloads.')).toBeVisible();
});

test('too little activity gets a friendly message', async ({ page }) => {
  await open(page, { ok: true, status: 'not_enough', period: RECAP.period });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('November 2026: no recap yet');
  await expect(page.getByRole('main').getByRole('link', { name: 'Create something' })).toHaveAttribute('href', '/app/create');
});
test('no access is an ordinary missing page', async ({ page }) => {
  await open(page, { error: 'not_found' }, 404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This page isn’t here.');
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});
