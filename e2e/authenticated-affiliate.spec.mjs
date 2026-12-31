import { test, expect } from './fixtures/authenticated-product.mjs';
import { installAccessFixtures } from './fixtures/access-product.mjs';

test('an enrolled creator sees their rate, copies their link and switches from sales to recorded payments', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator,'clipboard',{ configurable:true, value:{ writeText: async value => { window.copiedLink=value; } } });
  });
  const date = '2026-10-01T00:00:00Z';
  const fixture = await installAccessFixtures(page, { routes: async ({ url, origin, method, json }) => {
    if (url.origin !== origin || url.pathname !== '/api/v1/affiliate' || method !== 'GET') return false;
    const view = url.searchParams.get('view');
    if (view === 'membership') return json({ enrolled:true });
    expect(['sales','payments']).toContain(view);
    expect(url.searchParams.get('page')).toBe('0');
    return json({
      enrolled:true, code:'SKY72DJ83R', joined_at:date, as_of:'2026-11-01T00:00:00Z',
      rate_bps:1250, referrals:1, orders:1, store_orders:0, pending_cents:0,
      balance_cents:675, paid_cents:325, net_cents:10000, has_more:false,
      months:[{ month:'2026-10-01', net_cents:10000, commission_cents:1000 }],
      rows:view === 'sales' ? [{ kind:'pack', state:'paid', channel:'web', paid_at:date, available_at:'2026-10-15T00:00:00Z',
        rate_bps:1000, gross_cents:10000, net_cents:10000, commission_cents:1000 }] : [{ amount_cents:325, recorded_at:date }],
    });
  } });
  await fixture.open('/app/account');
  await page.getByRole('link', { name:'Affiliate dashboard', exact:true }).click();
  await expect(page.getByRole('heading', { name:'Affiliate dashboard' })).toBeVisible();
  await expect(page.getByText('$6.75',{exact:true})).toBeVisible();
  await expect(page.getByText('12.5%',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Copy affiliate link'}).click();
  await expect(page.getByRole('button',{name:'Link copied'})).toBeVisible();
  expect(await page.evaluate(() => window.copiedLink)).toBe('https://veyrnox.ai/?ref=SKY72DJ83R');
  const activity=page.getByRole('region',{name:'Affiliate activity'});
  await expect(activity).toContainText('Credit pack');
  await expect(activity).toContainText('10%');
  await activity.getByRole('button',{name:'Payments'}).click();
  await expect(activity).toContainText('Payment recorded');
  await expect(activity).toContainText('$3.25');
  await expect(activity).not.toContainText('Credit pack');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
