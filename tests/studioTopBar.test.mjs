import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const frame = read('app/veyrnox/_components/StudioFrame.module.css');
const globals = read('app/globals.css');

function declarations(css, selector) {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `${selector} is missing`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));
}
const rgb = (value) => value.split(' ').map(Number);
const over = (top, bottom, alpha) => top.map((channel, i) => channel * alpha + bottom[i] * (1 - alpha));
function luminance(colour) {
  const [r, g, b] = colour.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const LIGHT = ':global(html[data-theme="light"]) .frame {';
const SYSTEM = ':global(html[data-theme="system"]) .frame {';

test('System on a light device gives the Studio pages the same colours as Light', () => {
  const media = frame.indexOf('@media (prefers-color-scheme: light)');
  assert.ok(media !== -1 && media < frame.indexOf(SYSTEM), 'the System colours sit inside the light media query');
  assert.deepEqual(declarations(frame, SYSTEM), declarations(frame, LIGHT));
});

test('the credit balance keeps 4.5:1 on the top bar over any picture, in both themes', () => {
  const alpha = Number(/\.frame > header::before \{[^}]*background: rgb\(var\(--vx-base\) \/ ([\d.]+)\)/.exec(frame)[1]);
  const themes = [['dark', declarations(frame, '.frame {'), declarations(globals, ':root {')],
    ['light', declarations(frame, LIGHT), declarations(globals, ":root[data-theme='light'] {")]];
  for (const [name, studio, site] of themes) {
    for (const picture of [[0, 0, 0], [255, 255, 255]]) {
      const bar = over(rgb(studio['--vx-base']), picture, alpha);
      for (const text of [site['--vx-money'], studio['--vx-fg-muted']]) {
        const ratio = contrast(rgb(text), bar);
        assert.ok(ratio >= 4.5, `${name}: ${text} over ${picture} is ${ratio.toFixed(1)}:1`);
      }
    }
  }
});
