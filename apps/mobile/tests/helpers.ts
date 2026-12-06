import type { App, Screen } from 'e2e';
import type { Device } from '@e2e-dev/mobile';

const FIRST_RUN_INTRO = 'Personalise my studio';

// Opens a clean first-run journey without using openSignedIn(), whose job is to skip onboarding. The simulator
// keychain and local app state are both cleared before a fresh launch; the mock server's demo sign-in remains the
// deterministic fallback when no session is available.
export async function openFirstRun(app: App, device: Device, screen: Screen, afterTouch?: (name: string) => Promise<void>) {
  await device.clearKeychain();
  await app.clearState();
  await app.open();
  const firstQuestion = screen.getByRole('button', FIRST_RUN_INTRO);
  const english = screen.getByRole('radio', 'English');
  const agreement = screen.getByRole('checkbox', 'I am 18 or older and agree to the Terms and Privacy Policy.');
  const decline = screen.getByRole('button', 'Decline');
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (await firstQuestion.isVisible()) return;
    if (await english.isVisible()) {
      await english.tap();
      await afterTouch?.('language-english');
      await screen.getByRole('button', 'Continue', { exact: true }).tap();
      await afterTouch?.('language-continue');
    } else if (await agreement.isVisible()) {
      if (!(await agreement.isChecked())) {
        await agreement.tap({ position: { x: 18, y: 22 } });
        await afterTouch?.('agreement-accepted');
      }
      await screen.getByRole('button', 'Preview with demo data').tap();
      await afterTouch?.('demo-preview');
    } else if (await decline.isVisible()) {
      await decline.tap();
      await afterTouch?.('decline-dismissed');
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('First-run journey did not reach the onboarding intro within 60 seconds');
}

type ReadyTarget = { isVisible(): Promise<boolean> };

export async function openSignedIn(app: App, screen: Screen, alternativeReady?: ReadyTarget) {
  await app.open();
  // The first tab is Home in a build with the shared menu (ADR-0380 phase 7).
  const firstTab = process.env.EXPO_PUBLIC_SHARED_NAV_ENABLED === 'true' ? 'Home' : 'Explore';
  const explore = screen.getByRole('button', firstTab, { selected: true });
  const english = screen.getByRole('radio', 'English');
  const agreement = screen.getByRole('checkbox', 'I am 18 or older and agree to the Terms and Privacy Policy.');
  const decline = screen.getByRole('button', 'Decline');
  const welcomeSkip = screen.getByRole('button', 'Skip', { exact: true });
  const startSkip = screen.getByRole('button', 'Skip for now', { exact: true });
  // The demo button only shows on a plain sign-in screen: the ones reached from the intro ("I already have an
  // account") or the guest preview are the compact variant without it. Choosing "existing" completes first-run, so a
  // restart then opens the plain screen. A guest preview left by an earlier spec is reset the same way.
  const intro = screen.getByRole('button', 'I already have an account');
  const guestPreview = screen.getByText('Playing, creating and buying need an account.');
  const deadline = Date.now() + 180_000;
  let homeSince: number | undefined;
  while (Date.now() < deadline) {
    let onboarding = true;
    if (await english.isVisible()) {
      await english.tap();
      await screen.getByRole('button', 'Continue', { exact: true }).tap();
      await new Promise(resolve => setTimeout(resolve, 1_000));
    } else if (await agreement.isVisible()) {
      if (!(await agreement.isChecked())) await agreement.tap({ position: { x: 18, y: 22 } });
      await screen.getByRole('button', 'Preview with demo data').tap();
      // The sign-in finishes in the background; look again before touching the stale button.
      await new Promise(resolve => setTimeout(resolve, 3_000));
    } else if (await decline.isVisible()) {
      await decline.tap();
    } else if (await intro.isVisible()) {
      await intro.tap();
      await new Promise(resolve => setTimeout(resolve, 1_000));
      await app.restart();
    } else if (await guestPreview.isVisible()) {
      await app.clearState();
      await app.open();
    } else if (await welcomeSkip.isVisible()) {
      await welcomeSkip.tap();
    } else if (await startSkip.isVisible()) {
      await startSkip.tap();
    } else {
      onboarding = false;
    }
    if (!onboarding && alternativeReady && await alternativeReady.isVisible()) return;
    if (!onboarding && await explore.isVisible()) {
      homeSince ??= Date.now();
      if (Date.now() - homeSince >= 2_000) return;
    } else {
      homeSince = undefined;
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error(`Onboarding did not settle on the selected ${firstTab} tab within 180 seconds`);
}

type Tappable = ReadyTarget & { tap(): Promise<void> };

// A tap that lands while a screen is still animating in is reported as done but does nothing, so tap again until the
// next screen's marker shows. The target is only tapped while it is visible, so a screen that moved on is left alone.
export async function tapUntil(target: Tappable, next: ReadyTarget, attempts = 6) {
  for (let attempt = 0; attempt < attempts && !(await next.isVisible()); attempt += 1) {
    if (await target.isVisible()) await target.tap();
    await new Promise(resolve => setTimeout(resolve, 1_500));
  }
}
