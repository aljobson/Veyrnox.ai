// Owner rule: every price Veyrnox quotes through MCP is stated in the text an assistant reads, and a price that is not a positive whole
// number is refused as price_unavailable with no debit. Everything here runs through the real MCP handler and routes; only fetch is fake.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { isCreditAmount } from '../lib/creditAmount.js';
import { acceptedPriceText, priceRefusal, priceRefusalText, routeRefusal } from '../lib/mcpPrice.js';

register('data:text/javascript,' + encodeURIComponent(
  `export async function resolve(s, c, next) { return next(s === 'next/server' ? 'next/server.js' : s, c); }`,
));
Object.assign(process.env, {
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-service', PUBLIC_HOST: 'https://veyrnox.test',
  FAL_KEY: 'test', KIE_API_KEY: 'test', OPENROUTER_API_KEY: 'test', CRUN_API_KEY: 'test',
  R2_ACCOUNT_ID: 'test', R2_ACCESS_KEY_ID: 'test', R2_SECRET_ACCESS_KEY: 'test', R2_BUCKET: 'test', FREE_ALLOWANCE_ENABLED: 'false',
  AGENT_VIDEO_ENABLED: 'true', MONTAGE_RUNNER_BASE: 'https://runner.test', MONTAGE_SIGNING_SECRET: 'test-signing', MONTAGE_PLAN_SECRET: 'test-plan',
  MUSIC_RUNTIME_FLAGS: JSON.stringify({ schema: true, dispatch: true, generation: true, library: true, playlists: true, beatAi: true, ui: true, beatEditor: true }),
});
const { POST: mcpPost } = await import('../app/api/v1/mcp/route.js');
const { POST: planPost } = await import('../app/api/v1/montage/plan/route.js');
const { developerApi } = await import('../lib/developerApi.js');

const AUTH = '33333333-3333-4333-8333-333333333333', JOB = '22222222-2222-4222-8222-222222222222';
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const IDENTITY = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'x-veyrnox-auth-id': AUTH, 'x-veyrnox-auth-client-id': '9a8b7c6d-5e4f-3a2b-1c0d-9e8f7a6b5c4d' };
// Over the wire undefined is a missing column and NaN arrives as null.
const BAD_PRICES = [null, undefined, 0, -2, 2.5, 'two', '2', NaN];

const IMAGE = { id: 'flux-2-pro-1k-kie', name: 'Flux 2 Pro', provider: 'kie', provider_endpoint: 'market:flux-2/pro-text-to-image', modality: 'text-to-image', credits_5s: 2, active: true, gated_flag: false };
const CLIP_EDIT = { id: 'clip-edit', name: 'Clip Editor', provider: 'veyrnox', provider_endpoint: 'clip-edit:v1', modality: 'video-to-video', credits_5s: 2, active: true, gated_flag: false };
const VIDEO = { id: 'kling-2.6-t2v', name: 'Kling 2.6', provider: 'fal', provider_endpoint: 'fal-ai/kling-video/v2.6/pro/text-to-video', modality: 'text-to-video', credits_5s: 34, active: true, gated_flag: false };

// The smallest MP4 whose header says: 5 seconds, 720 by 1280.
const box = (type, payload) => { const head = Buffer.alloc(8); head.writeUInt32BE(8 + payload.length, 0); head.write(type, 4); return Buffer.concat([head, payload]); };
const mvhd = Buffer.alloc(100); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(5000, 16);
const tkhd = Buffer.alloc(84); tkhd.writeUInt32BE(720 * 65536, 76); tkhd.writeUInt32BE(1280 * 65536, 80);
const MP4 = Buffer.concat([box('ftyp', Buffer.from('isom0000')), box('moov', Buffer.concat([box('mvhd', mvhd), box('trak', box('tkhd', tkhd))]))]);

