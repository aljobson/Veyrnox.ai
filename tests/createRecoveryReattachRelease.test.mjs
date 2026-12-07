// Paid QA 2026-12-06: a tab draft restored with a local upload blocked Generate and stopped saving. Removing that upload
// (or switching to a model without its slot) left the block in place with no reason shown, and a reload brought the old
// template prompt back. Once no source in the form still needs reattaching, recovery lets go: Generate and saving resume.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as recovery from '../lib/createDraftRecovery.js';
import { setup, flush } from './helpers/firstRunRecoveryHarness.mjs';

const KEY = `${recovery.CREATE_DRAFT_STORAGE}:alice`;
const withUpload = { modelId: 'flux-schnell', goal: 'image', prompt: 'Cinematic Filter template words', sources: { image: { file: {}, label: 'me.jpg' } } };

// The page's live form, as useCreateDraftRecovery receives it: no top-level needsUpload, only sources.
const form = ({ needsUpload: _unused, ...value }) => value;
function restoredWithUpload(t) {
  const s = setup(t, { handover: false, enabled: false });
  recovery.writeCreateDraft(s.tab, 'alice', withUpload);
  s.remote({ kind: 'ok', draft: null });
  return s;
}

test('a draft restored with a local upload blocks until it is reattached', async t => {
  const s = restoredWithUpload(t);
  s.render(); await flush(); await flush();
  const view = s.render();
  assert.equal(view.blocked, true);
  // The notice text, or its key where the test run has no message catalog loaded.
  assert.match(view.status, /Reattach local uploads|draftRecovery\.reattachUploads/);
});

test('removing the upload releases the block, clears the notice and saves the form again', async t => {
  const s = restoredWithUpload(t);
  s.render(); await flush(); await flush();
  assert.equal(s.render().blocked, true);
  s.draft({ ...form(s.currentDraft()), goal: 'video', prompt: 'My own video words', sources: {} });
  s.render(); await flush();
  const view = s.render();
  assert.equal(view.blocked, false, 'Generate is no longer held by recovery');
  assert.equal(view.status, '', 'the stale "Reattach local uploads" notice is gone');
  const stored = recovery.readCreateDraft(s.tab, 'alice');
  assert.equal(stored.prompt, 'My own video words', 'a reload brings back the words now in the box');
  assert.equal(stored.needsUpload, false, 'the stored draft no longer asks for a reattach');
  assert.ok(s.tab.getItem(KEY));
});

test('a form that still holds the placeholder stays blocked and keeps the stored draft', async t => {
  const s = restoredWithUpload(t);
  s.render(); await flush(); await flush();
  s.draft({ ...form(s.currentDraft()), prompt: 'edited but upload still missing' });
  s.render(); await flush();
  assert.equal(s.render().blocked, true);
  assert.equal(recovery.readCreateDraft(s.tab, 'alice').prompt, withUpload.prompt);
});
