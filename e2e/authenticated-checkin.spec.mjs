// Synthetic flow: the daily check-in (ADR-0257) in a real browser, with stored replies. No database.
import { test, expect, installProductFixtures } from './fixtures/authenticated-product.mjs';

const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });
const PAYING = { ok: true, eligible: true, claimed_today: false, streak: 2, next_day: 3, next_credits: 1, rewards: [1, 1, 1, 1, 1, 1] };
const NO_PLAN = { ok: true, eligible: false };

async function setup(page, first) {
  const server = { status: first, reads: 0, claims: 0 };
  // What the Credits page reads besides the check-in.
  const pageReads = {
    '/api/credit-subscription-plans': [{ error: 'subscriptions_not_open' }, 403],
    '/api/v1/subscriptions/plans': [{ error: 'subscriptions_not_open' }, 403],
    '/api/credit-packs': [{ packs: [] }], '/api/v1/credit-packs': [{ packs: [] }],
    '/api/v1/ledger/usage': [{ spent: { day: 0, week: 0, month: 0 }, truncated: false }],
    '/api/v1/ledger': [{ entries: [], next: null }], '/api/v1/top-ups': [{ top_ups: [], next: null }],
  };
  const routes = ({ url, method, json, state }) => {
    if (method === 'GET' && Object.hasOwn(pageReads, url.pathname)) return json(...pageReads[url.pathname]);
    if (url.pathname !== '/api/v1/checkin') return false;
    if (method !== 'POST') { server.reads++; return json(server.status); }
    server.claims++; state.balance += 1;
    server.status = { ...PAYING, claimed_today: true, streak: 3 };
    return json({ ok: true, already_claimed: false, streak: 3, day: 3, credits: 1, balance_after: state.balance });
  };
  // The storage notice sits under the dialog, so it is answered before the page opens.
  await page.addInitScript(ack => { if (globalThis.origin !== 'null') localStorage.setItem('veyrnox_storage_notice', ack); }, 'ack-2026-10-referral');
  return { server, fixture: await installProductFixtures(page, { routes }) };
}
const dialog = page => page.getByRole('dialog', { name: 'Earn Credits by Checking In' });
const entry = page => page.getByRole('button', { name: 'Daily check-in' });

test('a paying member is invited once, claims 1 credit, and can open it again from Credits', async ({ page }) => {
  test.setTimeout(150_000);
  const { server, fixture } = await setup(page, PAYING);
  await fixture.open('/app/credits');
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByTestId('checkin-today')).toHaveText('1 credit');
  await shot(page, 'checkin-1-invitation');
  await dialog(page).getByRole('button', { name: 'Check in' }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(server.claims).toBe(1);
  await expect(entry(page)).toBeVisible();
  await shot(page, 'checkin-2-credits-button');
  await entry(page).click();
  await expect(dialog(page).getByRole('button', { name: 'Claimed today' })).toBeDisabled();
  await shot(page, 'checkin-3-claimed');
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await fixture.reload();
  await expect(entry(page)).toBeVisible();
  await expect(dialog(page), 'not a second time today').toHaveCount(0);
});

test('without a paid plan nothing shows, until a plan goes live on the page', async ({ page }) => {
  test.setTimeout(150_000);
  const { server, fixture } = await setup(page, NO_PLAN);
  await fixture.open('/app/credits');
  await expect.poll(() => server.reads).toBe(1);
  await page.waitForTimeout(1500);
  await expect(dialog(page)).toHaveCount(0);
  await expect(entry(page)).toHaveCount(0);
  await shot(page, 'checkin-4-no-plan');
  server.status = PAYING;
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('veyrnox:balance-changed')));
  await expect(dialog(page)).toBeVisible();
  expect(server.claims).toBe(0);
});
