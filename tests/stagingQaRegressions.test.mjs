import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('authenticated staging workflows share a non-cancelling account lock', () => {
  const pageQa = read('.github/workflows/page-qa.yml');
  const smoke = read('.github/workflows/e2e.yml');
  for (const workflow of [pageQa, smoke]) {
    assert.match(workflow, /'staging-e2e-account'/);
    assert.match(workflow, /cancel-in-progress: false/);
  }
  assert.match(pageQa, /'page-qa-production'/);
  assert.match(smoke, /'e2e-kling-o1-probe'/);
});

test('Film Canvas makes its scrolling workspace keyboard-focusable', () => {
  const source = read('app/veyrnox/_components/film/FilmCanvas.js');
  const workspace = source.match(/<div ref=\{viewport\}[\s\S]*?aria-label=\{t\('app\.film\.canvas\.workspace'\)\}>/)?.[0] || '';
  assert.match(workspace, /tabIndex=\{0\}/);
  assert.match(workspace, /focus-visible:outline-vx-accent/);
});

test('guided-tool requirement text uses the accessible muted foreground', () => {
  const source = read('app/veyrnox/tools/page.js');
  const requirement = source.match(/<p className="[^"]+">\{t\('tools\.guided\.needs'[\s\S]*?<\/p>/)?.[0] || '';
  assert.match(requirement, /text-vx-fg-muted/);
  assert.doesNotMatch(requirement, /text-vx-fg-faint/);
});

test('signed-in smoke tests acknowledge the unrelated essential-storage notice', () => {
  const source = read('e2e/session.mjs');
  assert.match(source, /ESSENTIAL_NOTICE_KEY = 'veyrnox_storage_notice'/);
  assert.match(source, /ESSENTIAL_NOTICE_ACK = 'ack-2026-10-referral'/);
  assert.match(source, /localStorage\.setItem\(noticeKey, noticeValue\)/);
});
