import { test, expect, installProductFixtures, SYNTHETIC_MODELS } from './fixtures/authenticated-product.mjs';
import { capabilityFor, publicCapabilities, lengthsFor } from '../lib/modelCapabilities.js';

// Film Studio is hidden (ADR-0344): the page answers 404 and nothing links to it.
test('Film Studio is hidden: the workspace answers 404 and the home has no Film Studio card', async ({ page }) => {
  const fixture = await installProductFixtures(page);
  await fixture.open('/app/film-studio');
  await expect(page.locator('[data-assistant-target="film.stages"]')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Film Studio stages' })).toHaveCount(0);
  await fixture.open('/app');
  await expect(page.locator('a[href="/app/film-studio"]')).toHaveCount(0);
});

test('Video Agent waits for balance and its retry performs only a balance read', async ({ page }) => {
  let unavailable = true;
  const fixture = await installProductFixtures(page, { routes: ({ url, method, json }) => {
    if (url.pathname === '/api/v1/balance') return unavailable ? json({ error: 'synthetic_unavailable' }, 503) : json({ balance: 200 });
    if (url.pathname === '/api/v1/montage/plan' && method === 'POST') return json({ plan_id: 'synthetic-plan', idempotency_key: 'synthetic-plan-key', credits: 165, expires_at: Math.floor(Date.now() / 1000) + 600, plan: { summary: 'A synthetic shot', seconds: 10 } });
    return false;
  } });
  await fixture.open('/app/video-agent'); await page.getByTestId('agent-brief').fill('Synthetic lighthouse');
  await page.getByTestId('agent-plan').click();
  await expect(page.getByTestId('agent-approve')).toBeDisabled();
  await expect(page.getByTestId('agent-balance-status')).toBeVisible(); unavailable = false;
  await page.getByTestId('agent-retry-balance').click();
  await expect(page.getByTestId('agent-approve')).toBeEnabled();
  expect(fixture.requests.filter(row => row.path === '/api/v1/generations')).toEqual([]);
});

test('Video Agent expired plan cannot dispatch and editing the brief discards it', async ({ page }) => {
  const fixture = await installProductFixtures(page, { routes: ({ url, json }) => url.pathname === '/api/v1/montage/plan'
    ? json({ plan_id: 'expired-synthetic', idempotency_key: 'expired-synthetic-key', credits: 165, expires_at: 1, plan: { summary: 'Expired synthetic plan' } }) : false });
  await fixture.open('/app/video-agent'); await page.getByTestId('agent-brief').fill('Synthetic brief');
  await page.getByTestId('agent-plan').click();
  await expect(page.getByText('Expired synthetic plan')).toBeVisible();
  // An expired plan offers no approve button, only an enabled Re-plan, and nothing is dispatched.
  await expect(page.getByTestId('agent-approve')).toHaveCount(0);
  await expect(page.getByTestId('agent-plan')).toBeEnabled();
  expect(fixture.requests.filter(row => row.path === '/api/v1/generations')).toEqual([]);
  await page.getByTestId('agent-brief').fill('Changed synthetic brief');
  await expect(page.getByTestId('agent-approve')).toHaveCount(0);
  expect(fixture.requests.filter(row => row.path === '/api/v1/generations')).toEqual([]);
});

test('Video Agent returning focus refreshes the balance without submitting and blocks a now-unaffordable plan', async ({ page }) => {
  let balance = 800, hold = false, reads = 0, release;
  const pending = new Promise(resolve => { release = resolve; });
  const fixture = await installProductFixtures(page, { routes: async ({ url, method, json }) => {
    if (url.pathname === '/api/v1/balance' && method === 'GET') { reads++; if (hold) await pending; return json({ balance }); }
    if (url.pathname === '/api/v1/montage/plan' && method === 'POST') return json({ plan_id: 'synthetic-focus-plan', idempotency_key: 'synthetic-focus-plan-key', credits: 165, expires_at: Math.floor(Date.now() / 1000) + 600, plan: { summary: 'Synthetic focus balance test', seconds: 10 } });
    return false;
  } });
  try {
    await fixture.open('/app/video-agent');
    await page.getByTestId('agent-brief').fill('Synthetic focus balance brief');
    await page.getByTestId('agent-plan').click();
    const approve = page.getByTestId('agent-approve');
    await expect(approve).toBeEnabled();
    const before = reads;
    hold = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => reads).toBeGreaterThan(before);
    await expect(approve).toBeDisabled();
    await expect(page.getByTestId('agent-balance-status')).toBeVisible();
    balance = 100; hold = false; release();
    await expect(page.getByTestId('agent-balance-status')).toHaveCount(0);
    await expect(page.getByTestId('agent-balance')).toHaveCount(0);
    await expect(page.getByTestId('agent-shortfall')).toBeVisible();
    await expect(page.getByTestId('agent-shortfall')).toHaveText('You have 100 credits and this costs 165. You need 65 more.');
    // UAT C-9: too low a balance disables Create, and the shortfall line is its description.
    await expect(approve).toBeDisabled();
    await expect(approve).toHaveAccessibleName('Create · 165 credits');
    await expect(approve).toHaveAccessibleDescription('You have 100 credits and this costs 165. You need 65 more.');
    expect(fixture.requests.filter(row => row.path === '/api/v1/generations')).toEqual([]);
  } finally { release(); }
});

