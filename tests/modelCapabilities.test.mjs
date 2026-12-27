import test from 'node:test';
import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';
import { REGISTRY, capabilityFor, lengthsFor, declaredInputs, checkInputs, checkSource, expandCanvas, shapePayload, publicCapabilities } from '../lib/modelCapabilities.js';
import { MODELS } from '../app/veyrnox/_lib/tokens.js';
import { FALLBACK_MODEL_ENDPOINTS, fallbackCapabilitiesFor } from '../lib/fallbackModelCapabilities.js';
import { VEO_3_1_PROMPT_MAX } from '../lib/generationPromptLimits.js';
import { withRoutePromptLimit } from '../lib/promptRouteLimits.js';

// Payloads the pre-registry builder (lib/providerDuration.js, removed in
// step 2) produced for every fal row, captured just before it was deleted.
const SNAPSHOT = JSON.parse(readFileSync(new URL('./fixtures/capability-payloads.json', import.meta.url), 'utf8'));
import * as kie from '../packages/adapters/kie.js';
import * as openrouter from '../packages/adapters/openrouter.js';

// Every provider_endpoint in production's model_catalog on 2026-09-22, plus the
// kie twins staged inactive by migration 0105 (a row with no record can never
// be listed or bought, so the record ships before the row is switched on).
const CATALOG = [
    // Provider contracts ship before catalogue setup. No public offer or spending route.
    'crun:happywan-prime-t2v', 'crun:muse-video-2-t2v', 'crun:kling/4-5-preview-t2v',
    'crun:openai/gpt-image-2-5', 'crun:openai/gpt-image-2-6',
    'crun:bytedance/seedance2-5-r2v:edit', 'crun:bytedance/seedance2-5-r2v:extend',
    'crun:qwen3-tts/speech-synthesis',
    // Own-voice cloning, staged inactive by migration 0732 (ADR-0404).
    'crun:qwen3-tts/voice-cloning',
    // Swap offers ship inactive (ADR-0329).
    'fal-ai/minimax-h3-max-recast', 'crun:wan/2-2-animate-replace',
    'bytedance/seedance-2.0/reference-to-video', 'market:bytedance/seedance-2',
    'fal-ai/kling-video/o1/video-to-video/reference',
    // ADR-0342 candidates staged inactive by migration 0520.
    'market:kling-3.0/video-std', 'market:bytedance/seedance-2-mini',
    'market:wan/2-6-flash-image-to-video', 'market:seedream/5-flash-text-to-image',
    'fal-ai/ace-step', 'fal-ai/ace-step-1.5', 'crun:suno/music-generate', 'crun:suno/sounds-generate',
    'fal-ai/elevenlabs/sound-effects/v2', 'fal-ai/inworld-tts',
    'fal-ai/flux-2-pro', 'fal-ai/bytedance/seedream/v4/text-to-image', 'fal-ai/nano-banana',
    'fal-ai/kling-video/v2.6/pro/text-to-video', 'fal-ai/minimax/hailuo-02/standard/text-to-video',
    'fal-ai/wan-25-preview/text-to-video', 'fal-ai/veo3.1/fast', 'fal-ai/veo3.1',
    'fal-ai/kling-video/v3/pro/image-to-video', 'fal-ai/nano-banana-pro', 'fal-ai/nano-banana-pro/edit',
    // Kling 3.0 Standard image-to-video, staged inactive by migration 0556 (ADR-0350).
    'fal-ai/kling-video/v3/standard/image-to-video',
    'fal-ai/elevenlabs/tts/turbo-v2.5', 'fal-ai/minimax/speech-2.6-hd', 'fal-ai/mmaudio-v2/text-to-audio', 'fal-ai/bria/background/remove',
    'fal-ai/topaz/upscale/image', 'fal-ai/bria/expand', 'fal-ai/latentsync', 'fal-ai/kling-video/ai-avatar/v2/standard',
    'fal-ai/mmaudio-v2', 'fal-ai/topaz/upscale/video',
    'fal-ai/elevenlabs/text-to-dialogue/eleven-v3',
    'market:elevenlabs/text-to-dialogue-v3', 'market:flux-2/pro-text-to-image',
    'market:kling-3.0/video', 'veo:veo3_lite', 'veo:veo3_fast', 'veo:veo3', 'market:google/nano-banana',
    'market:wan/2-5-text-to-video', 'market:kling-2.6/text-to-video', 'market:nano-banana-pro',
    'market:hailuo/02-text-to-video-standard', 'market:seedream/4.5-text-to-image', 'market:elevenlabs/text-to-speech-turbo-2-5',
    'grsai:nano-banana-pro', 'grsai:nano-banana-pro-edit', 'grsai:nano-banana-2-lite',
    'bytedance/seedance-2.0-fast', 'auto-short:v1', 'auto-short:story', 'clip-edit:v1', 'video-agent:v1',
    // BytePlus ModelArk rows staged inactive by migration 0145 (ADR-0058).
    'byteplus:seedance-2.0-fast', 'byteplus:seedance-2.0-mini', 'byteplus:seedance-2.0',
    'byteplus:seedance-2.5', 'byteplus:seedance-1.0-pro-fast',
    // Crun text-to-video routes, standby since migration 0369 (ADR-0256): the records ship before any route is active.
    'crun:google/veo3-1-lite-t2v', 'crun:google/veo3-1-fast-t2v', 'crun:google/veo3-1-t2v', 'crun:bytedance/seedance2-0-fast-t2v',
    // MAGI-2 text to video, staged inactive by migration 0668.
    'crun:sandai/magi-2-t2v', 'crun:happywan-t2v',
    // Seedance 2.0 Photo, Hailuo 02 and Wan 2.5 on Crun, first route from migrations 0725 (Seedance) and 0727 (Hailuo, Wan).
    'crun:bytedance/seedance2-0-i2v', 'crun:minimax/hailuo-02', 'crun:wan/2-5-preview-t2v',
    // Crun text-to-image, added with the image adapter (ADR-0256).
    'crun:google/nano-banana', 'crun:google/nano-banana-pro', 'crun:google/nano-banana-pro-edit',
    // Nano Banana 3, staged inactive by migration 0736.
    'crun:google/nano-banana-3', 'crun:google/nano-banana-3-edit',
    'crun:bytedance/seedance2-6-flash-t2v', 'crun:bytedance/seedance2-6-flash-i2v',
    'crun:qwen3-tts/voice-design', 'crun:bytedance/seedream-4',
    // Crun Kling, staged standby (2026-11-03).
    'crun:kling/v3', 'crun:kling/v3-std', 'crun:kling/v2-6', 'crun:kling/o1-r2v', 'crun:kling/o1-r2v-1080', 'crun:kling/v3-omni-r2v', 'crun:kling/v4-r2v', 'crun:kling/o1-r2v-ref', 'crun:image-background-remove', 'crun:image-upscale', 'crun:image-upscale-pro',
    // Private dispatch rows for the customer-facing template catalogue (0622).
    'crun:kling/template', 'crun:bytedance/template', 'crun:vidu/template',
    // Crun first for FLUX.2 Pro and Kling Avatar (0581).
    'crun:flux-2-pro', 'crun:flux-2-pro-no-seed', 'crun:kling/avatar',
    // Staged on no route until a paid audio-on proof (ADR-0256 amendment 2026-11-22).
    'crun:bytedance/seedance2-0-r2v',
    'higgsfield:kling-video/v3.0/pro/image-to-video', 'higgsfield:kling-video/v2.6/pro/text-to-video',
    // Qwen 3 TTS Voice Design, staged inactive by migration 0235.
    'fal-ai/qwen-3-tts/voice-design/1.7b', 'fal-ai/demucs',
    // Face Filters A1-A5, staged inactive by migration 0356.
    'fal-ai/image-editing/retouch', 'fal-ai/image-editing/face-enhancement', 'fal-ai/iclight-v2',
    'fal-ai/image-apps-v2/makeup-application', 'fal-ai/image-apps-v2/age-modify',
    // Costumes (A9), staged inactive by migration 0445.
    'fal-ai/nano-banana/edit',
    // Zero-shot voice cloning through the existing fal provider.
    'fal-ai/zonos2',
];

