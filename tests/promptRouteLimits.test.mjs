import test from 'node:test';
import assert from 'node:assert/strict';
import { capabilityFor, REGISTRY } from '../lib/modelCapabilities.js';
import { PROMPT_ROUTES, promptOverLimit, routePromptMax, withRoutePromptLimit } from '../lib/promptRouteLimits.js';
import { fallbackCapabilitiesFor } from '../lib/fallbackModelCapabilities.js';
import { toPublicModels } from '../lib/publicCatalog.js';
import { VEO_3_1_PROMPT_MAX } from '../lib/generationPromptLimits.js';
import { providerFor } from '../packages/provider-sdk/registry.js';

const row = (id, provider_endpoint, modality = 'text-to-image') =>
    ({ active: true, id, name: id, modality, credits_5s: 5, gated_flag: false, provider: capabilityFor(provider_endpoint).provider, provider_endpoint });
const offered = (id, endpoint) => toPublicModels([row(id, endpoint)])[0].capabilities.inputs.prompt.max;

test('Veo 3.1 is 3,500 characters on every route, under Google\'s 1,024 token input', () => {
    assert.equal(VEO_3_1_PROMPT_MAX, 3_500);
    for (const id of ['veo-3.1-kie', 'veo-3.1-fast-kie', 'veo-3.1-lite-kie']) {
        for (const endpoint of PROMPT_ROUTES[id]) assert.equal(capabilityFor(endpoint).inputs.prompt.max, 3_500, endpoint);
        assert.equal(fallbackCapabilitiesFor(id).inputs.prompt.max, 3_500);
    }
});

test('every route in the table has a capability record with a prompt limit', () => {
    for (const [id, endpoints] of Object.entries(PROMPT_ROUTES)) {
        assert.ok(endpoints.length > 0, id);
        for (const endpoint of endpoints) assert.ok(Number.isInteger(REGISTRY[endpoint]?.inputs?.prompt?.max), `${id} ${endpoint}`);
    }
});

test('a model with several routes offers the lowest limit, whichever route is the primary one', () => {
    for (const [id, endpoints] of Object.entries(PROMPT_ROUTES)) {
        const lowest = Math.min(...endpoints.map(endpoint => REGISTRY[endpoint].inputs.prompt.max));
        for (const endpoint of endpoints) assert.equal(withRoutePromptLimit(id, REGISTRY[endpoint]).inputs.prompt.max, lowest, `${id} ${endpoint}`);
    }
    assert.equal(offered('seedream-4', 'fal-ai/bytedance/seedream/v4/text-to-image'), 5_000);
    assert.equal(offered('nano-banana-pro-grsai', 'grsai:nano-banana-pro'), 20_000);
    assert.equal(offered('flux-2-pro', 'fal-ai/flux-2-pro'), 5_000);
    assert.equal(fallbackCapabilitiesFor('seedream-4').inputs.prompt.max, 5_000);
});

test('an unlisted model keeps its own record untouched, and the registry is never mutated', () => {
    const record = capabilityFor('fal-ai/bria/expand');
    assert.equal(withRoutePromptLimit('not-a-model', record), record);
    assert.equal(withRoutePromptLimit('not-a-model', null), null);
    assert.equal(routePromptMax('toString'), null);
    const fal = capabilityFor('fal-ai/bytedance/seedream/v4/text-to-image'), before = fal.inputs.prompt.max;
    assert.notEqual(withRoutePromptLimit('seedream-4', fal), fal);
    assert.equal(fal.inputs.prompt.max, before);
});

test('promptOverLimit counts the trimmed prompt and ignores records without a prompt limit', () => {
    const record = { inputs: { prompt: { max: 5 } } };
    assert.equal(promptOverLimit(record, { prompt: ' 12345 ' }), false);
    assert.equal(promptOverLimit(record, { prompt: '123456' }), true);
    assert.equal(promptOverLimit({ inputs: {} }, { prompt: 'x'.repeat(50) }), false);
    assert.equal(promptOverLimit(record, {}), false);
});

for (const [endpoint, inputs] of [
    ['crun:google/veo3-1-lite-t2v', { aspect_ratio: '16:9' }],
    ['crun:google/veo3-1-t2v', { aspect_ratio: '16:9' }],
    ['crun:google/nano-banana', { aspect_ratio: '1:1' }],
    ['crun:bytedance/seedream-4', {}],
    ['crun:sandai/magi-2-t2v', { aspect_ratio: '16:9' }],
]) {
    test(`the Crun check for ${endpoint} accepts its limit and refuses one character more`, () => {
        const record = capabilityFor(endpoint), max = record.inputs.prompt.max, modelRow = { provider_endpoint: endpoint };
        const at = providerFor('crun').check(record, modelRow, { ...inputs, prompt: 'x'.repeat(max) });
        assert.equal(at.ok, true, JSON.stringify(at));
        assert.deepEqual(providerFor('crun').check(record, modelRow, { ...inputs, prompt: 'x'.repeat(max + 1) }), { ok: false, error: 'inputs_invalid:prompt' });
        assert.deepEqual(providerFor('crun').check(undefined, modelRow, { ...inputs, prompt: 'x'.repeat(max + 1) }), { ok: false, error: 'inputs_invalid:prompt' });
    });
}
