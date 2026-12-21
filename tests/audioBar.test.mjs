import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { elapsedClock, formatClock, remainingClock, seekFill, stripHeightClasses } from '../app/veyrnox/_lib/audioBarRules.mjs';

test('clock text: minutes, hours, and a bad time reads 0:00', () => {
  assert.equal(formatClock(37.9), '0:37');
  assert.equal(formatClock(259), '4:19');
  assert.equal(formatClock(3725), '1:02:05');
  for (const bad of [NaN, -3, Infinity, undefined]) assert.equal(formatClock(bad), '0:00');
});

test('time left shows as -m:ss and is hidden until the length is known', () => {
  assert.equal(remainingClock(37, 296), '-4:19');
  for (const duration of [0, -1, NaN, Infinity, undefined]) assert.equal(remainingClock(10, duration), '');
  assert.equal(remainingClock(400, 296), '-0:00');
});

test('seek fill is clamped to 0..100', () => {
  assert.equal(seekFill(50, 200), 25);
  assert.equal(seekFill(500, 200), 100);
  assert.equal(seekFill(5, 0), 0);
});

test('fixed heights are dropped from the wrapper class', () => {
  assert.equal(stripHeightClasses('mt-3 h-10 w-full h-9'), 'mt-3 w-full');
});

test('no component draws the browser\'s own audio controls', () => {
  const root = new URL('../app/veyrnox/', import.meta.url).pathname;
  const hits = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const name = entry.name;
      const path = join(dir, name);
      if (entry.isDirectory()) { walk(path); continue; }
      if (!/\.(jsx?|mjs)$/.test(name) || /\.test\./.test(name) || ['AudioBar.jsx', 'useMusicAudioSrc.jsx'].includes(name)) continue;
      if (/<audio\b[^>]*\bcontrols\b/.test(readFileSync(path, 'utf8'))) hits.push(path.replace(root, ''));
    }
  };
  walk(root);
  assert.deepEqual(hits, []);
});

test('elapsed time carries the total length once it is known', () => {
  assert.equal(elapsedClock(37, 296), '0:37 / 4:56');
  assert.equal(elapsedClock(0, 296), '0:00 / 4:56');
  assert.equal(elapsedClock(12, 0), '0:12', 'no length yet: elapsed alone, as before');
  assert.equal(elapsedClock(12, NaN), '0:12');
  const bar = readFileSync(new URL('../app/veyrnox/_components/AudioBar.jsx', import.meta.url), 'utf8');
  assert.match(bar, /\{elapsedClock\(state\.time, state\.duration\)\}/);
});

test('skip moves the playhead by 10 seconds and stays inside the track', async () => {
  const { SKIP_SECONDS, skipBy } = await import('../app/veyrnox/_lib/audioBarRules.mjs');
  assert.equal(SKIP_SECONDS, 10);
  const audio = (currentTime, duration) => ({ currentTime, duration });
  const at = (a, delta) => { skipBy(a, delta); return a.currentTime; };
  assert.equal(at(audio(30, 200), SKIP_SECONDS), 40);
  assert.equal(at(audio(30, 200), -SKIP_SECONDS), 20);
  assert.equal(at(audio(4, 200), -SKIP_SECONDS), 0, 'rewind near the start goes to 0:00');
  assert.equal(at(audio(195, 200), SKIP_SECONDS), 200, 'forward near the end stops at the end');
  assert.equal(at(audio(5, NaN), SKIP_SECONDS), 15, 'unknown length: forward is not capped');
  const none = audio(NaN, 200);
  assert.equal(at(none, SKIP_SECONDS), 10);
  assert.doesNotThrow(() => skipBy(null, 10));
});

