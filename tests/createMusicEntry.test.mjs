import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('web Create exposes exactly four outcomes, including separate Song and AI Video surfaces', () => {
  const source = read('../app/veyrnox/_components/CreateWorkflow.js');
  assert.match(source, /testid="create-workflow-song" href="\/app\/music\/create"/);
  assert.match(source, /testid="create-workflow-music-video" href="\/app\/music\/videos\/new"/);
  assert.equal((source.match(/testid="create-workflow-/g) || []).length, 4);
  assert.match(source, /app\.create\.workflow\.musicVideo\.label/);
  assert.doesNotMatch(source, /create-workflow-instruments|create-workflow-audio-tools/);
  assert.doesNotMatch(source, /href="\/app\/music"/);
});

test('the web goal picker offers a music video next to image and video', () => {
  const source = read('../app/veyrnox/_components/CreateGoalPicker.js');
  assert.match(source, /href="\/app\/music\/videos\/new"/);
  assert.match(source, /data-testid="create-goal-music-video"/);
  assert.match(source, /t\('app\.music\.video\.home\.make'\)/);
  assert.doesNotMatch(source, /href="\/app\/music"/);
});

test('mobile Create exposes exactly four native outcomes', () => {
  const source = read('../apps/mobile/src/app/(app)/(tabs)/create.tsx');
  for (const key of ['create.goal.image', 'create.goal.video', 'create.goal.musicVideo', 'create.goal.song']) assert.match(source, new RegExp(key.replaceAll('.', '\\.')));
  assert.match(source, /icon="audio" label=\{t\('create\.goal\.song'\)\} onPress=\{\(\) => router\.push\('\/music\/create'\)\}/);
  assert.match(source, /icon="filmReel" label=\{t\('create\.goal\.musicVideo'\)\} onPress=\{\(\) => router\.push\('\/music\/videos\/new'\)\}/);
  assert.doesNotMatch(source, /router\.push\('\/instruments'\)/);
  assert.doesNotMatch(source, /router\.push\('\/music'\)/);
});
