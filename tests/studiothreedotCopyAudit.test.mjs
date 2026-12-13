import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('recovery actions name the exact operation they repeat', () => {
  assert.match(read('app/veyrnox/social-cinema/SocialCinema.js'), /Reload programme/);
  assert.match(read('app/veyrnox/social-cinema/watch/[id]/Player.js'), /Retry playback/);
  assert.match(read('app/veyrnox/social-cinema/creator/VideoUpload.js'), /Retry status check/);
  assert.match(read('app/veyrnox/app/projects/page.js'), /Reload projects/);
  assert.match(read('app/veyrnox/_components/CreditStatement.js'), /Reload statement/);
});

test('reset actions say what data they clear', () => {
  assert.match(read('app/veyrnox/_components/CharacterPanel.js'), /Clear character details/);
});

test('model metadata stays quiet so selection and the paid action own solid accent', () => {
  const models = read('app/veyrnox/app/create/CreateModelList.js');
  assert.match(models, /border-vx-accent bg-vx-panel/);
  assert.doesNotMatch(models, /rounded-full bg-vx-accent px-2/);
});
