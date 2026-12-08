import test from 'node:test';
import assert from 'node:assert/strict';
import { hookHarness } from './helpers/editorRoundHarness.mjs';

test('a template run records the Generate click, not the later response time', async () => {
  const previousNow = Date.now;
  let now = 1_000;
  Date.now = () => now;
  const history = [];
  const browser = { addEventListener() {}, removeEventListener() {}, dispatchEvent() {} };
  const h = hookHarness({ browser });
  const run = { accepted: [null], unknown: new Set() };
  const hook = h.load('app/veyrnox/_lib/useTemplateGenerate.js', {
    './gateway': { GatewayError: class extends Error {}, gatewayFetch: async () => ({ balance: 10 }), makeIdempotencyKey: () => 'key', notifyBalanceChanged() {} },
    './jobHistory': { pushJobHistory: entry => history.push(entry) },
    './useStudioJobs': { useStudioJobs: () => ({ jobs: [], generating: false, startJobs() {}, clearJobs() {} }) },
    './useFreeAllowance': { useFreeAllowance: () => ({}) },
    './freeAllowance': { freeLeftFor: () => 0 },
    './imageBatch': { allocationSnapshot: () => ({ ceilings: [3], total: 3, payable: 3 }) },
    './templateGenerate': {
      cachedSources: async () => ({}), fileIdentity: () => 'file', keepUpload: () => false,
      templateInputs: () => ({}), templateRun: () => run, templateRunDead: () => false,
      submitTemplate: async ({ deps }) => {
        now = 5_000;
        deps.onJob({ job_id: 'job' }, 3);
        return { error: null };
      },
    },
    './templateDraft': { TEMPLATE_PROMPT_MAX: 800 },
    './chatMedia': { mediaGenerationSources: async () => ({}) },
    '../../../lib/templateClipPrompt.mjs': { normalizeTemplateClipPrompt: value => value, validTemplateClipPrompt: () => true },
    './uploadSourceFile': { uploadSourceFile: async () => 'source' },
    './templatePromptVisibility.js': { jobHistoryLabels: () => ({ name: 'Template' }) },
  });
  const props = { preset: { id: 'preset' }, model: { id: 'model', name: 'Model', kind: 'image' }, prompt: 'A fox',
    aspect: '1:1', aspectOptions: [], durationSeconds: null, unitCost: 3 };
  try {
    h.render(hook.useTemplateGenerate, props);
    await Promise.resolve(); await Promise.resolve();
    const state = h.render(hook.useTemplateGenerate, props);
    assert.equal(state.canGenerate, true);
    await state.generate();
    assert.equal(history.length, 1);
    assert.equal(history[0].submitted_at, 1_000);
    assert.equal(now, 5_000);
  } finally {
    h.dispose();
    Date.now = previousNow;
  }
});
