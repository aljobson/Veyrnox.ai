import { test, expect, installProductFixtures, SYNTHETIC_USER } from './fixtures/authenticated-product.mjs';
import { readFileSync } from 'node:fs';
import { publicModelId } from '../lib/publicModelIds.js';

// Any model can be picked on Create from any other one, with a template open and with a photo attached. The price follows
// at once and the request names the model on screen. Every request is answered here: nothing is generated or charged.
const models = JSON.parse(readFileSync(new URL('../tests/fixtures/createPickerCatalog.json', import.meta.url), 'utf8'));
const photo = () => ({ name: 'portrait.jpg', mimeType: 'image/jpeg', buffer: readFileSync(new URL('../public/showcase/viral-floral-pool-portrait.jpg', import.meta.url)) });
const create = page => page.locator('[data-assistant-target="create.generate"]');
const chip = page => page.getByTestId('create-model-chip');
const rows = page => page.locator('[data-assistant-target="create.models"] button[data-chip-option][data-model-id]');
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });
const apiRow = id => models.find(model => model.id === publicModelId(id));

const routes = ({ url, method, body, json, route }) => {
  if (url.pathname === '/api/v1/uploads' && method === 'POST') return json({ upload_url: `${url.origin}/synthetic-photo.jpg`, key: `uploads/${SYNTHETIC_USER.id}/00000000-0000-4000-8000-000000000022.jpg`, content_type: body.content_type });
  if (url.pathname === '/synthetic-photo.jpg' && method === 'PUT') return route.fulfill({ status: 200, body: '' }).then(() => true);
  if (url.pathname === '/api/v1/generations' && method === 'POST') return json({ error: 'insufficient_balance' }, 402);
  return false;
};
async function open(page, path) {
  const fixture = await installProductFixtures(page, { models, routes });
  await fixture.open(path);
  await expect(chip(page)).toHaveAttribute('data-model-id', /./);
  await expect(create(page)).toContainText(/\d/);
  return fixture;
}
async function attach(page) {
  await page.getByTestId('create-add-files').click();
  await page.getByTestId('create-attach').setInputFiles([photo()]);
  await page.getByTestId('add-files-confirm').click();
  await expect(page.getByTestId('add-files-dialog')).toBeHidden();
}
async function pick(page, id) {
  await chip(page).click();
  const row = rows(page).and(page.locator(`[data-model-id="${id}"]`));
  for (const button of await rows(page).all()) await expect(button).toBeEnabled();
  await row.click();
  await expect(chip(page)).toHaveAttribute('data-model-id', id);
  await page.keyboard.press('Escape');
}
async function listed(page) {
  await chip(page).click();
  const ids = await rows(page).evaluateAll(list => list.map(node => node.dataset.modelId));
  await page.keyboard.press('Escape');
  return ids;
}
const amount = async page => Number((await create(page).innerText()).replace(/,/g, '').match(/\d+/)?.[0]);
// The length on screen is the finished clip: Hailuo is priced as a 5-second clip and makes 6.
const units = async page => {
  const control = page.locator('[data-assistant-target="create.duration"]');
  return await control.count() ? Math.max(1, Math.floor(Number((await control.innerText()).match(/\d+/)?.[0]) / 5)) : 1;
};
const sent = fixture => fixture.requests.filter(row => row.method === 'POST' && row.path === '/api/v1/generations');

test('a Kling template on Create a Video: switching model works, and the price changes with it', async ({ page }) => {
  const fixture = await open(page, '/app/create?preset=community-midnight-sports-drive');
  await expect(chip(page)).toHaveAttribute('data-model-id', /^kling-/);
  const before = await amount(page);
  await shot(page, 'video-1-kling');
  await chip(page).click();
  await shot(page, 'video-2-picker');
  await page.keyboard.press('Escape');
  const ids = await listed(page);
  expect(ids.length).toBeGreaterThanOrEqual(13);
  for (const id of ids) {
    await pick(page, id);
    expect(await amount(page), id).toBe(apiRow(id).credits * await units(page));
  }
  await pick(page, 'veo-3.1-lite-kie');
  expect(await amount(page)).not.toBe(before);
  await expect(page.getByTestId('create-template-price')).toContainText('The price has changed from the template’s model');
  await expect(create(page)).toHaveText(/^Create · [\d,]+ credits$/);
  await page.getByTestId('create-template-price').scrollIntoViewIfNeeded();
  await shot(page, 'video-3-veo');
  // The unchanged template prompt cannot run here, so the page says only that and never calls the inputs ready.
  await expect(page.getByText("so this model can't run it")).toBeVisible();
  await expect(page.getByRole('link', { name: 'Use the swap screen' })).toBeVisible();
  await expect(page.getByText('Inputs ready')).toHaveCount(0);
  await expect(page.getByText('Add required media')).toHaveCount(0);
  await expect(create(page)).toBeDisabled();
  await page.getByText("so this model can't run it").scrollIntoViewIfNeeded();
  await shot(page, 'video-4-restriction-only');
  const price = await amount(page);
  await page.getByTestId('template-prompt-ready').getByRole('button').click();
  await page.locator('textarea[data-assistant-target="create.prompt"]').fill('A red car on a coast road at dusk');
  await expect(page.getByText("so this model can't run it")).toHaveCount(0);
  await expect(page.getByText('Inputs ready')).toBeVisible();
  expect(await amount(page)).toBe(price);
  expect(sent(fixture)).toEqual([]);
});

