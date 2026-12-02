import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { appMessagesFor } from '../lib/i18n/appMessages.mjs';

const page = await readFile(new URL('../app/veyrnox/app/page.js', import.meta.url), 'utf8');

test('Explore starts with Create, LLM Chat, Social Cinema, Publish and the video editor', () => {
  const launchpad = page.slice(page.indexOf('<section aria-label={t(\'app.explore.start\')}'), page.indexOf('<VibeOffer'));
  assert.match(launchpad, /<StarterCard href="\/app\/create"/);
  assert.match(launchpad, /<StarterCard href="\/app\/chat"/);
  assert.match(launchpad, /<StarterCard href="\/social-cinema"/);
  assert.match(launchpad, /<StarterCard href="\/app\/publish"/);
  assert.match(launchpad, /<StarterCard href="\/app\/editor"/);
  assert.doesNotMatch(launchpad, /href="\/app\/audio"/, 'Audio and Instruments are reached from Create');
  assert.equal((page.match(/data-testid=\{`explore-starter-/g) || []).length, 1,
    'the shared card template gives every starter a stable test id');
  assert.ok(page.indexOf('<StarterCard href="/app/create"') < page.indexOf('href="/app/oddlings"'),
    'creation choices come before the featured Oddlings promotion');
});

test('the launchpad is usable at narrow widths and names the template gallery', () => {
  assert.match(page, /className="my-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-5"/,
    'cards stack by default and become columns only when space allows');
  assert.match(page, /aria-labelledby="explore-presets-title"/);
  assert.match(page, /id="explore-presets-title"/);
  assert.match(page, /active:scale-\[0\.97\]/,
    'interactive cards use the restrained shared press scale');
});

test('web Explore does not repeat Create with a generic idea composer', () => {
  assert.doesNotMatch(page, /focusIdea|ideaTitle|promptPlaceholder|makeVideo|makeImage/);
  assert.doesNotMatch(page, /<textarea\b/);
});

test('every app locale translates the new entry hierarchy', async () => {
  for (const locale of ['en', 'es', 'zh', 'hi', 'ar', 'fr', 'pt', 'ru', 'ja', 'de', 'ko']) {
    const messages = await appMessagesFor(locale);
    for (const key of ['app.explore.start', 'app.explore.startIntro', 'app.explore.createStart', 'app.explore.filmStart', 'app.explore.smartCut', 'app.explore.smartCutStart']) {
      assert.ok(messages[key]?.trim(), `${locale} provides ${key}`);
    }
  }
});
