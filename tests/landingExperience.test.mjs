import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FEATURE_CARDS, MODELS } from '../app/veyrnox/_lib/tokens.js';
import { WALL_PRESETS } from '../app/veyrnox/_lib/templates.js';
import { internalModelId } from '../lib/publicModelIds.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the landing page samples its exhaustive catalogs', () => {
  const showcase = read('app/veyrnox/_sections/showcase.js');
  assert.match(showcase, /WALL_PRESETS\.slice\(0, LANDING_TEMPLATE_LIMIT\)/);
  assert.match(showcase, /representativeRows/);
  assert.match(showcase, /localizedHref\(locale, '\/presets'\)/);
  assert.match(showcase, /localizedHref\(locale, '\/models'\)/);
  assert.ok(WALL_PRESETS.length > 8, 'fixture must prove the wall is being shortened');

  const footer = read('app/veyrnox/_sections/footer.js');
  assert.match(footer, /import \{[^}]*distinctShelfNames[^}]*\} from '\.\.\/_lib\/tokens'/s);
  const forest = footer.slice(footer.indexOf('export function FooterForest'));
  assert.doesNotMatch(forest, /catalog\.map|models\.map/, 'the footer must not duplicate the whole catalog');
});

test('the first featured option names its paid catalog price', () => {
  const firstModelId = new URL(FEATURE_CARDS[0].href, 'https://veyrnox.ai').searchParams.get('model');
  const row = MODELS.find((model) => model.id === internalModelId(firstModelId));
  assert.ok(row, 'first feature must point to a catalog model');
  assert.ok(row.credits > 0, `${row.name} must have a paid catalog price`);
  assert.match(FEATURE_CARDS[0].body, new RegExp(`\\b${row.credits} credits?\\b`, 'i'));
});

test('the working hero price slip starts on the paid catalog models', () => {
  const page = read('app/veyrnox/page.js');
  const slip = read('app/veyrnox/_components/PriceSlip.js');
  assert.match(page, /media: m\.capabilities\?\.media \|\| \{\}/);
  assert.match(page, /takesPrompt: !!m\.capabilities\?\.inputs\?\.prompt/);
  assert.match(page, /takesPlan: !!m\.capabilities\?\.inputs\?\.plan_id/);
  assert.match(slip, /catalogStarterModel\(open, AFFORDABLE_START_MODEL_ID\)/);
  assert.match(slip, /useState\(starter\?\.id/);
  assert.match(slip, /starterVideoModel\(open\)/);
  assert.doesNotMatch(slip, /SIGNUP_CREDITS|freeCreditLine/);
});

test('the featured carousel is named and explains horizontal scrolling', () => {
  const hero = read('app/veyrnox/_sections/hero.js');
  // The section itself is unnamed: naming it as well as the scroll region below gave two landmarks the same name.
  assert.match(hero, /<section id="explore" data-vey-perch/);
  assert.match(hero, /<h2 id="featured-title" className="sr-only">/);
  assert.match(hero, /<div role="region" aria-labelledby="featured-title" aria-describedby="featured-scroll-hint"/);
  assert.match(hero, /id="featured-scroll-hint"[^>]*>\{t\('home\.cards\.hint'\)\}/);
});

test('responsive tiles retain decorative alt text and declare image sizes', () => {
  const tile = read('app/veyrnox/_components/MediaTile.js');
  assert.match(tile, /imageSizes = /);
  assert.match(tile, /<Image[^>]*alt=""[^>]*sizes=\{imageSizes\}/s);
  assert.doesNotMatch(tile, /<Image[^>]*\bunoptimized\b/s, 'local posters should receive a responsive srcset');
});

test('images are served as files, not through the Worker resizer', () => {
  // /_next/image answered 503 under the landing page's parallel requests and
  // left most template tiles as a bare gradient.
  const config = read('next.config.mjs');
  assert.match(config, /images:\s*\{[^}]*\bunoptimized:\s*true/s);
});

test('primary mobile controls expose a 44px target', () => {
  for (const file of ['MobileMenu.js', 'ThemeToggle.js', 'SiteSearch.js', 'NavAuthButtons.js']) {
    const src = read(`app/veyrnox/_components/${file}`);
    assert.match(src, /(?:h-11|min-h-11)/, `${file} has no 44px primary target`);
  }
});

test('the landing clips play by themselves, beside a control that pauses them', () => {
  const hero = read('app/veyrnox/_sections/hero.js');
  assert.match(hero, /^\s+autoplay$/m);
  assert.match(hero, /<PreviewToggle label=\{t\('home\.cards\.pause'\)\} \/>/);
  assert.match(read('app/veyrnox/_components/MediaTile.js'), /useClipPlayback\(rootRef, videoRef, nearViewport && !player, autoplay, autoplay \? AUTOPLAY_VIEW : undefined\)/);
});

test('both web homes wear the colour ring, which turns for under five seconds and not at all with reduced motion', () => {
  for (const file of ['app/veyrnox/_sections/hero.js', 'app/veyrnox/app/page.js']) assert.match(read(file), /className="vx-prompt-ring /);
  const css = read('app/veyrnox/veyrnox.css');
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*\.vx-prompt-ring \{ animation: vxRingArrive 4\.5s [^;]+ 1; \}/);
  assert.match(css, /\.vx-prompt-ring:focus-within \{ animation: vxRingArrive [^,;]+(?:\([^)]*\))? 1, vxRingFocus [^;]+ 1; \}/, 'leaving the box must not restart the arrival turn');
  assert.equal((css.match(/animation: vxRing/g) || []).length, 2, 'the ring moves only inside the motion query');
});
