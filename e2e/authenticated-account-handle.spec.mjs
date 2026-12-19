// Synthetic flow: the real account and Cinema screens in a real browser with stored handle replies. No database.
import { test, expect } from './fixtures/authenticated-product.mjs';
import { installAccessFixtures } from './fixtures/access-product.mjs';
import { HANDLE_SURFACES, notOpenHandleState } from '../lib/accountHandle.js';

const HANDLE = 'synthetic_creator';
const HANDLE_PATH = '/api/v1/account/handle';
const CONSENT_PATH = `${HANDLE_PATH}/consent`;
const PROFILE_PATH = '/api/v1/social-cinema/profile';
const snapshot = ({ state = 'active', handle = HANDLE, cinema = {} } = {}) => ({
  state, handle,
  surfaces: Object.fromEntries(HANDLE_SURFACES.map(surface => [surface, { consented: false, profile_handle: null, ...(surface === 'cinema' ? cinema : {}) }])),
});

/** Stores the handle state and the Cinema profile. `refuse` is the [code, status] a profile save is refused with. */
async function install(page, { handles = notOpenHandleState(), refuse = null } = {}) {
  const held = { handles, profile: null };
  const consent = (surface, consented) => {
    held.handles = { ...held.handles, surfaces: { ...held.handles.surfaces, [surface]: { ...held.handles.surfaces[surface], consented } } };
  };
  const fixture = await installAccessFixtures(page, { preview: true, routes: async ({ url, origin, method, body, json }) => {
    if (url.origin !== origin) return false;
    if (url.pathname === HANDLE_PATH) {
      if (method === 'POST') held.handles = { ...held.handles, handle: HANDLE };
      return json(held.handles);
    }
    if (url.pathname === CONSENT_PATH) {
      consent(body.surface, method === 'POST');
      const at = '2026-12-19T08:00:00Z';
      return json(method === 'POST' ? { surface: body.surface, handle: body.expected_handle, consented_at: at } : { surface: body.surface, revoked_at: at });
    }
    if (url.pathname === PROFILE_PATH) {
      if (method === 'GET') return json({ profile: held.profile });
      if (refuse) return json({ error: refuse[0] }, refuse[1]);
      held.profile = body;
      return json({ profile: held.profile }, 201);
    }
    if (url.pathname === '/api/v1/creators/apply' && method === 'GET') return json({ application: null });
    return false;
  } });
  return { fixture, held };
}
const writes = fixture => fixture.requests.filter(entry => entry.method !== 'GET' && /\/(?:account\/handle(?:\/consent)?|social-cinema\/profile)$/.test(entry.path))
  .map(({ method, path, body }) => ({ method, path, body }));
const card = page => page.locator('section[aria-labelledby="handle-heading"]');
const question = page => page.getByTestId('handle-consent');