test('Create starts with an empty prompt box and preserves typed text across model initialization', async ({ page }) => {
  const fixture = await installProductFixtures(page);
  await fixture.open('/app/create?model=flux-2-pro');
  const prompt = page.locator('[data-assistant-target="create.prompt"]');
  await expect(prompt).toHaveAttribute('data-client-ready', 'true');
  // Paid QA 2026-12-06: the box held a real starter shot and typing appended to it. It is a placeholder now.
  await expect(prompt).toHaveValue('');
  await expect(prompt).toHaveAttribute('placeholder', /\S/);
  await prompt.fill('Keep this prompt through model initialization');
  await page.getByTestId('create-goal-video').click();
  await expect(prompt).toHaveValue('Keep this prompt through model initialization');
  await page.getByTestId('create-goal-image').click();
  await expect(prompt).toHaveValue('Keep this prompt through model initialization');
});

// Create's ratio, size, length and count options sit in toolbar chips (ChipSelect): open the chip, then pick from its menu.
async function chooseChip(page, label, option) {
  await page.getByRole('button', { name: new RegExp(`^${label}: `) }).click();
  await page.getByRole('group', { name: label, exact: true }).getByRole('button', option).click();
}

test('Create multi-image batch preserves per-job idempotency and stops after an uncertain second submission', async ({ page }) => {
  let count = 0;
  const fixture = await installProductFixtures(page, { routes: ({ url, method, json }) => {
    if (url.pathname === '/api/v1/generations' && method === 'POST') return ++count === 1
      ? json({ job_id: '00000000-0000-4000-8000-000000000031', balance_after: 998 }) : json({ error: 'outcome_unknown' }, 503);
    if (url.pathname === '/api/v1/jobs/00000000-0000-4000-8000-000000000031') return json({ state: 'running' });
    return false;
  } });
  await fixture.open('/app/create?model=flux-2-pro');
  const prompt = page.locator('[data-assistant-target="create.prompt"]');
  await expect(prompt).toHaveAttribute('data-client-ready', 'true');
  await prompt.fill('Synthetic batch');
  await chooseChip(page, 'Images', { name: '4', exact: true });
  await page.locator('[data-assistant-target="create.generate"]').click();
  await expect.poll(() => fixture.requests.filter(row => row.path === '/api/v1/generations').length).toBe(2);
  const calls = fixture.requests.filter(row => row.path === '/api/v1/generations'); expect(new Set(calls.map(row => row.body.idempotency_key)).size).toBe(2);
  expect(calls.map(row => row.body.inputs.prompt)).toEqual(['Synthetic batch', 'Synthetic batch']);
  await expect(page.getByText(/may have started and been charged/)).toBeVisible();
});

test('Create keeps the submitted image label and frame while its next draft switches to video', async ({ page }) => {
  const job = '00000000-0000-4000-8000-000000000032';
  // FLUX's registry entry is fixed landscape; Nano Banana declares both tested formats.
  const record = capabilityFor('fal-ai/nano-banana');
  const portraitModel = { id: 'nano-banana', name: 'Synthetic nano-banana', modality: 'text-to-image', credits: 2, gated: false, durations: lengthsFor(record), capabilities: publicCapabilities(record) };
  const fixture = await installProductFixtures(page, { models: [portraitModel, ...SYNTHETIC_MODELS], routes: ({ url, method, json }) => {
    if (url.pathname === '/api/v1/generations' && method === 'POST') return json({ job_id: job, balance_after: 998 });
    if (url.pathname === `/api/v1/jobs/${job}`) return json({ state: 'running' });
    return false;
  } });
  await fixture.open('/app/create?model=nano-banana');
  await expect(page.locator('[data-assistant-target="create.prompt"]')).toHaveAttribute('data-client-ready', 'true');
  await page.locator('[data-assistant-target="create.prompt"]').fill('Synthetic portrait-format still life');
  await chooseChip(page, 'Aspect', { name: /^9:16( ·|$)/ });
  await page.locator('[data-assistant-target="create.generate"]').click();
  const result = page.locator('[data-assistant-target="create.result"]');
  await expect(result).toContainText(/RUNNING · Synthetic nano-banana/i);
  await chooseChip(page, 'Aspect', { name: /^16:9( ·|$)/ });
  await page.getByTestId('create-goal-video').click();
  await expect(page.locator('[data-assistant-target="create.models"]')).toHaveAttribute('data-selected-kind', 'video');
  await expect(result).toContainText(/RUNNING · Synthetic nano-banana/i);
  await expect(result.locator('[style*="aspect-ratio"]')).toHaveCSS('aspect-ratio', '9 / 16');
  const calls = fixture.requests.filter(row => row.path === '/api/v1/generations');
  expect(calls).toHaveLength(1);
  expect(calls[0].body.model_id).toBe(portraitModel.id);
  expect(calls[0].body.inputs.aspect_ratio).toBe('9:16');
});