// Endpoints the pre-registry snapshot does not cover: corrected on purpose
// (Kling 3.0), or added after the old builder was deleted.
const CORRECTED = new Set(['fal-ai/kling-video/v3/standard/image-to-video', 'fal-ai/minimax-h3-max-recast', 'bytedance/seedance-2.0/reference-to-video', 'fal-ai/kling-video/o1/video-to-video/reference', 'fal-ai/flux-2-pro', 'fal-ai/kling-video/v3/pro/image-to-video', 'fal-ai/nano-banana-pro', 'fal-ai/nano-banana-pro/edit',
    'fal-ai/ace-step', 'fal-ai/elevenlabs/tts/turbo-v2.5', 'fal-ai/minimax/speech-2.6-hd', 'fal-ai/mmaudio-v2/text-to-audio', 'fal-ai/bria/background/remove',
    'fal-ai/topaz/upscale/image', 'fal-ai/bria/expand', 'fal-ai/latentsync', 'fal-ai/kling-video/ai-avatar/v2/standard',
    'fal-ai/mmaudio-v2', 'fal-ai/topaz/upscale/video',
    'fal-ai/elevenlabs/text-to-dialogue/eleven-v3', 'fal-ai/qwen-3-tts/voice-design/1.7b', 'fal-ai/demucs',
    'fal-ai/image-editing/retouch', 'fal-ai/image-editing/face-enhancement', 'fal-ai/iclight-v2',
    'fal-ai/image-apps-v2/makeup-application', 'fal-ai/image-apps-v2/age-modify', 'fal-ai/nano-banana/edit', 'fal-ai/zonos2']);

