import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRequest, endpointKind, parseEndpoint } from '../packages/adapters/crun.js';
import { capabilityFor, checkInputs, publicCapabilities } from '../lib/modelCapabilities.js';
import { PROMPT_ROUTES, withRoutePromptLimit } from '../lib/promptRouteLimits.js';
import { FALLBACK_MODEL_ENDPOINTS } from '../lib/fallbackModelCapabilities.js';
import { MODELS } from '../app/veyrnox/_lib/tokens.js';
import { pinsCrunNegative } from '../lib/crunVideoTwins.js';

// Seedance 2.0 Photo on Crun (migration 0725), then Hailuo 02 and Wan 2.5 (migration 0727). One paid probe each, 2026-12-21.
const SEEDANCE = 'bytedance/seedance2-0-i2v';
const ID = 'seedance-2.0-photo-kie';
const CRUN = `crun:${SEEDANCE}`;
const KIE = 'market:bytedance/seedance-2';
const PICTURE = 'https://cdn.example.test/a.jpg';
const HAILUO = 'minimax/hailuo-02';
const WAN = 'wan/2-5-preview-t2v';
const sql727 = readFileSync('packages/db/schema/supabase/0727_crun_hailuo_wan_first.sql', 'utf8');
const MODELS_727 = [
  { id: 'hailuo-02-kie', kie: 'market:hailuo/02-text-to-video-standard', crun: `crun:${HAILUO}`, credits: 47, crunCredits: 30, cost: 0.1456, kieCost: 0.1500 },
  { id: 'wan-2.5-kie', kie: 'market:wan/2-5-text-to-video', crun: `crun:${WAN}`, credits: 180, crunCredits: 120, cost: 0.5825, kieCost: 0.3000 },
];
const sql = readFileSync('packages/db/schema/supabase/0725_crun_seedance_photo_first.sql', 'utf8');

test('Seedance Photo sends one picture at 720p with sound, 5 or 10 s, in the six ratios', () => {
  assert.deepEqual(buildRequest({ model: SEEDANCE }, { prompt: ' an ant on a leaf ', image_url: PICTURE }), {
    ok: true,
    body: { model: SEEDANCE, input: { prompt: 'an ant on a leaf', img_urls: [PICTURE], duration: 5, resolution: '720p', aspect_ratio: '16:9', audio: true } },
  });
  const ten = buildRequest({ model: SEEDANCE }, { prompt: 'abc', image_url: PICTURE, duration_seconds: 10, aspect_ratio: '9:16' });
  assert.equal(ten.body.input.duration, 10);
  assert.equal(ten.body.input.aspect_ratio, '9:16');
  for (const aspect of ['1:1', '4:3', '3:4', '16:9', '9:16', '21:9']) {
    assert.equal(buildRequest({ model: SEEDANCE }, { prompt: 'abc', image_url: PICTURE, aspect_ratio: aspect }).ok, true, aspect);
  }
});

test('Seedance Photo refuses a missing picture, two pictures, plain http, short prompts, other lengths and ratios', () => {
  const refused = (inputs) => buildRequest({ model: SEEDANCE }, inputs).error;
  assert.ok(refused({ prompt: 'abc' }));
  assert.ok(refused({ prompt: 'abc', image_url: [PICTURE, PICTURE] }));
  assert.ok(refused({ prompt: 'abc', image_url: 'http://cdn.example.test/a.jpg' }));
  assert.ok(refused({ prompt: 'ab', image_url: PICTURE }));
  assert.ok(refused({ prompt: 'abc', image_url: PICTURE, duration_seconds: 8 }));
  assert.ok(refused({ prompt: 'abc', image_url: PICTURE, aspect_ratio: '2:3' }));
  assert.ok(refused({ prompt: 'abc', image_url: PICTURE, video_url: PICTURE }));
});

test('the three endpoints parse as Crun video models', () => {
  for (const model of [SEEDANCE, HAILUO, WAN]) {
    assert.deepEqual(parseEndpoint(`crun:${model}`), { model });
    assert.equal(endpointKind(`crun:${model}`), 'video');
  }
});

test('the public picker is the same on Crun as on kie, so no page changes', () => {
  const capability = capabilityFor(CRUN);
  assert.ok(capability);
  for (const prompt of [undefined, 123, {}, []]) {
    assert.deepEqual(capability.validate({ prompt }), { ok: false, error: 'inputs_invalid:prompt' });
  }
  assert.deepEqual(
    publicCapabilities(withRoutePromptLimit(ID, capability)),
    publicCapabilities(withRoutePromptLimit(ID, capabilityFor(KIE))),
  );
  assert.deepEqual(PROMPT_ROUTES[ID], [CRUN, KIE]);
});