function network(t, { rows, debit = { ok: false, code: 'INSUFFICIENT_BALANCE' }, quote = {}, frozen = 4, submit = {} }) {
  const calls = [];
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async (input, init = {}) => {
    const url = new URL(String(input?.url ?? input)), rpc = /\/rpc\/([a-z0-9_]+)/.exec(url.pathname)?.[1];
    calls.push(rpc || url.hostname + url.pathname);
    if (url.hostname === 'runner.test') return Response.json({ summary: 'Plan', seconds: 10 });
    if (url.pathname === '/rest/v1/model_catalog') {
      const id = /^eq\.(.+)$/.exec(url.searchParams.get('id') || '')?.[1];
      return Response.json(id && rows.some((row) => row.id) ? rows.filter((row) => row.id === id) : rows);
    }
    if (url.pathname === '/rest/v1/users') return Response.json([{ id: AUTH }]);
    if (url.pathname === '/rest/v1/music_generation_quotes') return Response.json([{ model_id: 'ace-step-1.5', consumed_at: null, provider_contract: 'crun-suno-v1', charged_credits: frozen }]);
    if (rpc === 'get_user_asset') return Response.json({ ok: true, state: 'STORED', mime_type: 'video/mp4', r2_key: 'jobs/s.mp4', size_bytes: MP4.length });
    if (rpc === 'refunded_jobs_recent') return Response.json(0);
    if (rpc?.startsWith('ledger_debit')) return Response.json(debit);
    if (rpc === 'music_get_custom_draft') return Response.json({ ok: true, provider_contract: 'crun-suno-v1', draft: { id: uuid(10), revision: 4, model_id: 'ace-step-1.5', lyrics: 'words', styles: 'synth', title: 'North' } });
    if (rpc === 'music_create_custom_quote') return Response.json({ ok: true, quote_id: uuid(11), mode: 'custom', model_id: 'ace-step-1.5', provider_contract: 'crun-suno-v1', unit_credits: 4, total_credits: 4, ...quote });
    if (rpc === 'music_submit_pair') return Response.json({ ok: true, request_id: uuid(21), state: 'debited', job_ids: [uuid(22)], balance_after: 16, provider_contract: 'crun-suno-v1', ...submit });
    if (rpc) return Response.json({ ok: true });
    const range = /bytes=(\d+)-(\d+)/.exec(new Headers(init.headers).get('range') || '');
    if (range) return new Response(MP4.subarray(+range[1], +range[2] + 1), { status: 206 });
    return Response.json([]);
  });
  return { calls, spends: () => calls.filter((name) => /debit|submit|free_job/.test(name)) };
}
async function call(name, args) {
  const response = await mcpPost(new Request('https://veyrnox.test/api/v1/mcp', { method: 'POST', headers: IDENTITY, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }));
  const text = await response.text();
  const { result } = JSON.parse(text.includes('data:') ? text.split('data:').pop().trim() : text);
  return { text: result.content[0].text, data: result.structuredContent, isError: result.isError === true };
}
const clips = (n, out_s = 5) => Array.from({ length: n }, (_, i) => ({ asset_id: uuid(100 + i), in_s: 0, out_s }));
const edit = (extra) => ({ clips: clips(4), confirmed_credits: 0, idempotency_key: 'mcp-price-edit-1', ...extra });
const image = (extra) => ({ model_id: IMAGE.id, prompt: 'a grey sphere', confirmed_credits: 2, user_approved: true, idempotency_key: 'mcp-price-image-1', ...extra });
const video = (extra) => ({ model_id: VIDEO.id, prompt: 'a grey sphere', duration_seconds: 10, confirmed_credits: 68, user_approved: true, idempotency_key: 'mcp-price-video-1', ...extra });

test('only a positive whole number is a price', () => {
  for (const bad of BAD_PRICES) assert.equal(isCreditAmount(bad), false, String(bad));
  assert.equal(isCreditAmount(1), true);
});

