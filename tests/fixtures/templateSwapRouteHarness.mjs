// Route-level harness for the fast-swap test rows: the real generations route over a mocked database, R2 and suppliers.
import { createHash } from 'node:crypto';
import { register } from 'node:module';
import { source, catalog, registry, manifestBytes, publishManifest } from './templateSwapClips.mjs';

export const ID = registry[0], TWO = 'basketball-3', PUBLIC = 'kling-o1-reference';
export const accountHash = id => createHash('sha256').update(id).digest('hex');
export const TESTER = '11111111-1111-4111-8111-111111111111', OTHER = '99999999-9999-4999-8999-999999999999';
export const JOB = '22222222-2222-4222-8222-222222222222';
const asset = asset_id => ({ slot: 'image', origin: 'asset', asset_id });
export const refs = [asset('33333333-3333-4333-8333-333333333333'), asset('44444444-4444-4444-8444-444444444444')];
export const fourRefs = [...refs, asset('55555555-5555-4555-8555-555555555555'), asset('66666666-6666-4666-8666-666666666666')];

const fixture = new URL('./templateSwapClips.mjs', import.meta.url).href;
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(s,c,next) { return next(s === 'next/server' ? 'next/server.js' : s,c); }
export async function load(url,c,next) {
  const result = await next(url,c);
  if (url.endsWith('/app/veyrnox/_lib/templateSwapClips.js')) return { ...result, source: String(result.source).replace(/Object\\.freeze\\(\\[[^\\]]*\\]\\)/, ${JSON.stringify(JSON.stringify([ID, TWO]))}).replace(/export const TEMPLATE_SWAP_CLIP_MANIFEST_SHA256 = '[0-9a-f]*';/, ${JSON.stringify(`export { pin as TEMPLATE_SWAP_CLIP_MANIFEST_SHA256 } from '${fixture}';`)}) };
  return result;
}`));
Object.assign(process.env, {
  TEMPLATE_SWAP_CLIP_ENABLED: 'true', SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-service', FAL_KEY: 'test-fal',
  CRUN_ENABLED: 'true', CRUN_API_KEY: 'test-crun', PUBLIC_HOST: 'https://veyrnox.test', R2_ACCOUNT_ID: 'test', R2_ACCESS_KEY_ID: 'test',
  R2_SECRET_ACCESS_KEY: 'test', R2_BUCKET: 'test', FREE_ALLOWANCE_ENABLED: 'false', FAL_DURABLE_DISPATCH_ENABLED: 'false',
  FAL_DISPATCH_SCHEMA_ENABLED: 'false', SUPPLIER_ROUTES_ENABLED: 'false', MAX_CHARGE_ENABLED: 'false', MULTI_REFERENCE_ENABLED: 'true',
});

function png() {
  const bytes = Buffer.alloc(32); Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
  bytes.write('IHDR', 12); bytes.writeUInt32BE(640, 16); bytes.writeUInt32BE(640, 20); return bytes;
}

export const crunRow = (id, endpoint, credits, over = {}) => ({ id, provider: 'crun', provider_endpoint: endpoint, modality: 'video-to-video',
  credits_5s: credits, active: true, gated_flag: false, name: 'Kling O1 · Reference', ...over });
export const publicCredits = catalog[0].credits_5s;
export const o1Row = crunRow('kling-o1-swap-crun', 'crun:kling/o1-r2v', publicCredits);

/** Mock every outside call. `clip` changes the manifest entry; `rows` are the private catalog rows. */
export function network(t, { rows = [o1Row], crun, stored = new Map(), clip = {}, routes = [] } = {}) {
  publishManifest({ [ID]: { ...source, ...clip }, [TWO]: { ...source, key: `template-swap-clips/${TWO}/${'a'.repeat(64)}.mp4` } });
  const state = { debits: [], refunds: [], crun: [], fal: [], stored };
  t.mock.method(globalThis, 'fetch', async (target, init = {}) => {
    const url = new URL(String(target)), name = url.pathname.split('/').at(-1);
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    if (url.pathname.includes('/template-swap-clips/manifests/')) return new Response(manifestBytes);
    if (name === 'runtime_switches') return Response.json([{ key: 'generation', state: 'off' }]);
    if (name === 'model_catalog') {
      const filter = url.searchParams.get('id') || '', wanted = /^(?:eq\.|in\.\()([^)]*)\)?$/.exec(filter)?.[1].split(',');
      return Response.json([...catalog, ...rows].filter(r => !wanted || wanted.includes(r.id)));
    }
    if (name === 'model_routes') return Response.json(routes);
    if (name === 'users') return Response.json([{ id: url.searchParams.get('auth_id')?.slice(3) || TESTER }]);
    if (name === 'jobs') {
      const job = state.stored.get(url.searchParams.get('idempotency_key')?.slice(3));
      return Response.json(job ? [{ id: JOB, model_id: job.model, inputs: job.inputs }] : []);
    }
    if (url.pathname.includes('/rpc/')) {
      if (name === 'get_user_asset') return Response.json({ ok: true, state: 'STORED', mime_type: 'image/png', r2_key: `jobs/${body.p_job_id}/output.png` });
      if (name === 'ledger_refund') state.refunds.push(body);
      if (name === 'ledger_debit') {
        state.debits.push(body);
        const previous = state.stored.get(body.p_idempotency_key);
        if (!previous) state.stored.set(body.p_idempotency_key, { model: body.p_model_id, inputs: body.p_inputs });
        return Response.json({ ok: true, idempotent: !!previous, job_id: JOB, balance_after: 453 });
      }
      return Response.json({ ok: true });
    }
    if (url.hostname.endsWith('.r2.cloudflarestorage.com')) {
      const bytes = png(), [, a, b] = /bytes=(\d+)-(\d+)/.exec(init.headers.Range);
      const start = Number(a), end = Math.min(Number(b), bytes.length - 1);
      return new Response(bytes.subarray(start, end + 1), { status: 206, headers: { 'content-type': 'image/png', 'content-range': `bytes ${start}-${end}/${bytes.length}` } });
    }
    if (url.hostname === 'api.crun.ai') { state.crun.push(body); return crun ? crun() : Response.json({ code: 200, data: { task_id: 'crun-task-1' } }); }
    if (url.hostname === 'queue.fal.run') { state.fal.push(url.pathname); return Response.json({ request_id: 'fal-task-1' }); }
    throw Error(`Unexpected network ${url.hostname}${url.pathname}`);
  });
  return state;
}

export const setSwapRoute = (t, value) => {
  process.env.APP_RUNTIME_FLAGS = JSON.stringify({ templateSwapPeople: true, ...(value === undefined ? {} : { templateSwapRoute: value }) });
  t.after(() => { delete process.env.APP_RUNTIME_FLAGS; });
};
const { POST } = await import('../../app/api/v1/generations/route.js');
export const post = (over = {}, { auth = TESTER, headers = {} } = {}) => POST(new Request('https://veyrnox.test/api/v1/generations', { method: 'POST',
  headers: { ...headers, 'x-veyrnox-auth-id': auth },
  body: JSON.stringify({ model_id: PUBLIC, template_swap: ID, inputs: {}, consent: true, references: refs, idempotency_key: 'fast-swap-key', ...over }) }));
