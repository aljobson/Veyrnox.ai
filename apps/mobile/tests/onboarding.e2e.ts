import { test } from '@e2e-dev/mobile';
import { expect } from 'e2e';
import { openFirstRun, tapUntil } from './helpers.js';

// The default first run (EXPO_PUBLIC_FIRST_RUN_ENABLED off): intro, then role, goal and destination, then a result
// screen that offers an account or a guest preview.
test('first run asks role, goal and destination, then offers an account or a guest preview', { tags: ['smoke', 'onboarding'] }, async ({ app, device, screen }) => {
  await openFirstRun(app, device, screen);
  await app.screenshot('onboarding-intro');
  // A tap during a transition is lost, so each answer is tapped until the next question shows.
  const question = screen.getByText('Which sounds most like you?');
  await tapUntil(screen.getByRole('button', 'Personalise my studio'), question);
  await expect(question).toBeVisible({ timeout: 15_000 });
  for (const label of ['Content creator', 'Business or marketer', 'Creative pro', 'Hobbyist, just for fun', 'Total beginner']) {
    await expect(screen.getByRole('button', label)).toBeAttached();
  }
  await app.screenshot('onboarding-role-colour-grid');
  const goal = screen.getByText('What do you want to create first?');
  await tapUntil(screen.getByRole('button', 'Content creator'), goal);
  await expect(goal).toBeVisible({ timeout: 15_000 });
  for (const label of ['Create an image', 'Create a video', 'Create a Song', 'Edit video or music', 'Publish something', 'Not sure yet']) {
    await expect(screen.getByRole('button', label)).toBeAttached();
  }
  await app.screenshot('onboarding-goal-colour-grid');
  const destination = screen.getByText('Where will your work live?');
  await tapUntil(screen.getByRole('button', 'Publish something'), destination);
  await expect(destination).toBeVisible({ timeout: 15_000 });
  for (const label of ['TikTok', 'Instagram Reels', 'YouTube', 'Just for me']) {
    await expect(screen.getByRole('button', label)).toBeAttached();
  }
  await app.screenshot('onboarding-destination-colour-grid');
  const recap = screen.getByText('Veyrnox.ai is ready for you.');
  await tapUntil(screen.getByRole('button', 'YouTube'), recap);
  await expect(recap).toBeVisible({ timeout: 15_000 });
  await app.screenshot('onboarding-personalised-recap');
  // The actions sit below the fold of the result screen.
  const browse = screen.getByRole('button', 'Browse first — no account needed');
  for (let page = 0; page < 4 && !(await browse.isVisible()); page += 1) {
    await screen.swipe({ from: { x: 200, y: 740 }, to: { x: 200, y: 180 }, duration: 450 });
  }
  await expect(screen.getByRole('button', 'Save my setup and continue')).toBeVisible();
  const guest = screen.getByText('Playing, creating and buying need an account.');
  await tapUntil(browse, guest);
  await expect(guest).toBeVisible({ timeout: 30_000 });
});
