import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { parseJsonc } from '../scripts/check-migration-ledger.mjs';
import { buildRequest, endpointKind, parseEndpoint, submitTask } from '../packages/adapters/crun.js';
import { loadTemplateSwapDispatch } from '../lib/templateSwapClipGate.js';
import { replayTemplateSwapClip } from '../lib/templateSwapClipReplay.js';
import { templateSwapPrompt } from '../lib/templateSwapClipPrompt.mjs';
import { templateSwapPilot, TEMPLATE_SWAP_PILOT_MAX_ACCOUNTS } from '../lib/templateSwapPilot.js';
import { capabilityFor } from '../lib/modelCapabilities.js';
import { toPublicModels } from '../lib/publicCatalog.js';
import { clientModelId, isPrivateModelId, TEMPLATE_SWAP_CRUN_MODEL as SD, TEMPLATE_SWAP_CRUN_1080_MODEL as HD, TEMPLATE_SWAP_CRUN_V3_MODEL as V3, TEMPLATE_SWAP_CRUN_V3_ENDPOINT as V3_ENDPOINT, TEMPLATE_SWAP_CRUN_V4_MODEL as V4, TEMPLATE_SWAP_CRUN_V4_CREDITS as V4_CREDITS } from '../lib/privateModelIds.js';

const TESTER = '11111111-1111-4111-8111-111111111111', OTHER = '99999999-9999-4999-8999-999999999999';
const MIGRATION = new URL('../packages/db/schema/supabase/0700_kling_fast_swap_rows.sql', import.meta.url);
const COST = 0.4854;
const setting = (value, rest = {}) => ({ APP_RUNTIME_FLAGS: JSON.stringify({ ...rest, templateSwapRoute: value }) });
const hash = id => createHash('sha256').update(id).digest('hex');
const ON = { route: 'v3-omni', accounts: [hash(TESTER)] };
const pub = { id: 'kling-o1-reference', provider: 'fal', modality: 'video-to-video', credits_5s: 203 };
const row = (id, endpoint, over = {}) => ({ id, provider: 'crun', provider_endpoint: endpoint, modality: 'video-to-video', credits_5s: 203, gated_flag: false, active: true, ...over });
const sd = row(SD, 'crun:kling/o1-r2v'), hd = row(HD, 'crun:kling/o1-r2v-1080'), v3 = row(V3, V3_ENDPOINT);
const dispatch = async (rows, { env = setting(ON), authId = TESTER } = {}) => {
  const queries = [];
  const out = await loadTemplateSwapDispatch(pub, {}, { env, authId, read: async (_table, query) => { queries.push(query); return rows; } });
  return { out, queries };
};
const inputs = (over = {}) => ({ prompt: templateSwapPrompt('the main character'), duration_seconds: 5, video_url: 'https://r2.test/clip.mp4',
  elements: [{ frontal_image_url: 'https://r2.test/1.png', reference_image_urls: ['https://r2.test/2.png'] }], ...over });

