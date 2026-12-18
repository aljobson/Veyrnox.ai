import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSwapOption, swapOptionForModelId, SWAP_OPTION_MODEL_ID } from '../lib/templateSwapOptions.js';
import { replayTemplateSwapClip } from '../lib/templateSwapClipReplay.js';
import { templateSwapPrompt } from '../lib/templateSwapClipPrompt.mjs';
import { TEMPLATE_SWAP_CRUN_MODEL as O1, TEMPLATE_SWAP_CRUN_V4_MODEL as V4, TEMPLATE_SWAP_CRUN_1080_MODEL as HD } from '../lib/privateModelIds.js';
import { TEMPLATE_SWAP_CLIP_MODEL as PUBLIC_O1 } from '../app/veyrnox/_lib/templateSwapClips.js';

const TESTER = '11111111-1111-4111-8111-111111111111';
const source = { template: 'clip', version: 'v1', sha256: 'a'.repeat(64), role: 'the main character' };
const references = [1, 2].map(n => ({ slot: 'image', origin: 'asset', asset_id: `${n}3333333-3333-4333-8333-333333333333` }));
const base = { prompt: templateSwapPrompt(source.role), duration_seconds: 5, aspect_ratio: '9:16', references, template_source: source };
const o1Inputs = { prompt: base.prompt, duration_seconds: 5, references, template_source: source };
const body = (extra = {}) => ({ model_id: 'kling-o1-reference', template_swap: 'clip', inputs: {}, consent: true, idempotency_key: 'key-1', references, ...extra });

// Stored job admitted on `modelId` with the choice and confirmed price it was admitted with.
// `credits` is what the job was charged (jobs.credits); it defaults to the price of its row.
const deps = (modelId, choice, inputs = base, { optionsOn = true, credits = modelId === V4 ? 255 : 203 } = {}) => {
  const reads = [];
  return {
    reads,
    optionsOn,
    readManifest: async () => null,
    r2cfg: {},
    read: async table => { reads.push(table); return table === 'users' ? [{ id: TESTER }] : [{ id: 'job-1', model_id: modelId, credits, inputs: { ...inputs, ...(choice === undefined ? {} : { template_swap_choice: choice }) } }]; },
  };
};

test('S1 model key accepts exactly v4 and o1; absent means o1; every other value is refused', () => {
  assert.deepEqual(parseSwapOption(undefined), { ok: true, key: 'o1' });
  assert.deepEqual(parseSwapOption('v4'), { ok: true, key: 'v4' });
  assert.deepEqual(parseSwapOption('o1'), { ok: true, key: 'o1' });
  for (const bad of [null, '', ' v4', 'V4', 'O1', 'v3', 0, 4, ['v4'], { key: 'v4' }, V4, O1, 'kling-v4-swap-crun']) {
    assert.deepEqual(parseSwapOption(bad), { ok: false, error: 'model_key_invalid' }, JSON.stringify(bad));
  }
});

test('S1 an invalid key on a replay is refused with 400, never returned as the stored job', async () => {
  const d = deps(V4, { key: 'v4', confirmed_credits: null });
  assert.deepEqual(await replayTemplateSwapClip(TESTER, body({ swap_option: 'V4' }), {}, d), { status: 400, body: { error: 'model_key_invalid' } });
});

test('S6 the v4 and o1 keys map to distinct private model ids, and each maps back to its key', () => {
  assert.notEqual(SWAP_OPTION_MODEL_ID.v4, SWAP_OPTION_MODEL_ID.o1);
  assert.equal(swapOptionForModelId(V4), 'v4');
  assert.equal(swapOptionForModelId(O1), 'o1');
  assert.equal(swapOptionForModelId('kling-unknown'), null);
});

test('S5 a replay with the wrong key answers 409 before returning the stored job', async () => {
  const stored = { key: 'o1', confirmed_credits: null };
  assert.equal((await replayTemplateSwapClip(TESTER, body(), {}, deps(V4, { key: 'v4', confirmed_credits: null }))).status, 409, 'absent key is o1, the job is v4');
  assert.equal((await replayTemplateSwapClip(TESTER, body({ swap_option: 'v4' }), {}, deps(O1, stored))).status, 409, 'v4 key, the job is o1');
});

test('S5 a replay with the same key and inputs answers 200 with the same job, for v4 and o1', async () => {
  assert.deepEqual(await replayTemplateSwapClip(TESTER, body({ swap_option: 'v4', confirmed_credits: 255 }), {}, deps(V4, { key: 'v4', confirmed_credits: 255 })), { status: 200, body: { job_id: 'job-1', idempotent: true } });
  assert.deepEqual(await replayTemplateSwapClip(TESTER, body({ confirmed_credits: 203 }), {}, deps(O1, { key: 'o1', confirmed_credits: 203 }, o1Inputs)), { status: 200, body: { job_id: 'job-1', idempotent: true } });
});

