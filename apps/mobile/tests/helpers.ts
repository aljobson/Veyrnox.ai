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
    if (await dismissAppleAccountAlert(screen)) {
      await pause(500);
    } else if (await english.isVisible()) {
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

// A tap on a node that went away while the screen moved on is not a failure here: the loop looks again.
async function tapIfStill(target: { tap(options?: { position: { x: number; y: number } }): Promise<void> }, options?: { position: { x: number; y: number } }) {
  try {
    await target.tap(options);
  } catch {
    // The screen changed under the tap; the next pass reads the new one.
  }
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Ends on the signed-in shell, signing in with the mock server's demo account when needed. Pass `device` so a
// signed-out guest state left by an earlier spec (kept in the keychain, which app.clearState() does not reach) can be
// reset.
export async function openSignedIn(app: App, screen: Screen, alternativeReady?: ReadyTarget, device?: Device) {
  await app.open();
  // The first tab is Home in a build with the shared menu (ADR-0380 phase 7).
  const firstTab = process.env.EXPO_PUBLIC_SHARED_NAV_ENABLED === 'true' ? 'Home' : 'Explore';
  const explore = screen.getByRole('button', firstTab, { selected: true });
  const english = screen.getByRole('radio', 'English');
  const agreement = screen.getByRole('checkbox', 'I am 18 or older and agree to the Terms and Privacy Policy.');
  const demo = screen.getByRole('button', 'Preview with demo data');
  const decline = screen.getByRole('button', 'Decline');
  const welcomeSkip = screen.getByRole('button', 'Skip', { exact: true });
  const startSkip = screen.getByRole('button', 'Skip for now', { exact: true });
  // The demo button only shows on the plain sign-in screen. The one reached from the intro ("I already have an
  // account") or the guest preview is the compact variant without it. Choosing "existing" completes first run, so a
  // restart opens the plain screen.
  const intro = screen.getByRole('button', 'I already have an account');
  const guest = screen.getByText('Playing, creating and buying need an account.');
  const tryCreate = screen.getByText('You sign up next. Nothing is sent or charged until you press Generate again.');
  const deadline = Date.now() + 180_000;
  let homeSince: number | undefined;
  let demoMissingSince: number | undefined;
  const demoMissing = async () => {
    if (await demo.isVisible()) { demoMissingSince = undefined; return false; }
    demoMissingSince ??= Date.now();
    if (Date.now() - demoMissingSince < 5_000) return false;
    demoMissingSince = undefined;
    return true;
  };
  while (Date.now() < deadline) {
    let onboarding = true;
    if (await dismissAppleAccountAlert(screen)) {
      await pause(500);
    } else if (await english.isVisible()) {
      await tapIfStill(english);
      await tapIfStill(screen.getByRole('button', 'Continue', { exact: true }));
      await pause(1_000);
    } else if (await agreement.isVisible()) {
      if (!(await agreement.isChecked())) await tapIfStill(agreement, { position: { x: 18, y: 22 } });
      if (await demo.isVisible()) {
        await tapIfStill(demo);
        // The sign-in finishes in the background; look again before touching the button.
        await pause(3_000);
      } else if (await demoMissing()) {
        // A loaded host can miss Metro at launch; the app then runs its built-in bundle, which has no mock backend
        // and so no demo button. Restart to load the bundle from Metro again.
        await app.restart();
      }
    } else if (await decline.isVisible()) {
      await tapIfStill(decline);
    } else if (await intro.isVisible()) {
      await tapIfStill(intro);
      await pause(1_000);
      await app.restart();
    } else if (await guest.isVisible() || await tryCreate.isVisible()) {
      if (!device) throw new Error('openSignedIn met a signed-out guest state; pass device so it can be reset');
      await device.clearKeychain();
      await app.clearState();
      await app.open();
    } else if (await welcomeSkip.isVisible()) {
      await tapIfStill(welcomeSkip);
    } else if (await startSkip.isVisible()) {
      await tapIfStill(startSkip);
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
    await pause(250);
  }
  throw new Error(`Onboarding did not settle on the selected ${firstTab} tab within 180 seconds`);
}

// After a Mac reboot iOS can show this system alert over the app. It asks for a password in Settings; only dismiss it.
async function dismissAppleAccountAlert(screen: Screen): Promise<boolean> {
  if (!(await screen.getByText('Apple Account Verification').isVisible())) return false;
  const notNow = screen.getByRole('button', 'Not Now', { exact: true });
  if (!(await notNow.isVisible())) return false;
  await notNow.tap();
  return true;
}

// simctl's openurl makes iOS ask "Open in “Veyrnox.ai”?" before it hands a deep link to the app. Accept that prompt;
// the app's own button names never include "Open" on its own.
export async function openDeepLink(device: Device, screen: Screen, url: string) {
  await device.openLink(url);
  const prompt = screen.getByText('Open in “Veyrnox.ai”?');
  const open = screen.getByRole('button', 'Open', { exact: true });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (await prompt.isVisible()) {
      if (await open.isVisible()) await open.tap();
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 1_000));
  }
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
