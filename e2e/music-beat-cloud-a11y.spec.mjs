// Staging proof, part two (ADR-0345): the account controls by keyboard alone, at phone and desktop widths.
import { test, expect } from '@playwright/test';
import { BASE_URL, HAS_ACCOUNT } from './env.mjs';
import { signedIn, declineOffer } from './session.mjs';

const BEAT_CLIENT_VERSION = 5, SYNC_TIMEOUT = 30_000;
for (const [name, viewport] of [['phone', { width: 375, height: 812 }], ['desktop', { width: 1440, height: 900 }]]) {
  test(`${name} width: account save, versions and conflict work by keyboard`, async ({ browser }) => {
    test.skip(!HAS_ACCOUNT, 'E2E_EMAIL / E2E_PASSWORD not set'); test.setTimeout(150_000);
    const context = await browser.newContext({ baseURL: BASE_URL, viewport }), page = await context.newPage();
    let authorization, id;
    page.on('request', request => {
      const header = request.headers().authorization;
      if (header?.startsWith('Bearer ') && request.url().startsWith(`${BASE_URL}/api/v1/`)) authorization = header;
    });
    const api = async (method, body, headers = {}) => {
      const response = await page.request.fetch(`${BASE_URL}/api/v1/music/beat-projects/${id}`,
        { method, headers: { authorization, 'content-type': 'application/json', ...headers }, data: body });
      return { status: response.status(), body: await response.json().catch(() => ({})) };
    };
    const account = page.getByRole('region', { name: 'Account save' });
    const saved = () => expect(account.getByText('Saved to your account', { exact: true })).toBeVisible({ timeout: SYNC_TIMEOUT });
    try {
      await declineOffer(page); await signedIn(page); await page.goto('/app/music/beats');
      await page.getByRole('button', { name: 'New beat', exact: true }).press('Enter');
      await page.getByRole('dialog', { name: 'Choose a beat template' }).getByRole('button', { name: /^Blank\b/ }).press('Enter');
      await expect(page).toHaveURL(/\/app\/music\/beats\/[0-9a-f-]{36}$/); id = new URL(page.url()).pathname.split('/').pop();
      await saved();
      // Only the account controls: the toolbar's own overflow at 375 px is on the live site with cloud saving off.
      for (const part of [account, ...await account.getByRole('button').all()]) {
        const at = await part.boundingBox();
        expect(at.x).toBeGreaterThanOrEqual(0); expect(at.x + at.width).toBeLessThanOrEqual(viewport.width);
      }

      const open = account.getByRole('button', { name: 'Versions', exact: true });
      await open.focus(); await page.keyboard.press('Enter');
      const versions = page.getByRole('dialog', { name: 'Versions' });
      await expect(versions).toBeVisible();
      const saveVersion = versions.getByRole('button', { name: 'Save version now' });
      await expect(saveVersion).toBeEnabled({ timeout: SYNC_TIMEOUT }); await saveVersion.press('Enter');
      await expect(versions.getByText(/Checkpoint/).first()).toBeVisible({ timeout: SYNC_TIMEOUT });
      const box = await versions.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      await page.keyboard.press('Escape'); await expect(versions).toBeHidden(); await expect(open).toBeFocused();

      // Another device saves first, so this page's next edit must conflict.
      const current = await api('GET'), doc = { ...JSON.parse(current.body.doc_json), title: 'Other device', updatedAt: Date.now() };
      const other = await api('PUT', { expected_revision: current.body.project.revision, doc_json: JSON.stringify(doc), mode: 'autosave',
        client_beat_version: BEAT_CLIENT_VERSION }, { 'idempotency-key': crypto.randomUUID() });
      expect(other.status).toBe(200);
      const title = page.getByRole('textbox', { name: 'Title', exact: true });
      await title.fill('This device');
      const conflict = page.getByRole('dialog', { name: 'Choose which beat to keep open' });
      await expect(conflict).toBeVisible({ timeout: SYNC_TIMEOUT });
      const area = await conflict.boundingBox();
      expect(area.x).toBeGreaterThanOrEqual(0); expect(area.x + area.width).toBeLessThanOrEqual(viewport.width);
      await page.keyboard.press('Escape'); await expect(conflict).toBeHidden(); await expect(title).toHaveValue('This device');
      await account.getByRole('button', { name: 'Retry', exact: true }).press('Enter');
      await expect(conflict).toBeVisible({ timeout: SYNC_TIMEOUT });
      await expect(conflict.getByRole('button', { name: 'Keep mine' })).toBeFocused(); await page.keyboard.press('Enter');
      await expect(conflict).toBeHidden({ timeout: SYNC_TIMEOUT }); await saved();
      expect((await api('GET')).body.project.title).toBe('This device');
    } finally {
      if (id && authorization) {
        const found = await api('GET');
        if (found.status === 200) expect((await api('DELETE', { expected_revision: found.body.project.revision, client_beat_version: BEAT_CLIENT_VERSION })).status).toBe(200);
      }
      await context.close();
    }
  });
}
