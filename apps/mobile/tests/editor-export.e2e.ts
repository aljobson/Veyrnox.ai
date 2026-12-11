import { test, type Device } from '@e2e-dev/mobile';
import { expect, type App, type Screen } from 'e2e';

const PROJECT = 'Editor QA 2026-10-23';

async function openFinish(
  app: App,
  device: Device,
  screen: Screen,
  theme: 'dark' | 'light',
) {
  await app.open();
  await device.openLink('ai.veyrnox.app://editor');

  const switchTheme = screen.getByRole(
    'button',
    theme === 'dark' ? 'Switch to dark theme' : 'Switch to light theme',
  );
  if (await switchTheme.isVisible()) await switchTheme.tap();

  const project = screen.getByRole('button', `Open ${PROJECT}`);
  await screen.scrollUntilVisible(project, { direction: 'down', momentum: 'slow' });
  await project.tap();
  const finishButton = screen.getByRole('button', 'Finish');
  await screen.getByTestId('editor-command-rail').scrollUntilVisible(finishButton, { direction: 'right', momentum: 'slow', timeout: 30_000 });
  await expect(finishButton).toBeVisible({ timeout: 30_000 });
  await finishButton.tap();
}

for (const theme of ['dark', 'light'] as const) {
  test(`finishes an edit simply in ${theme} mode`, { platforms: ['ios'] }, async ({ app, device, screen }) => {
    await openFinish(app, device, screen, theme);

    await expect(screen.getByText('Finish your edit')).toBeVisible();
    await expect(screen.getByText('Your work is saved in Veyrnox.')).toBeVisible();
    await expect(screen.getByText('Saved in Veyrnox')).toBeVisible();
    await expect(screen.getByText('Come back and keep editing this project any time.')).toBeVisible();
    await expect(screen.getByRole('button', 'Finish edit')).toBeVisible();
    await expect(screen.getByRole('button', 'Keep editing')).toBeVisible();
    await screen.getByRole('button', 'Finish edit').tap();
    await expect(screen.getByRole('button', 'Editor', { selected: true })).toBeVisible({ timeout: 30_000 });
  });
}
