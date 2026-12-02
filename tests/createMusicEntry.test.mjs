import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('web Create exposes Music as a compact icon surface', () => {
  const source = read('../app/veyrnox/_components/CreateGoalPicker.js');
  assert.match(source, /href="\/app\/music"/);
  assert.match(source, /data-testid="create-goal-music"/);
  assert.match(source, /t\('label\.Music'\)/);
  assert.match(source, /aria-hidden="true"/);
});

test('mobile Create exposes the native Music workspace', () => {
  const source = read('../apps/mobile/src/app/(app)/(tabs)/create.tsx');
  assert.match(source, /icon="waveform"/);
  assert.match(source, /label=\{t\('menu\.music'\)\}/);
  assert.match(source, /router\.push\('\/music'\)/);
  assert.match(source, /music\.home\.entryHint/);
});