test('Create completion cannot turn the Create another action into a second paid request', async ({ page }) => {
  const job = '00000000-0000-4000-8000-000000000033';
  let settled = false;
  const fixture = await installProductFixtures(page, { routes: async ({ route, url, method, json, origin }) => {
    if (url.pathname === '/api/v1/generations' && method === 'POST') return json({ job_id: job, balance_after: 998 });
    if (url.pathname === `/api/v1/jobs/${job}`) return json({ state: settled ? 'succeeded' : 'running' });
    if (url.pathname === `/api/v1/jobs/${job}/asset`) return json({ url: `${origin}/synthetic-create-image.svg`, mime_type: 'image/svg+xml' });
    if (url.pathname === '/synthetic-create-image.svg') {
      await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9" fill="blue"/></svg>' });
      return true;
    }
    return false;
  } });
  await fixture.open('/app/create?model=flux-2-pro');
  await expect(page.locator('[data-assistant-target="create.prompt"]')).toHaveAttribute('data-client-ready', 'true');
  await page.locator('[data-assistant-target="create.prompt"]').fill('Synthetic reset-race image');
  await page.locator('[data-assistant-target="create.generate"]').click();
  const reset = page.locator('[data-assistant-target="create.generate"]');
  await expect(reset).toBeVisible();
  await expect(reset).toHaveAttribute('aria-label', 'Create another');
  await page.getByTestId('create-goal-video').click();
  settled = true;
  await expect(page.locator('[data-assistant-target="create.result"]').getByTestId('generated-result-image')).toBeVisible();
  await expect(reset).toBeEnabled();
  await reset.click();
  await expect(page.locator('[data-assistant-target="create.generate"]')).toBeVisible();
  expect(fixture.requests.filter(row => row.path === '/api/v1/generations')).toHaveLength(1);
});

test('Create with unavailable live catalog remains non-billable and retains its prompt', async ({ page }) => {
  const fixture = await installProductFixtures(page, { routes: ({ url, json }) => url.pathname === '/api/catalog' ? json({ error: 'synthetic_catalog_unavailable' }, 503) : false });
  await fixture.open('/app/create');
  const prompt = page.locator('[data-assistant-target="create.prompt"]');
  await expect(prompt).toHaveAttribute('data-client-ready', 'true');
  await prompt.fill('Keep my synthetic prompt');
  await expect(page.locator('[data-assistant-target="create.generate"]')).toBeDisabled();
  await expect(page.locator('[data-assistant-target="create.prompt"]')).toHaveValue('Keep my synthetic prompt');
  expect(fixture.requests.filter(row => row.path === '/api/v1/generations')).toEqual([]);
});