async function openCinema(page, options) {
  const { fixture, held } = await install(page, options);
  expect((await fixture.open('/social-cinema')).status()).toBe(200);
  await expect(page.locator('#cinema-name')).toBeVisible();
  return { fixture, held };
}
async function fitsWidths(page, target) {
  const before = page.viewportSize();
  for (const width of [375, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const box = await target.boundingBox();
    expect(box.x, `${width}px left edge`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${width}px right edge`).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px page width`).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize(before);
}
async function tallEnough(buttons) {
  for (const button of await buttons.all()) expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
}

test('while handles are not open, the account page and the Cinema form stay as they were', async ({ page }) => {
  const { fixture } = await openCinema(page);
  await page.locator('#cinema-username').fill('my_typed_name');
  await page.locator('#cinema-name').fill('Synthetic Name');
  await page.locator('#cinema-name').press('Enter');
  await expect(page.getByText('@my_typed_name')).toBeVisible();
  expect(writes(fixture)).toEqual([{ method: 'POST', path: PROFILE_PATH, body: { username: 'my_typed_name', display_name: 'Synthetic Name', bio: '' } }]);
  await fixture.open('/app/account');
  await expect(page.getByTestId('account-password-heading')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test('the Cinema form asks first, sends nothing on cancel, then records permission before it publishes', async ({ page }) => {
  const { fixture } = await openCinema(page, { handles: snapshot() });
  await expect(page.getByText(`@${HANDLE}`)).toBeVisible();
  await expect(page.locator('#cinema-username')).toHaveCount(0);
  await page.locator('#cinema-name').fill('Synthetic Name');
  const submit = page.getByRole('button', { name: 'Create my profile' });
  await submit.click();
  await expect(question(page)).toContainText(`@${HANDLE}`);
  await expect(question(page)).toContainText('It may contain part of your real name.');
  await expect(question(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
  await fitsWidths(page, question(page));
  await tallEnough(question(page).getByRole('button'));

  await page.keyboard.press('Escape');
  await expect(question(page)).toHaveCount(0);
  await expect(submit).toBeFocused();
  await submit.click();
  await question(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(question(page)).toHaveCount(0);
  expect(writes(fixture), 'nothing is sent before permission').toEqual([]);

  await submit.click();
  await question(page).getByRole('button', { name: 'Allow and continue' }).click();
  await expect(page.locator('#cinema-name')).toHaveCount(0);
  await expect(page.getByText(`@${HANDLE}`)).toBeVisible();
  expect(writes(fixture)).toEqual([
    { method: 'POST', path: CONSENT_PATH, body: { surface: 'cinema', expected_handle: HANDLE } },
    { method: 'POST', path: PROFILE_PATH, body: { username: HANDLE, display_name: 'Synthetic Name', bio: '' } },
  ]);
});

test('a refused save says permission is still on and lets the person withdraw it there', async ({ page }) => {
  const { fixture, held } = await openCinema(page, { handles: snapshot(), refuse: ['invalid_profile', 400] });
  await page.locator('#cinema-name').fill('Synthetic Name');
  await page.getByRole('button', { name: 'Create my profile' }).click();
  await question(page).getByRole('button', { name: 'Allow and continue' }).click();
  await expect(page.getByText('Nothing was published. Your permission to show this handle is still on.')).toBeVisible();
  await page.getByRole('button', { name: 'Withdraw permission' }).click();
  await expect(page.getByText(/^Permission withdrawn\./)).toBeVisible();
  expect(held.handles.surfaces.cinema.consented).toBe(false);
  expect(writes(fixture).at(-1)).toEqual({ method: 'DELETE', path: CONSENT_PATH, body: { surface: 'cinema' } });
});

test('the account card creates a handle, shows each place, and withdraws permission while paused', async ({ page }) => {
  const { fixture, held } = await install(page, { handles: snapshot({ handle: null }) });
  await fixture.open('/app/account');
  await card(page).getByRole('button', { name: 'Create my handle' }).click();
  await expect(card(page).getByText(`@${HANDLE}`)).toBeVisible();
  expect(writes(fixture)).toEqual([{ method: 'POST', path: HANDLE_PATH, body: {} }]);
  await expect(card(page).getByRole('listitem')).toHaveCount(3);

  held.handles = snapshot({ state: 'paused', cinema: { consented: true, profile_handle: HANDLE } });
  await fixture.open('/app/account');
  await expect(card(page)).toContainText('Handles are paused right now. You can still withdraw permission.');
  await expect(card(page).getByRole('button', { name: 'Create my handle' })).toHaveCount(0);
  const withdraw = card(page).getByRole('button', { name: 'Withdraw permission: Cinema profile' });
  await tallEnough(withdraw);
  await fitsWidths(page, card(page));
  await withdraw.click();
  await expect(card(page).getByRole('status')).toContainText('Permission withdrawn.');
  await expect(withdraw).toHaveCount(0);
});

test('the handle stays left to right when the question is read right to left', async ({ page }) => {
  await openCinema(page, { handles: snapshot() });
  // The local build speaks English only, so the page direction is set here, as for the other fixture specs.
  await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
  await page.locator('#cinema-name').fill('Synthetic Name');
  await page.locator('#cinema-name').press('Enter');
  const name = question(page).locator('bdi');
  await expect(name).toHaveText(`@${HANDLE}`);
  expect(await question(page).evaluate(node => [getComputedStyle(node).direction, getComputedStyle(node.querySelector('bdi')).direction])).toEqual(['rtl', 'ltr']);
  await fitsWidths(page, question(page));
});
