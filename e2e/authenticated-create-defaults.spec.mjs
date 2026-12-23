import { capabilityFor, publicCapabilities, lengthsFor } from '../lib/modelCapabilities.js';
import { test, expect, installProductFixtures } from './fixtures/authenticated-product.mjs';

// Catalog names and prices of the measured models (docs/product/create-default-model-speed.md), plus two cheaper, unmeasured decoys:
// ranking by price alone would open Create on a decoy.
const MODELS = [
  ['seedream-4', 'fal-ai/bytedance/seedream/v4/text-to-image', 'Seedream 4', 'text-to-image', 5],
  ['flux-2-pro', 'fal-ai/flux-2-pro', 'Flux.2 [pro]', 'text-to-image', 8],
  ['nano-banana-kie', 'market:google/nano-banana', 'Nano Banana', 'text-to-image', 5],
  ['decoy-image', 'fal-ai/flux-2-pro', 'Decoy image', 'text-to-image', 1],
  ['seedance-2.0-fast', 'bytedance/seedance-2.0-fast', 'Seedance 2.0 Fast', 'text-to-video', 28],
  ['hailuo-02-kie', 'market:hailuo/02-text-to-video-standard', 'Hailuo 02', 'text-to-video', 30],
  ['veo-3.1-lite-kie', 'crun:google/veo3-1-lite-t2v', 'Veo 3.1 Lite', 'text-to-video', 23],
  ['decoy-video', 'bytedance/seedance-2.0-fast', 'Decoy video', 'text-to-video', 2],
].map(([id, endpoint, name, modality, credits]) => {
  const record = capabilityFor(endpoint);
  return { id, name, modality, credits, gated: false, durations: lengthsFor(record), capabilities: publicCapabilities(record) };
});
const SWAPS = ['community-broomstick-flight-swap', 'community-summit-lounge-style', 'community-suit-walk'];
const paidCalls = fixture => fixture.requests.filter(row => row.method !== 'GET' && /generations|quote|debit|checkout/.test(row.path));
const fitsWidth = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const tall = async locator => {
  const box = await locator.boundingBox();
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
};

test('Create opens on the measured-fastest model with its price when the link names no model', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const fixture = await installProductFixtures(page, { models: MODELS });
  await fixture.open('/app/create');
  expect(new URL(page.url()).searchParams.has('model')).toBe(false);
  const chip = page.getByTestId('create-model-chip');
  const create = page.locator('[data-assistant-target="create.generate"]');
  await expect(page.locator('[data-assistant-target="create.prompt"]')).toHaveAttribute('data-client-ready', 'true');
  await expect(chip).toHaveAttribute('data-model-id', 'nano-banana-kie');
  await expect(chip).toContainText('Nano Banana');
  await expect(create).toContainText('5 credits');
  await page.screenshot({ path: testInfo.outputPath('default-image.png') });

  await page.getByTestId('create-goal-menu').click();
  await page.getByTestId('create-goal-video').click();
  await expect(chip).toHaveAttribute('data-model-id', 'veo-3.1-lite-kie');
  await expect(chip).toContainText('Veo 3.1 Lite');
  await expect(create).toContainText('23 credits');
  expect(await fitsWidth(page)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('default-video.png') });
  expect(paidCalls(fixture)).toEqual([]);
});

test('Home swap cards keep Play, Pause and Retry with reduced motion, beside a working card link', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 800 });
  let broken = false;
  await page.route('**/showcase/*.mp4', route => broken ? route.fulfill({ status: 404, body: '' }) : route.fallback());
  const fixture = await installProductFixtures(page, {
    routes: async ({ url, json }) => {
      if (url.pathname !== '/api/catalog' || !url.searchParams.has('template_swap_row')) return false;
      await json({ items: SWAPS.map(id => ({ id, credits: 40 })) });
      return true;
    },
  });
  await fixture.open('/app');
  const cards = page.locator('[data-swap-row] li');
  await expect(cards).toHaveCount(SWAPS.length);
  const card = cards.first();
  await card.scrollIntoViewIfNeeded();
  const play = card.getByRole('button', { name: /^Play / });
  await expect(play).toBeVisible();
  await expect(card.locator('video')).toHaveCount(0); // reduced motion: nothing moves until a press
  await expect(card.locator('a button')).toHaveCount(0);
  await tall(play);
  await page.screenshot({ path: testInfo.outputPath('swap-play.png') });

  await play.focus();
  await page.keyboard.press('Enter');
  const pause = card.getByRole('button', { name: /^Pause / });
  await expect(pause).toBeFocused();
  await expect(card.locator('video')).toHaveCount(1);
  expect(new URL(page.url()).pathname).toBe('/app');
  await pause.click();
  await expect(play).toBeVisible();

  broken = true;
  const second = cards.nth(1);
  await second.scrollIntoViewIfNeeded();
  await second.getByRole('button', { name: /^Play / }).click();
  const retry = second.getByRole('button', { name: /retry|try again/i });
  await expect(retry).toBeVisible();
  await expect(second).toContainText('Preview did not load');
  await tall(retry);
  await page.screenshot({ path: testInfo.outputPath('swap-retry.png') });
  broken = false;
  await retry.click();
  await expect(second.getByRole('button', { name: /^Pause / })).toBeVisible();
  expect(await fitsWidth(page)).toBe(true);

  // A press on the picture itself still reaches the card link.
  await card.scrollIntoViewIfNeeded();
  const href = await card.evaluate(node => {
    const box = node.getBoundingClientRect();
    return document.elementFromPoint(box.left + box.width / 2, box.top + 40)?.closest('a')?.getAttribute('href');
  });
  expect(href).toBe(`/app/create?preset=${SWAPS[0]}`);
  expect(paidCalls(fixture)).toEqual([]);
});
