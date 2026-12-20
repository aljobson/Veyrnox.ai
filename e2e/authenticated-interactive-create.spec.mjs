import { capabilityFor, publicCapabilities, lengthsFor } from '../lib/modelCapabilities.js';
import { test, expect, installProductFixtures, SYNTHETIC_MODELS } from './fixtures/authenticated-product.mjs';

const SPEECH = capabilityFor('fal-ai/minimax/speech-2.6-hd');
const MODELS = [...SYNTHETIC_MODELS, { id: 'minimax-speech-2.6-hd', name: 'Synthetic speech', modality: 'text-to-speech', credits: 7, gated: false, durations: lengthsFor(SPEECH), capabilities: publicCapabilities(SPEECH) }];
const paidCalls = fixture => fixture.requests.filter(row => row.method !== 'GET' && /generations|quote|debit|checkout/.test(row.path));
const fitsWidth = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
const tall = async locator => {
  const box = await locator.boundingBox();
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
};

async function openSpeech(page) {
  const fixture = await installProductFixtures(page, { models: MODELS });
  await fixture.open('/app/text-to-speech');
  const trigger = page.getByRole('button', { name: /^More/ }).and(page.locator('[aria-expanded]')).last();
  await trigger.click();
  const speed = page.getByRole('slider', { name: 'Speed', exact: true });
  await expect(speed).toBeVisible();
  return { fixture, trigger, speed };
}

test('Speech sliders follow the keyboard, reset once, close on Escape and never spend', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const { fixture, trigger, speed } = await openSpeech(page);
  const box = page.locator('.vx-live-slider').filter({ has: speed });
  const value = box.locator('output'), reset = box.getByRole('button', { name: 'Reset Speed', exact: true });
  await expect(value).toHaveText('1×');
  await expect(reset).toHaveAttribute('aria-disabled', 'true');
  await speed.focus();
  await speed.press('ArrowRight'); await expect(value).toHaveText('1.1×');
  await speed.press('Shift+ArrowRight'); await expect(value).toHaveText('2×');
  await speed.press('Home'); await expect(value).toHaveText('0.5×');
  await speed.press('End'); await expect(value).toHaveText('2×');
  await expect(speed).toHaveAttribute('aria-valuetext', '2×');

  // Rapid reversals end on the last value, and the text is right by the next frame.
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowRight']) await speed.press(key);
  await expect(value).toHaveText('1.9×');
  const nextFrame = await speed.evaluate(input => new Promise(done => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '0.7');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    requestAnimationFrame(() => done(input.closest('.vx-live-slider').querySelector('output').textContent));
  }));
  expect(nextFrame).toBe('0.7×');

  await tall(speed); await tall(reset);
  expect(await fitsWidth(page)).toBe(true);
  await reset.click();
  await expect(value).toHaveText('1×');
  await expect(box.locator('span[role="status"]')).toHaveText('Speed reset to 1×');
  await expect(reset).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(speed).toBeHidden();
  await expect(trigger).toBeFocused();
  expect(paidCalls(fixture)).toEqual([]);
});

test('Create shows only the total, and one change line under it while settings move, and sends nothing', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const fixture = await installProductFixtures(page);
  await fixture.open('/app/create?model=flux-2-pro');
  const prompt = page.locator('[data-assistant-target="create.prompt"]');
  const create = page.locator('[data-assistant-target="create.generate"]');
  await expect(prompt).toHaveAttribute('data-client-ready', 'true');
  await prompt.fill('Synthetic harbour at dawn');
  await expect(create).toContainText('2 credits');
  const change = page.locator('[data-price-change]');
  await expect(change).toHaveCount(0);

  const count = page.locator('[data-assistant-target="create.count"]');
  const pick = async number => {
    await count.locator('button').first().click();
    const option = count.locator('[data-chip-option]').filter({ hasText: new RegExp(`^${number}$`) });
    await tall(option);
    await option.click();
  };
  await pick(4);
  await expect(create).toContainText('8 credits');
  await expect(change).toHaveText('6 more than before');
  await expect(create).not.toContainText('more than before');
  await expect(page.getByRole('status').filter({ hasText: 'Price changed by +6. Now 8 credits' })).toHaveCount(1);
  await count.locator('button').first().click();
  const chosen = count.locator('[data-chip-option][aria-pressed="true"]');
  await expect(chosen).toHaveText('4');
  await expect(chosen.locator('svg')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(chosen).toBeHidden();
  await expect(count.locator('button').first()).toBeFocused();
  await pick(1);
  await expect(create).toContainText('2 credits');
  // The note goes away by itself, so an old change never stays beside a newer total.
  await expect(change).toHaveCount(0, { timeout: 10_000 });
  await tall(create);
  expect(await fitsWidth(page)).toBe(true);
  expect(paidCalls(fixture)).toEqual([]);
});

test('Escape closes a Create menu while focus is still on its chip, and only the innermost open menu', async ({ page }) => {
  const models = SYNTHETIC_MODELS.map(model => model.id === 'flux-2-pro'
    ? { ...model, capabilities: { ...model.capabilities, resolutionTiers: { base: '720p', options: [{ id: '720p', multiplier: 1 }, { id: '1080p', multiplier: 2 }] } } } : model);
  const fixture = await installProductFixtures(page, { models });
  await fixture.open('/app/create?model=flux-2-pro');
  await expect(page.locator('[data-assistant-target="create.prompt"]')).toHaveAttribute('data-client-ready', 'true');
  const chip = name => page.locator(`[data-create-chip][data-assistant-target="create.${name}"]`);
  const trigger = name => chip(name).locator('> button');
  const panel = name => chip(name).locator('> [data-create-chip-panel]');

  // A busy page can take the key before the frame that moves focus into the panel.
  await trigger('count').click();
  await expect(panel('count')).toBeVisible();
  await trigger('count').focus();
  await page.keyboard.press('Escape');
  await expect(panel('count')).toBeHidden();
  await expect(trigger('count')).toBeFocused();

  await trigger('more').click();
  await trigger('resolution').click();
  await expect(panel('resolution')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel('resolution')).toBeHidden();
  await expect(panel('more')).toBeVisible();
  await expect(trigger('resolution')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel('more')).toBeHidden();
  await expect(trigger('more')).toBeFocused();
  expect(paidCalls(fixture)).toEqual([]);
});
