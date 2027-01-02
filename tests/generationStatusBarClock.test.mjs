import test from 'node:test';
import assert from 'node:assert/strict';
import { hookHarness } from './helpers/editorRoundHarness.mjs';

function events() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) { const set = listeners.get(type) || new Set(); set.add(fn); listeners.set(type, set); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatch(type) { for (const fn of listeners.get(type) || []) fn(); },
    count(type) { return listeners.get(type)?.size || 0; },
  };
}

test('returning to a visible tab republishes current progress without waiting for an interval tick', () => {
  const windowEvents = events(), documentEvents = events();
  documentEvents.visibilityState = 'visible';
  const previousDocument = globalThis.document;
  const previousNow = Date.now;
  globalThis.document = documentEvents;
  let now = 10_000;
  Date.now = () => now;
  const submittedAt = 1_000;
  const h = hookHarness({ browser: windowEvents });
  const bar = h.load('app/veyrnox/_components/GenerationStatusBar.js', {
    '../../../components/I18nProvider': { useI18n: () => ({ t: key => key }) },
    '../_lib/jobHistory': { JOBS_CHANGED_EVENT: 'jobs', readJobHistory: () => [{ job_id: 'job', submitted_at: submittedAt }] },
    '../_lib/generationProgress': { barRows: (_history, at) => [{ job_id: 'job', label: 'Job', percent: Math.floor((at - submittedAt) / 1000), minutes: 1, overdue: at - submittedAt > 65_000 }] },
  }, ['useBarRows']);
  const Probe = () => { bar.useBarRows(); return bar.useGenerationProgress('job'); };
  try {
    h.render(Probe, {});
    let published = h.render(Probe, {});
    assert.deepEqual(published, { percent: 9, minutes: 1, overdue: false, submittedAt });
    now = 71_000;
    documentEvents.dispatch('visibilitychange');
    published = h.render(Probe, {});
    assert.deepEqual(published, { percent: 70, minutes: 1, overdue: true, submittedAt });
    assert.equal(now - published.submittedAt, 70_000);
    now = 72_000;
    windowEvents.dispatch('focus');
    assert.equal(h.render(Probe, {}).percent, 71);
    assert.equal(documentEvents.count('visibilitychange'), 1);
    assert.equal(windowEvents.count('focus'), 1);
  } finally {
    h.dispose();
    assert.equal(documentEvents.count('visibilitychange'), 0);
    assert.equal(windowEvents.count('focus'), 0);
    Date.now = previousNow;
    globalThis.document = previousDocument;
  }
});
