import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('site chrome puts no support or back-to-top button over page content', async () => {
  const chrome = await read('app/veyrnox/_components/SiteChrome.js');
  assert.doesNotMatch(chrome, /mailto:/);
  assert.doesNotMatch(chrome, /chrome\.backToTop/);
  assert.doesNotMatch(chrome, /FloatingActions/);
});

test('support and back to top stay reachable from the footer, menu and help panel', async () => {
  const footer = await read('app/veyrnox/_sections/footer.js');
  const menu = await read('app/veyrnox/_components/MobileMenu.js');
  const helper = await read('app/veyrnox/_components/MascotAssistant.jsx');
  assert.match(footer, /href=\{`mailto:\$\{SUPPORT_EMAIL\}`\}/);
  assert.match(footer, /<a href="#main" data-back-to-top[^>]*>\{t\('chrome\.backToTop'\)\}<\/a>/);
  assert.match(menu, /data-menu-contact/);
  assert.match(helper, /data-help-contact/);
});

test('the header help button reads a stable snapshot, so hydration does not re-render the page', async () => {
  const launcher = await import('../app/veyrnox/_lib/veyHelpLauncher.js');
  assert.equal(launcher.helpLauncherServerState(), launcher.helpLauncherServerState());
  assert.equal(launcher.helpLauncherState(), launcher.helpLauncherServerState());
});
