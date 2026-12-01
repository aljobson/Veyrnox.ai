import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deleteCreation, deleteErrorKey } from '../app/veyrnox/_lib/deleteCreation.mjs';
import { LOCALES } from '../lib/i18n/locales.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const refuse = (status, code) => async () => { throw Object.assign(new Error(code), { status, code }); };

test('one DELETE on the job, and a replay counts as deleted', async () => {
  const calls = [];
  await deleteCreation(async (...args) => { calls.push(args); return { deleted: true, replayed: true }; }, 'a/b');
  assert.deepEqual(calls, [['/jobs/a%2Fb', { method: 'DELETE' }]]);
});

test('already gone is a success; an unconfirmed answer or any other error is not', async () => {
  await deleteCreation(refuse(404, 'not_found'), 'a');
  await assert.rejects(deleteCreation(refuse(404, 'other'), 'a'));
  await assert.rejects(deleteCreation(refuse(409, 'used_by_post'), 'a'));
  await assert.rejects(deleteCreation(async () => ({}), 'a'));
});

test('every refusal has words in every language', async () => {
  for (const code of read('app/api/v1/jobs/[id]/route.js').match(/const DELETE_REFUSALS = \{[\s\S]*?\};/)[0].match(/'[a-z_]+'/g)) {
    assert.notEqual(deleteErrorKey({ code: code.slice(1, -1) }), 'app.library.delete.failed', `${code} says why`);
  }
  const keys = ['job_in_progress', 'job_on_hold', 'account_frozen', 'used_by_post', 'used_by_cinema', 'used_by_library', 'used_by_music', 'used_by_music_video', 'rate_limited', 'nonsense'].map((code) => deleteErrorKey({ code }));
  assert.equal(keys.at(-1), 'app.library.delete.failed');
  for (const locale of LOCALES) {
    const id = typeof locale === 'string' ? locale : locale.code ?? locale.id;
    const { default: messages } = await import(`../lib/i18n/messages/app/${id}/library-media-details.mjs`);
    for (const key of [...keys, 'app.library.delete.action', 'app.library.delete.title', 'app.library.delete.body', 'app.library.delete.edits']) assert.ok(messages[key], `${id} ${key}`);
  }
});

test('the button asks first, and a deleted card cannot come back from a read in flight', () => {
  const button = read('app/veyrnox/_components/DeleteCreation.jsx');
  assert.match(button, /onClick=\{\(\) => setAsking\(true\)\}/);
  assert.match(button, /<ConfirmDialog tone="danger"[\s\S]*onConfirm=\{remove\}/);
  const page = read('app/veyrnox/app/library/page.js');
  assert.match(page, /useLibraryShapes\(items[^;]*\.filter\(\(r\) => !deleted\.includes\(r\.job_id\)\)/);
  assert.match(page, /removeFromJobHistory\(id\)/);
  // A music video card stands for several jobs (ADR-0381): its own page deletes the join and each clip.
  assert.match(page, /onDeleted=\{r\.music_video \? undefined : onDeleted\}/);
});