/** Every valid combination of a record's inputs: all declared keys, each enum value, each length. */
function fixtures(record) {
    const base = {};
    for (const [key, rule] of Object.entries(record.inputs)) {
        if (rule.type === 'string') base[key] = `${key} text`;
        if (rule.type === 'int') base[key] = 42;
        if (rule.type === 'enum') base[key] = rule.values[0];
    }
    const out = [];
    const enums = Object.entries(record.inputs).filter(([, r]) => r.type === 'enum');
    const variants = enums.length ? enums[0][1].values.map((v) => ({ ...base, [enums[0][0]]: v })) : [base];
    for (const v of variants) {
        for (const seconds of lengthsFor(record)) out.push(record.kind === 'video' ? { ...v, duration_seconds: seconds } : v);
    }
    out.push({ prompt: 'prompt only' });
    return out;
}

test('every catalog endpoint has a record, and unknown endpoints have none', () => {
    for (const ep of CATALOG) assert.ok(capabilityFor(ep), ep);
    assert.equal(capabilityFor('fal-ai/something-new'), null);
    assert.equal(capabilityFor(''), null);
    assert.equal(capabilityFor('toString'), null, 'prototype keys are not records');
    assert.deepEqual(Object.keys(REGISTRY).sort(), [...CATALOG].sort(), 'no stray records');
});

test('fal payloads are identical to the pre-registry builder for every captured case', () => {
    const falEndpoints = Object.entries(REGISTRY).filter(([ep, r]) => r.provider === 'fal' && !CORRECTED.has(ep)).map(([ep]) => ep);
    const unchangedSnapshots = Object.entries(SNAPSHOT).filter(([ep]) => !CORRECTED.has(ep));
    assert.deepEqual(unchangedSnapshots.map(([ep]) => ep).sort(), falEndpoints.sort(), 'snapshot covers every unchanged fal row');
    for (const [ep, cases] of unchangedSnapshots) {
        const record = capabilityFor(ep);
        for (const { inputs, payload } of cases) {
            assert.deepEqual(checkInputs(record, inputs), { ok: true }, `${ep} ${JSON.stringify(inputs)}`);
            assert.deepEqual(shapePayload(record, inputs), payload, `${ep} ${JSON.stringify(inputs)}`);
        }
    }
});

test('each fal video row buys the lengths it sold before the registry', () => {
    const expected = {
        'fal-ai/kling-video/v2.6/pro/text-to-video': [5, 10],
        'fal-ai/wan-25-preview/text-to-video': [5, 10],
        'fal-ai/kling-video/v3/pro/image-to-video': [5, 10],
        'fal-ai/minimax/hailuo-02/standard/text-to-video': [5],
        'fal-ai/veo3.1/fast': [5],
        'fal-ai/veo3.1': [5],
    };
    for (const [ep, lengths] of Object.entries(expected)) assert.deepEqual(lengthsFor(capabilityFor(ep)), lengths, ep);
    for (const [ep, record] of Object.entries(REGISTRY)) if (record.kind !== 'video') assert.deepEqual(lengthsFor(record), [5], ep);
    // Refusals the old builder made before the debit, still made.
    assert.equal(checkInputs(capabilityFor('fal-ai/minimax/hailuo-02/standard/text-to-video'), { prompt: 'p', duration_seconds: 10 }).ok, false);
    assert.equal(checkInputs(capabilityFor('fal-ai/wan-25-preview/text-to-video'), { prompt: 'p', aspect_ratio: '4:3' }).ok, false);
    assert.equal(checkInputs(capabilityFor('fal-ai/veo3.1/fast'), { prompt: 'p', aspect_ratio: '1:1' }).ok, false);
});

