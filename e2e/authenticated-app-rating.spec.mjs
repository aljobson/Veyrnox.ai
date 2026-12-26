import { test, expect, installProductFixtures, SYNTHETIC_USER } from './fixtures/authenticated-product.mjs';
import { LOCALE_COOKIE } from '../lib/i18n/localeCookie.mjs';
import arabic from '../lib/i18n/messages/app/ar/wins.mjs';

// The App Store rating request. No deployed setting turns it on, so the normal run checks that it stays away. The "on" case
// needs a local server started with LOCALES_ENABLED, appRatingPrompt and a made-up appStoreId; the store page itself is answered here.
const ON = process.env.QA_APP_RATING === '1';
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });
// The result card and the request both listen for a Win, and the second can start a moment after the page looks ready.
const listen = page => page.addInitScript(() => {
  const add = window.addEventListener;
  window.addEventListener = function (name, ...rest) { if (name === 'veyrnox:generation-succeeded') window.winListeners = (window.winListeners || 0) + 1; return add.call(this, name, ...rest); };
});
const win = async (page, id) => { await page.waitForFunction(count => window.winListeners >= count, ON ? 2 : 1); await page.evaluate(job_id => window.dispatchEvent(new CustomEvent('veyrnox:generation-succeeded', {
  detail: { job_id, label: 'Synthetic result', credits: 2, non_job: true, target: '/app/library' },
})), id); };

async function setup(page) {
  const account = { metadata: {}, saves: [], store: [] };
  const routes = ({ url, method, body, json, route, origin }) => {
    if (method === 'GET' && url.pathname === '/api/v1/wins') return json({ ok: true, all: { creations: { total: 3 } }, milestones: [] });
    if (url.pathname === '/auth/v1/user') {
      const cors = { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET, PUT, OPTIONS', 'access-control-allow-headers': '*, authorization, apikey, content-type' };
      if (method === 'PUT') { account.saves.push(body); account.metadata = { ...account.metadata, ...body.data }; }
      return json({ ...SYNTHETIC_USER, user_metadata: account.metadata }, 200, cors);
    }
    if (method === 'PUT' && url.pathname === '/api/v1/account/language') return json({ ok: true });
    if (method === 'GET' && /^\/api\/v1\/jobs\/synthetic-[^/]+\/asset$/.test(url.pathname)) return json({ error: 'not_found' }, 404);
    if (url.hostname === 'apps.apple.com') { account.store.push(url.href); return route.fulfill({ status: 200, contentType: 'text/html', body: '<title>Store</title>' }).then(() => true); }
    return false;
  };
  await listen(page);
  return { fixture: await installProductFixtures(page, { routes }), account };
}

test('a Win asks nothing while the rating request is off', async ({ page }) => {
  test.skip(ON, 'this server has the request switched on');
  test.setTimeout(150_000);
  const { fixture, account } = await setup(page);
  await fixture.open('/app/library');
  await win(page, 'synthetic-off');
  const card = page.locator('[data-ready-card]');
  await expect(card).toBeVisible();
  await card.locator('.vx-ready-close').click();
  await page.waitForTimeout(7000);
  await expect(page.getByTestId('app-rating-prompt')).toHaveCount(0);
  await expect(page.locator('a[href*="apps.apple.com"]')).toHaveCount(0);
  expect(account.saves).toEqual([]);
});

test('each Win asks in its own dialog until the store link is used', async ({ page }) => {
  test.skip(!ON, 'needs a local server with the request switched on');
  test.setTimeout(150_000);
  const { fixture, account } = await setup(page);
  await fixture.open('/app/library');
  const card = page.locator('[data-ready-card]'), prompt = page.getByTestId('app-rating-prompt');

  await win(page, 'synthetic-1');
  await expect(card).toBeVisible();
  await page.waitForTimeout(6000);
  await expect(prompt, 'not over the result card').toHaveCount(0);
  await shot(page, 'rating-1-win-card');
  await card.locator('.vx-ready-close').click();
  await expect(prompt).toBeVisible({ timeout: 15000 });
  await expect(card).toHaveCount(0);
  await expect(prompt.getByRole('heading')).toHaveText('Enjoying your creation?');
  await expect(prompt.getByRole('link')).toHaveText('Rate Veyrnox on the App Store');
  await expect(prompt.getByRole('button')).toHaveText('Not now');
  await expect(prompt).not.toContainText('rate.');
  await shot(page, 'rating-2-prompt');
  await prompt.getByRole('button').click();
  await expect(prompt).toHaveCount(0);
  expect(account.saves).toEqual([]);

  await win(page, 'synthetic-2');
  await card.locator('.vx-ready-close').click();
  await expect(prompt).toBeVisible({ timeout: 15000 });
  const popup = page.waitForEvent('popup');
  await prompt.getByRole('link').click();
  await popup;
  await expect(prompt).toHaveCount(0);
  await expect.poll(() => account.saves).toEqual([{ data: { app_store_rated: true } }]);
  await expect.poll(() => account.store.length).toBe(1);

  await page.reload();
  await fixture.settle();
  await win(page, 'synthetic-3');
  await card.locator('.vx-ready-close').click();
  await page.waitForTimeout(7000);
  await expect(prompt, 'rated on the account, so a new page does not ask').toHaveCount(0);
});

test('the request reads in the language of the app', async ({ page }) => {
  test.skip(!ON, 'needs a local server with the request switched on');
  test.setTimeout(150_000);
  const { fixture } = await setup(page);
  await page.context().addCookies([{ name: LOCALE_COOKIE, value: 'ar', url: test.info().project.use.baseURL }]);
  await fixture.open('/app/library');
  await win(page, 'synthetic-4');
  await page.locator('[data-ready-card] .vx-ready-close').click();
  const prompt = page.getByTestId('app-rating-prompt');
  await expect(prompt).toBeVisible({ timeout: 15000 });
  await expect(prompt.getByRole('heading')).toHaveText(arabic['rate.title']);
  await expect(prompt).toHaveCSS('direction', 'rtl');
  await shot(page, 'rating-3-arabic');
});
