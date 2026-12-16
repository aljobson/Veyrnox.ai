import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createMusicAbortGuard, resolveExpectedOrigin } from './musicRequestGuard.mjs';

const DEFAULT_PREVIEW_ORIGIN = 'http://127.0.0.1:4403';
const PREVIEW_FLAG = 'veyrnox_music_preview';
const STORE_KEY = 'veyrnox_music_preview_v1';

test.beforeEach(async ({ page, baseURL }) => {
  const abortGuard = createMusicAbortGuard(page, resolveExpectedOrigin(baseURL, DEFAULT_PREVIEW_ORIGIN));
  page.musicAbortGuard = abortGuard;
  await page.context().route('**/api/auth/session', (route) => {
    const body = route.request().postDataJSON();
    if (body?.action === 'clear') return route.fulfill({ json: { ok: true } });
    return route.fulfill({ json: { signed_in: false } });
  });
  page.qaFailures = [];
  page.on('console', (message) => {
    // Reticle's optional development websocket is not running in this isolated
    // Playwright process. Its generic resource error is covered by the
    // requestfailed guard below, which excludes only that known dev-tool URL.
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource: net::ERR_CONNECTION_REFUSED') && !isExpectedDevProbe(message.location().url)) {
      page.qaFailures.push(`console: ${message.text()}`);
    }
  });
  page.on('response', (response) => {
    if (response.status() >= 500) page.qaFailures.push(`${response.status()} ${response.url()}`);
  });
  page.on('pageerror', (error) => page.qaFailures.push(`page error: ${error.message}`));
  page.on('requestfailed', (request) => {
    if (!isExpectedDevProbe(request.url()) && !abortGuard.isBenignAbort(request)) {
      page.qaFailures.push(`request failed: ${request.url()} ${request.failure()?.errorText || ''}`);
    }
  });
});

function isExpectedDevProbe(url) {
  return url.endsWith('/reticle') || url === 'http://127.0.0.1:54321/auth/v1/settings';
}

test.afterEach(async ({ page }) => {
  expect(page.qaFailures, 'no console errors or 5xx responses').toEqual([]);
  page.musicAbortGuard?.markTeardown();
});

async function freshPreview(page) {
  await page.goto('/app/music/create');
  await page.evaluate(([flag, store]) => {
    localStorage.setItem(flag, '1');
    document.cookie = `${flag}=1; Path=/; Max-Age=86400; SameSite=Lax`;
    localStorage.removeItem(store);
  }, [PREVIEW_FLAG, STORE_KEY]);
  await page.reload();
}

async function accessibility(page) {
  const result = await new AxeBuilder({ page }).include('#main').analyze();
  expect(result.violations, result.violations.map((item) => `${item.id}: ${item.help}`).join('\n')).toEqual([]);
}

async function createSimpleTrack(page, prompt = 'Slow instrumental harbour lights with brushed drums') {
  await page.getByRole('textbox', { name: /describe the sound/i }).fill(prompt);
  await page.getByRole('button', { name: /create music · 5 cr/i }).click();
}

async function readPreviewStore(page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), STORE_KEY);
}

const lyricsModeButton = (page) =>
  page.getByRole('group', { name: 'Music creation mode' }).getByRole('button', { name: 'Lyrics' });

const musicLibraryNavLink = (page) =>
  page.getByRole('navigation', { name: 'Music sections' }).getByRole('link', { name: 'Library', exact: true });

test('F02-H1 enables the preview, creates a track, plays and reopens it', async ({ page }) => {
  await page.goto('/app/music/create');
  await expect(page.getByRole('heading', { name: 'Music Studio is closed here.' })).toBeVisible();
  await page.getByRole('button', { name: 'Enable local Music preview' }).click();
  await expect(page.getByRole('heading', { name: 'Create a Song' })).toBeVisible();
  await accessibility(page);

  await createSimpleTrack(page);
  await expect.poll(async () => (await readPreviewStore(page))?.credits).toBe(45);
  await expect(page.getByTestId('music-candidate-Track')).toHaveAttribute('data-status', 'ready', { timeout: 8_000 });
  await accessibility(page);

  const trackCard = page.getByTestId('music-candidate-Track');
  const play = trackCard.getByRole('button', { name: 'Play', exact: true });
  await play.click();
  const audio = trackCard.locator('audio').first();
  await expect.poll(() => audio.evaluate((element) => element.paused)).toBe(false);
  await expect.poll(() => audio.evaluate((element) => element.duration)).toBe(8);
  await audio.evaluate((element) => element.pause());

  await musicLibraryNavLink(page).click();
  await expect(page.getByRole('heading', { name: 'Music Library' })).toBeVisible();
  await expect(page.getByText('45 preview credits')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Music versions' }).getByRole('article')).toHaveCount(1);
  await accessibility(page);

  await page.getByRole('link', { name: /slow instrumental harbour lights/i }).first().click();
  await expect(page.getByRole('heading', { name: /slow instrumental harbour lights/i })).toBeVisible();
  await expect(page.locator('#main').getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: /slow instrumental harbour lights/i })).toBeVisible();
  await accessibility(page);
});

