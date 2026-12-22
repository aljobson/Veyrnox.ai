import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canDeleteCreation, deleteBodyKeys, deleteTargetName } from '../app/veyrnox/_lib/deleteCreation.mjs';
import { replayHref } from '../app/veyrnox/_lib/libraryRetry.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('C-10: a failed creation can be deleted once its refund settled or it was free, never while held', () => {
  assert.equal(canDeleteCreation({ state: 'failed', refunded: true }), true);
  assert.equal(canDeleteCreation({ state: 'failed', credits: 0 }), true);
  assert.equal(canDeleteCreation({ state: 'failed', refunded: false, credits: 40 }), false, 'refund still on its way');
  assert.equal(canDeleteCreation({ state: 'failed', refunded: true, held: true }), false);
  assert.equal(canDeleteCreation({ state: 'succeeded', asset_url: 'x' }), true);
  assert.equal(canDeleteCreation({ state: 'succeeded' }), false, 'no file yet');
  assert.equal(canDeleteCreation({ state: 'running', refunded: true }), false);
  assert.equal(canDeleteCreation({ state: 'unknown', credits: 0 }), false);
});

test('C-10: a failed delete says what it erases, without the credits or edits warning', () => {
  assert.deepEqual(deleteBodyKeys({ state: 'failed' }), ['app.library.delete.failedBody']);
  assert.deepEqual(deleteBodyKeys({ state: 'succeeded' }), ['app.library.delete.body', 'app.library.delete.edits']);
});

test('C-10: retry links to Create only with the prompt this browser saved for that job', () => {
  assert.equal(replayHref('j 1', { job_id: 'j 1', model_id: 'flux/pro' }), '/app/create?model=flux%2Fpro&again=j%201');
  assert.equal(replayHref('j1', null), null);
  assert.equal(replayHref('j1', { job_id: 'j2', model_id: 'flux' }), null);
  assert.equal(replayHref('j1', { job_id: 'j1' }), null);
});

test('C-10: a failed card has a More menu with retry and delete', () => {
  const card = read('app/veyrnox/_components/LibraryJobCard.js');
  assert.match(card, /row\.state === 'failed' && \(retryHref \|\| failedDelete\) \? \(\s*<LibraryCardMenu name=\{title\}>/);
  assert.match(card, /data-testid="library-retry"[^>]*>\{t\('recovery\.retry'\)\}/);
  assert.match(card, /failedDelete \? <DeleteCreation row=\{row\} name=\{title\}/);
  // The saved prompt lives in this browser: read it after mount, not during a server render.
  assert.match(card, /useEffect\(\(\) => \{\s*setRetryHref\(/);
});

test('G-2: Delete is named by the card title, not the job id', () => {
  assert.equal(deleteTargetName({ job_id: 'abcdef123456', name: '' }, 'Sunset over Kraków'), 'Sunset over Kraków');
  assert.equal(deleteTargetName({ job_id: 'abcdef123456', prompt: 'a cat' }), 'a cat');
  assert.equal(deleteTargetName({ job_id: 'abcdef123456' }), 'abcdef12');
  const button = read('app/veyrnox/_components/DeleteCreation.jsx');
  assert.match(button, /aria-label=\{`\$\{t\('app\.library\.delete\.action'\)\} \$\{deleteTargetName\(row, name\)\}`\}/);
  const card = read('app/veyrnox/_components/LibraryJobCard.js');
  assert.equal((card.match(/<DeleteCreation row=\{row\} name=\{title\}/g) || []).length, 2, 'both menus pass the title');
});

test('G-6 / L-1: each Add to edit button has a unique name in grid and list', async () => {
  const card = read('app/veyrnox/_components/LibraryJobCard.js');
  // One aria-label for both layouts, built from the title, model, time and job id.
  assert.match(card, /const addName = addToEditName\(t\("app\.library\.addToEdit"\), \{ title, model: videoPart \|\| modelName \|\| row\.model_id, submittedAt: row\.submitted_at, jobId: row\.job_id, locale \}\);/);
  assert.match(card, /data-testid="library-add-to-edit" aria-label=\{addName\}/);
  assert.doesNotMatch(card, /aria-labelledby=\{`\$\{addId\}/);
  const { addToEditName } = await import('../app/veyrnox/_lib/libraryCardName.mjs');
  const at = Date.UTC(2026, 11, 22, 10, 41);
  // Ten cards from one prompt and model, four of them in the same minute (a batch): all names differ.
  const names = Array.from({ length: 10 }, (_, i) => addToEditName('Add to edit', {
    title: 'A cat on a roof', model: 'Kling 2.5', submittedAt: at + Math.floor(i / 4) * 60_000, jobId: `job${i}abcdef`, locale: 'en',
  }));
  assert.equal(new Set(names).size, 10);
  assert.match(names[0], /^Add to edit: A cat on a roof · Kling 2\.5 · .+ · job0abcd$/);
  // No title: the short job id is not repeated.
  assert.equal(addToEditName('Add to edit', { title: 'abcdef12', jobId: 'abcdef123456' }), 'Add to edit: abcdef12');
  assert.equal(addToEditName('Add to edit', {}), 'Add to edit');
  assert.ok(addToEditName('X', { title: 'y'.repeat(300) }).length < 100);
});

test('C-10: the failed delete text exists in every language', async () => {
  for (const locale of LOCALES) {
    const id = typeof locale === 'string' ? locale : locale.code ?? locale.id;
    const { default: messages } = await import(`../lib/i18n/messages/app/${id}/library-media-details.mjs`);
    assert.ok(messages['app.library.delete.failedBody'], `${id} failedBody`);
  }
});
