import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { buildRequest, endpointKind, parseEndpoint, submitTask } from '../packages/adapters/crun.js';
import { loadTemplateSwapDispatch } from '../lib/templateSwapClipGate.js';
import { replayTemplateSwapClip } from '../lib/templateSwapClipReplay.js';
import { checkTemplateSwapVideoSource } from '../lib/templateSwapClipGeneration.js';
import { templateSwapPrompt, templateSwapPeoplePrompt } from '../lib/templateSwapClipPrompt.mjs';
import { capabilityFor } from '../lib/modelCapabilities.js';
import { toPublicModels } from '../lib/publicCatalog.js';
import { clientModelId, isPrivateModelId, TEMPLATE_SWAP_CRUN_MODEL as SD, TEMPLATE_SWAP_CRUN_V4_MODEL as V4, TEMPLATE_SWAP_CRUN_V4_ENDPOINT as V4_ENDPOINT, TEMPLATE_SWAP_CRUN_V4_CREDITS as CREDITS } from '../lib/privateModelIds.js';
import { source as clipSource, registry } from './fixtures/templateSwapClips.mjs';

const TESTER = '11111111-1111-4111-8111-111111111111', OTHER = '99999999-9999-4999-8999-999999999999';
const COST = 0.8252;
const ON_ENV = { APP_RUNTIME_FLAGS: JSON.stringify({ templateSwapOptions: true }) };
const pub = { id: 'kling-o1-reference', provider: 'fal', modality: 'video-to-video', credits_5s: 203 };
const row = (id, endpoint, credits_5s, over = {}) => ({ id, provider: 'crun', provider_endpoint: endpoint, modality: 'video-to-video', credits_5s, gated_flag: false, active: true, ...over });
const sd = row(SD, 'crun:kling/o1-r2v', 203), v4 = row(V4, V4_ENDPOINT, 255);
const dispatch = (rows, { env = ON_ENV, option = 'v4' } = {}) => loadTemplateSwapDispatch(pub, {}, { env, option, read: async () => rows });
const inputs = (over = {}) => ({ prompt: templateSwapPrompt('the main character'), duration_seconds: 5, aspect_ratio: '9:16', video_url: 'https://r2.test/clip.mp4',
  elements: [{ frontal_image_url: 'https://r2.test/1.png', reference_image_urls: ['https://r2.test/2.png'] }], ...over });
const build = over => buildRequest(parseEndpoint(V4_ENDPOINT), inputs(over));

test('S2 with the options switch on, key v4 dispatches the v4 row at its own 255; key o1 or no key stays on O1 at 203', async () => {
  assert.equal(CREDITS, 255);
  const made = await dispatch([sd, v4]);
  assert.deepEqual([made.row.id, made.row.credits_5s], [V4, 255]);
  assert.equal((await dispatch([sd, v4], { option: 'o1' })).row.id, SD);
  assert.equal((await dispatch([sd, v4], { option: 'o1' })).row.credits_5s, 203);
  assert.equal((await dispatch([sd, v4], { env: {}, option: 'v4' })).row.id, SD, 'switch off: the key is ignored, exactly as before');
});

test('S3 key v4 with no live v4 row, or a v4 row that does not match, is refused before any debit', async t => {
  t.mock.method(console, 'error', () => {});
  assert.deepEqual(await dispatch([sd]), { ok: false, error: 'model_key_unavailable' });
  assert.deepEqual(await dispatch([sd, { ...v4, active: false }]), { ok: false, error: 'model_key_unavailable' });
  for (const over of [{ credits_5s: 203 }, { credits_5s: 254 }, { credits_5s: 256 }, { provider_endpoint: 'crun:kling/v4' }, { provider: 'fal' }, { gated_flag: true }, { modality: 'image-to-video' }]) {
    assert.deepEqual(await dispatch([sd, { ...v4, ...over }]), { ok: false, error: 'model_key_unavailable' }, JSON.stringify(over));
  }
});

test('v4 refuses what it cannot send instead of changing it', () => {
  const one = inputs().elements[0];
  for (const [over, error] of [
    [{ duration_seconds: 6 }, 'duration_not_supported'], [{ duration_seconds: undefined }, 'duration_not_supported'],
    [{ aspect_ratio: undefined }, 'source_size_unknown'], [{ aspect_ratio: 'auto' }, 'inputs_invalid:aspect_ratio'], [{ aspect_ratio: '4:3' }, 'inputs_invalid:aspect_ratio'],
    [{ video_url: 'http://r2.test/a.mp4' }, 'inputs_invalid:video_url'], [{ video_url: ['https://r2.test/a.mp4'] }, 'inputs_invalid:video_url'],
    [{ elements: [one, one] }, 'inputs_invalid:elements'], [{ elements: [] }, 'inputs_invalid:elements'], [{ elements: [null] }, 'inputs_invalid:elements'],
    [{ elements: [{ ...one, reference_image_urls: [] }] }, 'inputs_invalid:elements'], [{ elements: [{ ...one, reference_image_urls: Array(4).fill('https://r2.test/2.png') }] }, 'inputs_invalid:elements'],
    [{ elements: [{ ...one, voice_url: 'https://r2.test/a.mp3' }] }, 'inputs_invalid:elements'], [{ elements: [{ ...one, frontal_image_url: 'http://r2.test/1.png' }] }, 'inputs_invalid:elements'],
    [{ prompt: ' ' }, 'prompt_required'], [{ prompt: 'x'.repeat(8001) }, 'inputs_invalid:prompt'], [{ prompt: 'Use @image_1' }, 'inputs_invalid:prompt'],
    [{ prompt: 'Use @video_10' }, 'inputs_invalid:prompt'], [{ prompt: templateSwapPeoplePrompt(['the man', 'the woman']) }, 'inputs_invalid:prompt'],
    [{ resolution: '1080p' }, 'inputs_key_not_allowed:resolution'], [{ voices: [] }, 'inputs_key_not_allowed:voices'],
  ]) assert.deepEqual(build(over), { ok: false, error }, JSON.stringify(over).slice(0, 120));
});