test('F02-E1 empty and whitespace-only directions cannot spend credits', async ({ page }) => {
  await freshPreview(page);
  await page.goto('/app/music/create');
  const create = page.getByRole('button', { name: 'Add a direction first' });
  await expect(create).toBeDisabled();
  await page.getByRole('textbox', { name: /describe the sound/i }).fill('   ');
  await expect(create).toBeDisabled();
  await expect(page.getByText('Write a direction to receive an exact quote.')).toBeVisible();
  const saved = await readPreviewStore(page);
  expect(saved === null || saved.credits === 50).toBe(true);
});

test('F02-E2 emoji, accents and the 500-character boundary remain intact', async ({ page }) => {
  await freshPreview(page);
  await page.goto('/app/music/create');
  const prompt = `Été nocturne 🎷 ${'x'.repeat(484)}`;
  expect(prompt.length).toBe(500);
  await createSimpleTrack(page, prompt);
  await expect.poll(async () => (await readPreviewStore(page))?.credits).toBe(45);
  const saved = await readPreviewStore(page);
  expect(saved.requests).toHaveLength(1);
  expect(saved.requests[0].prompt).toBe(prompt);
});

test('F02-E3 a double click creates one track and one debit', async ({ page }) => {
  await freshPreview(page);
  await page.goto('/app/music/create');
  await page.getByRole('textbox', { name: /describe the sound/i }).fill('One guarded request');
  await page.getByRole('button', { name: /create music · 5 cr/i }).evaluate((button) => {
    button.click();
    button.click();
  });
  await expect.poll(async () => (await readPreviewStore(page))?.credits).toBe(45);
  const saved = await readPreviewStore(page);
  expect(saved.requests).toHaveLength(1);
  expect(saved.requests[0].candidates).toHaveLength(1);
  expect(saved.ledger.filter((entry) => entry.amount === -5)).toHaveLength(1);
});

test('F02-E4 two tabs and refresh converge on the same durable browser state', async ({ page, context, baseURL }) => {
  await freshPreview(page);
  await page.goto('/app/music/create');
  const second = await context.newPage();
  const secondAbortGuard = createMusicAbortGuard(second, resolveExpectedOrigin(baseURL, DEFAULT_PREVIEW_ORIGIN));
  second.qaFailures = page.qaFailures;
  second.on('console', (message) => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource: net::ERR_CONNECTION_REFUSED') && !isExpectedDevProbe(message.location().url)) {
      page.qaFailures.push(`tab 2 console: ${message.text()}`);
    }
  });
  second.on('response', (response) => {
    if (response.status() >= 500) page.qaFailures.push(`tab 2: ${response.status()} ${response.url()}`);
  });
  second.on('pageerror', (error) => page.qaFailures.push(`tab 2 page error: ${error.message}`));
  second.on('requestfailed', (request) => {
    if (!isExpectedDevProbe(request.url()) && !secondAbortGuard.isBenignAbort(request)) {
      page.qaFailures.push(`tab 2 request failed: ${request.url()} ${request.failure()?.errorText || ''}`);
    }
  });
  await second.goto('/app/music/library');
  await createSimpleTrack(page, 'Two tabs share this request');
  await expect(second.getByText('45 preview credits')).toBeVisible();
  await expect(second.getByRole('region', { name: 'Music versions' }).getByRole('article')).toHaveCount(1);
  await second.reload();
  await expect(second.getByText('45 preview credits')).toBeVisible({ timeout: 15_000 });
  await expect(second.getByRole('region', { name: 'Music versions' }).getByRole('article')).toHaveCount(1);
  secondAbortGuard.markTeardown();
  await second.close();
});