test('S5 a replay compares confirmed_credits: a different or missing price is 409, the same price is 200', async () => {
  const stored = { key: 'v4', confirmed_credits: 255 };
  assert.equal((await replayTemplateSwapClip(TESTER, body({ swap_option: 'v4', confirmed_credits: 203 }), {}, deps(V4, stored))).status, 409);
  assert.equal((await replayTemplateSwapClip(TESTER, body({ swap_option: 'v4' }), {}, deps(V4, stored))).status, 409, 'a confirmation that was not stored is a conflict');
  assert.equal((await replayTemplateSwapClip(TESTER, body({ swap_option: 'v4', confirmed_credits: 255 }), {}, deps(V4, stored))).status, 200);
});

// D2: a job admitted before the switch went on has no stored choice. Its confirmation is compared with what it was charged.
test('D2 a job with no stored choice: the charged price replays, a different price is 409, no confirmation still replays', async () => {
  assert.equal((await replayTemplateSwapClip(TESTER, body({ confirmed_credits: 203 }), {}, deps(O1, undefined, o1Inputs, { credits: 203 }))).status, 200);
  assert.equal((await replayTemplateSwapClip(TESTER, body({ confirmed_credits: 255 }), {}, deps(O1, undefined, o1Inputs, { credits: 203 }))).status, 409);
  assert.equal((await replayTemplateSwapClip(TESTER, body(), {}, deps(O1, undefined, o1Inputs, { credits: 203 }))).status, 200);
});

// D2 across the switch: a job admitted with the switch off, retried with it on, and the reverse.
test('D2 a retry across the switch going on and off keeps the same job and the same price check', async () => {
  assert.equal((await replayTemplateSwapClip(TESTER, body({ confirmed_credits: 203 }), {}, deps(O1, undefined, o1Inputs, { optionsOn: true, credits: 203 }))).status, 200, 'switch on');
  assert.equal((await replayTemplateSwapClip(TESTER, body({ confirmed_credits: 203 }), {}, deps(O1, undefined, o1Inputs, { optionsOn: false, credits: 203 }))).status, 200, 'switch off, no choice: unchanged');
  assert.equal((await replayTemplateSwapClip(TESTER, body({ confirmed_credits: 255 }), {}, deps(O1, undefined, o1Inputs, { optionsOn: false, credits: 203 }))).status, 200, 'switch off, no choice: replays as before');
  assert.equal((await replayTemplateSwapClip(TESTER, body({ confirmed_credits: 255 }), {}, deps(O1, undefined, o1Inputs, { optionsOn: true, credits: 203 }))).status, 409, 'switch on: charged price differs');
});

// D1: the admitted key is stored and compared. A keyed O1 job on the public or 1080p row must never answer a v4 retry.
test('D1 a keyed O1 job on the public or 1080p row refuses a v4 retry with 409', async () => {
  for (const row of [PUBLIC_O1, HD, O1]) {
    assert.equal((await replayTemplateSwapClip(TESTER, body({ swap_option: 'v4' }), {}, deps(row, { key: 'o1', confirmed_credits: null }, o1Inputs))).status, 409, row);
    assert.equal((await replayTemplateSwapClip(TESTER, body(), {}, deps(row, { key: 'o1', confirmed_credits: null }, o1Inputs))).status, 200, row + ' o1 absent');
  }
});

test('D1 a job with no stored choice counts as o1 on any row, and as v4 on the v4 row', async () => {
  assert.equal((await replayTemplateSwapClip(TESTER, body({ swap_option: 'v4' }), {}, deps(PUBLIC_O1, undefined, o1Inputs))).status, 409);
  assert.equal((await replayTemplateSwapClip(TESTER, body({ swap_option: 'v4' }), {}, deps(V4, undefined, base, { credits: 255 }))).status, 200);
  assert.equal((await replayTemplateSwapClip(TESTER, body(), {}, deps(V4, undefined, base, { credits: 255 }))).status, 409, 'v4 row, key absent is o1');
});

// Switch off: jobs that carry a stored choice keep the key check, so a retry can never land on another model.
test('D1 with the switch off, a job with a stored choice still refuses the other key', async () => {
  assert.equal((await replayTemplateSwapClip(TESTER, body(), {}, deps(V4, { key: 'v4', confirmed_credits: 255 }, base, { optionsOn: false, credits: 255 }))).status, 409);
  assert.equal((await replayTemplateSwapClip(TESTER, body({ swap_option: 'v4', confirmed_credits: 255 }), {}, deps(V4, { key: 'v4', confirmed_credits: 255 }, base, { optionsOn: false, credits: 255 }))).status, 200);
});
