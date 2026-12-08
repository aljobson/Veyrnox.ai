import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('web Create exposes exactly four outcomes, including separate Song and AI Video surfaces', () => {
  const source = read('../app/veyrnox/_components/CreateGoalPicker.js');
  assert.match(source, /href="\/app\/music\/create"[^>]*data-testid="create-workflow-song"/);
  assert.match(source, /href="\/app\/music\/videos\/new"[^>]*data-testid="create-goal-music-video"/);
  const goals = read('../app/veyrnox/_lib/starterModels.js').match(/export const CREATE_GOALS = \[([\s\S]*?)\];/)[1];
  assert.deepEqual([...goals.matchAll(/id: '([^']+)'/g)].map(match => match[1]), ['image', 'video']);
  assert.match(source, /CREATE_GOALS.map/);
  assert.match(source, /data-testid={`create-goal-\$\{option.id\}`}/);
  assert.equal((goals.match(/id:/g) || []).length + (source.match(/<Link/g) || []).length, 4);
  assert.match(source, /app\.create\.workflow\.musicVideo\.label/);
  assert.doesNotMatch(source, /create-workflow-instruments|create-workflow-audio-tools/);
  assert.doesNotMatch(source, /href="\/app\/music"/);
});

test('the web goal picker offers a music video next to image and video', () => {
  const source = read('../app/veyrnox/_components/CreateGoalPicker.js');
  assert.match(source, /href="\/app\/music\/videos\/new"/);
  assert.match(source, /data-testid="create-goal-music-video"/);
  assert.match(source, /t\('app\.create\.workflow\.musicVideo\.label'\)/);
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
