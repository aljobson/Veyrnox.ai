import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';

const page = await readFile(new URL('../app/veyrnox/app/page.js', import.meta.url), 'utf8');

test('Explore starts with the core creation workspaces and Smart Cut', () => {
  const launchpad = page.slice(page.indexOf('<section aria-label={t(\'app.explore.start\')}'), page.indexOf('<VibeOffer'));
  assert.match(launchpad, /<StarterCard href="\/app\/create"/);
  assert.match(launchpad, /<StarterCard href="\/app\/chat"/);
  assert.match(launchpad, /<StarterCard href="\/app\/film-studio"/);
  assert.match(launchpad, /<StarterCard href="\/app\/library#smart-cut"/);
  assert.equal((page.match(/data-testid=\{`explore-starter-/g) || []).length, 1,
    'the shared card template gives every starter a stable test id');
  assert.ok(page.indexOf('<StarterCard href="/app/create"') < page.indexOf('href="/app/oddlings"'),
    'creation choices come before the featured Oddlings promotion');
});

test('the launchpad is usable at narrow widths and names the template gallery', () => {
  assert.match(page, /className="relative -mx-4 my-6 flex gap-2 overflow-x-auto \[scrollbar-width:none\] scroll-ps-4 px-4 py-1 sm:mx-0 sm:my-8 sm:grid sm:grid-cols-2 sm:gap-3 sm:overflow-visible sm:p-0 xl:grid-cols-4"/,
    'cards are one slim swipe row on a phone and columns when space allows');
  assert.match(page, /aria-labelledby="explore-presets-title"/);
  assert.match(page, /id="explore-presets-title"/);
  assert.match(page, /active:scale-\[0\.97\]/,
    'interactive cards use the restrained shared press scale');
});

// Owner, 2026-12-24: both homes open on the prompt box, then pictures. This replaces the 2026-11-26 rule against one here.
// Owner, 2026-12-25: Oddlings and Wins sit above every list of templates, not at the bottom of a long page.
test('the signed-in home opens on the prompt box, then pictures, then Oddlings and Wins, then the templates', () => {
  const order = ['<PriceSlip', '<StarterCard href="/app/create"', '<SwapRow />', 'href="/app/oddlings"', '<YourWinsCard />', '<MotionDiscoveryRail', 'id="explore-presets-title"', '<HomeTemplateCatalog />', '<VibeOffer'].map((part) => page.lastIndexOf(part));
  assert.ok(order.every((at) => at > 0), 'every part is on the page');
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.match(page, /priceReady=\{live\}/, 'no price is shown until the live catalog answers');
});

test('every app locale translates the new entry hierarchy', async () => {
  for (const locale of ['en', 'es', 'zh', 'hi', 'ar', 'fr', 'pt', 'ru', 'ja', 'de', 'ko']) {
    const messages = await appMessagesFor(locale);
    for (const key of ['app.explore.start', 'app.explore.startIntro', 'app.explore.createStart', 'app.explore.filmStart', 'app.explore.smartCut', 'app.explore.smartCutStart']) {
      assert.ok(messages[key]?.trim(), `${locale} provides ${key}`);
    }
  }
});