test('the setting names one known route and a short list of account hashes; anything else is off', () => {
  const named = hash(TESTER);
  // Fixed vector, so whoever fills in the setting can check their own command: printf '%s' <lowercase auth id> | shasum -a 256
  assert.equal(named, 'bd7662a5eeb41614e720d477abfcb2272e19a8a70a93b7e3bc8560d44ad326e9');
  assert.equal(templateSwapPilot(TESTER, setting(ON)).model, V3);
  const lettered = 'abcdefab-1111-4111-8111-11111111abcd';
  assert.equal(templateSwapPilot(lettered.toUpperCase(), setting({ ...ON, accounts: [hash(lettered)] })).model, V3, 'the id is lowercased before it is hashed');
  assert.equal(templateSwapPilot(OTHER, setting(ON)), null, 'another account');
  const hashes = n => Array.from({ length: n }, (_, i) => hash(String(i)));
  for (const value of [undefined, null, true, 'v3-omni', [], {}, { route: 'v3-omni' }, { accounts: [named] }, { route: 'v3', accounts: [named] },
    { route: 'constructor', accounts: [named] }, { route: ['v3-omni'], accounts: [named] }, { route: 'v3-omni', accounts: named }, { route: 'v3-omni', accounts: [] },
    { route: 'v3-omni', accounts: ['*'] }, { route: 'v3-omni', accounts: [named, 'all'] }, { route: 'v3-omni', accounts: [named, 7] },
    { route: 'v3-omni', accounts: [named.toUpperCase()] }, { route: 'v3-omni', accounts: [named.slice(0, 16)] }, { route: 'v3-omni', accounts: [`${named} `] },
    { ...ON, everyone: true }, { route: 'v3-omni', accounts: [named, ...hashes(TEMPLATE_SWAP_PILOT_MAX_ACCOUNTS)] }]) {
    assert.equal(templateSwapPilot(TESTER, setting(value)), null, JSON.stringify(value));
  }
  for (const env of [undefined, {}, { APP_RUNTIME_FLAGS: '{bad' }, { APP_RUNTIME_FLAGS: '[]' }]) assert.equal(templateSwapPilot(TESTER, env ?? {}), null);
  for (const id of [undefined, null, '', 'x', [TESTER], { toString: () => TESTER }, named]) assert.equal(templateSwapPilot(id, setting(ON)), null);
});

test('a raw account id in the setting names nobody, so one is never worth committing', () => {
  for (const accounts of [[TESTER], [hash(TESTER), TESTER]]) assert.equal(templateSwapPilot(TESTER, setting({ ...ON, accounts })), null);
});

// The one named test account, as the SHA-256 hash in production (F-4a). Pinned here so a change of account shows in review.
const PRODUCTION_ACCOUNT_HASH = 'ab892ffbaa5a5f2005702dddf8b8b2976f9bc7db901124f0ef50787b7bcb0dc7';

