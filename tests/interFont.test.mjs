import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('U5: Inter is referenced through its next/font variable, set on <html>', () => {
  const layout = readFileSync(new URL('../app/layout.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');
  // Tailwind's preflight puts font-sans on <html>, so the variable must be
  // defined there or the whole declaration is invalid.
  assert.match(layout, /<html lang=\{info\.hreflang\} dir=\{info\.dir\} data-theme=\{theme \|\| undefined\} data-scroll-behavior="smooth" className=\{inter\.variable\}>/);
  assert.match(css, /font-family: var\(--font-inter\),/);
  assert.match(css, /--font-sans: var\(--font-inter\),/);
  assert.doesNotMatch(css, /'Inter'/);
});

test('the sign-in box and the two-factor step get the site font, though they sit outside the pages', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  // font-vx alone falls back to Inter: --font-archivo must be defined on the same element or above it.
  assert.match(read('app/layout.js'), /<div className=\{`\$\{archivo\.variable\} font-vx`\}>\s*<AuthGate \/>\s*<MfaSignInStepUp \/>\s*<\/div>/);
  assert.match(read('app/veyrnox/layout.js'), /\$\{archivo\.variable\}/);
  for (const path of ['app/layout.js', 'app/veyrnox/layout.js']) assert.match(read(path), /import \{ archivo \} from ["'](\.\.?)\/siteFonts["']/);
  assert.match(read('app/siteFonts.js'), /variable: '--font-archivo'/);
});