test('F02-E5 cancellation and a failed track refund exactly five credits', async ({ page }) => {
  await freshPreview(page);
  await page.goto('/app/music/create');
  await createSimpleTrack(page, 'Cancel track');
  await page.getByTestId('music-candidate-Track').getByRole('button', { name: /cancel/i }).click();
  await expect.poll(async () => (await readPreviewStore(page))?.credits).toBe(50);
  await expect(page.getByTestId('music-candidate-Track')).toHaveAttribute('data-status', 'cancelled');
  await expect(page.getByText('5 credits returned to the preview balance.')).toBeVisible();

  await page.getByRole('button', { name: /reset preview/i }).click();
  await page.evaluate((key) => {
    const now = Date.now();
    const state = {
      version: 1,
      credits: 45,
      requests: [{
        id: 'music-fail-check',
        idempotencyKey: 'music-fail-check',
        quoteId: 'music-preview-track-1x5-v1',
        createdAt: now - 2200,
        title: 'Track should fail',
        prompt: 'Track should fail',
        mode: 'simple',
        styles: '',
        scenario: 'fail-b',
        debit: 5,
        candidates: [{
          id: 'music-fail-check-track',
          label: 'Track',
          status: 'mastering',
          progress: 80,
          charged: 5,
          refunded: false,
          duration: 41,
        }],
      }],
      ledger: [
        { id: 'music-fail-check-debit', requestId: 'music-fail-check', amount: -5, reason: 'One-track music preview' },
        { id: 'welcome', amount: 50, reason: 'Preview opening balance' },
      ],
    };
    localStorage.setItem(key, JSON.stringify(state));
    window.dispatchEvent(new Event('veyrnox:music-preview'));
  }, STORE_KEY);
  await expect(page.getByTestId('music-candidate-Track')).toHaveAttribute('data-status', 'failed', { timeout: 8_000 });
  await expect.poll(async () => (await readPreviewStore(page))?.credits).toBe(50);
  await expect(page.getByText('5 credits returned to the preview balance.')).toBeVisible();
});

test('F03-H1 Lyrics preserves lyrics, style and title through Library search', async ({ page }) => {
  await freshPreview(page);
  await page.goto('/app/music/create');
  await lyricsModeButton(page).click();
  await page.getByRole('textbox', { name: /original lyrics or structure/i }).fill('[Verse]\nCafé lights, déjà vu ✨');
  await page.getByRole('textbox', { name: 'Style direction' }).fill('Warm vocal, spare piano, 84 bpm');
  await page.getByRole('textbox', { name: /working title/i }).fill('Harbour Frame');
  await page.getByRole('button', { name: /create music · 5 cr/i }).click();
  await expect(page.getByTestId('music-candidate-Track')).toHaveAttribute('data-status', 'ready', { timeout: 8_000 });
  await musicLibraryNavLink(page).click();
  await page.getByRole('searchbox', { name: 'Search Music Library' }).fill('Harbour');
  await expect(page.getByRole('link', { name: 'Harbour Frame' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Ready' }).click();
  await expect(page.getByRole('region', { name: 'Music versions' }).getByRole('article')).toHaveCount(1);
  await accessibility(page);
});

test('F03-N1 Lyrics with no lyrics or style cannot submit', async ({ page }) => {
  await freshPreview(page);
  await page.goto('/app/music/create');
  await lyricsModeButton(page).click();
  await expect(page.getByRole('button', { name: 'Add a direction first' })).toBeDisabled();
  const saved = await readPreviewStore(page);
  expect(saved === null || saved.credits === 50).toBe(true);
});

test('F12-E1 Library filters, empty search and unknown detail are honest', async ({ page }) => {
  await freshPreview(page);
  await page.goto('/app/music/library');
  await expect(page.getByRole('heading', { name: 'No private tracks yet.' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search Music Library' }).fill('nothing');
  await expect(page.getByRole('heading', { name: 'No private tracks yet.' })).toBeVisible();
  await page.goto('/app/music/songs/not-here');
  await expect(page.getByRole('heading', { name: 'This version is not in this browser.' })).toBeVisible();
});

test('F02-E6 mobile width, keyboard entry and screen-reader labels remain usable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await freshPreview(page);
  await page.goto('/app/music/create');
  const input = page.getByRole('textbox', { name: /describe the sound/i });
  await input.focus();
  await page.keyboard.type('Keyboard-only night drive');
  const submit = page.getByRole('button', { name: /create music · 5 cr/i });
  let focused = false;
  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press('Tab');
    if (await submit.evaluate((el) => el === document.activeElement)) {
      focused = true;
      break;
    }
  }
  expect(focused).toBe(true);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await readPreviewStore(page))?.credits).toBe(45);
  await expect(page.getByTestId('music-candidate-Track')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
  await accessibility(page);
});

test('F02-N1 the preview never calls a music provider or gated backend', async ({ page }) => {
  await freshPreview(page);
  const musicRequests = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/music/') || /fal\.run|suno\.com/.test(request.url())) musicRequests.push(request.url());
  });
  await page.goto('/app/music/create');
  await createSimpleTrack(page, 'No network generation');
  await expect.poll(async () => (await readPreviewStore(page))?.credits).toBe(45);
  expect(musicRequests).toEqual([]);

  const response = await page.request.post('/api/v1/music/generation-quotes', {
    headers: { 'content-type': 'application/json', 'x-veyrnox-auth-id': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
    data: { prompt: 'forged header' },
  });
  expect(response.status()).toBe(401);
});
