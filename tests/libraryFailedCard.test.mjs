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

test('G-6: each Add to edit button carries its card title', () => {
  const card = read('app/veyrnox/_components/LibraryJobCard.js');
  // The literal aria-label stays (the product index reads it); aria-labelledby adds the card title to the name.
  assert.match(card, /data-testid="library-add-to-edit" id=\{addId\} aria-label=\{t\("app\.library\.addToEdit"\)\} aria-labelledby=\{`\$\{addId\} \$\{addId\}-name`\}/);
  assert.match(card, /<span id=\{`\$\{addId\}-name`\} hidden>\{title\}<\/span>\s*<\/button>/);
  assert.match(card, /const addId = useId\(\);/);
});

test('C-10: the failed delete text exists in every language', async () => {
  for (const locale of LOCALES) {
    const id = typeof locale === 'string' ? locale : locale.code ?? locale.id;
    const { default: messages } = await import(`../lib/i18n/messages/app/${id}/library-media-details.mjs`);
    assert.ok(messages['app.library.delete.failedBody'], `${id} failedBody`);
  }
});
