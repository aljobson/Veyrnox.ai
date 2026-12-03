import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('web Create exposes separate Song and Music Video icon surfaces', () => {
  const source = read('../app/veyrnox/_components/CreateWorkflow.js');
  assert.match(source, /testid="create-workflow-song" href="\/app\/music\/create"/);
  assert.match(source, /testid="create-workflow-music-video" href="\/app\/music\/videos\/new"/);
  assert.match(source, /testid="create-workflow-instruments" href="\/app\/music\/instruments"/);
  assert.doesNotMatch(source, /href="\/app\/music"/);
});

test('mobile Create exposes separate native Song and Music Video workspaces', () => {
  const source = read('../apps/mobile/src/app/(app)/(tabs)/create.tsx');
  assert.match(source, /icon="audio" label=\{t\('app\.music\.video\.song\.create'\)\} onPress=\{\(\) => router\.push\('\/music\/create'\)\}/);
  assert.match(source, /icon="filmReel" label=\{t\('app\.music\.video\.home\.make'\)\} onPress=\{\(\) => router\.push\('\/music\/videos\/new'\)\}/);
  assert.match(source, /icon="pianoKeys" label=\{t\('instruments\.title'\)\} onPress=\{\(\) => router\.push\('\/instruments'\)\}/);
  assert.doesNotMatch(source, /router\.push\('\/music'\)/);
});