test('v4 takes a clip of exactly 5.00 s and refuses anything longer, by either length', () => {
  const record = capabilityFor(V4_ENDPOINT), o1 = capabilityFor('crun:kling/o1-r2v');
  const check = (over, rec = record) => checkTemplateSwapVideoSource(registry[0], { ...clipSource, seconds: 5, videoSeconds: 5, ...over }, rec);
  assert.equal(check({}).ok, true);
  for (const over of [{ seconds: 5.01 }, { videoSeconds: 5.01 }, { seconds: 5.0001, videoSeconds: 5.0001 }]) {
    assert.deepEqual(check(over), { ok: false, error: 'source_too_long' }, JSON.stringify(over));
    assert.equal(check(over, o1).ok, true, 'O1 keeps its own limit');
  }
});

test('the v4 record derives the frame shape from the clip and documents its source', () => {
  const record = capabilityFor(V4_ENDPOINT);
  assert.equal(record.aspectFromVideo, true);
  assert.equal(record.inputs.aspect_ratio.serverOnly, true);
  assert.match(record.media.video.verification, /v4-r2v|v4-reference/);
  assert.deepEqual(record.fixed, { model: 'kling/v4-r2v', resolution: '720p', audio: false });
});

test('a v4 refusal never repeats the supplier text, which may hold a signed link', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ code: 401, message: 'bad https://b.r2.cloudflarestorage.com/c.mp4?X-Amz-Signature=deadbeef' }, { status: 401 }));
  const out = await submitTask({ job_id: 'job-1', provider_endpoint: V4_ENDPOINT, inputs: inputs() }, { apiKey: 'k' });
  assert.equal(out.error, 'crun 401/401');
  assert.doesNotMatch(JSON.stringify(out), /Amz|deadbeef/);
});

test('clients see the offer they already know, never the v4 row', () => {
  assert.equal(isPrivateModelId(V4), true);
  assert.equal(clientModelId(V4), 'kling-o1-reference');
  for (const dir of ['app/veyrnox', 'apps/mobile/src']) {
    for (const file of readdirSync(dir, { recursive: true }).filter(name => /\.(js|jsx|mjs|ts|tsx|json)$/.test(name) && !name.includes('node_modules'))) {
      assert.ok(!readFileSync(`${dir}/${file}`, 'utf8').includes(V4), `${file} names the private model`);
    }
  }
  assert.deepEqual(toPublicModels([{ ...v4, name: 'Kling O1 · Reference', updated_at: null }]), []);
});

test('a retry returns the v4 job although the server added a frame shape; a changed request does not', async () => {
  const source = { template: 'clip', version: 'v1', sha256: 'a'.repeat(64), role: 'the main character' };
  const references = [1, 2].map(n => ({ slot: 'image', origin: 'asset', asset_id: `${n}3333333-3333-4333-8333-333333333333` }));
  const stored = { prompt: templateSwapPrompt(source.role), duration_seconds: 5, aspect_ratio: '9:16', references, template_source: source };
  const body = { model_id: 'kling-o1-reference', template_swap: 'clip', inputs: {}, consent: true, idempotency_key: 'key-1', references, swap_option: 'v4' };
  const deps = model_id => ({ readManifest: async () => null, r2cfg: {}, read: async table => (table === 'users' ? [{ id: TESTER }] : [{ id: 'job-1', model_id, inputs: { ...stored, template_swap_choice: { key: 'v4', confirmed_credits: null } } }]) });
  assert.deepEqual(await replayTemplateSwapClip(TESTER, body, {}, deps(V4)), { status: 200, body: { job_id: 'job-1', idempotent: true } });
  assert.equal((await replayTemplateSwapClip(TESTER, { ...body, references: [...references].reverse() }, {}, deps(V4))).status, 409);
  assert.equal((await replayTemplateSwapClip(TESTER, { ...body, swap_option: undefined }, {}, deps(SD))).status, 409, 'only v4 has a server-made shape');
});

test('migration 0700 adds the v4 row active at 255 credits, inside the margin floor', () => {
  const code = readFileSync(new URL('../packages/db/schema/supabase/0700_kling_fast_swap_rows.sql', import.meta.url), 'utf8').split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
  assert.match(code, /'kling-v4-swap-crun', 'Kling 4.0 · Reference', 'crun', 'crun:kling\/v4-r2v', 'video-to-video', 255, 0\.8252, 'per_second', 5, false, true\)/);
  assert.equal(code.match(/5, 1, 'standby', 'licensed_reseller'/g).length, 2, 'Security C2: the routes stay on standby');
  assert.doesNotMatch(code, /'active'|UPDATE public\.|DELETE |ledger_entries|credit_balances|model_route_reorder/);
  // (5 s of input + 5 s of output) x 17 Crun credits = 170 a job; x 1.5 = 255.
  assert.equal((5 + 5) * 17 * 1.5, CREDITS);
  assert.equal(Number((170 / 206).toFixed(4)), COST);
  assert.ok(COST * 1_000_000 <= CREDITS * 3245, 'the 50 percent floor of migration 0641');
});
