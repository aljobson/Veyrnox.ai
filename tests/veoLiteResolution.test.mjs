// Veo 3.1 Lite at 1080p on Crun (UAT uat-live-2026-12-21, PR-5 addendum). One catalog row, two resolution tiers:
// 720p stays 23 credits; 1080p uses the existing price rule (Crun credits x 1.5, rounded up) on the owner-approved paid
// run (22.5 Crun credits): 34. kie's Veo stays a 720p-only fallback.
// 4K only applies to a four-second landscape text request. Other lengths retain the regular tiers.
import { withLiteSize } from '../lib/veoLite4k.js';
import { activeTierOf, sizeForDraft, unitPrice } from '../app/veyrnox/_lib/createSwitchPrice.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { videoPromptOptions, changeVideoPromptOption } from '../app/veyrnox/_lib/videoPromptOptions.mjs';
import { nativeTrials, availableTrials } from '../lib/nativeTrials.js';
import { liteProof } from '../lib/veoLiteProof.mjs';
import { buildRequest as crunBuild } from '../packages/adapters/crun.js';
import { buildRequest as kieBuild, parseEndpoint as kieParse } from '../packages/adapters/kie.js';
import { capabilityFor, publicCapabilities } from '../lib/modelCapabilities.js';
import { tieredCredits, tiersFor } from '../lib/resolutionTiers.js';
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s,c,next) { return next(s === 'next/server' ? 'next/server.js' : s,c); }`));
Object.assign(process.env, {
    SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'test-service', PUBLIC_HOST: 'https://veyrnox.test',
    CRUN_ENABLED: 'true', CRUN_API_KEY: 'test-crun', KIE_API_KEY: 'test-kie',
    R2_ACCOUNT_ID: 'test', R2_ACCESS_KEY_ID: 'test-access', R2_SECRET_ACCESS_KEY: 'test-secret', R2_BUCKET: 'test',
});
const { providerFor } = await import('../packages/provider-sdk/registry.js');
const { POST } = await import('../app/api/v1/generations/route.js');

const LITE = 'crun:google/veo3-1-lite-t2v';
const record = capabilityFor(LITE);
const AUTH = '11111111-1111-4111-8111-111111111111', JOB = '22222222-2222-4222-8222-222222222222';

test('the Lite record sells 720p and 1080p at 23 and 34 credits, and the catalog publishes the same multipliers', () => {
    assert.deepEqual(tiersFor(record), ['720p', '1080p']);
    assert.deepEqual(['720p', '1080p'].map(tier => tieredCredits(23, record, tier)), [23, 34]);
    assert.equal(Math.ceil(15 * 1.5), 23, '720p: 15 Crun credits');
    assert.equal(Math.ceil(22.5 * 1.5), 34, '1080p: 22.5 Crun credits');
    const tiers = publicCapabilities(record).resolutionTiers;
    assert.equal(tiers.base, '720p');
    assert.deepEqual(tiers.options.map(o => [o.id, Math.ceil(23 * o.multiplier - 1e-9)]), [['720p', 23], ['1080p', 34]]);
});

test('4K is never a blanket tier on the base record', () => {
    assert.equal(tiersFor(record).includes('4k'), false);
    assert.equal(record.tiers.options['4k'], undefined);
    assert.equal(record.tiers.multipliers['4k'], undefined);
    assert.equal(publicCapabilities(record).resolutionTiers.options.some(o => o.id === '4k'), false);
});

test('Crun receives the chosen resolution; no tier means 720p; anything else is refused before a request', () => {
    const body = inputs => crunBuild({ model: 'google/veo3-1-lite-t2v' }, { prompt: 'a boat', ...inputs });
    assert.equal(body({}).body.input.resolution, '720p');
    assert.equal(body({ resolution: '1080p' }).body.input.resolution, '1080p');
    for (const resolution of ['4k', '1440p', '4K', '2160p', 1080]) assert.equal(body({ resolution }).error, 'resolution_not_supported', String(resolution));
    // Image-to-video stays 720p, and the music video shot payload (prompt and shape only) is unchanged.
    assert.equal(body({ image_url: 'https://a.test/x.png', resolution: '1080p' }).error, 'resolution_not_supported');
    assert.deepEqual(body({ aspect_ratio: '9:16' }).body.input, { prompt: 'a boat', duration: 8, resolution: '720p', aspect_ratio: '9:16' });
    // Single-resolution Crun video rows keep ignoring the field, as before.
    assert.equal(crunBuild({ model: 'bytedance/seedance2-0-fast-t2v' }, { prompt: 'x', resolution: '4k' }).body.input.resolution, '720p');
});

test('kie Veo stays a 720p-only fallback: a 1080p or 4k job can never hop to veo3_lite', () => {
    const target = kieParse('veo:veo3_lite');
    assert.equal(kieBuild(target, { prompt: 'a boat' }).body.resolution, '720p');
    assert.equal(kieBuild(target, { prompt: 'a boat', resolution: '720p' }).ok, true);
    for (const resolution of ['1080p', '4k']) {
        assert.equal(kieBuild(target, { prompt: 'a boat', resolution }).error, 'resolution_not_supported');
        // The failover check (lib/supplierRoutesFailover.js) runs this before the database opens a second attempt.
        assert.equal(providerFor('kie').check(capabilityFor('veo:veo3_lite'), { provider_endpoint: 'veo:veo3_lite' }, { prompt: 'a boat', resolution }).ok, false, resolution);
    }
    assert.equal(providerFor('kie').check(capabilityFor('veo:veo3_lite'), { provider_endpoint: 'veo:veo3_lite' }, { prompt: 'a boat' }).ok, true);
});

function gateway(t, id = 'veo-3.1-lite-kie', endpoint = LITE, base = 23, { admin = false, replay = false, staged = false } = {}) {
    const image = endpoint === 'crun:google/nano-banana-pro' || endpoint.startsWith('crun:openai/gpt-image-');
    const calls = [];
    t.mock.method(console, 'error', () => {});
    t.mock.method(console, 'warn', () => {});
    t.mock.method(globalThis, 'fetch', async (target, init = {}) => {
        const url = new URL(String(target)), body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
        calls.push({ url, body });
        if (url.pathname === '/rest/v1/model_catalog') return Response.json([{ id, provider: 'crun', provider_endpoint: endpoint, modality: image ? 'text-to-image' : 'text-to-video', credits_5s: base, active: !staged, gated_flag: staged, free_allowance_per_day: 0 }]);
        if (url.pathname === '/rest/v1/users') return Response.json([{ id: AUTH, is_admin: admin }]);
        if (url.pathname.endsWith('/rpc/ledger_debit')) return Response.json({ ok: true, job_id: JOB, balance_after: 100, idempotent: replay });
        if (url.pathname.includes('/rpc/')) return Response.json({ ok: true });
        if (url.pathname.startsWith('/rest/v1/')) return Response.json([]);
        if (url.hostname === 'api.crun.ai') return Response.json({ code: 200, data: { task_id: 'lite-task' } });
        throw new Error(`Unexpected request ${url.hostname}${url.pathname}`);
    });
    const post = (inputs, extra = {}) => POST(new Request('https://veyrnox.test/api/v1/generations', { method: 'POST', headers: { 'x-veyrnox-auth-id': AUTH, 'content-type': 'application/json' },
        body: JSON.stringify({ model_id: id, idempotency_key: `lite-tier-${inputs.resolution ?? "base"}-key`, inputs: { prompt: 'A boat sails', ...(!image && { duration_seconds: 5 }), ...inputs }, ...extra }) }));
    return { calls, post, debit: () => calls.find(c => c.url.pathname.endsWith('/rpc/ledger_debit'))?.body, crun: () => calls.find(c => c.url.hostname === 'api.crun.ai')?.body };
}

for (const [resolution, credits] of [[undefined, 23], ['1080p', 34]]) test(`gateway: Lite ${resolution ?? '720p (no tier)'} debits ${credits} and sends that resolution to Crun`, async t => {
    const g = gateway(t);
    const response = await g.post(resolution ? { resolution } : {});
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    assert.equal(g.debit().p_credits, credits);
    assert.equal(g.crun().model, 'google/veo3-1-lite-t2v');
    assert.equal(g.crun().input.resolution, resolution ?? '720p');
});

for (const [requested, actual] of [[4,4],[5,8],[6,6],[8,8]]) {
    for (const [resolution, cost] of [['720p',23],['1080p',34]]) {
        test(`Lite ${requested}s at ${resolution} sends ${actual}s and charges one clip`, async t => {
            const g = gateway(t);
            assert.equal((await g.post({ resolution, duration_seconds: requested })).status, 200);
            assert.equal(g.debit().p_credits, cost);
            assert.equal(g.crun().input.duration, actual);
        });
    }
}
for (const [requested, actual, cost] of [[5,6,47],[6,6,47],[10,10,94]]) {
    test(`Hailuo ${requested}s sends ${actual}s at 768P`, async t => {
        const g = gateway(t, 'hailuo-02-kie', 'crun:minimax/hailuo-02', 47);
        assert.equal((await g.post({ duration_seconds: requested })).status, 200);
        assert.equal(g.debit().p_credits, cost);
        assert.equal(g.crun().input.duration, actual);
        assert.equal(g.crun().input.resolution, '768P');
    });
}
for (const seconds of [2,7,10,15,'6',null,4.5]) test(`Lite refuses invalid seconds ${JSON.stringify(seconds)} before payment`, async t => {
    const g = gateway(t);
    assert.equal((await g.post({duration_seconds: seconds})).status, 400);
    assert.equal(g.debit(), undefined);
    assert.equal(g.crun(), undefined);
});

for (const resolution of ['4k', '1440p']) test(`gateway: an unsold tier (${resolution}) is refused before any debit or supplier call`, async t => {
    const g = gateway(t);
    const response = await g.post({ resolution });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'resolution_not_supported');
    assert.equal(g.debit(), undefined);
    assert.equal(g.crun(), undefined);
});

for (const [id, endpoint, price, sizes] of [
    ['nano-banana-pro-grsai', 'crun:google/nano-banana-pro', 12, [['1080p', '1K', 12], ['1440p', '2K', 12], ['4k', '4K', 15]]],
    ['happywan', 'crun:happywan-t2v', 105, [['480p', '480P', 105], ['720p', '720P', 105], ['1080p', '1080P', 210]]],
    ['wan-2.5-kie', 'crun:wan/2-5-preview-t2v', 180, [['480p', '480P', 180], ['720p', '720P', 180], ['1080p', '1080P', 270]]],
]) {
    for (const [resolution, native, quoted] of sizes) test(`gateway and catalog agree at ${endpoint} ${resolution}`, async t => {
        const offered = publicCapabilities(capabilityFor(endpoint)).resolutionTiers.options;
        const option = offered.find(row => row.id === resolution);
        assert.equal(Math.ceil(option.multiplier * price - 1e-9), quoted);
        if (id.includes('banana')) assert.equal(option.label, native);
        const g = gateway(t, id, endpoint, price);
        const units = id === 'happywan' ? 9 : id.startsWith('wan-') ? 2 : 1;
        const response = await g.post({ resolution, ...(units > 1 && { duration_seconds: units * 5 }) });
        assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
        assert.equal(g.debit().p_credits, quoted * units);
        assert.equal(g.crun().input.resolution, native);
    });
    test(`reject unpriced sizes before debit for ${id}`, async t => {
        const g = gateway(t, id, endpoint, price);
        const response = await g.post({ resolution: id.includes('banana') ? '480p' : '4k' });
        assert.equal(response.status, 400);
        assert.equal(g.debit(), undefined);
        assert.equal(g.crun(), undefined);
    });
}

for (const on of [true, false]) test(`MAGI-2 sound ${on} uses the selected 30s and the displayed price`, async t => {
    const endpoint = 'crun:sandai/magi-2-t2v';
    const g = gateway(t, 'magi-2', endpoint, 128);
    const options = publicCapabilities(capabilityFor(endpoint)).inputs.audio_enabled;
    assert.deepEqual(options.values, [true, false]);
    const response = await g.post({ audio_enabled: on, duration_seconds: 30 });
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    assert.equal(g.debit().p_credits, 768);
    assert.equal(g.crun().input.generate_audio, on);
    assert.equal(g.crun().input.duration, 30);
});

function proofFixture(t, { admin = true, replay = false, enabled = true, base = 23 } = {}) {
    const previous = process.env.APP_RUNTIME_FLAGS;
    t.after(() => {
        if (previous === undefined) delete process.env.APP_RUNTIME_FLAGS;
        else process.env.APP_RUNTIME_FLAGS = previous;
    });
    process.env.APP_RUNTIME_FLAGS = JSON.stringify({ ownerProof: enabled });
    return gateway(t, undefined, LITE, base, { admin, replay });
}

const proofRequest = (body = liteProof, headers = {}) => POST(new Request('https://veyrnox.test/api/v1/generations', {
    method: 'POST', headers: { 'x-veyrnox-auth-id': AUTH, 'x-veyrnox-auth-aal': 'aal2', 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
}));

test('private Lite proof charges the confirmed amount once, records a receipt and sends the requested 4K size', async t => {
    const g = proofFixture(t);
    const response = await proofRequest();
    assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
    assert.equal(g.debit().p_credits, 113);
    assert.equal(g.debit().p_inputs.owner_proof, true);
    assert.equal(g.debit().p_idempotency_key, liteProof.idempotency_key);
    assert.equal(g.calls.filter(c => c.url.hostname === 'api.crun.ai').length, 1);
    assert.deepEqual(g.crun().input, { prompt: g.debit().p_inputs.prompt, resolution: '4k', aspect_ratio: '16:9', duration: 4 });
    assert.equal(tiersFor(capabilityFor(LITE)).includes('4k'), false);
});

test('a duplicate owner proof returns the original job without another supplier call', async t => {
    const g = proofFixture(t, { replay: true });
    assert.equal((await (await proofRequest()).json()).job_id, JOB);
    assert.equal(g.crun(), undefined);
});

for (const [name, settings, change, headers] of [
    ['ordinary account', { admin: false }], ['disabled switch', { enabled: false }],
    ['old price', { base: 22 }], ['password only', {}, {}, { 'x-veyrnox-auth-aal': 'aal1' }],
    ['OAuth', {}, {}, { 'x-veyrnox-auth-client-id': 'third-party' }],
    ['fresh key', {}, { idempotency_key: 'another-key-123' }], ['missing limit', {}, { max_charge_credits: undefined }],
    ['changed price', {}, { confirmed_credits: 112 }], ['extra input', {}, { inputs: { ...liteProof.inputs, liteProof: true } }],
    ['different tier', {}, { inputs: { ...liteProof.inputs, resolution: '720p' } }],
    ['different duration', {}, { inputs: { ...liteProof.inputs, duration_seconds: 6 } }],
    ['different prompt', {}, { inputs: { ...liteProof.inputs, prompt: 'Other' } }],
]) test('4K test rejects ' + name + ' before debit', async t => {
    const g = proofFixture(t, settings);
    const response = await proofRequest({ ...liteProof, ...change }, headers);
    assert.ok(response.status >= 400);
    assert.equal(g.debit(), undefined);
    assert.equal(g.crun(), undefined);
});

const wan = 'crun:wan/2-5-preview-t2v';
const hailuo = 'crun:minimax/hailuo-02';
const controlsFor = (endpoint, choice) => videoPromptOptions({
    id: endpoint, kind: 'video', promptFields: publicCapabilities(capabilityFor(endpoint)).inputs,
}, choice);

test('prompt options are model-specific, defaults leave old drafts alone and a single shot recovers its own setting', () => {
    for (const endpoint of [wan, hailuo, LITE]) assert.deepEqual(controlsFor(endpoint).inputs, {});
    const multi = changeVideoPromptOption(wan, null, 'shot_type', false);
    assert.deepEqual(controlsFor(wan, multi).inputs, { shot_type: 'multi', prompt_extend: true });
    assert.equal(controlsFor(wan, multi).switches.find(s => s.key === 'prompt_extend').disabled, true);
    assert.deepEqual(controlsFor(wan, changeVideoPromptOption(wan, multi, 'shot_type', true)).inputs, {});
    assert.deepEqual(controlsFor(LITE, multi).inputs, {});
    assert.deepEqual(controlsFor(hailuo, multi).switches.map(s => s.key), ['prompt_optimizer']);
    assert.deepEqual(controlsFor(LITE, multi).switches.map(s => s.key), ['translate_prompt']);
    assert.deepEqual(videoPromptOptions({ kind: 'image', promptFields: { prompt_extend: { type: 'bool' } } }, multi).switches, []);
});

for (const [resolution, price] of [['480p', 180], ['720p', 180], ['1080p', 270]]) {
    for (const seconds of [5, 10]) test('Wan 2.5 multiple shots at ' + resolution + ' ' + seconds + ' seconds', async t => {
        const g = gateway(t, 'wan-2.5-kie', wan, 180);
        const options = controlsFor(wan, changeVideoPromptOption(wan, null, 'shot_type', false)).inputs;
        const res = await g.post({ ...options, duration_seconds: seconds, resolution });
        assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
        assert.equal(g.debit().p_credits, price * seconds / 5);
        assert.equal(g.crun().input.shot_type, 'multi');
        assert.equal(g.crun().input.prompt_extend, true);
        assert.equal(g.crun().input.duration, seconds);
    });
}

for (const [id, endpoint, key, previous, base] of [
    ['veo-3.1-lite-kie', LITE, 'translate_prompt', true, 23],
    ['hailuo-02-kie', hailuo, 'prompt_optimizer', false, 47],
    ['wan-2.5-kie', wan, 'prompt_extend', false, 180],
]) test('changing ' + key + ' reaches only the chosen supplier and preserves the price', async t => {
    const g = gateway(t, id, endpoint, base);
    const options = controlsFor(endpoint, changeVideoPromptOption(endpoint, null, key, previous));
    const res = await g.post(options.inputs);
    assert.equal(res.status, 200, JSON.stringify(await res.clone().json()));
    assert.equal(g.debit().p_credits, base);
    assert.equal(g.crun().input[key], !previous);
    assert.equal(g.crun().input.prompt, 'A boat sails');
});

for (const [id, endpoint, inputs] of [
    ['veo-3.1-lite-kie', LITE, { shot_type: 'multi' }],
    ['veo-3.1-lite-kie', LITE, { translate_prompt: 'false' }],
    ['hailuo-02-kie', hailuo, { prompt_extend: true }],
    ['wan-2.5-kie', wan, { prompt_optimizer: true }],
    ['wan-2.5-kie', wan, { shot_type: 'multi', prompt_extend: false }],
    ['wan-2.5-kie', wan, { shot_type: 'other' }],
]) test(id + ' refuses ' + JSON.stringify(inputs) + ' before debit', async t => {
    const g = gateway(t, id, endpoint);
    assert.equal((await g.post(inputs)).status, 400);
    assert.equal(g.debit(), undefined);
    assert.equal(g.crun(), undefined);
});

const fourSeconds = { resolution: '4k', duration_seconds: 4, aspect_ratio: '16:9' };
test('only a four-second landscape text draft quotes the conditional 4K size', () => {
    const row = { id: 'veo-3.1-lite-kie', provider: 'crun', provider_endpoint: LITE, active: true,
        credits_5s: 23, modality: 'text-to-video', gated_flag: false };
    const plain = publicCapabilities(record);
    for (const change of [{active:false},{gated_flag:true},{credits_5s:24},{provider:'kie'},{provider_endpoint:'other'}]) {
        assert.equal(withLiteSize({ ...row, ...change }, plain), plain);
    }
    const model = { ...withLiteSize(row, plain), id: row.id, credits: 23, kind: 'video' };
    const draft = sizeForDraft(model, '4s', '16:9', false);
    assert.equal(unitPrice(draft, activeTierOf(draft, '4k'), 4), 113);
    for (const args of [['8s','16:9',false], ['6s','16:9',false], ['4s','9:16',false], ['4s','16:9',true]]) {
        assert.equal(activeTierOf(sizeForDraft(model, ...args), '4k').id, '720p');
    }
    assert.equal(activeTierOf(model, '4k').id, '720p');
});

test('a public 4K job keeps the user prompt, exact cost and ordinary access', async t => {
    const g = gateway(t);
    const r = await g.post(fourSeconds, { max_charge_credits: 113 });
    assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
    assert.equal(g.debit().p_credits, 113);
    assert.equal(g.debit().p_inputs.owner_proof, undefined);
    assert.deepEqual(g.crun().input, { prompt: 'A boat sails', duration: 4, resolution: '4k', aspect_ratio: '16:9' });
});
for (const [name, inputs, extras = {}] of [
    ['portrait', {aspect_ratio:'9:16'}], ['missing aspect', {aspect_ratio:undefined}],
    ['legacy', {duration_seconds:5}], ['six', {duration_seconds:6}], ['eight', {duration_seconds:8}],
    ['missing ceiling', {}, {max_charge_credits:undefined}], ['stale ceiling', {}, {max_charge_credits:112}],
    ['excess ceiling', {}, {max_charge_credits:114}], ['wrong price', {}, {confirmed_credits:23}],
    ['preset', {}, {preset:'old'}], ['missing key', {}, {idempotency_key:undefined}],
]) test('public 4K refuses ' + name + ' before debit', async t => {
    const g = gateway(t);
    const r = await g.post({ ...fourSeconds, ...inputs }, { max_charge_credits:113, ...extras });
    assert.ok(r.status >= 400);
    assert.equal(g.debit(), undefined);
    assert.equal(g.crun(), undefined);
});

function trialGateway(t, trial, { admin = true, staged = true, replay = false, price = trial.credits, model = trial.model } = {}) {
    const before = process.env.APP_RUNTIME_FLAGS;
    t.after(() => { if (before === undefined) delete process.env.APP_RUNTIME_FLAGS; else process.env.APP_RUNTIME_FLAGS = before; });
    process.env.APP_RUNTIME_FLAGS = JSON.stringify({ ownerProof: true });
    return gateway(t, trial.id, 'crun:' + model, price, { admin, staged, replay });
}
test('preview trials have one key and one exact price per model', () => {
    assert.equal(new Set(nativeTrials.map(x => x.order.idempotency_key)).size, 5);
    assert.deepEqual(nativeTrials.map(x => x.credits), [173,90,23,3,3]);
});
for (const trial of nativeTrials) {
    test('owner-only fixed request: ' + trial.id, async t => {
        const g = trialGateway(t,trial);
        const r = await proofRequest(trial.order);
        assert.equal(r.status,200,JSON.stringify(await r.clone().json()));
        assert.equal(g.debit().p_credits,trial.credits);
        assert.equal(g.debit().p_inputs.owner_proof,true);
        assert.equal(g.crun().model,trial.model);
        const input = g.crun().input;
        assert.equal(input.prompt,trial.order.inputs.prompt);
        assert.equal(input.resolution.toLowerCase(),trial.size.toLowerCase());
        assert.equal(input.aspect_ratio,trial.image ? '1:1' : '16:9');
        if (trial.image) assert.equal(input.n,1);
        else assert.equal(input.duration,5);
    });
    test('idempotent trial replay: ' + trial.id,async t => {
        const g = trialGateway(t,trial,{replay:true});
        assert.equal((await (await proofRequest(trial.order)).json()).job_id,JOB);
        assert.equal(g.crun(),undefined);
    });
}
for (const [name,options,change,headers] of [
    ['non-owner',{admin:false}], ['public row',{staged:false}], ['different endpoint',{model:'happywan-t2v'}],
    ['stale price',{price:172}], ['weaker session',{}, {}, {'x-veyrnox-auth-aal':'aal1'}],
    ['OAuth',{}, {}, {'x-veyrnox-auth-client-id':'client'}], ['another key',{}, {idempotency_key:'unrelated-key-v2'}],
    ['replaced prompt',{}, {inputs:{...nativeTrials[0].order.inputs,prompt:'Other'}}],
    ['missing ceiling',{}, {max_charge_credits:undefined}], ['replaced duration',{}, {inputs:{...nativeTrials[0].order.inputs,duration_seconds:45}}],
    ['added fields',{}, {references:[]}], ['wrong model',{}, {model_id:nativeTrials[1].id}],
]) test('trial rejects ' + name + ' before debit',async t => {
    const g=trialGateway(t,nativeTrials[0],options);
    const r=await proofRequest({...nativeTrials[0].order,...change},headers);
    assert.ok(r.status>=400);
    assert.equal(g.debit(),undefined);
    assert.equal(g.crun(),undefined);
});

test('owner sees staged offers only once and receives no private endpoint names',async()=>{
    const read=async(table,args)=>{
        if(table==='jobs'){
            assert.match(args.filter,/^user_id=eq\.owner&/);
            return [{idempotency_key:nativeTrials[0].order.idempotency_key}];
        }
        return nativeTrials.map((t,i)=>({id:t.id,provider:'crun',provider_endpoint:'crun:'+t.model,
            credits_5s:t.credits,active:i===1,gated_flag:true,modality:t.image?'text-to-image':'text-to-video'}));
    };
    const items=await availableTrials('owner',read,{});
    assert.deepEqual(items.map(x=>x.order),nativeTrials.slice(2).map(x=>x.order));
    assert.doesNotMatch(JSON.stringify(items),/crun:|openai\//);
});
