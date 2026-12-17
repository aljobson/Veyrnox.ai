import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../app/veyrnox/veyrnox.css', import.meta.url), 'utf8');
const gen = readFileSync(new URL('../app/veyrnox/_components/ReadyCelebration.jsx', import.meta.url), 'utf8');
const wins = readFileSync(new URL('../app/veyrnox/_components/YourWinsCelebration.jsx', import.meta.url), 'utf8');

test('a generation success and a win both show confetti and play the chime', () => {
  assert.match(gen, /<ConfettiBurst/);
  assert.match(gen, /playCelebrationSound\(\)/);
  assert.match(wins, /<ConfettiBurst \/>/);
  assert.match(gen, /pose=\{motion \? 'clap' : 'cheer'\}/, 'the mascot claps once, then settles in a cheer');
  assert.match(gen, /READY_MOTION_MS = 2800/);
  assert.doesNotMatch(gen, /Open Library/);
  assert.match(wins, /playCelebrationSound\(\)/);
});

test('confetti never takes taps, never changes the layout and is skipped for reduced motion', () => {
  assert.match(css, /\.vx-confetti \{ pointer-events: none; position: fixed; inset: 0;/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{[^}]*\.vx-celebrate-card[^}]*\}[^}]*\.vx-confetti \{ display: none; \}/s);
});

test('the root Ready arbiter owns a persistent actionable card', () => {
  assert.match(gen, /data-ready-card/);
  assert.match(gen, /createGenerationQueue/);
  assert.match(gen, /onClick=\{onAction\}/);
  assert.match(gen, /gatewayFetchFresh\('\/balance'\)/);
  assert.doesNotMatch(gen, /detail\.batch_id \|\| detail\.non_job/, 'explicit batches still run first-result arbitration');
  assert.match(gen, /public\.jobs\.readyCard\.free/);
  assert.match(gen, /pathname === '\/app\/create'.*READY_AGAIN_EVENT/s, 'Create another notifies an already-mounted Create page');
  const create = readFileSync(new URL('../app/veyrnox/app/create/useCreateState.js', import.meta.url), 'utf8');
  assert.match(create, /addEventListener\('veyrnox:ready-make-another', makeAnother\)/);
  assert.match(create, /cancelRef\.current\(\);[\s\S]*setReadyArrival/);
  assert.doesNotMatch(gen, /cinema\.titlePage\.play/);
  const music = readFileSync(new URL('../app/veyrnox/_lib/useMusicCelebrations.js', import.meta.url), 'utf8');
  assert.match(music, /`\/app\/music\/songs\/\$\{encodeURIComponent\(songId\)\}`/);
  assert.doesNotMatch(music, /target: typeof c\.audio_url/);
});

test('the chime is silent when sound is off and never throws without audio support', async () => {
  const store = new Map([['veyrnox_sound_off', '1']]);
  globalThis.window = {};
  globalThis.localStorage = { getItem: k => store.get(k) ?? null };
  const { playCelebrationSound, soundEnabled } = await import('../app/veyrnox/_lib/celebrationSound.js');
  assert.equal(soundEnabled(), false);
  assert.doesNotThrow(() => playCelebrationSound());
  store.delete('veyrnox_sound_off');
  assert.equal(soundEnabled(), true);
  assert.doesNotThrow(() => playCelebrationSound());
  delete globalThis.window; delete globalThis.localStorage;
});
