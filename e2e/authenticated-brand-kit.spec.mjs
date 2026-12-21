import { test, expect, installProductFixtures } from './fixtures/authenticated-product.mjs';

// Brand kit: one fonts drop-down, and Remove on a project asks first and changes this list only. Every request is
// answered here, and any write would be recorded and fail the test.
const FONTS = ['sans-serif', 'serif', 'monospace', 'Arial', 'Helvetica', 'Verdana', 'Georgia', 'Times New Roman', 'Courier New', 'Impact'];
const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b2';
const file = (id, project_id, sniffed_type) => ({ id, project_id, sniffed_type });
// Written out here: Playwright cannot link lib/editorShared.js and its helper messages.
const kit = fonts => ({ schemaVersion: 2, name: 'My brand', logo: null, voice: '', hashtags: [], palette: ['#32d6c5', '#ffffff', '#101827'], fonts, textStyles: [], assets: [] });
const routesFor = fonts => ({ url, method, json }) => {
  if (method !== 'GET') return false;
  if (/\/workspaces\/[^/]+\/brand-kit$/.test(url.pathname)) return json({ kit: kit(fonts), version: 1, canEdit: true, v2: true });
  if (/\/workspaces\/[^/]+\/brand-assets$/.test(url.pathname)) return json({ assets: [file('aaaaaaaa-0000-4000-8000-000000000001', A, 'image/png'), file('bbbbbbbb-0000-4000-8000-000000000002', B, 'video/mp4')], truncated: false });
  if (/\/projects\/[^/]+\/assets\/[^/]+\/download$/.test(url.pathname)) return json({ content_type: 'image/png' });
  if (url.pathname === '/api/v1/projects') return json({ projects: [{ id: A, name: 'Summer launch' }, { id: B, name: 'Winter launch' }] });
  return false;
};
// Every request that could change something. The sign-in refresh each page load sends is the one exception.
const signInRefresh = row => row.method === 'POST' && row.path === '/api/auth/session' && row.body?.action === 'refresh';
const writes = fixture => fixture.requests.filter(row => row.method !== 'GET' && !signInRefresh(row));
const shot = (page, name) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

test('the fonts drop-down shows the current font and lists ten fonts', async ({ page }) => {
  const fixture = await installProductFixtures(page, { routes: routesFor(['Georgia']) });
  await fixture.open('/app/brand-kit');
  const button = page.getByTestId('brand-fonts');
  await expect(button).toContainText('Georgia');
  await button.scrollIntoViewIfNeeded();
  await shot(page, 'fonts-1-closed');
  await button.click();
  const list = page.locator(`[id="${await button.getAttribute('aria-controls')}"]`);
  await expect(list.locator('label')).toHaveText(FONTS);
  await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(1);
  await list.locator('label').last().scrollIntoViewIfNeeded();
  await shot(page, 'fonts-2-open');
  await list.locator('label').filter({ hasText: 'Verdana' }).click();
  await expect(button).toContainText('Georgia, Verdana');
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
});

test('with no font chosen the drop-down shows the first font and saves nothing', async ({ page }) => {
  const fixture = await installProductFixtures(page, { routes: routesFor([]) });
  await fixture.open('/app/brand-kit');
  const button = page.getByTestId('brand-fonts');
  await expect(button).toHaveText('sans-serif');
  await button.click();
  const list = page.locator(`[id="${await button.getAttribute('aria-controls')}"]`);
  await expect(list.getByRole('checkbox')).toHaveCount(FONTS.length);
  await expect(list.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await shot(page, 'fonts-3-none-chosen');
  expect(writes(fixture)).toEqual([]);
});

test('removing a project asks first, then leaves this list only', async ({ page }) => {
  const fixture = await installProductFixtures(page, { routes: routesFor(['Georgia']) });
  await fixture.open('/app/brand-kit');
  const projects = page.getByTestId('brand-projects');
  const remove = name => projects.getByRole('button', { name: `Remove ${name} from this list` });
  await expect(projects).toContainText('Summer launch');
  await page.getByRole('button', { name: 'Browse project files' }).click();
  await expect(page.getByRole('button', { name: /^Add image\/png/ })).toBeVisible();
  await projects.scrollIntoViewIfNeeded();
  await shot(page, 'project-1-list');

  await remove('Summer launch').click();
  const dialog = page.getByRole('dialog', { name: 'Remove this project from the Brand kit?' });
  await expect(dialog).toContainText('Only this list changes. The project and its files stay in your Library.');
  await shot(page, 'project-2-question');
  await page.getByTestId('confirm-dialog-cancel').click();
  await expect(dialog).toBeHidden();
  await expect(projects).toContainText('Summer launch');

  await remove('Summer launch').click();
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(projects).not.toContainText('Summer launch');
  await expect(projects).toContainText('Winter launch');
  // Only the project leaves: its files can still be added, as on the phone.
  await expect(page.getByRole('button', { name: /^Add image\/png/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Add video\/mp4/ })).toBeVisible();
  await shot(page, 'project-3-after');
  const add = page.getByRole('button', { name: /^Add image\/png/ });
  await add.click();
  await expect(add).toBeDisabled();
  await expect(page.getByRole('button', { name: /^Remove .*image\/png.*aaaaaaaa/ })).toBeVisible();
  await shot(page, 'project-4-file-added');
  expect(writes(fixture)).toEqual([]);

  await page.reload();
  await expect(projects).toContainText('Winter launch');
  await expect(projects).not.toContainText('Summer launch');
  expect(writes(fixture)).toEqual([]);
});
