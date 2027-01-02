import { test, expect, installProductFixtures, SYNTHETIC_READY_TEMPLATE_CATALOG } from './fixtures/authenticated-product.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
async function fixtureFor(page, options = {}) {
  return installProductFixtures(page, { ...options, routes: async args => {
    const { url, method, route, json, origin } = args;
    if (url.origin !== origin) return false;
    if (await options.routes?.(args)) return true;
    if (method !== 'GET') return false;
    if (url.pathname === '/_next/image' && /^\/(?:oddlings\/(?:portraits\/)?|showcase\/)[a-zA-Z0-9_.-]+\.(?:webp|png|jpe?g)$/.test(url.searchParams.get('url') || '')) {
      await route.fulfill({ status: 200, contentType: 'image/png', body: png }); return true;
    }
    if (url.pathname === '/api/popular-templates') return json({ templates: [] });
    if (url.pathname === '/api/credit-subscription-plans') return json({ error: 'subscriptions_not_open' }, 403);
    if (url.pathname === '/api/v1/social/plan') return json({ plans: [], entitlement: { tier: 'free', subscription: null } });
    if (url.pathname === '/api/v1/subscriptions/plans') return json({ error: 'subscriptions_not_open' }, 403);
    if (url.pathname === '/api/v1/subscriptions') return json({ subscription: null });
    if (url.pathname === '/api/credit-packs' || url.pathname === '/api/v1/credit-packs') return json({ packs: [
      { id: 'synthetic-small', credits: 100, price_usd_cents: 1000 },
      { id: 'synthetic-large', credits: 1200, price_usd_cents: 10000 },
    ] });
    if (url.pathname === '/api/v1/ledger/usage') return json({ spent: { day: 0, week: 0, month: 0 }, truncated: false });
    if (url.pathname === '/api/v1/ledger') return json({ entries: [], next: null });
    if (url.pathname === '/api/v1/top-ups') return json({ top_ups: [], next: null });
    return false;
  } });
}
const writes = fixture => fixture.requests.filter(row => !['GET', 'HEAD', 'OPTIONS'].includes(row.method) && !(row.method === 'POST' && row.path === '/api/auth/session' && row.body?.action === 'refresh') && !row.path.startsWith('/api/v1/library-sync'));
async function open(fixture, page, path, heading) {
  const response = await fixture.open(path);
  expect(response.status(), 'Actual first-party document must render').toBe(200);
  const title = path === '/app/library' ? page.getByTestId('library-title') : page.getByRole('heading', { name: heading, exact: true });
  // The fixture has consumed streamed segments; prove the final document has
  // one title before checking that title's visibility.
  await expect(title).toHaveCount(1);
  await expect(title).toBeVisible();
}

test('Dashboard authenticated balance and the unified template catalogue remain read-only', async ({ page }) => {
  const fixture = await fixtureFor(page);
  await open(fixture, page, '/app', 'Kling templates');
  await expect(page.getByTestId('app-credit-balance')).toBeVisible();
  const catalog = page.getByTestId('template-catalog');
  const readyCount = SYNTHETIC_READY_TEMPLATE_CATALOG.kling.length;
  await expect(catalog.getByTestId('crun-template-count')).toHaveText('1,088 templates across Kling, Seedance and Vidu');
  await expect(catalog.getByRole('heading', { name: `Ready in Veyrnox.ai · ${readyCount}`, exact: true })).toBeVisible();
  // The ready grid mounts a batch at a time (TemplateCatalog READY_BATCH = 12); Show more adds the next batch.
  const readyCards = catalog.getByTestId('template-catalog-ready').locator(':scope > li');
  await expect(readyCards).toHaveCount(Math.min(readyCount, 12));
  if (readyCount > 12) {
    await catalog.getByTestId('template-catalog-more-ready').click();
    await expect(readyCards).toHaveCount(Math.min(readyCount, 24));
  }
  const firstTemplate = SYNTHETIC_READY_TEMPLATE_CATALOG.kling[0];
  const search = catalog.getByRole('searchbox', { name: 'Search Kling templates', exact: true });
  await search.fill(firstTemplate.name);
  await expect(catalog.getByRole('heading', { name: 'Ready in Veyrnox.ai · 1', exact: true })).toBeVisible();
  await expect(catalog.getByRole('heading', { name: firstTemplate.name, exact: true })).toBeVisible();
  await search.clear();
  await expect(catalog.getByRole('heading', { name: `Ready in Veyrnox.ai · ${readyCount}`, exact: true })).toBeVisible();
  expect(writes(fixture)).toEqual([]);
});