test('transport labels and order: Rewind 10 seconds, Play/Pause, Forward 10 seconds, then the progress line', async () => {
  const { DEFAULT_LABELS } = await import('../app/veyrnox/_lib/audioBarRules.mjs');
  assert.equal(DEFAULT_LABELS.rewind, 'Rewind 10 seconds');
  assert.equal(DEFAULT_LABELS.forward, 'Forward 10 seconds');
  assert.equal(DEFAULT_LABELS.repeat, 'Repeat');
  assert.equal(DEFAULT_LABELS.play, 'Play');
  assert.equal(DEFAULT_LABELS.pause, 'Pause');
  const bar = readFileSync(new URL('../app/veyrnox/_components/AudioBar.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(bar, /[Ss]huffle/, 'no shuffle on web this round');
  const inline = bar.slice(bar.indexOf("variant === 'inline'"), bar.indexOf('data-vx-audio-bar="bar"'));
  const order = ['{rewindButton}', '{playButton(false)}', '{forwardButton}', '{progress}{muteButton}'].map((part) => inline.indexOf(part));
  assert.ok(order.every((index) => index > 0), 'inline bar draws all four parts');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'inline order');
  const full = bar.slice(bar.indexOf('data-vx-audio-bar="bar"'));
  const queue = ["{repeatButton('hidden sm:grid')}", 'text.previous', '{rewindButton}', '{playButton(true)}', '{forwardButton}', 'text.next', '{progress}'].map((part) => full.indexOf(part));
  assert.ok(queue.every((index) => index > 0), 'queue bar draws every control');
  assert.deepEqual([...queue].sort((a, b) => a - b), queue, 'queue order');
});

test('the progress track paints its gradient as an image, so the line is visible', async () => {
  const { SEEK_CLASS } = await import('../app/veyrnox/_lib/audioBarRules.mjs');
  assert.match(SEEK_CLASS, /\[&::-webkit-slider-runnable-track\]:bg-\[image:var\(--seek\)\]/);
  assert.match(SEEK_CLASS, /\[&::-moz-range-track\]:bg-\[image:var\(--seek\)\]/);
  assert.doesNotMatch(SEEK_CLASS, /bg-\[var\(--seek\)\]/, 'a bare var reads as a colour and a gradient colour is dropped');
});

/** Server markup of the shared bar, with the browser-only audio focus helper stubbed out. */
async function renderBar(props) {
  const require = createRequire(import.meta.url);
  const ts = require('typescript');
  const { createElement } = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const rules = await import('../app/veyrnox/_lib/audioBarRules.mjs');
  const source = readFileSync(new URL('../app/veyrnox/_components/AudioBar.jsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } });
  const stubs = { '../_lib/audioFocus': { claimAudioFocus() {}, releaseAudioFocus() {} }, '../_lib/audioBarRules.mjs': rules };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', outputText)((id) => stubs[id] || require(id), mod, mod.exports);
  return renderToStaticMarkup(createElement(mod.exports.AudioBar, { audio: null, ...props }));
}

test('Repeat stays on screen and in the Tab order on a 320 px phone and on desktop', async () => {
  const html = await renderBar({ variant: 'bar', title: 'Night pulse', onPrevious() {}, onNext() {}, onClose() {} });
  const repeats = [...html.matchAll(/<button[^>]*aria-label="Repeat"[^>]*>/g)].map(([tag]) => tag.match(/class="([^"]*)"/)[1].split(/\s+/));
  assert.equal(repeats.length, 2, 'one Repeat for phones, one for wider screens');
  // Below Tailwind's sm breakpoint (640 px), so at 320 px: the button without a base "hidden" is displayed.
  const phone = repeats.filter((classes) => !classes.includes('hidden'));
  assert.equal(phone.length, 1, 'exactly one Repeat is visible at 320 px');
  assert.ok(phone[0].includes('sm:hidden') && phone[0].includes('grid'), 'the phone Repeat hands over at sm');
  const wide = repeats.filter((classes) => classes.includes('hidden'));
  assert.ok(wide.length === 1 && wide[0].includes('sm:grid'), 'exactly one Repeat is visible from sm up');
  for (const tag of html.match(/<button[^>]*aria-label="Repeat"[^>]*>/g)) assert.doesNotMatch(tag, /tabindex="-1"/);
});
