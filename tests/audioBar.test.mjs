import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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
