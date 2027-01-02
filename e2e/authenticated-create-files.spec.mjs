import { test, expect, installProductFixtures, SYNTHETIC_MODELS } from './fixtures/authenticated-product.mjs';
import { readFileSync } from 'node:fs';
import { capabilityFor, lengthsFor, publicCapabilities } from '../lib/modelCapabilities.js';

// Every attached file is seen or heard as itself on Create, and a file the open model cannot use holds Create back.
const model = (id, endpoint, modality, credits) => {
  const record = capabilityFor(endpoint);
  return { id, name: `Synthetic ${id}`, modality, credits, gated: false, durations: lengthsFor(record), capabilities: publicCapabilities(record) };
};
const models = [...SYNTHETIC_MODELS,
  model('kling-3.0-i2v', 'fal-ai/kling-video/v3/pro/image-to-video', 'image-to-video', 40),
  model('kling-avatar', 'fal-ai/kling-video/ai-avatar/v2/standard', 'image-to-video', 30)];
const many = { ...models.at(-2), id: 'many-photos', name: 'Synthetic many-photos' };
many.capabilities = { ...many.capabilities, media: { image: { ...many.capabilities.media.image, maxFiles: 4 } } };
models.push(many);
const photo = () => ({ name: 'portrait.jpg', mimeType: 'image/jpeg', buffer: readFileSync(new URL('../public/showcase/viral-floral-pool-portrait.jpg', import.meta.url)) });
const clip = () => ({ name: 'clip.mp4', mimeType: 'video/mp4', buffer: readFileSync(new URL('../tests/fixtures/editor-render-360p30.mp4', import.meta.url)) });
// One second of 8 kHz mono tone: Create checks the first bytes, and the player must be able to read it.
const song = () => {
  const samples = 8000, bytes = Buffer.alloc(44 + samples);
  bytes.write('RIFF', 0); bytes.writeUInt32LE(36 + samples, 4); bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24); bytes.writeUInt32LE(8000, 28); bytes.writeUInt16LE(1, 32); bytes.writeUInt16LE(8, 34);
  bytes.write('data', 36); bytes.writeUInt32LE(samples, 40);
  for (let i = 0; i < samples; i++) bytes[44 + i] = 128 + Math.round(60 * Math.sin(i / 3));
  return { name: 'song.wav', mimeType: 'audio/wav', buffer: bytes };
};

const create = page => page.locator('[data-assistant-target="create.generate"]');
const notice = page => page.getByTestId('create-file-notice');
const loadedPicture = picture => expect.poll(() => picture.evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
const loadedPlayer = player => expect.poll(() => player.evaluate(node => node.duration)).toBeGreaterThan(0);
const paidRequests = fixture => fixture.requests.filter(row => row.method === 'POST' && ['/api/v1/generations', '/api/v1/uploads'].includes(row.path));

async function open(page, path, routes) {
  await page.setViewportSize({ width: 320, height: 780 });
  const fixture = await installProductFixtures(page, { models, routes });
  await fixture.open(path);
  return fixture;
}
async function attach(page, files) {
  await page.getByTestId('create-add-files').click();
  await page.getByTestId('create-attach').setInputFiles(files);
  await page.getByTestId('add-files-confirm').click();
  await expect(page.getByTestId('add-files-dialog')).toBeHidden();
}
async function fits(page, controls, view) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const count = await page.locator('[data-prompt-count]').first().boundingBox();
  expect(count === null || count.x + count.width <= 304).toBe(true);
  for (const control of await controls.all()) {
    const box = await control.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(box.x >= 0 && box.x + box.width <= 320).toBe(true);
  }
  // Evidence for the reviewer, kept in the run's output.
  await controls.last().scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath(`${view}-320.png`) });
}

test('words typed as soon as Create opens are kept when the sign-in answers late', async ({ page }) => {
  // Create keeps its form switched off until the sign-in answers: here, one second after the page has loaded.
  const late = new Promise(resolve => page.once('load', () => setTimeout(resolve, 1_000)));
  await open(page, '/app/create?model=flux-2-pro', async ({ url }) => {
    if (url.pathname === '/api/auth/session') await late;
    return false;
  });
  const prompt = page.locator('[data-assistant-target="create.prompt"]');
  await prompt.fill('A harbour at dawn');
  await expect(create(page)).toBeEnabled();
  await expect(prompt).toHaveValue('A harbour at dawn');
});

test('a photo the open model cannot use is shown, holds Create back, and moves only on Switch', async ({ page }) => {
  const fixture = await open(page, '/app/create?model=flux-2-pro');
  await page.locator('[data-assistant-target="create.prompt"]').fill('A harbour at dawn');
  await expect(create(page)).toBeEnabled();
  await attach(page, [photo()]);
  await expect(page.getByTestId('create-files-left-out')).toContainText('Synthetic flux-2-pro');
  await loadedPicture(notice(page).getByRole('img', { name: 'portrait.jpg' }));
  await expect(create(page)).toBeDisabled();
  const controls = notice(page).getByRole('button');
  await expect(controls).toHaveCount(2);
  await fits(page, controls, 'unused-photo');
  const above = await notice(page).boundingBox(), button = await create(page).boundingBox();
  expect(above.y + above.height).toBeLessThanOrEqual(button.y);
  await controls.last().click();
  await expect(page.getByTestId('create-files-left-out')).toHaveText('');
  await expect(notice(page)).toBeFocused();
  await loadedPicture(page.locator('img[src^="blob:"]').first());
  await expect(create(page)).toBeEnabled();
  expect(paidRequests(fixture)).toEqual([]);
});