test('production names the v4 route for exactly that one hashed account, and staging has no route', () => {
  const config = parseJsonc(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  const raw = config.vars.APP_RUNTIME_FLAGS;
  const { templateSwapRoute: route, ...rest } = JSON.parse(raw);
  assert.deepEqual(Object.keys(route ?? {}).sort(), ['accounts', 'route']);
  assert.equal(route.route, 'v4');
  assert.deepEqual(route.accounts, [PRODUCTION_ACCOUNT_HASH], 'exactly one account, by its SHA-256 hash');
  assert.doesNotMatch(raw, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, 'no raw account id in the public repository');
  assert.ok(config.env?.staging?.vars, 'the staging block is read, not skipped');
  assert.equal(JSON.stringify(config.env.staging).includes('templateSwapRoute'), false, 'not in staging');
  // The real production string: nobody matches it in this repository, since the account's id is not written here.
  assert.equal(templateSwapPilot(TESTER, { APP_RUNTIME_FLAGS: raw }), null);
  // The same string with the hash swapped for a known test account resolves to v4 at 255 credits; every other account gets null.
  const named = { APP_RUNTIME_FLAGS: JSON.stringify({ ...rest, templateSwapRoute: { route: route.route, accounts: [hash(TESTER)] } }) };
  const pilot = templateSwapPilot(TESTER, named);
  assert.equal(pilot.model, V4);
  assert.equal(pilot.credits, V4_CREDITS);
  assert.equal(V4_CREDITS, 255);
  assert.equal(templateSwapPilot(OTHER, named), null, 'everyone else stays on O1');
});

test('everyone outside the setting keeps the exact catalog read and row they have today', async () => {
  // No account is passed here: this is the call the route made before the setting existed.
  const today = async env => { const queries = []; const out = await loadTemplateSwapDispatch(pub, {}, { env, read: async (_t, q) => { queries.push(q); return [sd, hd, v3]; } }); return { out, queries }; };
  for (const hdOn of [false, true]) {
    const base = hdOn ? { templateSwapCrun1080: true } : {};
    const before = await today({ APP_RUNTIME_FLAGS: JSON.stringify(base) });
    assert.equal(before.out.row.id, hdOn ? HD : SD);
    assert.equal(before.queries[0].filter, hdOn ? `id=in.(${SD},${HD})` : `id=eq.${SD}`);
    for (const options of [
      { env: { APP_RUNTIME_FLAGS: JSON.stringify(base) } }, { env: setting(ON, base), authId: OTHER }, { env: setting(ON, base), authId: null },
      { env: setting({ ...ON, route: 'nope' }, base) }, { env: setting({ ...ON, accounts: [] }, base) },
    ]) assert.deepEqual(await dispatch([sd, hd, v3], { authId: TESTER, ...options }), before);
  }
});

test('a named account gets v3 Omni at the public price, ahead of the 1080p key', async () => {
  const one = await dispatch([sd, v3]);
  assert.equal(one.out.row.id, V3);
  assert.equal(one.out.row.credits_5s, pub.credits_5s);
  assert.equal(one.queries.length, 1);
  assert.equal(one.queries[0].filter, `id=in.(${SD},${V3})`);
  const both = await dispatch([sd, hd, v3], { env: setting(ON, { templateSwapCrun1080: true }) });
  assert.equal(both.out.row.id, V3);
  assert.equal(both.queries[0].filter, `id=in.(${SD},${HD},${V3})`);
});

test('an absent or inactive v3 row falls back to O1; turning O1 off also stops v3', async () => {
  assert.equal((await dispatch([sd])).out.row.id, SD);
  assert.equal((await dispatch([sd, { ...v3, active: false }])).out.row.id, SD);
  assert.equal((await dispatch([sd, { ...v3, active: false, credits_5s: 1 }])).out.row.id, SD);
  assert.equal((await dispatch([sd, hd], { env: setting(ON, { templateSwapCrun1080: true }) })).out.row.id, HD);
  assert.equal((await dispatch([{ ...sd, active: false }, v3])).out.row.id, pub.id);
  assert.equal((await dispatch([v3])).out.row.id, pub.id);
});

test('an active v3 row that does not match the offer refuses, as does a failed read', async t => {
  t.mock.method(console, 'error', () => {});
  for (const over of [{ credits_5s: 202 }, { provider: 'fal' }, { provider_endpoint: 'crun:kling/v3' }, { gated_flag: true }, { modality: 'image-to-video' }]) {
    assert.deepEqual((await dispatch([sd, { ...v3, ...over }])).out, { ok: false }, JSON.stringify(over));
  }
  assert.deepEqual((await dispatch([{ ...sd, credits_5s: 1 }, v3])).out, { ok: false });
  assert.deepEqual((await dispatch(null)).out, { ok: false });
  assert.deepEqual(await loadTemplateSwapDispatch(pub, {}, { env: setting(ON), authId: TESTER, read: async () => { throw Error('down'); } }), { ok: false });
});

test('the v3 request is the O1 request with only the model name changed', () => {
  const o1 = buildRequest(parseEndpoint('crun:kling/o1-r2v'), inputs()), made = buildRequest(parseEndpoint(V3_ENDPOINT), inputs());
  assert.equal(made.ok, true);
  assert.deepEqual(made.body, { ...o1.body, model: 'kling/v3-omni-r2v' });
  assert.equal(made.body.input.reference_video_type, 'base_video', 'v3 Omni edits the template clip');
  assert.equal(o1.body.model, 'kling/o1-r2v');
  assert.equal(endpointKind(V3_ENDPOINT), 'video');
  const { provider, kind, media, lengths, fixed } = capabilityFor(V3_ENDPOINT), base = capabilityFor('crun:kling/o1-r2v');
  assert.deepEqual({ provider, kind, lengths, fixed }, { provider: 'crun', kind: 'video', lengths: base.lengths, fixed: { ...base.fixed, model: 'kling/v3-omni-r2v' } });
  assert.match(media.video.verification, /v3-omni-reference-to-video/);
  for (const [over, error] of [[{ duration_seconds: 10 }, 'duration_not_supported'], [{ video_url: 'http://r2.test/a.mp4' }, 'inputs_invalid:video_url'],
    [{ elements: [...inputs().elements, ...inputs().elements] }, 'inputs_invalid:elements'], [{ resolution: '4k' }, 'inputs_key_not_allowed:resolution']]) {
    assert.deepEqual(buildRequest(parseEndpoint(V3_ENDPOINT), inputs(over)), { ok: false, error });
  }
});

test('a v3 refusal never repeats the supplier text, which may hold a signed link', async t => {
  const signed = 'https://bucket.r2.cloudflarestorage.com/clip.mp4?X-Amz-Signature=deadbeef';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ code: 401, message: `bad media ${signed}` }, { status: 401 }));
  const out = await submitTask({ job_id: 'job-1', provider_endpoint: V3_ENDPOINT, inputs: inputs() }, { apiKey: 'k' });
  assert.equal(out.error, 'crun 401/401');
});