test('quoting a join of four clips states the exact price in words, is not an error and charges nothing', async (t) => {
  const net = network(t, { rows: [CLIP_EDIT] });
  const whole = await call('edit_video', edit());
  assert.equal(whole.isError, false);
  assert.match(whole.text, /Joining these 4 clips will cost exactly 8 Veyrnox credits\. Nothing has been charged\./);
  assert.deepEqual([whole.data.quote, whole.data.expected_credits, whole.data.charged_credits], [true, 8, 0]);
  const trimmed = await call('edit_video', edit({ clips: clips(4, 4.5) }));
  assert.match(trimmed.text, /exactly 10 Veyrnox credits/);
  assert.deepEqual(net.spends(), []);
});

test('an edit without approval is told the real price, never the number the caller sent', async (t) => {
  const net = network(t, { rows: [CLIP_EDIT] });
  const right = await call('edit_video', edit({ confirmed_credits: 8 }));
  assert.deepEqual([right.isError, right.data.error, right.data.expected_credits], [true, 'approval_required', 8]);
  assert.match(right.text, /up to 8 Veyrnox credits/);
  const wrong = await call('edit_video', edit({ confirmed_credits: 3 }));
  assert.deepEqual([wrong.data.error, wrong.data.expected_credits], ['credit_confirmation_mismatch', 8]);
  assert.match(wrong.text, /price is 8 Veyrnox credits, not the 3 confirmed/);
  const stale = await call('edit_video', edit({ confirmed_credits: 3, user_approved: true }));
  assert.match(stale.text, /price is 8 Veyrnox credits, not the 3 confirmed/);
  assert.deepEqual(net.spends(), []);
});

test('image and video refusals name the model and the amount', async (t) => {
  const net = network(t, { rows: [IMAGE, VIDEO] });
  for (const [tool, args, credits, name] of [['generate_image', image, 2, 'Flux 2 Pro'], ['generate_video', video, 68, 'Kling 2.6']]) {
    const mismatch = await call(tool, args({ confirmed_credits: 1 }));
    assert.deepEqual([mismatch.data.error, mismatch.data.expected_credits], ['credit_confirmation_mismatch', credits]);
    assert.ok(mismatch.text.includes(`with ${name} is ${credits} Veyrnox credits`), mismatch.text);
    const unapproved = await call(tool, args({ user_approved: undefined }));
    assert.deepEqual([unapproved.data.error, unapproved.data.expected_credits], ['approval_required', credits]);
    assert.ok(unapproved.text.includes(`with ${name} will cost up to ${credits} Veyrnox credits`), unapproved.text);
  }
  assert.deepEqual(net.spends(), []);
});

test('an accepted request states its confirmed price, and a retry says it adds no second charge', async (t) => {
  // The fake debit answers as a replay, so no provider is ever called.
  network(t, { rows: [IMAGE, VIDEO, CLIP_EDIT], debit: { ok: true, job_id: JOB, idempotent: true, balance_after: 90 } });
  for (const [tool, args, credits] of [['generate_image', image(), 2], ['generate_video', video(), 68], ['edit_video', edit({ confirmed_credits: 8, user_approved: true }), 8]]) {
    const result = await call(tool, args);
    assert.equal(result.isError, false, result.text);
    assert.ok(result.text.includes(`up to ${credits} Veyrnox credits`), result.text);
    assert.match(result.text, /no second charge/);
    assert.deepEqual([result.data.job_id, result.data.confirmed_credits], [JOB, credits]);
  }
  const reusedKey = acceptedPriceText({ job_id: JOB, idempotent: true }, 0);
  assert.match(reusedKey, /no second charge.*new idempotency_key/); assert.doesNotMatch(reusedKey, /0 Veyrnox credits/);
  assert.equal(acceptedPriceText({ job_id: JOB }, 8), 'Confirmed price: up to 8 Veyrnox credits.');
  assert.match(acceptedPriceText({ free_allowance: true }, 2), /0 credits charged \(listed price 2 Veyrnox credits\)/);
  assert.equal(acceptedPriceText({}, 1, { exact: true }), 'Confirmed price: 1 Veyrnox credit.');
});