test('AI music validates declared duration before a synthetic refusal and preserves the musical brief', async ({ page }) => {
  const fixture = await installProductFixtures(page, { routes: ({ url, method, json }) =>
    url.pathname === '/api/v1/generations' && method === 'POST' ? json({ error: 'inputs_invalid:prompt' }, 422) : false });
  const response = await fixture.open('/app/create?model=ace-step');
  expect(response.status()).toBe(200);
  const prompt = page.locator('[data-assistant-target="create.prompt"]');
  const generate = page.locator('[data-assistant-target="create.generate"]');
  await expect(prompt).toHaveAttribute('data-client-ready', 'true');
  await expect(prompt).toHaveValue(''); await expect(generate).toBeDisabled();
  await prompt.fill('Synthetic instrumental piano, no vocals');
  await page.locator('[data-assistant-target="create.more"] > button').click();
  const duration = page.getByRole('spinbutton', { name: 'Audio duration in seconds', exact: true });
  await expect(duration).toHaveValue('60'); await duration.fill('61');
  await expect(generate).toBeDisabled(); await expect(page.getByText('Use a whole number from 5 to 60.', { exact: true }).first()).toBeVisible();
  expect(fixture.requests.filter(row => row.path === '/api/v1/generations')).toEqual([]);
  await duration.fill('12'); await duration.press('Escape'); await generate.click();
  await expect(page.getByRole('alert').filter({ hasText: "This prompt does not meet this model's requirements." })).toBeVisible();
  await expect(prompt).toHaveValue('Synthetic instrumental piano, no vocals');
  const calls = fixture.requests.filter(row => row.path === '/api/v1/generations');
  expect(calls).toHaveLength(1); expect(calls[0].body.model_id).toBe('ace-step');
  expect(calls[0].body.inputs).toEqual({ prompt: 'Synthetic instrumental piano, no vocals', duration: 12 });
});

test('AI speech requires user words and retains them after a synthetic uncertain submission without retrying', async ({ page }) => {
  const fixture = await installProductFixtures(page, { routes: ({ url, method, json }) =>
    url.pathname === '/api/v1/generations' && method === 'POST' ? json({ error: 'outcome_unknown' }, 503) : false });
  const response = await fixture.open('/app/create?model=elevenlabs-tts-turbo');
  expect(response.status()).toBe(200);
  const prompt = page.locator('[data-assistant-target="create.prompt"]');
  const generate = page.locator('[data-assistant-target="create.generate"]');
  await expect(prompt).toHaveAttribute('data-client-ready', 'true');
  await expect(prompt).toHaveAttribute('placeholder', 'Type the words to say…');
  await expect(prompt).toHaveValue(''); await expect(generate).toBeDisabled();
  await prompt.fill('   '); await expect(generate).toBeDisabled();
  await prompt.fill('This is a synthetic speech QA request.'); await generate.click();
  await expect(page.getByRole('alert').filter({ hasText: 'may have started and been charged' })).toBeVisible();
  await expect(prompt).toHaveValue('This is a synthetic speech QA request.');
  const calls = fixture.requests.filter(row => row.path === '/api/v1/generations');
  expect(calls).toHaveLength(1); expect(calls[0].body.model_id).toBe('elevenlabs-tts-turbo');
  expect(calls[0].body.inputs).toEqual({ prompt: 'This is a synthetic speech QA request.' });
  expect(calls[0].body.idempotency_key).toMatch(/^[A-Za-z0-9._-]{8,128}$/);
});

test('Chat folder create, rename and delete retain conversations without invoking a model', async ({ page }) => {
  let folders = [];
  const fixture = await installProductFixtures(page, { routes: ({ url, method, body, json }) => {
    if (url.pathname === '/api/v1/chat/folders' && method === 'GET') return json({ folders });
    if (url.pathname === '/api/v1/chat/folders' && method === 'POST') { const folder = { id: '00000000-0000-4000-8000-000000000041', name: body.name }; folders = [folder]; return json({ folder }); }
    if (url.pathname.endsWith('/00000000-0000-4000-8000-000000000041') && method === 'PATCH') { folders = folders.map(folder => ({ ...folder, name: body.name })); return json({ folder: folders[0] }); }
    if (url.pathname.endsWith('/00000000-0000-4000-8000-000000000041') && method === 'DELETE') { folders = []; return json({ ok: true }); }
    return false;
  } });
  await fixture.open('/app/chat');
  if (page.viewportSize().width < 768) await page.getByTestId('chat-open-drawer').click();
  const chats = page.getByRole('navigation', { name: 'Chats', exact: true });
  await chats.getByRole('button', { name: 'New folder', exact: true }).click(); await chats.getByLabel('New folder name', { exact: true }).fill('Synthetic folder'); await chats.getByLabel('New folder name', { exact: true }).press('Enter');
  await chats.getByLabel('Folder', { exact: true }).selectOption('00000000-0000-4000-8000-000000000041');
  await chats.getByRole('button', { name: 'Rename folder Synthetic folder', exact: true }).click(); await chats.getByLabel('Folder name', { exact: true }).fill('Renamed synthetic'); await chats.getByLabel('Folder name', { exact: true }).press('Enter');
  await chats.getByRole('button', { name: 'Delete folder Renamed synthetic', exact: true }).click(); await chats.getByRole('alert').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(chats.getByLabel('Folder', { exact: true }).getByRole('option', { name: /Renamed synthetic/ })).toHaveCount(0);
});