test('clients see the offer they already know, never the v3 row', () => {
  assert.equal(isPrivateModelId(V3), true);
  assert.equal(clientModelId(V3), 'kling-o1-reference');
  for (const dir of ['app/veyrnox', 'apps/mobile/src']) {
    for (const file of readdirSync(dir, { recursive: true }).filter(name => /\.(js|jsx|mjs|ts|tsx|json)$/.test(name) && !name.includes('node_modules'))) {
      assert.ok(!readFileSync(`${dir}/${file}`, 'utf8').includes(V3), `${file} names the private model`);
    }
  }
  assert.deepEqual(toPublicModels([{ ...v3, name: 'Kling O1 · Reference', updated_at: null }]), []);
});

test('a retry returns the v3 job whatever the setting says now, and never a second job', async () => {
  const source = { template: 'clip', version: 'v1', sha256: 'a'.repeat(64), role: 'the main character' };
  const references = [1, 2].map(n => ({ slot: 'image', origin: 'asset', asset_id: `${n}3333333-3333-4333-8333-333333333333` }));
  const stored = { prompt: templateSwapPrompt(source.role), duration_seconds: 5, references, template_source: source };
  const body = { model_id: 'kling-o1-reference', template_swap: 'clip', inputs: {}, consent: true, idempotency_key: 'key-1', references };
  const deps = { readManifest: async () => null, r2cfg: {}, read: async table => (table === 'users' ? [{ id: TESTER }] : [{ id: 'job-1', model_id: V3, inputs: stored }]) };
  assert.deepEqual(await replayTemplateSwapClip(TESTER, body, {}, deps), { status: 200, body: { job_id: 'job-1', idempotent: true } });
  const other = await replayTemplateSwapClip(TESTER, { ...body, references: [...references].reverse() }, {}, deps);
  assert.equal(other.status, 409);
});

test('migration 0700 adds the v3 row active, reachable only through the setting, inside the margin floor, and touches nothing else', () => {
  assert.ok(existsSync(MIGRATION));
  const code = readFileSync(MIGRATION, 'utf8').split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
  assert.match(code, /'kling-v3-omni-swap-crun', 'Kling 3.0 Omni · Reference', 'crun', 'crun:kling\/v3-omni-r2v', 'video-to-video', 203, 0\.4854, 'per_second', 5, false, true\)/);
  assert.match(code, /ASSUMPTION/);
  assert.equal(code.match(/5, 1, 'standby', 'licensed_reseller'/g).length, 2, 'Security C2: the routes stay on standby');
  assert.doesNotMatch(code, /'active'|UPDATE public\.|DELETE |ledger_entries|credit_balances|model_route_reorder/);
  assert.ok(COST * 1_000_000 <= 203 * 3245, 'the 50 percent floor of migration 0641');
});