test('a catalog price that is not a price refuses every spending tool, estimate and edit quote without a debit', async (t) => {
  for (const credits_5s of BAD_PRICES) {
    const rows = [IMAGE, VIDEO, CLIP_EDIT].map((row) => ({ ...row, credits_5s }));
    const net = network(t, { rows });
    for (const [tool, args] of [
      ['estimate_generation', { model_id: IMAGE.id }], ['estimate_generation', { model_id: VIDEO.id, duration_seconds: 7 }],
      ['generate_image', image({ confirmed_credits: 0 })], ['generate_video', video({ confirmed_credits: 0 })],
      ['edit_video', edit()], ['edit_video', edit({ confirmed_credits: 8 })], ['edit_video', edit({ confirmed_credits: 8, user_approved: true })],
    ]) {
      const result = await call(tool, args);
      assert.deepEqual([result.isError, result.data.error], [true, 'price_unavailable'], `${tool} ${String(credits_5s)}: ${result.text}`);
      assert.match(result.text, /no valid price.*charged nothing/);
    }
    const response = await developerApi(new Request('https://veyrnox.test/api/v1/developer/estimates', { method: 'POST', headers: IDENTITY, body: JSON.stringify({ model_id: IMAGE.id }) }), ['estimates']);
    assert.deepEqual([response.status, await response.json()], [503, { error: 'price_unavailable' }]);
    assert.deepEqual(net.spends(), [], String(credits_5s));
    t.mock.restoreAll();
  }
});

test('a Music quote and submission state the exact price; a quote without one is refused and never submitted', async (t) => {
  const rows = [{ id: 'ace-step-1.5', active: true, gated_flag: false, provider: 'crun', provider_endpoint: 'crun:suno/music-generate', modality: 'audio', credits_5s: 4, updated_at: '2099-01-01T00:00:00Z' }];
  const ask = { provider_contract: 'crun-suno-v1', draft_id: uuid(10), draft_revision: 4, instrumental: true, rights_confirmed: false, duration_seconds: 60 };
  const submit = { provider_contract: 'crun-suno-v1', quote_id: uuid(11), confirmed_credits: 4, user_approved: true, idempotency_key: 'mcp-price-music-1' };
  network(t, { rows });
  assert.match((await call('estimate_music_generation', ask)).text, /will charge exactly 4 Veyrnox credits/);
  const accepted = await call('generate_music', submit);
  assert.match(accepted.text, /Confirmed price: 4 Veyrnox credits\./);
  assert.equal(accepted.data.confirmed_credits, 4);
  assert.match((await call('generate_music', { ...submit, confirmed_credits: 3 })).text, /price is 4 Veyrnox credits, not the 3 confirmed/);
  t.mock.restoreAll();
  for (const bad of BAD_PRICES) {
    const net = network(t, { rows, quote: { total_credits: bad }, frozen: bad || null });
    const quoted = await call('estimate_music_generation', ask);
    assert.deepEqual([quoted.isError, quoted.data.error], [true, 'price_unavailable'], String(bad));
    assert.doesNotMatch(quoted.text, /undefined|null|NaN/);
    assert.equal((await call('generate_music', submit)).data.error, 'price_unavailable', String(bad));
    assert.deepEqual(net.spends(), []);
    t.mock.restoreAll();
  }
});

test('the video agent never plans or signs an Approve ticket for a price that is not one', async (t) => {
  for (const credits_5s of BAD_PRICES) {
    const net = network(t, { rows: [{ credits_5s, active: true }] });
    const response = await planPost(new Request('https://veyrnox.test/api/v1/montage/plan', { method: 'POST', headers: IDENTITY, body: JSON.stringify({ brief: 'A quiet blue sphere on a studio table' }) }));
    assert.deepEqual([response.status, await response.json()], [503, { error: 'price_unavailable' }], String(credits_5s));
    assert.ok(net.calls.every((name) => !name.startsWith('runner.test')));
    t.mock.restoreAll();
  }
});