test('Create a Video sends the model that was switched to', async ({ page }) => {
  const fixture = await open(page, '/app/create?model=kling-2.6-pro-kie');
  await pick(page, 'seedance-2.0-fast');
  await page.locator('[data-assistant-target="create.prompt"]').fill('A harbour at dawn');
  await create(page).click();
  await expect.poll(() => sent(fixture).length).toBe(1);
  expect(sent(fixture)[0].body).toMatchObject({ model_id: 'seedance-2.0-fast', max_charge_credits: apiRow('seedance-2.0-fast').credits });
});

test('Create an Image with a photo attached: every model can be picked, and one that takes no photo says so', async ({ page }) => {
  const fixture = await open(page, '/app/create?preset=moody-filter');
  const start = await chip(page).getAttribute('data-model-id');
  await page.locator('[data-assistant-target="create.prompt"]').fill('A quiet street at dusk');
  await attach(page);
  await chip(page).click();
  await shot(page, 'image-1-picker-with-photo');
  await page.keyboard.press('Escape');
  const ids = await listed(page);
  expect(ids).toEqual(expect.arrayContaining(['nano-banana-pro-edit-grsai', 'nano-banana-pro-edit', 'nano-banana-kie', 'seedream-4']));
  for (const id of ids) {
    await pick(page, id);
    expect(await amount(page), id).toBe(apiRow(id).credits);
    const takesPhoto = Boolean(apiRow(id).capabilities.media.image);
    if (takesPhoto) await expect(page.getByTestId('create-files-left-out')).toBeEmpty(); else await expect(page.getByTestId('create-files-left-out')).not.toBeEmpty();
    if (takesPhoto) await expect(create(page)).toBeEnabled(); else await expect(create(page)).toBeDisabled();
  }
  await pick(page, 'nano-banana-kie');
  await expect(page.getByTestId('create-files-left-out')).toContainText('Nano Banana uses text only. Remove the photo to continue, or switch to');
  await expect(page.getByText('Choose another template')).toHaveCount(0);
  await page.getByTestId('create-files-left-out').scrollIntoViewIfNeeded();
  await shot(page, 'image-2-no-photo-model');
  const other = start === 'nano-banana-pro-edit' ? 'nano-banana-pro-edit-grsai' : 'nano-banana-pro-edit';
  await pick(page, other);
  await expect(create(page)).toHaveText(/^Create · [\d,]+ credits$/);
  await shot(page, 'image-3-photo-model');
  await create(page).click();
  await expect.poll(() => sent(fixture).length).toBe(1);
  expect(sent(fixture)[0].body.references).toHaveLength(1);
  expect(sent(fixture)[0].body.max_charge_credits).toBe(apiRow(other).credits);
});

test('four images and a photo a text-only model cannot use: Switch shows the price Create shows after it', async ({ page }) => {
  const fixture = await open(page, '/app/create?model=nano-banana-pro-edit-grsai');
  await page.locator('[data-assistant-target="create.prompt"]').fill('A quiet street at dusk');
  await attach(page);
  await page.locator('[data-assistant-target="create.count"]').click();
  await page.locator('[data-assistant-target="create.count"] button[data-chip-option]').filter({ hasText: '4' }).click();
  expect(await amount(page)).toBe(48);
  await pick(page, 'nano-banana-kie');
  const offer = page.getByTestId('create-file-notice').getByRole('button', { name: /^Switch to / });
  await expect(offer).toHaveText(/ · 48 credits$/);
  await offer.scrollIntoViewIfNeeded();
  await shot(page, 'batch-1-switch-offer');
  await offer.click();
  await expect(chip(page)).toHaveAttribute('data-model-id', 'nano-banana-pro-edit-grsai');
  await expect(create(page)).toHaveText(/^Create · 48 credits$/);
  await create(page).scrollIntoViewIfNeeded();
  await shot(page, 'batch-2-after-switch');
  expect(sent(fixture)).toEqual([]);
});