test('Credits pack selection never accepts consent or starts checkout and closed Credit subscriptions stay closed', async ({ page }) => {
  const fixture = await fixtureFor(page);
  await open(fixture, page, '/app/credits', 'Your balance');
  const packs = page.getByTestId('credit-packs');
  const consent = packs.getByRole('checkbox');
  const buy = packs.getByTestId('credit-packs-buy');
  await expect(consent).not.toBeChecked(); await expect(buy).toBeDisabled();
  await expect(packs.locator('[data-credit-pack="synthetic-small"]')).toContainText('100 credits — $10 + applicable tax');
  await packs.locator('[data-credit-pack="synthetic-small"]').click();
  await expect(packs.locator('[data-credit-pack="synthetic-small"]').getByRole('radio')).toBeChecked();
  await expect(consent).not.toBeChecked(); await expect(buy).toBeDisabled();
  await expect(packs.locator('[data-credit-pack="synthetic-large"]')).toContainText('1,200 credits — $100 + applicable tax');
  await packs.locator('[data-credit-pack="synthetic-large"]').click();
  await expect(packs.locator('[data-credit-pack="synthetic-large"]').getByRole('radio')).toBeChecked();
  await expect(consent).not.toBeChecked(); await expect(buy).toBeDisabled();
  await expect(page.getByText(/Credit subscriptions aren't open right now/)).toBeVisible();
  await expect(page.getByText('No credit movements yet.', { exact: true })).toBeVisible();
  await expect(page.getByTestId('topup-history-empty')).toHaveText('No Top-ups yet.');
  expect(writes(fixture)).toEqual([]);
});

test('Credits unavailable balance does not invent a number and a reload recovers the protected read', async ({ page }) => {
  let unavailable = true;
  const fixture = await fixtureFor(page, { routes: ({ url, method, json }) => url.pathname === '/api/v1/balance' && method === 'GET' ? unavailable ? json({ error: 'synthetic_balance_unavailable' }, 503) : json({ balance: 1000 }) : false });
  await open(fixture, page, '/app/credits', 'Your balance');
  await expect(page.getByRole('alert').filter({ hasText: "We couldn't read your balance" })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Buy credits', exact: true })).toHaveCount(0);
  unavailable = false;
  await fixture.reload();
  await expect(page.getByRole('button', { name: 'Buy credits', exact: true })).toBeDisabled();
  await expect(page.getByRole('alert').filter({ hasText: "We couldn't read your balance" })).toHaveCount(0);
  expect(writes(fixture)).toEqual([]);
});

test('Plans header never lays the example picture on top of the six-tool guide', async ({ page }, testInfo) => {
  const plans = [['lite', 1000, 9699, 1050], ['starter', 1900, 18299, 2000], ['plus', 5900, 56900, 6200]].flatMap(([family, month, year, credits]) => [
    { id: `${family}-monthly`, billing_interval: 'month', price_usd_cents: month, credits },
    { id: `${family}-yearly`, billing_interval: 'year', price_usd_cents: year, credits },
  ]);
  const catalog = { plans, packs: [], consent_version: 'synthetic', consent_version_yearly: 'synthetic', trial_days: 0 };
  const fixture = await fixtureFor(page, { routes: ({ url, method, json }) => method === 'GET' && ['/api/credit-subscription-plans', '/api/v1/subscriptions/plans'].includes(url.pathname) ? json(catalog) : false });
  await open(fixture, page, '/app/credits', 'Your balance');
  const header = page.locator('[data-offer-surface="generation"]');
  // The picture has its real height only once its file has loaded.
  await expect.poll(() => header.locator('figure').evaluate(figure => {
    const media = figure.querySelector('img, video');
    return media.tagName === 'IMG' ? media.complete && media.naturalWidth > 0 : media.readyState > 0;
  })).toBe(true);
  const overlaps = [];
  for (const width of testInfo.project.use.isMobile ? [320, 390] : [640, 768, 1024, 1280, 1600]) {
    await page.setViewportSize({ width, height: 900 });
    for (const open of [false, true]) {
      const covered = await header.evaluate((element, isOpen) => {
        const guide = element.querySelector('[data-six-tool-guide]');
        guide.open = isOpen;
        const box = guide.getBoundingClientRect(), picture = element.querySelector('figure').getBoundingClientRect();
        return box.left < picture.right && box.right > picture.left && box.top < picture.bottom && box.bottom > picture.top;
      }, open);
      if (covered) overlaps.push(`${width}px, guide ${open ? 'open' : 'closed'}`);
    }
  }
  expect(overlaps).toEqual([]);
  expect(writes(fixture)).toEqual([]);
});

test('Oddling local reference validation refuses text files without generation or upload', async ({ page }) => {
  const fixture = await fixtureFor(page);
  await fixture.open('/app/oddlings');
  await expect(page.getByTestId('oddling-title')).toHaveText('Design the whole character.');
  await page.getByTestId('oddling-reference-file').setInputFiles({ name: 'synthetic-invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('Synthetic QA only') });
  await expect(page.getByTestId('oddling-notice')).toHaveText('Choose a JPEG, PNG, WebP or AVIF image.');
  await expect(page.getByTestId('oddling-reference-image')).toHaveCount(0);
  expect(writes(fixture)).toEqual([]);
});

test('Oddling passport save/load and styling remix preserve the local character identity without Generate', async ({ page }) => {
  const fixture = await fixtureFor(page);
  await fixture.open('/app/oddlings');
  await expect(page.getByTestId('oddling-title')).toHaveText('Design the whole character.');
  await page.getByRole('button', { name: 'Personality & show' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Synthetic QA character');
  await page.getByRole('textbox', { name: 'Never drift · visual canon', exact: true }).fill('Synthetic canon stays locked.');
  await page.getByRole('button', { name: 'Randomize styling', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Synthetic QA character');
  await expect(page.getByRole('textbox', { name: 'Never drift · visual canon', exact: true })).toHaveValue('Synthetic canon stays locked.');
  await page.getByRole('button', { name: 'Save passport', exact: true }).click();
  await expect(page.getByText('Passport saved to History on this browser.', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'History · 1', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic QA character', exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Unsaved temporary name');
  await page.getByRole('button', { name: 'Load and edit', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Synthetic QA character');
  expect(writes(fixture)).toEqual([]);
});

test('Oddling headline is never wider than its column, in any language', async ({ page }, testInfo) => {
  const titles = await Promise.all(LOCALES.map(async ({ code }) => [code, (await import(`../lib/i18n/messages/app/${code}/oddlings.mjs`)).default['app.oddlings.libraryTitle']]));
  const fixture = await fixtureFor(page);
  await open(fixture, page, '/app/oddlings', new Map(titles).get('en'));
  const headline = page.getByRole('heading', { level: 1 });
  // From 1280 the builder takes 740px, so the headline's column is at its narrowest there, not on the smallest window.
  const cutOff = [];
  for (const width of testInfo.project.use.isMobile ? [320, 390] : [1024, 1280, 1366, 1440, 1600]) {
    await page.setViewportSize({ width, height: 900 });
    const codes = await headline.evaluate((heading, rows) => rows.filter(([, title]) => { heading.textContent = title; return heading.scrollWidth > heading.clientWidth; }).map(([code]) => code), titles);
    cutOff.push(...codes.map(code => `${code} at ${width}px`));
  }
  expect(cutOff).toEqual([]);
});

// The languages, at each window width, in which a name or a button reaches past the edge of its card.
async function cutOffCards(page, testInfo, buttonsByLanguage) {
  const cards = page.locator('[data-oddling-studio] > section').getByRole('article');
  await expect(cards.first()).toBeVisible();
  const found = [];
  for (const width of testInfo.project.use.isMobile ? [320, 390] : [1024, 1280, 1366, 1440, 1536, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const codes = await cards.evaluateAll((all, rows) => rows.filter(([, ...labels]) => all.some(card => {
      [...card.querySelectorAll('button')].filter(button => button.textContent).forEach((button, i) => { button.textContent = labels[i]; });
      const edge = card.getBoundingClientRect();
      const isOutside = box => box.left < edge.left || box.right > edge.right || box.top < edge.top || box.bottom > edge.bottom;
      // A heading one pixel wide is there for screen readers only.
      return [...card.querySelectorAll('h2, h3, p, button')].filter(part => part.textContent && part.clientWidth > 1).some(part => {
        const text = document.createRange();
        text.selectNodeContents(part);
        return isOutside(part.getBoundingClientRect()) || isOutside(text.getBoundingClientRect());
      });
    })).map(([code]) => code), buttonsByLanguage);
    if (codes.length) found.push(`${width}px: ${codes.join(' ')}`);
  }
  return found;
}

test('Oddling cards never cut off a name or a button, in any language', async ({ page }, testInfo) => {
  const buttons = await Promise.all(LOCALES.map(async ({ code }) => {
    const words = (await import(`../lib/i18n/messages/${code}.mjs`)).default;
    return [code, words['oddlings.recreate'], words['oddlings.detail.animateThis']];
  }));
  const fixture = await fixtureFor(page);
  await open(fixture, page, '/app/oddlings', 'Your original character, your recurring hit.');
  expect(await cutOffCards(page, testInfo, buttons)).toEqual([]);
});

test('Saved Oddling cards never cut off a name or a button, in any language', async ({ page }, testInfo) => {
  const buttons = await Promise.all(LOCALES.map(async ({ code }) => [code, (await import(`../lib/i18n/messages/app/${code}/oddlings.mjs`)).default['app.oddlings.loadEdit']]));
  await page.addInitScript(() => {
    if (globalThis.origin === 'null') return;
    const saved = ['Synthetic Moustache', 'Syntheticnamewithoutasinglespace'].map((oddling_name, i) => ({ id: `oddling-${i}-synthetic`, savedAt: i + 1, picks: { oddling_name } }));
    localStorage.setItem('veyrnox_oddling_library_v1', JSON.stringify(saved));
  });
  const fixture = await fixtureFor(page);
  await open(fixture, page, '/app/oddlings', 'Your original character, your recurring hit.');
  await page.getByRole('tab', { name: 'History · 2', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Synthetic Moustache', exact: true })).toBeVisible();
  expect(await cutOffCards(page, testInfo, buttons)).toEqual([]);
});

test('Oddling Explore and History tabs stay inside their column, in any language', async ({ page }, testInfo) => {
  const labels = await Promise.all(LOCALES.map(async ({ code }) => {
    const shared = (await import(`../lib/i18n/messages/${code}.mjs`)).default;
    const studio = (await import(`../lib/i18n/messages/app/${code}/oddlings.mjs`)).default;
    return [code, shared['label.Explore'], studio['app.oddlings.history'].replace('{count}', '24')];
  }));
  const fixture = await fixtureFor(page);
  await open(fixture, page, '/app/oddlings', 'Your original character, your recurring hit.');
  const column = page.locator('[data-oddling-studio] > section');
  const tooWide = [];
  for (const width of testInfo.project.use.isMobile ? [320, 390] : [1024, 1280, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    const codes = await column.evaluate((section, rows) => {
      const tabs = section.querySelector('[role=tablist]');
      const { paddingLeft, paddingRight } = getComputedStyle(section);
      const room = section.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      return rows.filter(([, ...words]) => {
        // The word follows the icon, which has to stay.
        tabs.querySelectorAll('[role=tab]').forEach((tab, i) => { tab.lastChild.textContent = words[i]; });
        return tabs.offsetWidth > room;
      }).map(([code]) => code);
    }, labels);
    tooWide.push(...codes.map(code => `${code} at ${width}px`));
  }
  expect(tooWide).toEqual([]);
});

test('Library empty inventory supports all type/state/favourite filters and remembers grid/list preference', async ({ page }) => {
  const fixture = await fixtureFor(page);
  await open(fixture, page, '/app/library', 'Everything you’ve made');
  await expect(page.getByTestId('library-empty')).toBeVisible();
  for (const state of ['succeeded', 'running', 'queued', 'failed', 'all']) {
    const button = page.getByTestId(`library-state-${state}`);
    await button.click(); await expect(button).toHaveAttribute('aria-pressed', 'true');
  }
  const types = page.getByTestId('library-types');
  for (const kind of ['image', 'video', 'music', 'sound', 'all', 'favourites']) {
    const button = types.getByTestId(kind === 'favourites' ? 'library-favourites' : `library-kind-${kind}`);
    await button.click(); await expect(button).toHaveAttribute('aria-pressed', 'true');
  }
  const layouts = page.getByTestId('library-layout');
  await layouts.getByTestId('library-view-list').click();
  await expect(layouts.getByTestId('library-view-list')).toHaveAttribute('aria-pressed', 'true');
  await fixture.reload();
  await expect(page.getByTestId('library-layout').getByTestId('library-view-list')).toHaveAttribute('aria-pressed', 'true');
  expect(writes(fixture)).toEqual([]);
});

test('Library opens a saved song in Songs, tells songs from sounds, and leaves out a song in Trash', async ({ page }) => {
  const song = (n, trashed) => ({ id: `00000000-0000-4000-8000-0000000000${n}`, trashed });
  const jobs = [
    { job_id: '00000000-0000-4000-8000-000000000091', model_id: 'ace-step-1.5', music_title: 'Harbour Lights', music_song: song('a1', false) },
    { job_id: '00000000-0000-4000-8000-000000000092', model_id: 'ace-step-1.5', music_title: 'Binned Demo', music_song: song('a2', true) },
    { job_id: '00000000-0000-4000-8000-000000000093', model_id: 'elevenlabs-sfx-v2', label: 'Rain on a window' },
  ].map(row => ({ ...row, credits: 3, created_at: '2026-10-16T00:00:00Z', state: 'succeeded', refunded: false, has_asset: true, output_kind: 'audio' }));
  const fixture = await fixtureFor(page, { routes: ({ url, method, json }) => {
    if (method !== 'GET') return false;
    if (url.pathname === '/api/v1/jobs') return json({ jobs, next: null });
    if (jobs.some(row => url.pathname === `/api/v1/jobs/${row.job_id}/asset`)) return json({ error: 'not_found' }, 404);
    const job = jobs.find(row => url.pathname === `/api/v1/jobs/${row.job_id}`);
    return job ? json(job) : false;
  } });
  await open(fixture, page, '/app/library', 'Everything you’ve made');
  const saved = page.getByText('Harbour Lights', { exact: true }).first(), effect = page.getByText('Rain on a window', { exact: true }).first();
  await expect(saved).toBeVisible();
  await expect(effect).toBeVisible();
  await expect(page.getByText('Binned Demo')).toHaveCount(0);
  await page.getByTestId('library-kind-sound').click();
  await expect(saved).toHaveCount(0);
  await expect(effect).toBeVisible();
  await page.getByTestId('library-kind-music').click();
  await expect(effect).toHaveCount(0);
  await page.getByTestId('library-more').click();
  await expect(page.getByTestId('library-open-song')).toHaveAttribute('href', '/app/music/songs/00000000-0000-4000-8000-0000000000a1');
  if (process.env.QA_SHOT) await page.screenshot({ path: `${process.env.QA_SHOT}-${page.viewportSize().width}.png` });
  expect(writes(fixture)).toEqual([]);
});

test('Library server rows filter by real catalog type and local favourites without claiming an unconfirmed refund', async ({ page }) => {
  const jobs = [
    { job_id: '00000000-0000-4000-8000-000000000081', model_id: 'flux-2-pro', label: 'Synthetic failed image', credits: 2 },
    { job_id: '00000000-0000-4000-8000-000000000082', model_id: 'ace-step', label: 'Synthetic failed audio', credits: 1 },
  ].map(row => ({ ...row, created_at: '2026-10-16T00:00:00Z', state: 'failed', refunded: false, has_asset: false }));
  const fixture = await fixtureFor(page, { routes: ({ url, method, json }) => {
    if (method !== 'GET') return false;
    if (url.pathname === '/api/v1/jobs') return json({ jobs, next: null });
    const job = jobs.find(row => url.pathname === `/api/v1/jobs/${row.job_id}`);
    return job ? json(job) : false;
  } });
  await open(fixture, page, '/app/library', 'Everything you’ve made');
  await expect(page.getByText('Synthetic failed image', { exact: true })).toBeVisible();
  await expect(page.getByText('Synthetic failed audio', { exact: true })).toBeVisible();
  await expect(page.locator('[data-library-status="failed_pending"]')).toHaveCount(2);
  await expect(page.locator('[data-library-status="failed_pending"]')).toHaveText(['FAILED · REFUND PENDING', 'FAILED · REFUND PENDING']);
  const types = page.getByTestId('library-types');
  await types.getByTestId('library-kind-image').click();
  await expect(page.getByText('Synthetic failed audio', { exact: true })).toHaveCount(0);
  await page.getByTestId('library-favourite').click();
  await types.getByTestId('library-kind-music').click();
  await expect(page.getByText('Synthetic failed audio', { exact: true })).toBeVisible();
  await expect(page.getByText('Synthetic failed image', { exact: true })).toHaveCount(0);
  await types.getByTestId('library-kind-all').click();
  await types.getByTestId('library-favourites').click();
  await expect(page.getByText('Synthetic failed image', { exact: true })).toBeVisible();
  await expect(page.getByText('Synthetic failed audio', { exact: true })).toHaveCount(0);
  expect(writes(fixture)).toEqual([]);
});

for (const [path, label] of [['/m', 'Create'], ['/m/create', 'Create'], ['/m/job', 'Job running'], ['/m/credits', 'Current balance'], ['/m/explore', 'Cached free'], ['/m/library', 'Fails refund']]) {
  test(`Mobile design prototype ${path} is clearly sample data, not authenticated account feature coverage`, async ({ page }, testInfo) => {
    const fixture = await fixtureFor(page);
    const response = await fixture.open(path); expect(response.status()).toBe(200);
    if (path === '/m') await page.waitForURL('**/m/create');
    const geometry = await page.evaluate(() => ({ layoutWidth: innerWidth, overflow: Math.max(0, document.documentElement.scrollWidth - innerWidth), scale: visualViewport?.scale || 1 }));
    expect(geometry.layoutWidth, 'Fixed phone bezel must not expand the mobile layout viewport').toBe(testInfo.project.use.viewport.width);
    expect(geometry.overflow, 'Prototype remains within the actual viewport').toBeLessThanOrEqual(2);
    expect(geometry.scale, 'Prototype must not auto-scale the browser and misalign touch targets').toBeGreaterThanOrEqual(0.99);
    await expect(page.getByRole('note')).toContainText('Design prototype · sample data, not your account');
    await expect(page.getByRole('note').getByRole('link', { name: 'Open the app', exact: true })).toHaveAttribute('href', '/app');
    await expect(page.getByRole('main')).toContainText(label);
    if (path === '/m/create') {
      await page.getByRole('textbox', { name: 'Prompt', exact: true }).fill('Synthetic editable prototype draft');
      await expect(page.getByRole('textbox', { name: 'Prompt', exact: true })).toHaveValue('Synthetic editable prototype draft');
      await expect(page.getByRole('link', { name: /Generate/ })).toHaveAttribute('href', '/m/job');
    }
    expect(writes(fixture)).toEqual([]);
  });
}