test('list_models prints one price line per model through the handler', async (t) => {
  network(t, { rows: [IMAGE, VIDEO, { ...CLIP_EDIT, credits_5s: null }] });
  const { text } = await call('list_models', {});
  const lines = text.split('\n');
  assert.ok(lines.includes('Flux 2 Pro: 2 Veyrnox credits per output'), text.slice(0, 400));
  assert.ok(lines.includes('Kling 2.6: 34 Veyrnox credits per 5 seconds'));
  assert.ok(lines.includes('Clip Editor: price unavailable, do not use it now'));
  assert.equal(JSON.parse(lines.at(-1)).length, 3);
});

test('price refusals are exact: other refusals keep their own text, and a route mismatch without an amount is not passed on', () => {
  assert.equal(priceRefusalText({ error: 'insufficient_credits' }), null);
  assert.equal(priceRefusalText({ error: 'approval_required' }), null);
  assert.equal(routeRefusal({ response: { status: 409 }, data: { error: 'credit_confirmation_mismatch', expected_credits: null } }).body.error, 'price_unavailable');
  assert.equal(priceRefusal({ credits: 2, confirmedCredits: 2, approved: true }), null);
  assert.equal(priceRefusal({ credits: null, confirmedCredits: null, approved: true }).body.error, 'price_unavailable');
});

test('a balance too low refuses with the price in the text, for an image, a video, an edit and a Music track', async (t) => {
  const music = { provider_contract: 'crun-suno-v1', quote_id: uuid(11), confirmed_credits: 4, user_approved: true, idempotency_key: 'mcp-price-music-2' };
  network(t, { rows: [IMAGE, VIDEO, CLIP_EDIT], submit: { ok: false, code: 'INSUFFICIENT_BALANCE' } });
  for (const [tool, args, what, credits] of [
    ['generate_image', image(), ' with Flux 2 Pro', 2], ['generate_video', video(), ' with Kling 2.6', 68],
    ['edit_video', edit({ confirmed_credits: 8, user_approved: true }), '', 8], ['generate_music', music, '', 4],
  ]) {
    const result = await call(tool, args);
    assert.deepEqual([result.isError, result.data.error, result.data.status, result.data.expected_credits], [true, 'insufficient_balance', 402, credits], `${tool}: ${result.text}`);
    assert.ok(result.text.startsWith(`This${what} costs ${credits} Veyrnox credits, and the balance is too low (insufficient_balance). This call charged nothing.`), result.text);
  }
});

test('a video total too large to be a price is refused as price_unavailable everywhere, without a debit', async (t) => {
  const net = network(t, { rows: [{ ...VIDEO, credits_5s: Number.MAX_SAFE_INTEGER }] });
  const ask = { model_id: VIDEO.id, duration_seconds: 10 };
  for (const [tool, args] of [['estimate_generation', ask], ['generate_video', video()], ['generate_video', video({ confirmed_credits: Number.MAX_SAFE_INTEGER })]]) {
    const result = await call(tool, args);
    assert.deepEqual([result.isError, result.data.error], [true, 'price_unavailable'], `${tool}: ${result.text}`);
  }
  const response = await developerApi(new Request('https://veyrnox.test/api/v1/developer/estimates', { method: 'POST', headers: IDENTITY, body: JSON.stringify(ask) }), ['estimates']);
  assert.deepEqual([response.status, await response.json()], [503, { error: 'price_unavailable' }]);
  assert.deepEqual(net.spends(), []);
});

test('a balance refusal without a valid amount never states one', () => {
  const refusal = { response: { status: 402 }, data: { error: 'insufficient_balance' } };
  for (const bad of BAD_PRICES) assert.deepEqual(routeRefusal(refusal, { credits: bad }).body, { error: 'insufficient_balance' }, String(bad));
  assert.deepEqual(routeRefusal({ response: { status: 403 }, data: { error: 'account_frozen' } }, { credits: 2 }).body, { error: 'account_frozen' });
});