test('kie and OpenRouter records accept exactly what their adapters build', () => {
    for (const [ep, record] of Object.entries(REGISTRY)) {
        if (!['kie', 'openrouter'].includes(record.provider)) continue;
        const build = (inputs) => (record.provider === 'kie'
            ? kie.buildRequest(kie.parseEndpoint(ep), inputs)
            : openrouter.buildRequest(ep, inputs));
        for (const aspect of ['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '5:4', '4:5', '21:9']) {
            const inputs = { prompt: 'p', aspect_ratio: aspect };
            assert.equal(checkInputs(record, inputs).ok, build(inputs).ok, `${ep} ${aspect}`);
        }
        // Image adapters ignore a length; the record refuses one (see below).
        for (const seconds of record.kind === 'video' ? [5, 10] : [5]) {
            const inputs = { prompt: 'p', duration_seconds: seconds };
            assert.equal(checkInputs(record, inputs).ok, build(inputs).ok, `${ep} ${seconds}s`);
        }
    }
});

test('Kie video provider prompt caps reject before debit', () => {
    for (const [endpoint, max] of [
        ['market:wan/2-5-text-to-video', 800],
        ['market:kling-2.6/text-to-video', 2500],
        ['market:hailuo/02-text-to-video-standard', 1500],
    ]) {
        const record = capabilityFor(endpoint);
        assert.deepEqual(checkInputs(record, { prompt: 'x'.repeat(max) }), { ok: true }, endpoint);
        assert.deepEqual(checkInputs(record, { prompt: 'x'.repeat(max + 1) }), { ok: false, error: 'inputs_invalid:prompt' }, endpoint);
    }
});

test('Kling 3.0 i2v record carries the corrected fal contract', () => {
    const record = capabilityFor('fal-ai/kling-video/v3/pro/image-to-video');
    assert.deepEqual(checkInputs(record, { prompt: 'p' }), { ok: false, error: 'inputs_invalid:image_url' });
    assert.deepEqual(
        shapePayload(record, { prompt: 'p', image_url: 'https://r2.example/a.png', duration_seconds: 10 }),
        { prompt: 'p', start_image_url: 'https://r2.example/a.png', duration: '10', generate_audio: false },
    );
    assert.deepEqual(shapePayload(record, { prompt: 'p', image_url: 'https://r2.example/start.png', endImage_url: 'https://r2.example/end.png', duration_seconds: 5 }),
        { prompt: 'p', start_image_url: 'https://r2.example/start.png', end_image_url: 'https://r2.example/end.png', duration: '5', generate_audio: false });
    assert.deepEqual(publicCapabilities(record).media, { image: { required: true, maxFiles: 1, kind: 'image', label: 'Start frame' }, endImage: { required: false, maxFiles: 1, kind: 'image', label: 'End frame' } });
});

test('undeclared keys are dropped by the gateway, and refused if they reach the check', () => {
    // The create page sends aspect_ratio to every model; audio takes none.
    const sfx = capabilityFor('fal-ai/elevenlabs/sound-effects/v2');
    assert.deepEqual(declaredInputs(sfx, { prompt: 'rain', aspect_ratio: '16:9', seed: 3 }), { prompt: 'rain' });
    const hailuoInputs = declaredInputs(capabilityFor('fal-ai/minimax/hailuo-02/standard/text-to-video'),
        { prompt: 'p', aspect_ratio: '16:9', duration_seconds: 5, image_url: 'https://x/y.png' });
    assert.deepEqual(hailuoInputs, { prompt: 'p', duration_seconds: 5 });
    // Media keys survive only where the model has that slot.
    assert.deepEqual(declaredInputs(capabilityFor('fal-ai/kling-video/v3/pro/image-to-video'), { prompt: 'p', image_url: 'https://r2/a.png' }),
        { prompt: 'p', image_url: 'https://r2/a.png' });
    const wan = capabilityFor('fal-ai/wan-25-preview/text-to-video');
    assert.deepEqual(checkInputs(wan, { prompt: 'p', image_url: 'https://x/y.png' }), { ok: false, error: 'inputs_key_not_allowed:image_url' });
    const hailuo = capabilityFor('fal-ai/minimax/hailuo-02/standard/text-to-video');
    assert.deepEqual(checkInputs(hailuo, { prompt: 'p', aspect_ratio: '16:9' }), { ok: false, error: 'inputs_key_not_allowed:aspect_ratio' });
    assert.deepEqual(checkInputs(hailuo, { prompt: '  ' }), { ok: false, error: 'inputs_invalid:prompt' });
    // An image priced per output cannot be sold a 10s length, even where the
    // adapter would ignore it.
    const nanoKie = capabilityFor('market:google/nano-banana');
    assert.deepEqual(checkInputs(nanoKie, { prompt: 'p', duration_seconds: 10 }), { ok: false, error: 'duration_not_supported' });
});

test('declared inputs never write attacker-controlled property names', () => {
    const record = capabilityFor('fal-ai/minimax/hailuo-02/standard/text-to-video');
    const supplied = Object.create(null);
    supplied.prompt = 'safe';
    supplied.__proto__ = { polluted: true };
    supplied.constructor = 'poison';
    const declared = declaredInputs(record, supplied);
    assert.deepEqual(declared, { prompt: 'safe' });
    assert.equal({}.polluted, undefined);
});

test('the public view carries no provider field names or editable pins', () => {
    for (const [ep, record] of Object.entries(REGISTRY)) {
        const view = JSON.stringify(publicCapabilities(record));
        for (const secret of [ep, ...Object.keys(record.fixed), ...Object.keys(record.assumes),
            ...Object.values(record.rename), ...Object.values(record.media).map((m) => m.field)]) {
            if (secret === 'prompt' || secret === 'aspect_ratio' || secret === 'seed' || secret === 'negative_prompt') continue;
            assert.ok(!view.includes(`"${secret}"`), `${ep} leaks ${secret}`);
        }
    }
    assert.deepEqual(publicCapabilities(capabilityFor('fal-ai/veo3.1/fast')), {
        kind: 'video', lengths: [5],
        inputs: { prompt: { type: 'string', max: VEO_3_1_PROMPT_MAX }, negative_prompt: { type: 'string', max: 2000 }, seed: { type: 'int', min: 0, max: 2147483647 },
            aspect_ratio: { type: 'enum', values: ['16:9', '9:16'] } },
        media: {},
        presentation: { resolutionLabel: '720p', audioIncluded: true, fixedDurationLabel: '4s' },
        resolutionTiers: { base: '720p', options: [{ id: '720p', multiplier: 1 }, { id: '1080p', multiplier: 1 }, { id: '4k', multiplier: 2.34 }] },
    });
});

test('the public output presentation describes the priced tier without exposing provider controls', () => {
    assert.deepEqual(publicCapabilities(capabilityFor('market:wan/2-5-text-to-video')).presentation, {
        resolutionLabel: '720p', durationByOption: { 5: '5', 10: '10' },
    });
    assert.deepEqual(publicCapabilities(capabilityFor('market:kling-2.6/text-to-video')).presentation, {
        audioIncluded: false, durationByOption: { 5: '5', 10: '10' },
    });
    assert.deepEqual(publicCapabilities(capabilityFor('fal-ai/ace-step')).inputs.duration,
        { type: 'int', min: 5, max: 60, default: 60 });
});

test('the tokens.js fallback offers the lengths the live catalog does', () => {
    // /api/catalog publishes lengthsFor(record); if the fallback drifts, the
    // create page offers a length the gateway refuses.
    const endpointById = {
        'wan-2.5-kie': 'market:wan/2-5-text-to-video',
        'kling-2.6-pro-kie': 'market:kling-2.6/text-to-video',
        'kling-3.0-i2v': 'fal-ai/kling-video/v3/pro/image-to-video',
        'hailuo-02-kie': 'market:hailuo/02-text-to-video-standard',
        'veo-3.1-kie': 'veo:veo3', 'veo-3.1-fast-kie': 'veo:veo3_fast', 'veo-3.1-lite-kie': 'veo:veo3_lite',
        'nano-banana-kie': 'market:google/nano-banana', 'flux-2-pro': 'fal-ai/flux-2-pro',
        'seedream-4': 'fal-ai/bytedance/seedream/v4/text-to-image', 'ace-step': 'fal-ai/ace-step',
    };
    for (const m of MODELS) {
        assert.ok(Array.isArray(m.durations) && m.durations.includes(5), `${m.id} must offer the 5s unit`);
        const ep = endpointById[m.id];
        if (ep) assert.deepEqual(m.durations, lengthsFor(capabilityFor(ep)), `${m.id} fallback durations`);
    }
});

test('every fallback model derives all public capabilities from the gateway registry', () => {
    assert.deepEqual(Object.keys(FALLBACK_MODEL_ENDPOINTS).filter(id => id !== 'ace-step-loop').sort(), MODELS.map((model) => model.id).sort(),
        'each public fallback row has exactly one registry join');
    assert.equal(MODELS.some(m => m.id === 'ace-step-loop'), false);
    // The loop runs on fal only, so it keeps fal's own 512; ACE-Step 1.5 can move to Suno, which takes 500.
    assert.deepEqual(fallbackCapabilitiesFor('ace-step-loop'), publicCapabilities(capabilityFor('fal-ai/ace-step-1.5')));
    for (const model of MODELS) {
        const endpoint = FALLBACK_MODEL_ENDPOINTS[model.id];
        assert.ok(capabilityFor(endpoint), `${model.id} has a registered endpoint`);
        // The offline offer uses the same lowest-route prompt limit as the live catalog.
        assert.deepEqual(fallbackCapabilitiesFor(model.id), publicCapabilities(withRoutePromptLimit(model.id, capabilityFor(endpoint))), model.id);
    }
});

test('voice cloning is active on the shared fal route and retires the verified-profile model', () => {
    const migration = readFileSync(new URL('../packages/db/schema/supabase/0392_zonos2_voice_clone.sql', import.meta.url), 'utf8');
    assert.match(migration, /'zonos2-voice-clone','Zonos2 Voice Clone','fal','fal-ai\/zonos2'/);
    assert.match(migration, /'text-to-speech',2,0\.0100,'per_generation',NULL,false,true/);
    assert.match(migration, /UPDATE public\.model_catalog SET active=false WHERE id='verified-voice-tts'/);
});

test('Nano Banana Pro pins every billed parameter, and Edit sends its source as a list', () => {
    const pins = { resolution: '2K', num_images: 1, enable_web_search: false, sync_mode: false };
    const pro = capabilityFor('fal-ai/nano-banana-pro');
    assert.deepEqual(shapePayload(pro, { prompt: 'p', aspect_ratio: '16:9' }), { prompt: 'p', aspect_ratio: '16:9', ...pins });
    // A client chooses a tier by our id ('4k'), never the provider's value, and the web-search upcharge stays dropped.
    assert.deepEqual(declaredInputs(pro, { prompt: 'p', resolution: '4k', enable_web_search: true }), { prompt: 'p', resolution: '4k' });
    assert.equal(shapePayload(pro, { prompt: 'p', resolution: '4k' }).resolution, '4K');

    const edit = capabilityFor('fal-ai/nano-banana-pro/edit');
    assert.equal(checkInputs(edit, { prompt: 'p' }).ok, false, 'a source image is required');
    assert.deepEqual(shapePayload(edit, { prompt: 'p', image_url: 'https://r2/a.png' }),
        { prompt: 'p', image_urls: ['https://r2/a.png'], ...pins });
});

test('CRUN Nano Banana Pro preserves the 2K contract and separates text from edit', () => {
    const pins = { model: 'google/nano-banana-pro', resolution: '2K', output_format: 'png' };
    const text = capabilityFor('crun:google/nano-banana-pro');
    assert.deepEqual(shapePayload(text, { prompt: 'p', aspect_ratio: '16:9' }),
        { prompt: 'p', aspect_ratio: '16:9', ...pins });
    assert.equal(checkInputs(text, { prompt: 'p', image_url: 'https://r2/a.png' }).ok, false,
        'the text-only alias refuses a source before debit');
    const edit = capabilityFor('crun:google/nano-banana-pro-edit');
    assert.deepEqual(shapePayload(edit, { prompt: 'p', image_url: 'https://r2/a.png' }),
        { prompt: 'p', img_urls: ['https://r2/a.png'], ...pins });
    assert.equal(checkInputs(edit, { prompt: 'p' }).ok, false, 'edit requires a source');
});

test('the CRUN FLUX 1K alias preserves the existing no-seed product contract', () => {
    const r = capabilityFor('crun:flux-2-pro-no-seed');
    assert.deepEqual(shapePayload(r, { prompt: 'p', aspect_ratio: '4:3' }), {
        prompt: 'p', aspect_ratio: '4:3', model: 'flux-2-pro', resolution: '1K', output_format: 'png',
    });
    assert.deepEqual(declaredInputs(r, { prompt: 'p', seed: 7 }), { prompt: 'p' });
    assert.equal(publicCapabilities(r).inputs.seed, undefined);
});

test('CRUN Qwen Voice Design uses the documented 600-character contract and no recording', () => {
    const r = capabilityFor('crun:qwen3-tts/voice-design');
    assert.deepEqual(shapePayload(r, { prompt: 'Hello.', voice_description: 'A calm older man' }), {
        text: 'Hello.', voice_prompt: 'A calm older man', model: 'qwen3-tts/voice-design', language_type: 'Auto',
    });
    assert.deepEqual(checkInputs(r, { prompt: 'x'.repeat(600), voice_description: 'v'.repeat(500) }), { ok: true });
    assert.equal(checkInputs(r, { prompt: 'x'.repeat(601), voice_description: 'v' }).ok, false);
    assert.equal(checkInputs(r, { prompt: 'x', voice_description: 'v'.repeat(501) }).ok, false);
    assert.deepEqual(r.media, {});
});

test('speech text is capped at the 1000 characters its price covers', () => {
    for (const ep of ['fal-ai/elevenlabs/tts/turbo-v2.5', 'fal-ai/minimax/speech-2.6-hd']) {
        const r = capabilityFor(ep);
        assert.deepEqual(checkInputs(r, { prompt: 'x'.repeat(1000) }), { ok: true }, ep);
        assert.equal(checkInputs(r, { prompt: 'x'.repeat(1001) }).ok, false, ep);
    }
    assert.deepEqual(shapePayload(capabilityFor('fal-ai/elevenlabs/tts/turbo-v2.5'), { prompt: 'hi' }), { text: 'hi', timestamps: false });
    assert.deepEqual(shapePayload(capabilityFor('fal-ai/minimax/speech-2.6-hd'), { prompt: 'hi' }), { prompt: 'hi', output_format: 'url' });
});

test('Qwen voice design sends the words as fal\'s text and the described voice as its prompt, with the audio limit pinned', () => {
    const r = capabilityFor('fal-ai/qwen-3-tts/voice-design/1.7b');
    // fal's default of 200 codec tokens is 16s of audio (12.5 tokens a second), so the limit is pinned.
    const pins = { language: 'Auto', max_new_tokens: 8192, enable_safety_checker: true };
    assert.deepEqual(shapePayload(r, { prompt: 'Hello there.', voice_description: 'A calm older man' }),
        { text: 'Hello there.', prompt: 'A calm older man', ...pins });
    // fal requires both fields; a request missing either is refused before the debit.
    assert.deepEqual(checkInputs(r, { prompt: 'Hello there.' }), { ok: false, error: 'inputs_invalid:voice_description' });
    assert.deepEqual(checkInputs(r, { prompt: 'Hello there.', voice_description: '  ' }), { ok: false, error: 'inputs_invalid:voice_description' });
    assert.deepEqual(checkInputs(r, { voice_description: 'A calm older man' }), { ok: false, error: 'inputs_invalid:prompt' });
    // The price covers 1000 spoken characters; the description is capped at 500.
    assert.deepEqual(checkInputs(r, { prompt: 'x'.repeat(1000), voice_description: 'v'.repeat(500) }), { ok: true });
    assert.equal(checkInputs(r, { prompt: 'x'.repeat(1001), voice_description: 'v' }).ok, false);
    assert.equal(checkInputs(r, { prompt: 'x', voice_description: 'v'.repeat(501) }).ok, false);
    // A client cannot lift a pin, and there is no slot for a recording to copy (the AUP forbids voice cloning).
    assert.deepEqual(declaredInputs(r, { prompt: 'p', voice_description: 'v', max_new_tokens: 1, language: 'Chinese',
        enable_safety_checker: false, audio_url: 'https://r2/voice.mp3', aspect_ratio: '16:9' }), { prompt: 'p', voice_description: 'v' });
    assert.deepEqual(r.media, {});
    assert.deepEqual(publicCapabilities(r).inputs, { prompt: { type: 'string', max: 1000 }, voice_description: { type: 'string', max: 500 } });
});

test('Zonos2 clones only from a required bounded audio sample through the existing fal provider', () => {
    const r = capabilityFor('fal-ai/zonos2');
    const sample = 'https://r2.example/owned-voice.wav';
    assert.deepEqual(checkInputs(r, { prompt: 'Hello from my voice.', audio_url: sample }), { ok: true });
    assert.equal(checkInputs(r, { prompt: 'Hello without a sample.' }).ok, false);
    assert.deepEqual(shapePayload(r, { prompt: 'Hello from my voice.', audio_url: sample }), {
        text: 'Hello from my voice.', reference_audio_url: sample, language: 'en_us', accurate_mode: true,
        clean_speaker_background: true, enable_safety_checker: true,
    });
    assert.deepEqual(publicCapabilities(r).media, { audio: { required: true, maxFiles: 1, maxSeconds: 120 } });
    assert.equal(checkInputs(r, { prompt: 'x'.repeat(1001), audio_url: sample }).ok, false);
});

test('MMAudio buys one 8s clip, and background removal sends only the image', () => {
    assert.deepEqual(shapePayload(capabilityFor('fal-ai/mmaudio-v2/text-to-audio'), { prompt: 'rain' }), { prompt: 'rain', duration: 8, num_steps: 25 });
    const bria = capabilityFor('fal-ai/bria/background/remove');
    // The create page always sends a prompt; this model takes none.
    const inputs = declaredInputs(bria, { prompt: 'ignored', aspect_ratio: '16:9', image_url: 'https://r2/a.png' });
    assert.deepEqual(shapePayload(bria, inputs), { image_url: 'https://r2/a.png', sync_mode: false });
    assert.equal(checkInputs(bria, {}).ok, false, 'an image is required');
});

test('Topaz refuses a source over 6 MP, or one whose size is unreadable, before the debit', () => {
    const topaz = capabilityFor('fal-ai/topaz/upscale/image');
    const img = (dimensions) => ({ image_url: { dimensions, seconds: null } });
    assert.deepEqual(checkSource(topaz, img({ width: 3000, height: 2000 })), { ok: true });
    assert.deepEqual(checkSource(topaz, img({ width: 3001, height: 2000 })), { ok: false, error: 'source_too_large' });
    assert.deepEqual(checkSource(topaz, img(null)), { ok: false, error: 'source_size_unknown' });
    assert.deepEqual(checkSource(capabilityFor('fal-ai/nano-banana-pro/edit'), img(null)), { ok: true }, 'no cap, no check');
    assert.deepEqual(shapePayload(topaz, { image_url: 'https://r2/a.png' }, img({ width: 10, height: 10 })),
        { image_url: 'https://r2/a.png', upscale_factor: 2, model: 'Standard V2', output_format: 'jpeg', crop_to_fill: false });
});

test('Bria expand gets a canvas of the chosen ratio that holds the source, under its area limit', () => {
    assert.deepEqual(expandCanvas({ width: 1000, height: 1000 }, '16:9'), [2222, 1250]);
    assert.deepEqual(expandCanvas({ width: 1600, height: 900 }, '9:16'), [2000, 3555]);
    const [w, h] = expandCanvas({ width: 8000, height: 3000 }, '1:1');
    assert.ok(w * h < 5000 * 5000 && Math.abs(w - h) <= 1, `${w}x${h}`);
    const bria = capabilityFor('fal-ai/bria/expand');
    const payload = shapePayload(bria, { prompt: 'beach', aspect_ratio: '1:1', image_url: 'https://r2/a.png' }, { image_url: { dimensions: { width: 800, height: 600 } } });
    assert.deepEqual(payload, { prompt: 'beach', aspect_ratio: '1:1', image_url: 'https://r2/a.png', canvas_size: [1000, 1000], sync_mode: false });
});

test('lip sync caps each source at the length its price covers, before the debit', () => {
    const latent = capabilityFor('fal-ai/latentsync');
    const avatar = capabilityFor('fal-ai/kling-video/ai-avatar/v2/standard');
    const src = (seconds) => ({ dimensions: null, seconds, videoSeconds: seconds });
    assert.deepEqual(checkSource(latent, { video_url: src(40), audio_url: src(39.5) }), { ok: true });
    assert.deepEqual(checkSource(latent, { video_url: src(40.1), audio_url: src(5) }), { ok: false, error: 'source_too_long' });
    assert.deepEqual(checkSource(avatar, { image_url: src(null), audio_url: src(10) }), { ok: true }, 'an image has no length cap');
    assert.deepEqual(checkSource(avatar, { image_url: src(null), audio_url: src(10.2) }), { ok: false, error: 'source_too_long' });
    assert.deepEqual(checkSource(avatar, { image_url: src(null), audio_url: src(null) }), { ok: false, error: 'source_length_unknown' });
    // Both uploads are required, and both reach fal under their own fields.
    assert.equal(checkInputs(avatar, { prompt: 'p', image_url: 'https://r2/f.png' }).ok, false);
    const inputs = declaredInputs(avatar, { prompt: 'talks', aspect_ratio: '16:9', image_url: 'https://r2/f.png', audio_url: 'https://r2/s.mp3' });
    assert.deepEqual(shapePayload(avatar, inputs), { prompt: 'talks', image_url: 'https://r2/f.png', audio_url: 'https://r2/s.mp3' });
    assert.deepEqual(publicCapabilities(latent).media, { video: { required: true, maxFiles: 1, maxSeconds: 40 }, audio: { required: true, maxFiles: 1, maxSeconds: 40 } });
});

test('a dialogue script becomes speaker blocks, and the prompt itself is never sent', () => {
    const d = capabilityFor('fal-ai/elevenlabs/text-to-dialogue/eleven-v3');
    const script = 'Ana: Did you hear that?\nBen: [whispers] Stay quiet.\nstill whispering\nana: Too late.';
    assert.deepEqual(checkInputs(d, { prompt: script }), { ok: true });
    assert.deepEqual(shapePayload(d, { prompt: script }), { inputs: [
        { voice: 'Aria', text: 'Did you hear that?' },
        { voice: 'Roger', text: '[whispers] Stay quiet. still whispering' },
        { voice: 'Aria', text: 'Too late.' },
    ] });
    assert.deepEqual(checkInputs(d, { prompt: 'A: 1\nB: 2\nC: 3\nD: 4\nE: 5' }), { ok: false, error: 'dialogue_invalid' }, 'five speakers');
    assert.equal(checkInputs(d, { prompt: '   ' }).ok, false);
    assert.equal(checkInputs(d, { prompt: 'x'.repeat(1001) }).ok, false, 'the 1000-character cap the price covers');
});


test('staged Kling i2v advertises only supported controls and checks before debit', () => {
    const record = capabilityFor('market:kling-3.0/video');
    const inputs = { prompt: 'p', image_url: 'https://r2.example/start.png' };
    assert.deepEqual(lengthsFor(record), [5, 10]);
    assert.equal(checkInputs(record, inputs).ok, true);
    for (const extra of [{ endImage_url: 'https://r2.example/end.png' }, { negative_prompt: 'blur' }, { seed: 1 }, { duration_seconds: 15 }, { sound: true }]) {
        assert.equal(checkInputs(record, { ...inputs, ...extra }).ok, false);
    }
    assert.equal(checkInputs(record, { prompt: 'p' }).error, 'inputs_invalid:image_url');
    const promptMax = record.inputs.prompt.max;
    assert.equal(promptMax, 2500);
    assert.equal(checkInputs(record, { ...inputs, prompt: 'x'.repeat(promptMax) }).ok, true);
    assert.equal(checkInputs(record, { ...inputs, prompt: 'x'.repeat(promptMax + 1) }).ok, false);
});

test('the public speech text bound matches pre-debit validation rather than offering an unpriced extra character',() => {
    for (const endpoint of ['fal-ai/elevenlabs/tts/turbo-v2.5','fal-ai/minimax/speech-2.6-hd','fal-ai/elevenlabs/text-to-dialogue/eleven-v3','fal-ai/inworld-tts','market:elevenlabs/text-to-speech-turbo-2-5','market:elevenlabs/text-to-dialogue-v3']) {
        const record = capabilityFor(endpoint), limit = publicCapabilities(record).inputs.prompt.max;
        assert.equal(limit,endpoint === 'fal-ai/inworld-tts' ? 2000 : 1000);
        assert.equal(checkInputs(record,{ prompt: 'x'.repeat(limit + 1) }).ok,false,endpoint);
    }
});