test('the fallback list names the Crun endpoint and the price stays 317', () => {
  assert.equal(FALLBACK_MODEL_ENDPOINTS[ID], CRUN);
  assert.equal(MODELS.find((m) => m.id === ID).credits, 317);
});

test('317 credits cover both routes at the 3,245 micro-dollar floor', () => {
  assert.equal(Math.round(143.43 / 206 * 10000) / 10000, 0.6963);
  assert.ok(0.6963 * 1e6 <= 317 * 3245);
  assert.ok(1.0250 * 1e6 <= 317 * 3245);
});

test('0725 records the probe on the Crun route and puts Crun first through the guarded reorder', () => {
  assert.ok(sql.includes('546f9009-006b-4c70-8309-4bb840358ebc'));
  assert.ok(sql.includes("SET parity_record = 'probe 2026-12-21 (owner): bytedance/seedance2-0-i2v, task 546f9009-006b-4c70-8309-4bb840358ebc"));
  assert.ok(sql.includes(`SELECT '${ID}', 'crun', '${CRUN}', 0.6963, 'per_second', 5,`));
  assert.ok(sql.includes("'standby', 'licensed_reseller'"));
  assert.match(sql, /ON CONFLICT \(model_id, supplier, endpoint\) DO NOTHING/);
  assert.match(sql, /public\.model_route_reorder\(/);
  assert.match(sql, /ORDER BY CASE supplier WHEN 'crun' THEN 0 ELSE 1 END, priority/);
  assert.match(sql, /IF NOT COALESCE\(\(res->>'ok'\)::boolean, false\)/);
  assert.doesNotMatch(sql, /\bDELETE\s+FROM\b/i);
});

test('0725 changes no price and touches only Seedance Photo', () => {
  assert.doesNotMatch(sql, /UPDATE public\.model_catalog/);
  assert.doesNotMatch(sql, /SET credits_5s/);
  assert.ok(sql.includes('credits_5s = 317'));
  const code = sql.split('\n').filter((line) => !line.trimStart().startsWith('--')).join('\n');
  assert.doesNotMatch(code, /hailuo|wan-2\.5|wan\//i);
});

test('0725 asserts each step and runs in one transaction', () => {
  assert.match(sql, /^BEGIN;$/m);
  assert.match(sql, /^COMMIT;$/m);
  assert.match(sql, /GET DIAGNOSTICS affected = ROW_COUNT/);
  assert.match(sql, /IF affected <> 2 THEN/);
  assert.ok(sql.includes("priority = 2 AND supplier = 'kie' AND endpoint = 'market:bytedance/seedance-2' AND cost_per_unit = 1.0250"));
});

test('Hailuo 02 sends 6 or 10 s at 768P with the optimiser off, and takes no picture, shape or other length', () => {
  assert.deepEqual(buildRequest({ model: HAILUO }, { prompt: 'a red boat', duration_seconds: 5 }), {
    ok: true,
    body: { model: HAILUO, input: { prompt: 'a red boat', duration: 6, resolution: '768P', prompt_optimizer: false } },
  });
  assert.equal(buildRequest({ model: HAILUO }, { prompt: 'a red boat', duration_seconds: 10 }).body.input.duration, 10);
  assert.ok(buildRequest({ model: HAILUO }, { prompt: 'a red boat', duration_seconds: 15 }).error);
  assert.ok(buildRequest({ model: HAILUO }, { prompt: 'a red boat', image_url: PICTURE }).error);
  assert.ok(buildRequest({ model: HAILUO }, { prompt: 'a red boat', aspect_ratio: '16:9' }).error);
  assert.ok(buildRequest({ model: HAILUO }, { prompt: 'x'.repeat(1501) }).error);
});

test('Wan 2.5 sends 720P single shot with prompt extension off, 5 or 10 s, five ratios', () => {
  assert.deepEqual(buildRequest({ model: WAN }, { prompt: 'a red boat', aspect_ratio: '9:16', duration_seconds: 10 }), {
    ok: true,
    body: { model: WAN, input: { prompt: 'a red boat', duration: 10, resolution: '720P', aspect_ratio: '9:16', prompt_extend: false, shot_type: 'single' } },
  });
  assert.equal(buildRequest({ model: WAN }, { prompt: 'a red boat' }).body.input.aspect_ratio, '16:9');
  for (const aspect_ratio of ['4:3', '3:4']) {
    const inputs = { prompt: 'a red boat', aspect_ratio };
    assert.equal(buildRequest({ model: WAN }, inputs).body.input.aspect_ratio, aspect_ratio);
    assert.equal(checkInputs(capabilityFor('market:wan/2-5-text-to-video'), inputs).ok, false);
  }
  assert.ok(buildRequest({ model: WAN }, { prompt: 'a red boat', aspect_ratio: '21:9' }).error);
  assert.ok(buildRequest({ model: WAN }, { prompt: 'a red boat', duration_seconds: 8 }).error);
  assert.ok(buildRequest({ model: WAN }, { prompt: 'a red boat', image_url: PICTURE }).error);
  assert.ok(buildRequest({ model: WAN }, { prompt: 'x'.repeat(1501) }).error);
});

test('Hailuo and Wan keep shared controls and expose extra Wan sizes and ratios on Crun', () => {
  for (const { id, kie, crun, credits } of MODELS_727) {
    assert.ok(capabilityFor(crun), crun);
    const offered = publicCapabilities(withRoutePromptLimit(id, capabilityFor(crun)));
    if (id === 'wan-2.5-kie') {
      assert.deepEqual(offered.resolutionTiers.options.map(row => [row.id, row.multiplier]),
        [['480p', 1], ['720p', 1], ['1080p', 1.5]]);
      assert.deepEqual(offered.inputs.prompt_extend, { type: 'bool' });
      assert.deepEqual(offered.inputs.shot_type, { type: 'enum', values: ['single', 'multi'] });
      delete offered.inputs.shot_type;
      delete offered.inputs.prompt_extend;
      delete offered.resolutionTiers;
      assert.deepEqual(offered.inputs.aspect_ratio.values, ['16:9', '9:16', '1:1', '4:3', '3:4']);
      offered.inputs.aspect_ratio.values = offered.inputs.aspect_ratio.values.slice(0, 3);
      assert.deepEqual(offered.inputs.negative_prompt, { type: 'string', max: 500 });
      if (!publicCapabilities(capabilityFor(kie)).inputs.negative_prompt) delete offered.inputs.negative_prompt;
    } else {
      assert.deepEqual(offered.lengths, [5, 10]);
      assert.deepEqual(offered.presentation.durationByOption, { 5: '6', 10: '10' });
      assert.deepEqual(offered.inputs.prompt_optimizer, { type: 'bool' });
      delete offered.inputs.prompt_optimizer;
      offered.lengths = [5];
      delete offered.presentation.durationByOption[10];
    }
    assert.deepEqual(offered, publicCapabilities(withRoutePromptLimit(id, capabilityFor(kie))), id);
    assert.deepEqual(PROMPT_ROUTES[id], [crun, kie], id);
    assert.equal(FALLBACK_MODEL_ENDPOINTS[id], crun, id);
    assert.equal(MODELS.find((m) => m.id === id).credits, credits, id);
  }
});

test('prices: Wan is ceil(120 x 1.5) = 180; Hailuo 47 and Wan 180 cover both routes at the 3,245 micro-dollar floor', () => {
  assert.equal(Math.ceil(120 * 1.5), 180);
  for (const { id, credits, crunCredits, cost, kieCost } of MODELS_727) {
    assert.equal(Math.round(crunCredits / 206 * 10000) / 10000, cost, id);
    assert.ok(cost * 1e6 <= credits * 3245, `${id} Crun cost over the floor`);
    assert.ok(kieCost * 1e6 <= credits * 3245, `${id} kie cost over the floor`);
  }
  assert.ok(0.5825 * 1e6 > 93 * 3245, 'the old Wan price sits under Crun');
});

test('0727 records each probe on its Crun route and puts Crun first through the guarded reorder', () => {
  for (const task of ['0a8eccfa-e695-42bb-adef-bcc2dc6056ae', 'e10f8672-7535-4dfe-a432-52cae13ef4ad']) {
    assert.match(sql727, new RegExp(`parity_record = 'probe 2026-12-21 \\(owner\\): [^']*${task}`));
  }
  for (const { id, crun, cost } of MODELS_727) assert.ok(sql727.includes(`('${id}', '${crun}', ${cost.toFixed(4)}, `), id);
  assert.match(sql727, /ON CONFLICT \(model_id, supplier, endpoint\) DO NOTHING/);
  assert.match(sql727, /ORDER BY CASE supplier WHEN 'crun' THEN 0 ELSE 1 END, priority/);
  assert.match(sql727, /IF NOT COALESCE\(\(res->>'ok'\)::boolean, false\)/);
  assert.match(sql727, /IF total <> 2 THEN/);
  assert.match(sql727, /IF affected <> 4 THEN/);
  assert.match(sql727, /^BEGIN;$/m);
  assert.match(sql727, /^COMMIT;$/m);
  assert.doesNotMatch(sql727, /\bDELETE\s+FROM\b|\bTRUNCATE\b|\bDROP\s+(TABLE|FUNCTION|CONSTRAINT)\b/i);
  const code = sql727.split('\n').filter((line) => !line.trimStart().startsWith('--')).join('\n');
  assert.doesNotMatch(code, /seedance-2\.0-photo/, 'Seedance Photo is 0725');
});

test('0727 raises Wan to 180 before the reorder and changes no other price', () => {
  const raise = sql727.indexOf('SET credits_5s = 180');
  assert.ok(raise > 0 && raise < sql727.indexOf('public.model_route_reorder('));
  assert.match(sql727, /WHERE id = 'wan-2\.5-kie' AND active AND credits_5s IN \(93, 180\)/);
  assert.equal(sql727.match(/SET credits_5s/g).length, 1);
  assert.equal(sql727.match(/UPDATE public\.model_catalog/g).length, 1);
  assert.match(sql727, /credits_5s = 47\)/);
});

test('0727 documents the Worker-first order and keeps queued kie Music Video orders on kie', () => {
  assert.match(sql727, /ORDER: deploy the Worker with this PR FIRST, then apply this migration/);
  assert.ok(sql727.indexOf("('hailuo-02-kie','crun','crun:minimax/hailuo-02',6,'768p',1500,'assembly','per_second')") > 0);
  assert.ok(sql727.indexOf("('wan-2.5-kie','crun','crun:wan/2-5-preview-t2v',5,'720p',800,'assembly','per_second')") > 0);
  assert.match(sql727, /CREATE OR REPLACE FUNCTION private\.mv727_kie_shots\(\)/);
  assert.match(sql727, /CASE WHEN q\.supplier='kie' THEN private\.mv727_kie_payload\(/);
  assert.match(sql727, /REVOKE ALL ON FUNCTION public\.music_video_submit\(text,uuid,text\) FROM PUBLIC,anon,authenticated,service_role;\nGRANT EXECUTE ON FUNCTION public\.music_video_submit\(text,uuid,text\) TO service_role;/);
  assert.match(sql727, /pg_advisory_xact_lock\(716, 716\)/);
});

test('0727 copies the 0716 submit and claim bodies with only the two named changes', () => {
  const v716 = readFileSync('packages/db/schema/supabase/0716_music_video_models.sql', 'utf8');
  const body = (text, name) => {
    const start = text.indexOf(`CREATE OR REPLACE FUNCTION ${name}(`);
    return text.slice(start, text.indexOf('END $function$;', start));
  };
  const guard = "\n -- 0727: a quote for terms no longer sold (a kie Hailuo or Wan quote from before 0727) must be quoted again.\n IF NOT EXISTS(SELECT FROM private.mv716_models() m WHERE (m.model,m.supplier,m.endpoint)=(q.shot_model_id,q.supplier,q.shot_endpoint)) THEN RETURN jsonb_build_object('ok',false,'code','PRICE_CHANGED'); END IF;";
  assert.equal(body(sql727, 'public.music_video_submit').replace(guard, ''), body(v716, 'public.music_video_submit'));
  const compare = "d.payload=private.mv716_payload(q.shot_model_id,q.aspect,q.look,q.shot_prompts->>(s.ordinal-1)))";
  assert.equal(
    body(sql727, 'private.mv716_claim').replace(/d\.payload=CASE WHEN[\s\S]*? END\)/, compare),
    body(v716, 'private.mv716_claim'));
  // mv716_price: only the redo unit changes (PASS 1/2, Security L-1 / QA L-2).
  const price = (text) => {
    const start = text.indexOf('CREATE OR REPLACE FUNCTION private.mv716_price(');
    return text.slice(start, text.indexOf('\n$fn$;', start));
  };
  const redo = /  -- 0727: a redo keeps[\s\S]*?\n  unit:=CASE WHEN oldq\.supplier IS DISTINCT FROM spec\.supplier THEN GREATEST\(oldq\.shot_credits,unit\) ELSE oldq\.shot_credits END;/;
  assert.match(price(sql727), redo);
  assert.equal(price(sql727).replace(redo, '  unit:=oldq.shot_credits;'), price(v716));
  assert.ok(sql727.indexOf('FUNCTION private.mv716_price(') > sql727.indexOf('FUNCTION private.mv716_models()'));
  assert.match(sql727, /'private\.mv716_price\(text,text,integer,uuid,uuid\)'/);
});

test('Wan 2.5 on Crun sends the negative prompt as typed, up to 500 characters, and omits a blank one', () => {
  const wan = capabilityFor(`crun:${WAN}`);
  const typed = '  low quality, blurry  ';
  const longest = 'n'.repeat(500);
  for (const negative_prompt of [typed, longest]) {
    const inputs = { prompt: 'a red boat', negative_prompt };
    assert.equal(buildRequest({ model: WAN }, inputs).body.input.negative_prompt, negative_prompt);
    assert.deepEqual(checkInputs(wan, inputs), { ok: true });
  }
  for (const negative_prompt of [undefined, '', '   ']) {
    const sent = buildRequest({ model: WAN }, { prompt: 'a red boat', negative_prompt });
    assert.equal(sent.ok, true);
    assert.equal(Object.hasOwn(sent.body.input, 'negative_prompt'), false);
  }
});

test('Wan 2.5 on Crun refuses a negative prompt it cannot send whole, before any paid call', () => {
  const wan = capabilityFor(`crun:${WAN}`);
  for (const negative_prompt of ['n'.repeat(501), 123, null, true, {}, ['low quality']]) {
    const inputs = { prompt: 'a red boat', negative_prompt };
    assert.equal(buildRequest({ model: WAN }, inputs).error, 'inputs_invalid:negative_prompt');
    assert.deepEqual(checkInputs(wan, inputs), { ok: false, error: 'inputs_invalid:negative_prompt' });
  }
  assert.ok(buildRequest({ model: SEEDANCE }, { prompt: 'abc', image_url: PICTURE, negative_prompt: 'blurry' }).error);
  assert.ok(buildRequest({ model: HAILUO }, { prompt: 'abc', negative_prompt: 'blurry' }).error);
});

test('the public contract offers the negative prompt on Crun Wan only, at 500 characters', () => {
  assert.deepEqual(publicCapabilities(capabilityFor(`crun:${WAN}`)).inputs.negative_prompt, { type: 'string', max: 500 });
  for (const endpoint of [CRUN, `crun:${HAILUO}`]) {
    assert.equal(publicCapabilities(capabilityFor(endpoint)).inputs.negative_prompt, undefined, endpoint);
  }
});

test('a Wan job with a negative prompt never fails over to a backup that could drop it', () => {
  const wan = capabilityFor(`crun:${WAN}`);
  assert.equal(pinsCrunNegative(wan, { prompt: 'a red boat', negative_prompt: 'blurry' }), true);
  assert.equal(pinsCrunNegative(wan, { prompt: 'a red boat', negative_prompt: 123 }), true);
  for (const negative_prompt of [undefined, '', '   ']) {
    assert.equal(pinsCrunNegative(wan, { prompt: 'a red boat', negative_prompt }), false);
  }
  for (const endpoint of [CRUN, `crun:${HAILUO}`, 'market:wan/2-5-text-to-video']) {
    assert.equal(pinsCrunNegative(capabilityFor(endpoint), { prompt: 'a red boat', negative_prompt: 'blurry' }), false, endpoint);
  }
  assert.match(readFileSync('lib/generationProviderSubmit.js', 'utf8'), /&& !pinsCrunNegative\(record, modelInputs\),/);
});

test('0727 is applied only after the landing film is rendered again with Wan at 180', () => {
  assert.match(sql727, /ORDER: deploy the Worker with this PR FIRST, then apply this migration, and only after the landing film has been\n-- rendered again on the Mac with Wan at 180/);
  // The re-render is done: the note is gone, the film prices Wan at 180, and
  // tests/landingFilm.test.mjs ties renderedFrom to the current source hash.
  assert.doesNotMatch(readFileSync('app/veyrnox/_lib/film.js', 'utf8'), /RENDER PENDING/);
  assert.match(readFileSync('scripts/landing-film/prices.js', 'utf8'), /row\('wan-2\.5-kie', 'Wan 2\.5', 180\)/);
});