test('removing the unused photo gives Create back on the same model', async ({ page }) => {
  await open(page, '/app/create?model=flux-2-pro');
  await page.locator('[data-assistant-target="create.prompt"]').fill('A harbour at dawn');
  await attach(page, [photo()]);
  await expect(create(page)).toBeDisabled();
  await notice(page).getByRole('button', { name: /portrait\.jpg/ }).click();
  await expect(page.getByTestId('create-files-left-out')).toHaveText('');
  await expect(create(page)).toBeEnabled();
  await expect(page.locator('img[src^="blob:"]')).toHaveCount(0);
});

test('a photo and a song on a photo model: both are kept, the song plays, Switch offers the model for both', async ({ page }) => {
  const fixture = await open(page, '/app/create?model=seedance-2.0-fast');
  await page.locator('[data-assistant-target="create.prompt"]').fill('Singing to camera');
  await attach(page, [photo(), song()]);
  await loadedPlayer(notice(page).locator('audio'));
  await loadedPicture(page.locator('[data-assistant-target="create.upload"] img[src^="blob:"]'));
  await expect(create(page)).toBeDisabled();
  const controls = notice(page).getByRole('button');
  await fits(page, controls, 'mixed-pick');
  await expect(controls.last()).toContainText('Synthetic kling-avatar');
  await controls.last().click();
  await expect(page.getByTestId('create-files-left-out')).toHaveText('');
  await loadedPlayer(page.locator('[data-assistant-target="create.upload"] audio'));
  await loadedPicture(page.locator('[data-assistant-target="create.upload"] img[src^="blob:"]'));
  expect(paidRequests(fixture)).toEqual([]);
});

test('an attached video and its speech are players, with no tick', async ({ page }) => {
  await open(page, '/app/create?model=latentsync');
  await page.getByTestId('source-upload-video').setInputFiles(clip());
  await page.getByTestId('source-upload-audio').setInputFiles(song());
  const upload = page.locator('[data-assistant-target="create.upload"]');
  await loadedPlayer(upload.locator('video'));
  await loadedPlayer(upload.locator('audio'));
  await upload.getByRole('group', { name: 'song.wav' }).getByRole('button', { name: 'Play' }).click();
  await expect.poll(() => upload.locator('audio').evaluate(node => node.currentTime)).toBeGreaterThan(0);
  await fits(page, upload.locator('button, label'), 'video-and-speech');
});

test('a numbered template photo slot shows the picture', async ({ page }) => {
  await open(page, '/app/create?preset=community-truck-window-confrontation');
  await expect(page.getByText('Opening template')).toBeHidden();
  await page.locator('fieldset input[type="file"]').first().setInputFiles(photo());
  const slot = page.locator('fieldset').filter({ has: page.locator('input[type="file"]') });
  await loadedPicture(slot.getByRole('img', { name: 'Photo 1' }));
  await fits(page, slot.locator('button, label'), 'template-photo');
});

test('several photos: every control is 48px both ways, says its file, and shows keyboard focus', async ({ page }) => {
  await open(page, '/app/create?model=many-photos');
  const upload = page.locator('[data-assistant-target="create.upload"]'), add = page.getByTestId('source-upload-image');
  for (const name of ['one.jpg', 'two.jpg', 'three.jpg']) {
    await add.setInputFiles({ ...photo(), name });
    await expect(upload.getByText(name)).toBeVisible();
  }
  const controls = upload.locator('button:visible, label:visible');
  for (const control of await controls.all()) {
    const box = await control.boundingBox();
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
  }
  await expect(upload.getByRole('button', { name: 'Move earlier two.jpg' })).toBeVisible();
  await expect(upload.getByRole('button', { name: / three\.jpg$/ })).toHaveCount(2);
  const ring = () => add.evaluate(node => {
    const style = getComputedStyle(node.closest('label'));
    return document.activeElement === node && style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 2;
  });
  // Forward from the last file's Remove button, then back from whatever follows Add.
  await upload.getByRole('button', { name: /^Remove.*three\.jpg$/ }).focus();
  for (let i = 0; i < 3 && !(await ring()); i++) await page.keyboard.press('Tab');
  expect(await ring()).toBe(true);
  await fits(page, controls, 'several-photos');
  await page.keyboard.press('Tab');
  expect(await ring()).toBe(false);
  await page.keyboard.press('Shift+Tab');
  expect(await ring()).toBe(true);
});

test('after a reload, Reattach fits at 320, shows keyboard focus, and the file is not called ready', async ({ page }) => {
  await open(page, '/app/create?model=many-photos');
  const upload = page.locator('[data-assistant-target="create.upload"]'), add = page.getByTestId('source-upload-image');
  await page.locator('[data-assistant-target="create.prompt"]').fill('A harbour at dawn');
  for (const name of ['one.jpg', 'two.jpg']) {
    await add.setInputFiles({ ...photo(), name });
    await expect(upload.getByText(name)).toBeVisible();
  }
  await expect.poll(() => page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }).includes('needsUpload'))).toBe(true);
  await page.reload();
  const reattach = upload.locator('label').filter({ has: page.locator('input:not([data-testid])') });
  await expect(reattach).toHaveCount(2);
  await expect(upload.getByText(/^Ready/)).toHaveCount(0);
  const ring = () => reattach.last().evaluate(node => {
    const style = getComputedStyle(node);
    return node.contains(document.activeElement) && style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 2;
  });
  await add.focus();
  for (let i = 0; i < 6 && !(await ring()); i++) await page.keyboard.press('Shift+Tab');
  expect(await ring()).toBe(true);
  await fits(page, upload.locator('button:visible, label:visible'), 'reattach');
});
