import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('recovery actions name the exact operation they repeat', () => {
  const publicCopy = read('lib/i18n/messages/presets/en/studiothreedotPublic.mjs');
  const appCopy = read('lib/i18n/messages/app/studiothreedot.mjs');
  assert.match(publicCopy, /Reload programme/);
  assert.match(publicCopy, /Retry playback/);
  assert.match(publicCopy, /Retry status check/);
  assert.match(appCopy, /Reload projects/);
  assert.match(appCopy, /Reload statement/);
});

test('reset actions say what data they clear', () => {
  assert.match(read('lib/i18n/messages/app/studiothreedot.mjs'), /Clear character details/);
});

test('model metadata stays quiet so selection and the paid action own solid accent', () => {
  const models = read('app/veyrnox/app/create/CreateModelList.js');
  assert.match(models, /border-vx-accent bg-vx-panel/);
  assert.doesNotMatch(models, /rounded-full bg-vx-accent px-2/);
});
