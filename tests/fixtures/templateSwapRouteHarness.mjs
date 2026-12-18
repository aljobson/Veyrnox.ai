import assert from 'node:assert/strict';
import { register } from 'node:module';
import { isDeepStrictEqual } from 'node:util';
import { source as fixtureSource, catalog as fixtureCatalog, registry, manifestBytes, pin, publishManifest, signedMedia } from './templateSwapClips.mjs';
import { templateSwapPrompt } from '../../lib/templateSwapClipPrompt.mjs';
// Shared route harness for the template-swap route tests: fakes Supabase RPCs, R2 and provider hosts; loads the real route.
// A two-person template id from TEMPLATE_SWAP_PEOPLE_ROLES; the route tests list it in the registry so the two-person gate runs.
export const PEOPLE_ID = 'community-double-character-swap';
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(s,c,next) { return next(s === 'next/server' ? 'next/server.js' : s,c); }
export async function load(url,c,next) {
  const result = await next(url,c);
  if (url.endsWith('/packages/adapters/r2.js')) return { ...result, source:
    ${JSON.stringify(`import { recordSignedMedia } from '${new URL('./templateSwapClips.mjs', import.meta.url).href}';`)} + String(result.source).replace(
      'export async function presignGetUrl(key, expiresSeconds, cfg, { downloadFilename, responseContentType } = {}) {',
      'export async function presignGetUrl(key, expiresSeconds, cfg, { downloadFilename, responseContentType } = {}) { recordSignedMedia(key);') };

  if (url.endsWith('/app/veyrnox/_lib/templateSwapClips.js')) return { ...result, source: String(result.source).replace(/Object\\.freeze\\(\\[[^\\]]*\\]\\)/, ${JSON.stringify(JSON.stringify([...registry, PEOPLE_ID]))}).replace(/export const TEMPLATE_SWAP_CLIP_MANIFEST_SHA256 = '[0-9a-f]*';/, ${JSON.stringify(`export { pin as TEMPLATE_SWAP_CLIP_MANIFEST_SHA256 } from '${new URL('./templateSwapClips.mjs', import.meta.url).href}';`)}) };
  return result;
}`));
Object.assign(process.env, {
  TEMPLATE_SWAP_CLIP_ENABLED: 'true', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-service', FAL_KEY: 'test-fal', KIE_API_KEY: 'test-kie', CRUN_API_KEY: 'test-crun', CRUN_ENABLED: 'true',
  PUBLIC_HOST: 'https://veyrnox.test', R2_ACCOUNT_ID: 'test', R2_ACCESS_KEY_ID: 'test', R2_SECRET_ACCESS_KEY: 'test', R2_BUCKET: 'test',
  FREE_ALLOWANCE_ENABLED: 'false', FAL_DURABLE_DISPATCH_ENABLED: 'false', FAL_DISPATCH_SCHEMA_ENABLED: 'false',
  SUPPLIER_ROUTES_ENABLED: 'false', MAX_CHARGE_ENABLED: 'false', MULTI_REFERENCE_ENABLED: 'true',
});

export const V4_ID = 'kling-v4-swap-crun', O1_PRIVATE_ID = 'kling-o1-swap-crun';
export const catalogRows = options => options.catalog || [
  { ...fixtureCatalog[0], credits_5s: 203 },
  { id: O1_PRIVATE_ID, provider: 'crun', provider_endpoint: 'crun:kling/o1-r2v', modality: 'video-to-video', credits_5s: 203, active: true, gated_flag: false },
  { id: V4_ID, provider: 'crun', provider_endpoint: 'crun:kling/v4-r2v', modality: 'video-to-video', credits_5s: 255, active: true, gated_flag: false },
];
const { POST } = await import('../../app/api/v1/generations/route.js');
const { GET } = await import('../../app/api/catalog/route.js');
const ID = 'community-athlete-identity-swap';
const manifest = { [ID]: fixtureSource };
const AUTH = '11111111-1111-4111-8111-111111111111', JOB = '22222222-2222-4222-8222-222222222222';
const PHOTO = '33333333-3333-4333-8333-333333333333';
const photo = { slot: 'image', origin: 'asset', asset_id: PHOTO };
const crop = { ...photo, asset_id: '44444444-4444-4444-8444-444444444444' };
const asset = n => ({ slot: 'image', origin: 'asset', asset_id: `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111` });
const four = [asset(5), asset(6), asset(7), asset(8)];
const jpeg = Buffer.from([255,216,255,192,0,17,8,2,128,2,128,3,1,17,0,2,17,0,3,17,0,255,217]);
function network(t, options = {}) {
  publishManifest(options.manifest ?? manifest);
  signedMedia.length = 0;
  const imageType = options.imageType || 'image/png';
  const sourceBytes = (index = 0) => {
    if (options.missingDimensions) return Buffer.from([255,216,255,224,0,8,0,0,0,0,0,0,255,217]);
    const dims = options.pairDimensions?.[index] || options.imageDimensions || { width: 640, height: 640 };
    if (imageType === 'image/jpeg') {
      const bytes = Buffer.from(jpeg); bytes.writeUInt16BE(dims.height, 7); bytes.writeUInt16BE(dims.width, 9); return bytes;
    }
    if (imageType === 'image/webp') {
      const bytes = Buffer.alloc(30); bytes.write('RIFF', 0); bytes.write('WEBP', 8); bytes.write('VP8X', 12);
      bytes.writeUIntLE(dims.width - 1, 24, 3); bytes.writeUIntLE(dims.height - 1, 27, 3); return bytes;
    }
    const bytes = Buffer.alloc(32); Buffer.from([137,80,78,71,13,10,26,10]).copy(bytes);
    bytes.write('IHDR', 12); bytes.writeUInt32BE(dims.width, 16); bytes.writeUInt32BE(dims.height, 20); return bytes;
  };
  const freeAdmissions = [], debits = [], submits = [], calls = [], refunds = [], targets = [], identities = new Map(); let charges = 0;
  // Mirrors migration 0399's non-chat identity; SQL itself is not run here.
  const identity = body => ({ model: body.p_model_id, inputs: Object.fromEntries(Object.entries(body.p_inputs).filter(([k]) => !['preset_id','source_keys','source_assets'].includes(k))) });
  t.mock.method(globalThis, 'fetch', async (target, init = {}) => {
    const url = new URL(String(target)), name = url.pathname.split('/').at(-1);
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    calls.push(name);
    if (url.pathname.includes('/template-swap-clips/manifests/')) {
      assert.equal(name, pin + '.json');
      options.manifestSignal = init.signal;
      if (options.manifestFailure === 'headers') return new Promise(() => {});
      if (['body', 'oversize'].includes(options.manifestFailure)) return new Response(new ReadableStream({
        start(c) { if (options.manifestFailure === 'oversize') c.enqueue(new Uint8Array(1024 * 1024 + 1)); },
        cancel() { options.cancelled = true; },
      }));
      if (options.manifestFailure === 'down') return new Response(null, { status: 503 });
      return new Response(options.manifestFailure === 'hash' ? 'corrupt' : manifestBytes);
    }
    if (name === 'runtime_switches') return Response.json([{ key: 'generation', state: 'off' }]);
    if (name === 'model_catalog') {
      if (options.catalogFailure) throw Error('offline');
      const filter = url.searchParams.get('id') || '';
      const wanted = filter.startsWith('in.(') ? filter.slice(4, -1).split(',') : [filter.replace(/^eq\./, '')];
      return Response.json(catalogRows(options).filter(r => wanted.includes(r.id)).map(r => ({ ...r, active: options.active === false || options.inactive?.includes(r.id) ? false : r.active })));
    }
    if (name === 'model_routes') return Response.json([]);
    if (name === 'users') return Response.json([{ id: AUTH }]);
    if (name === 'jobs') {
      assert.equal(url.searchParams.get('user_id'), `eq.${AUTH}`);
      const stored = identities.get(url.searchParams.get('idempotency_key')?.slice(3));
      return Response.json(stored ? [{ id: JOB, model_id: stored.model, inputs: stored.inputs }] : []);
    }
    if (url.pathname.includes('/rpc/')) {
      if (name === 'check_generation_rate_limit' && options.throttled) return Response.json({ ok: false, code: 'RATE_LIMITED' });
      if (name === 'get_user_asset') {
        assert.equal(body.p_auth_id, AUTH);
        return Response.json({ ok: true, state: 'STORED', mime_type: options.missingDimensions ? 'image/jpeg' : imageType, r2_key: `jobs/${body.p_job_id || PHOTO}/output.jpg` });
      }
      if (name === 'submit_free_job') {
        freeAdmissions.push(body); const value = identity(body), previous = identities.get(body.p_idempotency_key);
        if (previous && !isDeepStrictEqual(previous, value)) return Response.json({ ok: false, code: 'IDEMPOTENCY_CONFLICT' });
        if (!previous) identities.set(body.p_idempotency_key, value);
        return Response.json({ ok: true, taken: true, idempotent: !!previous, job_id: JOB });
      }
      if (name === 'ledger_refund') refunds.push(body);
      if (name === 'ledger_debit') {
        debits.push(body); const value = identity(body), previous = identities.get(body.p_idempotency_key);
        if (previous && !isDeepStrictEqual(previous, value)) return Response.json({ ok: false, code: 'IDEMPOTENCY_CONFLICT' });
        if (!previous) { charges++; identities.set(body.p_idempotency_key, value); }
        return Response.json({ ok: true, idempotent: !!previous, job_id: JOB, balance_after: 500 });
      }
      return Response.json({ ok: true });
    }
    if (url.hostname.endsWith('.r2.cloudflarestorage.com')) {
      assert.ok(!url.pathname.includes('template-swap-clips/'), 'trusted shared clips are never sniffed or downloaded');
      assert.match(url.pathname, /jobs\/[0-9a-f-]{36}\/output\.jpg$/);
      const sourceJpeg = sourceBytes(0);
      const [, a, b] = /bytes=(\d+)-(\d+)/.exec(init.headers.Range);
      const start = Number(a), end = Math.min(Number(b), sourceJpeg.length - 1);
      return new Response(sourceJpeg.subarray(start, end + 1), { status: 206, headers: { 'content-type': imageType, 'content-range': `bytes ${start}-${end}/${sourceJpeg.length}` } });
    }
    if (['queue.fal.run', 'api.crun.ai', 'api.kie.ai'].includes(url.hostname)) {
      submits.push(body); targets.push(url.hostname + url.pathname);
      if (options.providerUnclear) throw Error('socket hang up');
      if (options.providerFailure) return Response.json({ detail: 'rejected' }, { status: 422 });
      if (url.hostname === 'api.crun.ai') return Response.json({ code: 200, data: { task_id: 'fixture-task' } });
      return Response.json(url.hostname === 'api.kie.ai' ? { code: 200, data: { taskId: 'fixture-task' } } : { request_id: 'fixture-task' });
    }
    throw Error(`Unexpected network ${url.hostname}${url.pathname}`);
  });
  return { freeAdmissions, debits, submits, targets, calls, refunds, charges: () => charges };
}
function post(overrides = {}) {
  return POST(new Request('https://veyrnox.test/api/v1/generations', { method: 'POST', headers: { 'x-veyrnox-auth-id': AUTH }, body: JSON.stringify({ model_id: 'kling-o1-reference', template_swap: ID,
    inputs: {}, consent: true, references: four, idempotency_key: 'scene-proof-key', ...overrides }) }));
}
function get(id, auth = true, query = '') {
  return GET(new Request('https://veyrnox.test/api/catalog?template_swap=' + encodeURIComponent(id) + query, { headers: auth ? { 'x-veyrnox-auth-id': AUTH } : {} }));
}


// KLING-V4-DEFAULT-01 (D5): the public list route with a raw query, e.g. 'template_swaps=1&options=1'.
function list(query) {
  return GET(new Request('https://veyrnox.test/api/catalog?' + query, { headers: { 'x-veyrnox-auth-id': AUTH } }));
}

const path = url => new URL(url).pathname;
export { ID, AUTH, JOB, PHOTO, photo, crop, asset, four, jpeg, manifest, network, post, get, list, path };
