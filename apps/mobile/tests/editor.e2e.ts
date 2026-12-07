import { test } from '@e2e-dev/mobile';
import { expect } from 'e2e';
import { openDeepLink, openSignedIn } from './helpers.js';

test('the native Editor is available and can open an existing project', { tags: ['smoke', 'editor'] }, async ({ app, device, screen }) => {
  await openSignedIn(app, screen, undefined, device);
  await openDeepLink(device, screen, 'ai.veyrnox.app://editor');

  await expect(screen.getByRole('button', 'Editor', { selected: true })).toBeVisible({ timeout: 30_000 });
  await expect(screen.getByRole('button', 'Professional')).toBeVisible();

  const projects = screen.getByRole('button', { name: /^Open (?!menu$)/ });
  // The project list loads after the screen opens; wait for the first project before counting.
  await expect(projects.first()).toBeVisible({ timeout: 30_000 });
  expect(await projects.count(), 'Editor should expose at least one saved project in the QA account').toBeGreaterThan(0);
  await projects.first().tap();
  await expect(screen.getByTestId('editor-tool-rail')).toBeVisible({ timeout: 30_000 });
  await expect(screen.getByRole('button', 'Media')).toBeAttached();
  await expect(screen.getByRole('button', 'Audio')).toBeAttached();
  await expect(screen.getByRole('button', 'Generate')).toBeAttached();
  await expect(screen.getByRole('button', 'Templates')).toBeAttached();
  await expect(screen.getByRole('button', 'Elements')).toBeAttached();
  await expect(screen.getByRole('button', 'Text')).toBeAttached();
});
